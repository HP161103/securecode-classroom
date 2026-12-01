import test from "node:test";
import assert from "node:assert";
import { computeStats } from "../stats.mjs";
import { createHandler } from "../index.mjs";

const SQL = { type: "sql-injection", severity: "high" };
const XSS = { type: "xss", severity: "high" };
const CRYPTO = { type: "weak-crypto", severity: "medium" };

const sub = (studentId, createdAt, findings, diff) => ({
  studentId, createdAt, findings,
  diff: diff ?? { fixed: [], stillPresent: [], new: findings },
});

const ITEMS = [
  // alice: first attempt has SQL + XSS, then fixes SQL
  sub("alice", "2026-11-16T10:00:00Z", [SQL, XSS]),
  sub("alice", "2026-11-17T09:00:00Z", [XSS], { fixed: [SQL], stillPresent: [XSS], new: [] }),
  // bob: one attempt, SQL only
  sub("bob", "2026-11-17T11:00:00Z", [SQL]),
  // cara: clean after fixing everything
  sub("cara", "2026-11-16T12:00:00Z", [CRYPTO]),
  sub("cara", "2026-11-17T08:00:00Z", [], { fixed: [CRYPTO], stillPresent: [], new: [] }),
];

test("counts submissions and students", () => {
  const s = computeStats("a1", ITEMS);
  assert.strictEqual(s.assignmentId, "a1");
  assert.strictEqual(s.totalSubmissions, 5);
  assert.strictEqual(s.students, 3);
});

test("most common vulnerabilities come from each student's latest attempt", () => {
  const s = computeStats("a1", ITEMS);
  // latest: alice [XSS], bob [SQL], cara []
  assert.deepStrictEqual(
    s.commonVulnerabilities.map((v) => [v.type, v.students]),
    [["sql-injection", 1], ["xss", 1]]
  );
  assert.strictEqual(s.issuesOpen, 2);
});

test("fix rate is grouped by day, in date order", () => {
  const s = computeStats("a1", ITEMS);
  assert.deepStrictEqual(s.fixRateByDay.map((d) => d.date), ["2026-11-16", "2026-11-17"]);
  const nov17 = s.fixRateByDay[1];
  assert.strictEqual(nov17.submissions, 3);
  assert.strictEqual(nov17.fixed, 2);
  assert.strictEqual(s.issuesFixed, 2);
});

test("students who may need help still have high-severity issues open", () => {
  const s = computeStats("a1", ITEMS);
  assert.deepStrictEqual(s.needHelp.map((n) => n.studentId), ["alice", "bob"]);
  assert.strictEqual(s.needHelp[0].attempts, 2);
  assert.strictEqual(s.needHelp.some((n) => n.studentId === "cara"), false);
});

test("attempts are ordered by time even if the database returns them mixed up", () => {
  const shuffled = [ITEMS[1], ITEMS[0]]; // alice, newest first
  const s = computeStats("a1", shuffled);
  assert.strictEqual(s.issuesOpen, 1); // latest attempt has only XSS
});

test("no submissions gives empty, not broken, stats", () => {
  const s = computeStats("a1", []);
  assert.strictEqual(s.totalSubmissions, 0);
  assert.deepStrictEqual(s.commonVulnerabilities, []);
  assert.deepStrictEqual(s.needHelp, []);
});

const call = (role, id = "a1", listAssignment = async () => ITEMS) =>
  createHandler({ listAssignment })({
    requestContext: { authorizer: { lambda: role ? { username: "u", role } : {} } },
    pathParameters: { id },
  });

test("an instructor gets stats", async () => {
  const res = await call("instructor");
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(JSON.parse(res.body).students, 3);
});

test("a student is refused with 403", async () => {
  assert.strictEqual((await call("student")).statusCode, 403);
});

test("no user from the authorizer returns 401", async () => {
  assert.strictEqual((await call(null)).statusCode, 401);
});

test("bad assignment id returns 400", async () => {
  assert.strictEqual((await call("instructor", "../x")).statusCode, 400);
});

test("a database failure returns 500 without leaking details", async () => {
  const res = await call("instructor", "a1", async () => { throw new Error("secret details"); });
  assert.strictEqual(res.statusCode, 500);
  assert.deepStrictEqual(JSON.parse(res.body), { error: "Internal error" });
});