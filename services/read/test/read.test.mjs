import test from "node:test";
import assert from "node:assert";
import { createHandler } from "../index.mjs";

const SUB = {
  submissionId: "sub-1",
  studentId: "alice",
  assignmentId: "a1",
  createdAt: "2026-11-17T12:00:00.000Z",
  codeKey: "code/sub-1.js",
  findings: [{ type: "xss", line: 5 }],
  diff: { fixed: [{ type: "sql-injection" }], stillPresent: [], new: [{ type: "xss" }] },
  labStatus: "DONE",
  labSummary: { FAIL: 4, PASS: 1, WARNING: 1 },
  labReportKey: "lab-reports/sub-1.json",
};

function setup({ items = { "sub-1": SUB }, history = [SUB] } = {}) {
  const calls = [];
  const handler = createHandler({
    getSubmission: async (id) => items[id],
    listByStudent: async (student, assignment) => {
      calls.push({ student, assignment });
      return history;
    },
  });
  return { handler, calls };
}

const as = (username, role = "student") => ({
  requestContext: { authorizer: { lambda: username ? { username, role } : {} } },
});
const getOne = (id, who) => ({ ...as(...who), routeKey: "GET /submissions/{id}", pathParameters: { id } });
const getHistory = (who, qs) => ({ ...as(...who), routeKey: "GET /students/me/submissions", queryStringParameters: qs });

test("no user from the authorizer returns 401", async () => {
  const { handler } = setup();
  const res = await handler(getOne("sub-1", [null]));
  assert.strictEqual(res.statusCode, 401);
});

test("the owner can read their submission, including lab results", async () => {
  const { handler } = setup();
  const res = await handler(getOne("sub-1", ["alice"]));
  assert.strictEqual(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.strictEqual(body.submissionId, "sub-1");
  assert.deepStrictEqual(body.labSummary, { FAIL: 4, PASS: 1, WARNING: 1 });
  assert.strictEqual(body.labStatus, "DONE");
});

test("private storage keys are not returned", async () => {
  const { handler } = setup();
  const body = JSON.parse((await handler(getOne("sub-1", ["alice"]))).body);
  assert.strictEqual(body.codeKey, undefined);
  assert.strictEqual(body.labReportKey, undefined);
});

test("another student gets 404, not 403", async () => {
  const { handler } = setup();
  const res = await handler(getOne("sub-1", ["bob"]));
  assert.strictEqual(res.statusCode, 404);
});

test("an instructor can read any submission", async () => {
  const { handler } = setup();
  const res = await handler(getOne("sub-1", ["prof", "instructor"]));
  assert.strictEqual(res.statusCode, 200);
});

test("unknown submission returns 404", async () => {
  const { handler } = setup();
  const res = await handler(getOne("nope", ["alice"]));
  assert.strictEqual(res.statusCode, 404);
});

test("submission without lab data defaults to NONE", async () => {
  const bare = { submissionId: "sub-2", studentId: "alice", assignmentId: "a1", createdAt: "x" };
  const { handler } = setup({ items: { "sub-2": bare } });
  const body = JSON.parse((await handler(getOne("sub-2", ["alice"]))).body);
  assert.strictEqual(body.labStatus, "NONE");
  assert.strictEqual(body.labSummary, null);
  assert.deepStrictEqual(body.findings, []);
});

test("bad id returns 400", async () => {
  const { handler } = setup();
  const res = await handler(getOne("../x", ["alice"]));
  assert.strictEqual(res.statusCode, 400);
});

test("history uses the caller's own username and returns counts", async () => {
  const { handler, calls } = setup();
  const res = await handler(getHistory(["alice"]));
  assert.strictEqual(res.statusCode, 200);
  assert.deepStrictEqual(calls[0], { student: "alice", assignment: undefined });
  const [row] = JSON.parse(res.body).submissions;
  assert.strictEqual(row.findingCount, 1);
  assert.strictEqual(row.fixed, 1);
  assert.strictEqual(row.new, 1);
  assert.strictEqual(row.stillPresent, 0);
  assert.strictEqual(row.codeKey, undefined);
});

test("history can be filtered by assignment, and a bad filter is rejected", async () => {
  const { handler, calls } = setup();
  await handler(getHistory(["alice"], { assignmentId: "a1" }));
  assert.strictEqual(calls[0].assignment, "a1");
  const res = await handler(getHistory(["alice"], { assignmentId: "../x" }));
  assert.strictEqual(res.statusCode, 400);
});

test("history is capped at 50 rows", async () => {
  const many = Array.from({ length: 80 }, (_, i) => ({ ...SUB, submissionId: `s${i}` }));
  const { handler } = setup({ history: many });
  const body = JSON.parse((await handler(getHistory(["alice"]))).body);
  assert.strictEqual(body.submissions.length, 50);
});

test("an unknown route returns 404", async () => {
  const { handler } = setup();
  const res = await handler({ ...as("alice"), routeKey: "GET /nope" });
  assert.strictEqual(res.statusCode, 404);
});

test("a failure in the database returns 500 without leaking details", async () => {
  const handler = createHandler({
    getSubmission: async () => { throw new Error("table exploded"); },
    listByStudent: async () => [],
  });
  const res = await handler(getOne("sub-1", ["alice"]));
  assert.strictEqual(res.statusCode, 500);
  assert.deepStrictEqual(JSON.parse(res.body), { error: "Internal error" });
});