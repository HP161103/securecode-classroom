// securecode-stats
//   GET /assignments/{id}/stats  -> class-wide numbers for one assignment (instructor only)

import { computeStats } from "./stats.mjs";

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// Dependencies are passed in so the handler can be tested without AWS.
export function createHandler({ listAssignment }) {
  return async (event) => {
    // The authorizer has already verified the token and passes the user on.
    const auth = event.requestContext?.authorizer?.lambda ?? {};
    if (!auth.username) return json(401, { error: "Unauthorized" });
    if (auth.role !== "instructor") return json(403, { error: "Instructors only" });

    const id = event.pathParameters?.id;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,50}$/.test(id)) {
      return json(400, { error: "Invalid assignment id" });
    }

    try {
      const items = await listAssignment(id);
      return json(200, computeStats(id, items));
    } catch (err) {
      console.error("stats failed", err);
      return json(500, { error: "Internal error" });
    }
  };
}

// Real AWS wiring, built on first use (the SDK is included in the Node 22 Lambda runtime).
let built;
async function build() {
  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient, QueryCommand } = await import("@aws-sdk/lib-dynamodb");
  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

  return createHandler({
    // Every submission for the assignment, following DynamoDB's pages of results.
    listAssignment: async (assignmentId) => {
      const items = [];
      let ExclusiveStartKey;
      do {
        const r = await ddb.send(
          new QueryCommand({
            TableName: process.env.SUBMISSIONS_TABLE,
            IndexName: "byAssignment",
            KeyConditionExpression: "assignmentId = :a",
            ExpressionAttributeValues: { ":a": assignmentId },
            ExclusiveStartKey,
          })
        );
        items.push(...(r.Items ?? []));
        ExclusiveStartKey = r.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return items;
    },
  });
}

export const handler = async (event) => {
  built ??= build();
  return (await built)(event);
};