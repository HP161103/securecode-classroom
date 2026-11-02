// Each rule checks one line of code and reports a finding if it matches.
const RULES = [
  {
    type: "sql-injection",
    severity: "high",
    test: (l) => /\b(query|execute)\s*\(.*(\+|\$\{)/i.test(l) && /\b(select|insert|update|delete)\b/i.test(l),
    fix: "Use parameterized queries: db.query('... WHERE name = ?', [name]).",
  },
  {
    type: "hardcoded-secret",
    severity: "high",
    test: (l) => /(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*['"][^'"]{4,}['"]/i.test(l),
    fix: "Move secrets to environment variables or a secrets manager.",
  },
  {
    type: "xss",
    severity: "medium",
    test: (l) => /\.innerHTML\s*=|document\.write\s*\(/.test(l),
    fix: "Use textContent, or sanitize input before inserting it into the page.",
  },
  {
    type: "command-injection",
    severity: "high",
    test: (l) => /\b(exec|execSync)\s*\(.*(\+|\$\{)/.test(l),
    fix: "Avoid building shell commands from input. Use execFile with an argument array.",
  },
  {
    type: "eval-usage",
    severity: "high",
    test: (l) => /\beval\s*\(|new Function\s*\(/.test(l),
    fix: "Do not execute strings as code. Parse data with JSON.parse instead.",
  },
  {
    type: "weak-hash",
    severity: "medium",
    test: (l) => /createHash\s*\(\s*['"](md5|sha1)['"]/i.test(l),
    fix: "Use a strong algorithm: bcrypt for passwords, SHA-256 or better for other hashing.",
  },
];

function scan(code) {
  const findings = [];
  code.split("\n").forEach((text, i) => {
    for (const rule of RULES) {
      if (rule.test(text)) {
        findings.push({
          type: rule.type,
          line: i + 1,
          snippet: text.trim(),
          severity: rule.severity,
          fix: rule.fix,
        });
      }
    }
  });
  return findings;
}

module.exports = { scan, RULES };