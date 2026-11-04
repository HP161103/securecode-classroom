const fs = require("fs");
const { scan } = require("./scanner");

const file = process.argv[2];
if (!file) {
  console.error("Usage: node src/cli.js <file>");
  process.exit(1);
}

const findings = scan(fs.readFileSync(file, "utf8"));
console.log(JSON.stringify(findings, null, 2));
console.log(`\n${findings.length} finding(s)`);