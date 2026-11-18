import crypto from "node:crypto";
import { SecretsManagerClient, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";

const sm = new SecretsManagerClient({});
let secret; // cached between requests

const sign = (data, key) =>
  crypto.createHmac("sha256", key).update(data).digest("base64url");

export const handler = async (event) => {
  try {
    secret ??= (await sm.send(
      new GetSecretValueCommand({ SecretId: process.env.JWT_SECRET_ARN })
    )).SecretString;

    const token = (event.headers?.authorization || "").replace(/^Bearer\s+/i, "");
    const [header, payload, signature] = token.split(".");
    if (!header || !payload || !signature) return { isAuthorized: false };

    // Only accept HS256 tokens
    if (JSON.parse(Buffer.from(header, "base64url").toString()).alg !== "HS256") {
      return { isAuthorized: false };
    }

    // Check the signature (constant-time comparison)
    const expected = sign(`${header}.${payload}`, secret);
    const a = Buffer.from(signature), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { isAuthorized: false };
    }

    // Check expiry
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!claims.exp || claims.exp < Date.now() / 1000) return { isAuthorized: false };

    // These values reach every Lambda as event.requestContext.authorizer.lambda
    return { isAuthorized: true, context: { username: claims.sub, role: claims.role } };
  } catch {
    return { isAuthorized: false };
  }
};