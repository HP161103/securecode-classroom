// securecode-lab-result: triggered by EventBridge when a lab task stops.
// Marks the submission DONE (with a summary) or FAILED (with a reason).
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';

const { SUBMISSIONS_TABLE, DATA_BUCKET } = process.env;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});

export const handler = async (event) => {
  const task = event.detail || {};
  const id = task.startedBy; // lab-start tags each task with its submissionId
  if (!id || task.lastStatus !== 'STOPPED') return;

  const { Item: sub } = await db.send(new GetCommand({
    TableName: SUBMISSIONS_TABLE, Key: { submissionId: id }
  }));
  if (!sub || sub.labStatus !== 'RUNNING') return; // unknown, or already handled

  const pentester = (task.containers || []).find((c) => c.name === 'pentester');
  let status = 'FAILED';
  let summary = null;
  let error = null;

  if (pentester?.exitCode === 0) {
    try {
      const obj = await s3.send(new GetObjectCommand({ Bucket: DATA_BUCKET, Key: sub.labReportKey }));
      summary = JSON.parse(await obj.Body.transformToString()).summary;
      status = 'DONE';
    } catch {
      error = 'Lab finished but the report is missing';
    }
  } else if (pentester?.exitCode === 2) {
    error = 'Lab timed out';
  } else {
    error = task.stoppedReason || 'Lab did not finish';
  }

  try {
    await db.send(new UpdateCommand({
      TableName: SUBMISSIONS_TABLE,
      Key: { submissionId: id },
      UpdateExpression: 'SET labStatus = :s, labSummary = :sum, labError = :e, labFinishedAt = :t',
      ConditionExpression: 'labStatus = :running', // only update a lab that's still running
      ExpressionAttributeValues: {
        ':s': status, ':sum': summary, ':e': error,
        ':t': new Date().toISOString(), ':running': 'RUNNING'
      }
    }));
  } catch (err) {
    if (err.name !== 'ConditionalCheckFailedException') throw err;
  }

  console.log(JSON.stringify({ submissionId: id, status, summary, error }));
};