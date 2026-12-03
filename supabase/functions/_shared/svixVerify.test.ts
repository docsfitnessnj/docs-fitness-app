// Offline, zero-network coverage for svixVerify.ts's pure logic. Run with:
//   deno test supabase/functions/_shared/svixVerify.test.ts
// The expected signature in every real-signature test is computed
// independently via Node's own built-in node:crypto createHmac (Deno's own
// bundled Node-compat layer, not a remote import -- the same "no external
// dependency resolution" standard memberEmailDispatchCore.test.ts already
// established with node:assert) -- a genuinely separate algorithm path
// from the module under test's own crypto.subtle-based implementation,
// never a second copy of the same code agreeing with itself.
import { strict as nodeAssert } from 'node:assert';
import { createHmac } from 'node:crypto';
import { verifySvixSignature } from './svixVerify.ts';

function assertEquals<T>(actual: T, expected: T) {
  nodeAssert.deepStrictEqual(actual, expected);
}

const SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'; // a fake, made-up test secret
const BODY = JSON.stringify({ type: 'contact.updated', data: { email: 'alice@example.com', unsubscribed: true } });

function realSignature(id: string, timestamp: string, body: string, secret = SECRET): string {
  const keyBytes = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const signedContent = `${id}.${timestamp}.${body}`;
  return createHmac('sha256', keyBytes).update(signedContent).digest('base64');
}

function nowSeconds(): string {
  return String(Math.floor(Date.now() / 1000));
}

Deno.test('a genuinely valid signature verifies', async () => {
  const id = 'msg_test1';
  const timestamp = nowSeconds();
  const sig = realSignature(id, timestamp, BODY);
  const result = await verifySvixSignature({
    secret: SECRET,
    svixId: id,
    svixTimestamp: timestamp,
    svixSignature: `v1,${sig}`,
    body: BODY,
  });
  assertEquals(result.valid, true);
});

Deno.test('a tampered body is rejected', async () => {
  const id = 'msg_test2';
  const timestamp = nowSeconds();
  const sig = realSignature(id, timestamp, BODY);
  const result = await verifySvixSignature({
    secret: SECRET,
    svixId: id,
    svixTimestamp: timestamp,
    svixSignature: `v1,${sig}`,
    body: BODY + ' tampered',
  });
  assertEquals(result.valid, false);
});

Deno.test('a wrong secret is rejected', async () => {
  const id = 'msg_test3';
  const timestamp = nowSeconds();
  const sig = realSignature(id, timestamp, BODY, 'whsec_differentSecretEntirelyXYZ123==');
  const result = await verifySvixSignature({
    secret: SECRET,
    svixId: id,
    svixTimestamp: timestamp,
    svixSignature: `v1,${sig}`,
    body: BODY,
  });
  assertEquals(result.valid, false);
});

Deno.test('an expired timestamp is rejected even with a byte-correct signature', async () => {
  const id = 'msg_test4';
  const timestamp = String(Math.floor(Date.now() / 1000) - 10000); // ~2.8 hours old
  const sig = realSignature(id, timestamp, BODY);
  const result = await verifySvixSignature({
    secret: SECRET,
    svixId: id,
    svixTimestamp: timestamp,
    svixSignature: `v1,${sig}`,
    body: BODY,
  });
  assertEquals(result.valid, false);
  assertEquals(result.reason?.includes('tolerance'), true);
});

Deno.test('a real signature among several rotated-key candidates still matches', async () => {
  const id = 'msg_test5';
  const timestamp = nowSeconds();
  const realSig = realSignature(id, timestamp, BODY);
  const header = `v1,bogussignatureaaa== v1,${realSig} v1,bogussignaturebbb==`;
  const result = await verifySvixSignature({
    secret: SECRET,
    svixId: id,
    svixTimestamp: timestamp,
    svixSignature: header,
    body: BODY,
  });
  assertEquals(result.valid, true);
});

Deno.test('missing headers are rejected, not thrown', async () => {
  const result = await verifySvixSignature({
    secret: SECRET,
    svixId: '',
    svixTimestamp: '',
    svixSignature: '',
    body: BODY,
  });
  assertEquals(result.valid, false);
});
