// Makes the two pre-signed links a lab needs and writes them to overrides.json
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { writeFileSync } from 'node:fs';

const [bucket, codeKey] = process.argv.slice(2);
const s3 = new S3Client({ region: 'us-east-1' });

const reportKey = `lab-reports/test-${Date.now()}.json`;
const reportUrl = await getSignedUrl(
  s3,
  new PutObjectCommand({ Bucket: bucket, Key: reportKey, ContentType: 'application/json' }),
  { expiresIn: 900 }
);

const targetEnv = [];
if (codeKey) {
  const codeUrl = await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: codeKey }), { expiresIn: 900 });
  targetEnv.push({ name: 'CODE_URL', value: codeUrl });
}

const overrides = {
  containerOverrides: [
    { name: 'target', environment: targetEnv },
    { name: 'pentester', environment: [{ name: 'REPORT_URL', value: reportUrl }] }
  ]
};
writeFileSync('overrides.json', JSON.stringify(overrides));
console.log(reportKey);