#!/bin/bash
# Deploys everything: infrastructure first, then the website files,
# then sets log retention on all SecureCode Lambda logs.
set -e
cd "$(dirname "$0")/.."
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)

(cd services/submit && npm install && npm run build)

(cd infra/main && terraform apply -auto-approve)
aws s3 sync frontend s3://securecode-site-$ACCOUNT --delete --exclude ".gitkeep"

# Lambda creates its own log groups (so Terraform can't), and keeps logs forever by default.
# Keep them for 7 days instead.
for GROUP in $(aws logs describe-log-groups --log-group-name-prefix /aws/lambda/securecode- \
                 --query 'logGroups[].logGroupName' --output text); do
  aws logs put-retention-policy --log-group-name "$GROUP" --retention-in-days 7
  echo "Log retention set to 7 days: $GROUP"
done

echo "Website: $(cd infra/main && terraform output -raw website_url)"
echo "API:     $(cd infra/main && terraform output -raw api_url)"