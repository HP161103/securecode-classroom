#!/bin/bash
# Usage (from repo root): bash scripts/create-user.sh <username> <student|instructor>
# The password is read from the DEMO_PASSWORD environment variable, never from the repo.
set -e
USERNAME=$1
ROLE=$2
if [ -z "$USERNAME" ] || [ -z "$DEMO_PASSWORD" ] || { [ "$ROLE" != "student" ] && [ "$ROLE" != "instructor" ]; }; then
  echo "Usage: DEMO_PASSWORD=... bash scripts/create-user.sh <username> <student|instructor>"
  exit 1
fi
HASH=$(node --input-type=module -e "import { hashPassword } from './services/securecode-login/auth.mjs'; console.log(await hashPassword(process.env.DEMO_PASSWORD))")
aws dynamodb put-item --table-name securecode-users \
  --item "{\"username\":{\"S\":\"$USERNAME\"},\"role\":{\"S\":\"$ROLE\"},\"passwordHash\":{\"S\":\"$HASH\"}}"
echo "Created $ROLE: $USERNAME"