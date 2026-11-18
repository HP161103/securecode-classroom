#!/bin/bash
# Connects Terraform to the state bucket of whichever account you're logged into.
# Run once per account (and again if you switch accounts).
set -e
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
cd "$(dirname "$0")/main"
terraform init -reconfigure -backend-config="bucket=securecode-tfstate-$ACCOUNT"
echo "Terraform connected to securecode-tfstate-$ACCOUNT"