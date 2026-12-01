#!/bin/bash
# Deploys everything: infrastructure first, then the website files.
set -e
cd "$(dirname "$0")/.."
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)

(cd services/submit && npm install && npm run build)

(cd infra/main && terraform apply -auto-approve)
aws s3 sync frontend s3://securecode-site-$ACCOUNT --delete --exclude ".gitkeep"
echo "Website: $(cd infra/main && terraform output -raw website_url)"
echo "API:     $(cd infra/main && terraform output -raw api_url)"