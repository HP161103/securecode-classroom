import { verifyPassword, signJwt } from "./auth.mjs";

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// Dependencies are passed in so the handler can be tested without AWS.
export function createHandler({ getUser, getSecret, now = () => Date.now() }) {
  return async (event) => {
    let body;
    try {
      const raw = event.isBase64Encoded
        ? Buffer.from(event.body || "", "base64").toString("utf8")
        : event.body || "{}";
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "Invalid JSON" });
    }

    const { username, password } = body;
    if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
      return json(400, { error: "username and password are required" });
    }
    if (username.length > 100 || password.length > 200) {
      return json(400, { error: "username or password too long" });
    }

    const user = await getUser(username);
    const ok = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!ok) return json(401, { error: "Invalid username or password" });

    const secret = await getSecret();
    const token = signJwt({ sub: user.username, role: user.role }, secret, 8 * 3600, now());
    return json(200, { token });
  };
}

// Real AWS wiring, built on first use (the SDK is included in the Node 22 Lambda runtime).
let built;
async function build() {
  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient, GetCommand } = await import("@aws-sdk/lib-dynamodb");
  const { SecretsManagerClient, GetSecretValueCommand } = await import("@aws-sdk/client-secrets-manager");

  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const secrets = new SecretsManagerClient({});
  let cachedSecret;

  return createHandler({
    getUser: async (username) =>
      (await ddb.send(new GetCommand({ TableName: process.env.USERS_TABLE, Key: { username } }))).Item,
    getSecret: async () => {
      if (!cachedSecret) {
        const r = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.JWT_SECRET_ARN }));
        cachedSecret = r.SecretString;
      }
      return cachedSecret;
    },
  });
}

export const handler = async (event) => {
  built ??= build();
  return (await built)(event);
};