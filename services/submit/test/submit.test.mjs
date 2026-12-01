import test from "node:test";
import assert from "node:assert";
import { createHandler } from "../index.mjs";

const SQL = { type: "sql-injection", line: 3, snippet: "db.query('x' + name)", severity: "high", fix: "Use parameters." };
const XSS = { type: "xss", line: 5, snippet: "el.innerHTML = name", severity: "high", fix: "Use textContent." };

function setup({ scanResult = [SQL], previous } = {}) {
  const saved = { code: [], submissions: [] };
  const handler = createHandler({
    scan: () => scanResult,
    getPrevious: async () => previous,
    saveCode: async (key, code) => saved.code.push({ key, code }),
    saveSubmission: async (item) => saved.submissions.push(item),
    now: () => new Date("2026-11-17T12:00:00Z"),
    newId: () => "sub-1",
  });
  return { handler, saved };
}

const event = (body, username = "alice") => ({
  requestContext: { authorizer: { lambda: username ? { username, role: "student" } : {} } },
  body: JSON.stringify(body),
});

test("no user from the authorizer returns 401", async () => {
  const { handler } = setup();
  const res = await handler(event({ assignmentId: "a1", code: "x" }, null));
  assert.strictEqual(res.statusCode, 401);
});

test("first submission: everything is new, code and item are saved", async () => {
  const { handler, saved } = setup();
  const res = await handler(event({ assignmentId: "a1", code: "const x = 1;" }));
  assert.strictEqual(res.statusCode, 200);

  const body = JSON.parse(res.body);
  assert.strictEqual(body.submissionId, "sub-1");
  assert.strictEqual(body.diff.new.length, 1);
  assert.strictEqual(body.diff.fixed.length, 0);

  // lab-start reads codeKey and studentId from the saved item
  assert.strictEqual(saved.code[0].key, "code/sub-1.js");
  assert.strictEqual(saved.code[0].code, "const x = 1;");
  const item = saved.submissions[0];
  assert.strictEqual(item.codeKey, "code/sub-1.js");
  assert.strictEqual(item.studentId, "alice");
  assert.strictEqual(item.assignmentId, "a1");
  assert.strictEqual(item.createdAt, "2026-11-17T12:00:00.000Z");
  assert.strictEqual(item.labStatus, "NONE");
});

test("resubmission: fixed and new issues are labeled against the previous attempt", async () => {
  const { handler } = setup({ scanResult: [XSS], previous: { findings: [SQL] } });
  const res = await handler(event({ assignmentId: "a1", code: "const y = 2;" }));
  const { diff } = JSON.parse(res.body);
  assert.deepStrictEqual(diff.fixed.map((f) => f.type), ["sql-injection"]);
  assert.deepStrictEqual(diff.new.map((f) => f.type), ["xss"]);
  assert.strictEqual(diff.stillPresent.length, 0);
});

test("code that is too large returns 400 and saves nothing", async () => {
  const { handler, saved } = setup();
  const res = await handler(event({ assignmentId: "a1", code: "x".repeat(100_001) }));
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(saved.submissions.length, 0);
});

test("bad assignmentId returns 400", async () => {
  const { handler } = setup();
  const res = await handler(event({ assignmentId: "../etc", code: "x" }));
  assert.strictEqual(res.statusCode, 400);
});

test("missing code returns 400", async () => {
  const { handler } = setup();
  const res = await handler(event({ assignmentId: "a1" }));
  assert.strictEqual(res.statusCode, 400);
});

test("a failure while saving returns 500 without leaking details", async () => {
  const handler = createHandler({
    scan: () => [],
    getPrevious: async () => undefined,
    saveCode: async () => { throw new Error("S3 exploded: secret details"); },
    saveSubmission: async () => {},
  });
  const res = await handler(event({ assignmentId: "a1", code: "x" }));
  assert.strictEqual(res.statusCode, 500);
  assert.deepStrictEqual(JSON.parse(res.body), { error: "Internal error" });
});