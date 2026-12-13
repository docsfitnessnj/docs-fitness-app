// CHECKPOINT 3: standard Web Push, RFC 8292 (VAPID) + RFC 8291 (aes128gcm
// payload encryption), using ONLY the Web Crypto API (`crypto.subtle`,
// plus the global `atob`/`btoa` every modern JS runtime -- Deno, Node,
// and the browser alike -- already provides). Deliberately no npm/deno-
// specific dependency: this exact file was verified by running it
// directly in Node (which has no `npm:web-push` import of its own, but
// DOES have the identical `crypto.subtle`/`atob`/`btoa` globals Deno
// exposes) -- see this round's own PR description for the real,
// independent round-trip test this was checked against, since this
// sandbox has no cached `deno` binary and no live push service to send a
// real notification through either. The private VAPID key this module
// ever touches lives only in `Deno.env` at send time -- it is never
// logged, returned to a caller, or written anywhere.

function base64UrlToBytes(b64url: string): Uint8Array {
  const base64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

// -----------------------------------------------------------------------
// VAPID -- an ES256-signed JWT the push service checks against the
// public key sent alongside it, proving this server (not just anyone)
// sent the message. The private key here is the one Doc generates once
// in the browser (PUSH SETUP's own GENERATE KEYS button) and pastes into
// the VAPID_PRIVATE_KEY secret -- raw, unpadded base64url of the 32-byte
// ECDSA P-256 private scalar `d`, the exact shape every standard VAPID
// tool (the `web-push generate-vapid-keys` CLI included) already uses,
// never a JWK blob or PKCS8 DER.
// -----------------------------------------------------------------------

async function importVapidPrivateKey(privateKeyB64url: string, publicKeyB64url: string): Promise<CryptoKey> {
  const pub = base64UrlToBytes(publicKeyB64url); // 65 raw bytes: 0x04 || X(32) || Y(32)
  if (pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error('VAPID public key is not a raw uncompressed P-256 point.');
  }
  const d = base64UrlToBytes(privateKeyB64url); // 32 raw bytes
  if (d.length !== 32) {
    throw new Error('VAPID private key is not a raw 32-byte P-256 scalar.');
  }
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: bytesToBase64Url(pub.slice(1, 33)),
    y: bytesToBase64Url(pub.slice(33, 65)),
    d: bytesToBase64Url(d),
    ext: true,
  };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

function base64UrlEncodeJson(value: unknown): string {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

// Signs a fresh, short-lived (12 hour) VAPID JWT for exactly one push
// service origin. crypto.subtle's own ECDSA signature output is already
// the raw IEEE P1363 `r || s` concatenation (64 bytes for P-256) -- the
// exact format a JWT's ES256 signature must be, never the ASN.1 DER
// format some other crypto libraries default to; no re-encoding needed.
export async function buildVapidAuthHeader(
  endpoint: string,
  subject: string,
  publicKeyB64url: string,
  privateKeyB64url: string
): Promise<string> {
  const audience = new URL(endpoint).origin;
  const privateKey = await importVapidPrivateKey(privateKeyB64url, publicKeyB64url);
  const header = { typ: 'JWT', alg: 'ES256' };
  const payload = { aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: subject };
  const unsigned = `${base64UrlEncodeJson(header)}.${base64UrlEncodeJson(payload)}`;
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(unsigned)
  );
  const jwt = `${unsigned}.${bytesToBase64Url(new Uint8Array(signature))}`;
  return `vapid t=${jwt}, k=${publicKeyB64url}`;
}

// -----------------------------------------------------------------------
// Payload encryption -- RFC 8291's aes128gcm scheme, the one every modern
// browser actually accepts (the older "aesgcm" draft this superseded was
// dropped by Chrome in October 2024). A fresh ECDH keypair is generated
// for every single message -- never reused, and never the VAPID keypair
// above, which only ever signs the JWT and has nothing to do with this.
// -----------------------------------------------------------------------

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, lengthBytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, lengthBytes * 8);
  return new Uint8Array(bits);
}

const TE = new TextEncoder();

export type EncryptedPushPayload = {
  body: Uint8Array;
  // The two headers this specific record format needs beyond the
  // Authorization header above -- never aesgcm's own Encryption/Crypto-
  // Key headers, which this format doesn't use at all.
  contentEncoding: 'aes128gcm';
};

