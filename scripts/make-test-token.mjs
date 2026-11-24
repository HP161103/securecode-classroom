// Makes a test login token signed with our secret (for testing only)
import crypto from "node:crypto";
const [secret, user = "testuser", role = "student"] = process.argv.slice(2);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const header = b64({ alg: "HS256", typ: "JWT" });
const payload = b64({ sub: user, role, exp: Math.floor(Date.now() / 1000) + 8 * 3600 });
const sig = crypto.createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
console.log(`${header}.${payload}.${sig}`);