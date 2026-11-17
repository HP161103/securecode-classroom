# Pentester baselines

These files are the provided pentester's results against the vulnerable test-target.js, run locally. They're the "before" picture for the sample Exploit Lab assignment.

Each test was run against an endpoint where its bug shows up. Some bugs (SQL and NoSQL injection) exist on only one endpoint, so the test gives a false PASS if pointed anywhere else. 
Others (missing headers, rate limiting, auth) affect several endpoints, so any of them would work.

| File | Endpoint tested |
|---|---|
| baseline-AUTH_MISSING.json | /api/users |
| baseline-SQL_INJECTION.json | /api/user?id=1 |
| baseline-NOSQL_INJECTION.json | /api/login |
| baseline-SECURITY_HEADERS.json | /api/data |
| baseline-SENSITIVE_DATA_EXPOSURE.json | /api/data |
| baseline-RATE_LIMITING.json | /api/users |

The Exploit Lab runner works the same way. It scans each test against its own endpoint and merges the results into one report.

Results for the fixed target will be added here once it's done.