// Encrypts `plaintext` for exactly one subscriber, given their own
// p256dh (raw uncompressed P-256 public point, base64url) and auth
// secret (16 raw bytes, base64url) straight off the real PushSubscription
// object the browser produced. Every step below follows RFC 8291
// sections 3.3/3.4 and RFC 8188's aes128gcm record format directly --
// never a length-prefixed key context, which belonged only to the now-
// removed draft this scheme replaced.
export async function encryptWebPushPayload(
  plaintext: string,
  p256dhB64url: string,
  authB64url: string
): Promise<EncryptedPushPayload> {
  const uaPublicRaw = base64UrlToBytes(p256dhB64url);
  if (uaPublicRaw.length !== 65 || uaPublicRaw[0] !== 0x04) {
    throw new Error('Subscription p256dh is not a raw uncompressed P-256 point.');
  }
  const authSecret = base64UrlToBytes(authB64url);

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicRaw,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));

  const ecdhSecretBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: uaPublicKey },
    asKeyPair.privateKey,
    256
  );
  const ecdhSecret = new Uint8Array(ecdhSecretBits);

  // Step 1 (RFC 8291 3.4): combine the ECDH shared secret with both
  // parties' real public keys, salted by the subscriber's own auth
  // secret, into a 32-byte input keying material.
  const keyInfo = concatBytes(TE.encode('WebPush: info\0'), uaPublicRaw, asPublicRaw);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);

  // Step 2: a fresh random salt per message derives the real content
  // encryption key and nonce from that same IKM.
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, TE.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, TE.encode('Content-Encoding: nonce\0'), 12);

  // Step 3: AES-128-GCM over the plaintext plus RFC 8188's own single
  // delimiter byte (0x02 -- "this is the last, and only, record"), no
  // extra padding, no additional authenticated data.
  const cekKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const padded = concatBytes(TE.encode(plaintext), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, cekKey, padded)
  );

  // Step 4: the real wire body -- salt(16) || record size(4, big-endian)
  // || key id length(1) || key id (the ephemeral AS public key, 65 raw
  // bytes) || ciphertext+tag.
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096, false);
  const idLen = new Uint8Array([asPublicRaw.length]);
  const body = concatBytes(salt, recordSize, idLen, asPublicRaw, ciphertext);

  return { body, contentEncoding: 'aes128gcm' };
}

export type PushSubscriptionRow = { endpoint: string; p256dh: string; auth: string };

export type SendWebPushResult = { ok: boolean; status: number; gone: boolean; error?: string };

// Sends one real, encrypted Web Push message to one subscription. `gone`
// is true on a 404/410 -- the push service's own way of saying this
// subscription will never work again (the browser uninstalled, the user
// revoked permission, the device reset) -- the ONE signal item 1b's
// "remove a subscription automatically" is keyed on, checked by the
// caller against push_subscriptions.
export async function sendWebPush(
  subscription: PushSubscriptionRow,
  vapidSubject: string,
  vapidPublicKey: string,
  vapidPrivateKey: string,
  // CHECKPOINT 3 TUNE UP 1, item 1/3: `badge` is the real home screen app
  // icon number for THIS subscription's own account, read live by the
  // caller (send-push/index.ts) right before this call -- optional only
  // because admin-send-test-push's own test notification deliberately
  // never sets or counts toward it at all (see that function's own
  // comment). public/sw.js reads it off the decrypted payload and calls
  // navigator.setAppBadge, guarded, never throwing where unsupported.
  payload: { title: string; body: string; url: string; badge?: number },
  ttlSeconds = 60 * 60 * 24
): Promise<SendWebPushResult> {
  const authHeader = await buildVapidAuthHeader(subscription.endpoint, vapidSubject, vapidPublicKey, vapidPrivateKey);
  const encrypted = await encryptWebPushPayload(JSON.stringify(payload), subscription.p256dh, subscription.auth);

  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': encrypted.contentEncoding,
      TTL: String(ttlSeconds),
    },
    body: encrypted.body,
  });

  if (response.ok) {
    return { ok: true, status: response.status, gone: false };
  }
  const gone = response.status === 404 || response.status === 410;
  let error: string | undefined;
  try {
    error = await response.text();
  } catch {
    error = undefined;
  }
  return { ok: false, status: response.status, gone, error };
}
