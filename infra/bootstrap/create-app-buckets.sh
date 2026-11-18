#!/bin/bash
# Creates the app's S3 buckets with the AWS CLI (Terraform can't create
# buckets in the Learner Lab). Terraform manages their settings afterwards.
set -e
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)

for B in securecode-data-$ACCOUNT securecode-site-$ACCOUNT; do
  aws s3api head-bucket --bucket $B 2>/dev/null \
    || aws s3api create-bucket --bucket $B --region us-east-1
  echo "Bucket ready: $B"
done

# The data bucket holds student code and reports: private and encrypted
aws s3api put-bucket-encryption --bucket securecode-data-$ACCOUNT \
  --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
aws s3api put-public-access-block --bucket securecode-data-$ACCOUNT \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true