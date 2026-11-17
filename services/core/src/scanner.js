// Uses the provided SAST scanner (vendor/sast) and converts its results into
// our finding shape: { type, line, snippet, severity, fix }.
// Note: the provided scanner is an ES module; require() of it works on Node 22.12+.
const { scanCode } = require("../../../vendor/sast/backend/scanner.js");

// "SQL_INJECTION" -> "sql-injection"
const toType = (id) => String(id).toLowerCase().replace(/_/g, "-");

function toOurFinding(v) {
  return {
    type: toType(v.id),
    line: v.line,
    snippet: String(v.evidence || "").trim(),
    severity: String(v.severity || "medium").toLowerCase(),
    fix: v.message || v.description || "",
  };
}

// Extra rules for things the provided scanner does not cover.
const EXTRA_RULES = [];

function scan(code) {
  const findings = scanCode(code).map(toOurFinding);

  // Skip lines the provided scanner already flagged, so nothing is reported twice.
  const flaggedLines = new Set(findings.map((f) => f.line));

  code.split("\n").forEach((text, i) => {
    const line = i + 1;
    if (flaggedLines.has(line)) return;
    for (const rule of EXTRA_RULES) {
      if (rule.test(text)) {
        findings.push({
          type: rule.type,
          line,
          snippet: text.trim(),
          severity: rule.severity,
          fix: rule.fix,
        });
        flaggedLines.add(line);
      }
    }
  });

  return findings.sort((a, b) => a.line - b.line);
}

module.exports = { scan, EXTRA_RULES };