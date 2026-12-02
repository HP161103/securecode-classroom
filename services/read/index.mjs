// securecode-read
//   GET /submissions/{id}          -> one submission (the owner, or an instructor)
//   GET /students/me/submissions   -> the caller's own history, newest first

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const HISTORY_LIMIT = 50;

// What the results page needs. codeKey and labReportKey stay private.
export const toSubmission = (item) => ({
  submissionId: item.submissionId,
  studentId: item.studentId,
  assignmentId: item.assignmentId,
  createdAt: item.createdAt,
  findings: item.findings ?? [],
  diff: item.diff ?? { fixed: [], stillPresent: [], new: [] },
  labStatus: item.labStatus ?? "NONE",
  labSummary: item.labSummary ?? null, // e.g. { FAIL: 4, PASS: 1, WARNING: 1 }
  labError: item.labError ?? null,
});

// A short row for the history page.
export const toHistoryEntry = (item) => ({
  submissionId: item.submissionId,
  assignmentId: item.assignmentId,
  createdAt: item.createdAt,
  findingCount: item.findings?.length ?? 0,
  fixed: item.diff?.fixed?.length ?? 0,
  stillPresent: item.diff?.stillPresent?.length ?? 0,
  new: item.diff?.new?.length ?? 0,
  labStatus: item.labStatus ?? "NONE",
});

// Dependencies are passed in so the handler can be tested without AWS.
export function createHandler({ getSubmission, listByStudent }) {
  return async (event) => {
    // The authorizer has already verified the token and passes the user on.
    const auth = event.requestContext?.authorizer?.lambda ?? {};
    const username = auth.username;
    const role = auth.role;
    if (!username) return json(401, { error: "Unauthorized" });

    const route = event.routeKey;

    try {
      if (route === "GET /students/me/submissions") {
        const assignmentId = event.queryStringParameters?.assignmentId;
        if (assignmentId !== undefined && !/^[A-Za-z0-9_-]{1,50}$/.test(assignmentId)) {
          return json(400, { error: "Invalid assignmentId" });
        }
        const items = await listByStudent(username, assignmentId);
        const submissions = items.slice(0, HISTORY_LIMIT).map(toHistoryEntry);
        return json(200, { submissions });
      }

      if (route === "GET /submissions/{id}") {
        const id = event.pathParameters?.id;
        if (typeof id !== "string" || !/^[A-Za-z0-9-]{1,100}$/.test(id)) {
          return json(400, { error: "Invalid submission id" });
        }
        const item = await getSubmission(id);
        // 404 (not 403) for someone else's submission, so ids can't be probed.
        if (!item || (role !== "instructor" && item.studentId !== username)) {
          return json(404, { error: "Submission not found" });
        }
        return json(200, toSubmission(item));
      }

      return json(404, { error: "Not found" });
    } catch (err) {
      console.error("read failed", err);
      return json(500, { error: "Internal error" });
    }
  };
}

// Real AWS wiring, built on first use (the SDK is included in the Node 22 Lambda runtime).
let built;
async function build() {
  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient, GetCommand, QueryCommand } = await import("@aws-sdk/lib-dynamodb");
  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const TableName = process.env.SUBMISSIONS_TABLE;

  return createHandler({
    getSubmission: async (submissionId) =>
      (await ddb.send(new GetCommand({ TableName, Key: { submissionId } }))).Item,

    listByStudent: async (studentId, assignmentId) => {
      const params = {
        TableName,
        IndexName: "byStudent",
        KeyConditionExpression: "studentId = :s",
        ExpressionAttributeValues: { ":s": studentId },
        ScanIndexForward: false, // newest first
      };
      if (assignmentId) {
        params.FilterExpression = "assignmentId = :a";
        params.ExpressionAttributeValues[":a"] = assignmentId;
      }
      return (await ddb.send(new QueryCommand(params))).Items ?? [];
    },
  });
}

export const handler = async (event) => {
  built ??= build();
  return (await built)(event);
};