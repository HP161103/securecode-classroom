import test from "node:test";
import assert from "node:assert";
import { createHandler } from "../index.mjs";
import { hashPassword } from "../auth.mjs";

const SECRET = "test-secret";
const decode = (part) => JSON.parse(Buffer.from(part, "base64url").toString());

async function makeHandler() {
  const users = {
    alice: { username: "alice", role: "student", passwordHash: await hashPassword("correct-horse") },
  };
  return createHandler({
    getUser: async (u) => users[u],
    getSecret: async () => SECRET,
    now: () => 1_700_000_000_000,
  });
}

const call = (handler, body) => handler({ body: JSON.stringify(body) });

test("correct password returns a signed token with sub, role and exp", async () => {
  const res = await call(await makeHandler(), { username: "alice", password: "correct-horse" });
  assert.strictEqual(res.statusCode, 200);
  const token = JSON.parse(res.body).token;
  const [header, payload] = token.split(".");
  assert.deepStrictEqual(decode(header), { alg: "HS256", typ: "JWT" });
  const claims = decode(payload);
  assert.strictEqual(claims.sub, "alice");
  assert.strictEqual(claims.role, "student");
  assert.strictEqual(claims.exp - claims.iat, 8 * 3600);
});

test("wrong password returns 401", async () => {
  const res = await call(await makeHandler(), { username: "alice", password: "nope" });
  assert.strictEqual(res.statusCode, 401);
});

test("unknown user returns 401", async () => {
  const res = await call(await makeHandler(), { username: "bob", password: "x" });
  assert.strictEqual(res.statusCode, 401);
});

test("missing fields return 400", async () => {
  const res = await call(await makeHandler(), { username: "alice" });
  assert.strictEqual(res.statusCode, 400);
});