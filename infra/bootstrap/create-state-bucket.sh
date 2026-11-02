#!/bin/bash
# Creates the Terraform state bucket with the AWS CLI.
# (Terraform's aws_s3_bucket resource fails in the Learner Lab because
#  reading the bucket's object lock setting is blocked.)
set -e
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
BUCKET=securecode-tfstate-$ACCOUNT

aws s3api head-bucket --bucket $BUCKET 2>/dev/null \
  || aws s3api create-bucket --bucket $BUCKET --region us-east-1
aws s3api put-bucket-versioning --bucket $BUCKET --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket $BUCKET \
  --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
aws s3api put-public-access-block --bucket $BUCKET \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
echo "State bucket ready: $BUCKET"
