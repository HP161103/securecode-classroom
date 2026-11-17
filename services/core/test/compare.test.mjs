import test from "node:test";
import assert from "node:assert";
import { compare } from "../src/compare.mjs";

test("labels findings as fixed, still present, or new", () => {
  const previous = [
    { type: "sql-injection", line: 10, snippet: "db.query('SELECT * FROM users WHERE name = ' + name)" },
    { type: "hardcoded-secret", line: 3, snippet: "const password = 'hunter2'" },
  ];
  const current = [
    { type: "hardcoded-secret", line: 5, snippet: "const  password = 'hunter2'" }, // moved, extra space
    { type: "xss", line: 20, snippet: "el.innerHTML = userInput" },
  ];

  const result = compare(previous, current);

  assert.deepStrictEqual(result.fixed.map((f) => f.type), ["sql-injection"]);
  assert.deepStrictEqual(result.stillPresent.map((f) => f.type), ["hardcoded-secret"]);
  assert.deepStrictEqual(result.new.map((f) => f.type), ["xss"]);
});

test("first submission: everything is new", () => {
  const current = [{ type: "xss", line: 1, snippet: "el.innerHTML = x" }];
  const result = compare([], current);
  assert.strictEqual(result.new.length, 1);
  assert.strictEqual(result.fixed.length, 0);
  assert.strictEqual(result.stillPresent.length, 0);
});

test("resubmitting identical code: nothing fixed, nothing new", () => {
  const code = [{ type: "weak-crypto", line: 4, snippet: "crypto.createHash('md5')" }];
  const result = compare(code, code);
  assert.strictEqual(result.stillPresent.length, 1);
  assert.strictEqual(result.fixed.length, 0);
  assert.strictEqual(result.new.length, 0);
});