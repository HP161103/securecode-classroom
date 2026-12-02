import { randomUUID } from "node:crypto";
import { compare } from "../core/src/compare.mjs";

const MAX_CODE_CHARS = 100_000;
const MAX_FINDINGS = 200; // keeps the DynamoDB item well under its 400 KB limit

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// Dependencies are passed in so the handler can be tested without AWS.
export function createHandler({
  scan,
  getPrevious,
  saveCode,
  saveSubmission,
  now = () => new Date(),
  newId = randomUUID,
}) {
  return async (event) => {
    // The authorizer has already verified the token and passes the user on.
    const studentId = event.requestContext?.authorizer?.lambda?.username;
    if (!studentId) return json(401, { error: "Unauthorized" });

    let body;
    try {
      const raw = event.isBase64Encoded
        ? Buffer.from(event.body || "", "base64").toString("utf8")
        : event.body || "{}";
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "Invalid JSON" });
    }

    const { assignmentId, code } = body;
    if (typeof assignmentId !== "string" || !/^[A-Za-z0-9_-]{1,50}$/.test(assignmentId)) {
      return json(400, { error: "assignmentId is required (letters, numbers, - and _ only)" });
    }
    if (typeof code !== "string" || code.trim() === "") {
      return json(400, { error: "code is required" });
    }
    if (code.length > MAX_CODE_CHARS) {
      return json(400, { error: `Code too large (max ${MAX_CODE_CHARS} characters)` });
    }

    try {
      let findings = await scan(code);
      const truncated = findings.length > MAX_FINDINGS;
      if (truncated) findings = findings.slice(0, MAX_FINDINGS);

      // This student's most recent attempt at this assignment (if any)
      const previous = await getPrevious(studentId, assignmentId);
      const diff = compare(previous?.findings ?? [], findings);

      const submissionId = newId();
      const createdAt = now().toISOString();
      // The exploit lab (lab-start) reads this path from the item.
      const codeKey = `code/${submissionId}.js`;

      await saveCode(codeKey, code);
      await saveSubmission({
        submissionId,
        studentId,
        assignmentId,
        createdAt,
        codeKey,
        findings,
        diff,
        labStatus: "NONE",
      });

      return json(200, { submissionId, findings, diff, ...(truncated && { truncated: true }) });
    } catch (err) {
      console.error("submit failed", err);
      return json(500, { error: "Internal error" });
    }
  };
}

// Real AWS wiring, built on first use (the SDK is included in the Node 22 Lambda runtime).
let built;
async function build() {
  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient, QueryCommand, PutCommand } = await import("@aws-sdk/lib-dynamodb");
  const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
  const { scan } = (await import("../core/src/scanner.js")).default;

  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const s3 = new S3Client({});

  return createHandler({
    scan,
    getPrevious: async (studentId, assignmentId) => {
      const r = await ddb.send(
        new QueryCommand({
          TableName: process.env.SUBMISSIONS_TABLE,
          IndexName: "byStudent",
          KeyConditionExpression: "studentId = :s",
          FilterExpression: "assignmentId = :a",
          ExpressionAttributeValues: { ":s": studentId, ":a": assignmentId },
          ScanIndexForward: false, // newest first
        })
      );
      return r.Items?.[0];
    },
    saveCode: (key, code) =>
      s3.send(
        new PutObjectCommand({
          Bucket: process.env.DATA_BUCKET,
          Key: key,
          Body: code,
          ContentType: "text/plain",
        })
      ),
    saveSubmission: (item) =>
      ddb.send(new PutCommand({ TableName: process.env.SUBMISSIONS_TABLE, Item: item })),
  });
}

export const handler = async (event) => {
  built ??= build();
  return (await built)(event);
};