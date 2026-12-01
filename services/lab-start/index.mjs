// securecode-lab-start: POST /submissions/{id}/exploit
// Checks the submission, makes pre-signed links, and starts the lab on Fargate.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ECSClient, ListTasksCommand, RunTaskCommand } from '@aws-sdk/client-ecs';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const {
  SUBMISSIONS_TABLE, DATA_BUCKET, CLUSTER_NAME,
  TASK_DEFINITION, SUBNET_ID, SECURITY_GROUP_ID
} = process.env;
const MAX_LABS = 3;
const LINK_SECONDS = 900; // pre-signed links last 15 minutes

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const ecs = new ECSClient({});
const s3 = new S3Client({});

const reply = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

const setStatus = (id, status) =>
  db.send(new UpdateCommand({
    TableName: SUBMISSIONS_TABLE,
    Key: { submissionId: id },
    UpdateExpression: 'SET labStatus = :s',
    ExpressionAttributeValues: { ':s': status }
  }));

export const handler = async (event) => {
  try {
    const user = event.requestContext?.authorizer?.lambda || {};
    const id = event.pathParameters?.id;
    if (!user.username) return reply(401, { error: 'Unauthorized' });
    if (!id) return reply(400, { error: 'Missing submission id' });
    if (process.env.LAB_ENABLED !== 'true') {
      return reply(503, { error: 'Exploit Lab is turned off right now' });
    }

    // 1. The submission must exist and belong to this student
    const { Item: sub } = await db.send(new GetCommand({
      TableName: SUBMISSIONS_TABLE, Key: { submissionId: id }
    }));
    if (!sub) return reply(404, { error: 'Submission not found' });
    if (sub.studentId !== user.username) return reply(403, { error: 'Not your submission' });
    if (!sub.codeKey) return reply(400, { error: 'Submission has no code' });
    if (sub.labStatus === 'RUNNING') return reply(200, { labStatus: 'RUNNING' });

    // 2. At most 3 labs at once
    const running = await ecs.send(new ListTasksCommand({
      cluster: CLUSTER_NAME, family: TASK_DEFINITION, desiredStatus: 'RUNNING'
    }));
    if (running.taskArns.length >= MAX_LABS) {
      return reply(429, { error: 'Lab is busy, try again in a minute' });
    }

    // 3. Pre-signed links: download the student's code, upload the report
    const reportKey = `lab-reports/${id}.json`;
    const codeUrl = await getSignedUrl(s3,
      new GetObjectCommand({ Bucket: DATA_BUCKET, Key: sub.codeKey }),
      { expiresIn: LINK_SECONDS });
    const reportUrl = await getSignedUrl(s3,
      new PutObjectCommand({ Bucket: DATA_BUCKET, Key: reportKey, ContentType: 'application/json' }),
      { expiresIn: LINK_SECONDS });

    // 4. Mark it RUNNING (the condition stops two labs starting for one submission)
    try {
      await db.send(new UpdateCommand({
        TableName: SUBMISSIONS_TABLE,
        Key: { submissionId: id },
        UpdateExpression: 'SET labStatus = :r, labReportKey = :k, labStartedAt = :t',
        ConditionExpression: 'attribute_not_exists(labStatus) OR labStatus <> :r',
        ExpressionAttributeValues: { ':r': 'RUNNING', ':k': reportKey, ':t': new Date().toISOString() }
      }));
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') return reply(200, { labStatus: 'RUNNING' });
      throw err;
    }

    // 5. Start the lab, tagged with the submission id for lab-result
    try {
      const run = await ecs.send(new RunTaskCommand({
        cluster: CLUSTER_NAME,
        taskDefinition: TASK_DEFINITION,
        launchType: 'FARGATE',
        startedBy: id,
        networkConfiguration: {
          awsvpcConfiguration: {
            subnets: [SUBNET_ID],
            securityGroups: [SECURITY_GROUP_ID],
            assignPublicIp: 'DISABLED'
          }
        },
        overrides: {
          containerOverrides: [
            { name: 'target', environment: [{ name: 'CODE_URL', value: codeUrl }] },
            { name: 'pentester', environment: [{ name: 'REPORT_URL', value: reportUrl }] }
          ]
        }
      }));
      if (!run.tasks?.length) throw new Error(run.failures?.[0]?.reason || 'RunTask failed');
    } catch (err) {
      await setStatus(id, 'FAILED');
      throw err;
    }

    return reply(200, { labStatus: 'RUNNING' });
  } catch (err) {
    console.error(err);
    return reply(500, { error: 'Could not start lab' });
  }
};