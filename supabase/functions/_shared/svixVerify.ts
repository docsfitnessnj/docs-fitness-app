// A pure, dependency-free Svix webhook signature verifier -- Resend signs
// its own webhook deliveries using Svix's own standard scheme (the same
// signing format Svix itself, and several other providers that use Svix
// under the hood, publish). Zero imports on purpose, same convention
// memberEmailDispatchCore.ts already established, so this stays genuinely
// offline-testable with `deno test` (or, in this sandbox, plain Node's own
// native TypeScript support -- see svixVerify.test.ts) with no esm.sh
// dependency resolution standing in the way.
//
// The signed content is always `{svix-id}.{svix-timestamp}.{raw body}`,
// HMAC-SHA256'd with the webhook secret's own decoded bytes (the secret
// itself arrives as a `whsec_`-prefixed base64 string -- strip the prefix,
// base64-decode the rest to get the real key bytes), then base64-encoded
// for comparison. The svix-signature header can carry more than one
// space-separated `v{n},<signature>` pair at once (Svix's own built-in
// support for rotating a secret without downtime) -- a match against ANY
// one of them is a genuine, valid signature.

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

// Constant-time-ish string comparison -- these are short, fixed-length
// base64 signatures, not secrets being brute-forced character by
// character over a network, but comparing every byte regardless of an
// early mismatch (rather than a short-circuiting ===) costs nothing and
// is the same defensive habit Svix's own official verifier libraries use.
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type SvixVerifyInput = {
  // The raw webhook secret exactly as Resend's dashboard shows it, e.g.
  // "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw".
  secret: string;
  svixId: string;
  svixTimestamp: string;
  svixSignature: string;
  // The exact raw request body bytes (as a string) the signature was
  // computed over -- re-serializing a parsed JSON object first would
  // silently invalidate every real signature, since key order/whitespace
  // can differ from what Resend originally sent.
  body: string;
  // Svix's own documented default -- a delivery older than this is
  // refused even with a byte-perfect signature, so a captured, replayed
  // request can't be used indefinitely.
  toleranceSeconds?: number;
};

export async function verifySvixSignature(input: SvixVerifyInput): Promise<{ valid: boolean; reason?: string }> {
  const { secret, svixId, svixTimestamp, svixSignature, body, toleranceSeconds = 300 } = input;

  if (!secret || !svixId || !svixTimestamp || !svixSignature) {
    return { valid: false, reason: 'Missing signature header(s) or secret.' };
  }

  const timestampSeconds = Number(svixTimestamp);
  if (!Number.isFinite(timestampSeconds)) {
    return { valid: false, reason: 'svix-timestamp is not a valid number.' };
  }
  const nowSeconds = Date.now() / 1000;
  if (Math.abs(nowSeconds - timestampSeconds) > toleranceSeconds) {
    return { valid: false, reason: 'Timestamp outside the allowed tolerance window.' };
  }

  const secretWithoutPrefix = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  const keyBytes = base64ToBytes(secretWithoutPrefix);
  const cryptoKey = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signedContent = `${svixId}.${svixTimestamp}.${body}`;
  const signatureBytes = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(signedContent));
  const expectedSignature = bytesToBase64(new Uint8Array(signatureBytes));

  const candidates = svixSignature.trim().split(/\s+/);
  for (const candidate of candidates) {
    const commaIndex = candidate.indexOf(',');
    if (commaIndex === -1) continue;
    const version = candidate.slice(0, commaIndex);
    const signature = candidate.slice(commaIndex + 1);
    if (version !== 'v1') continue;
    if (timingSafeEqual(signature, expectedSignature)) {
      return { valid: true };
    }
  }

  return { valid: false, reason: 'No signature in svix-signature matched the expected HMAC.' };
}
