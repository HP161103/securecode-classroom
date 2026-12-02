# SecureCode Classroom

A cloud platform (AWS) where students submit JavaScript code and get instant security feedback from a SAST scanner. In the **Exploit Lab**, their app runs in an isolated sandbox and gets attacked by a pentester, so they can see their vulnerability being exploited and then confirm the fix.

CS6620 Cloud Computing · Team 14: Sasha Kakkassery, Heet Pravinchandra Patel, Christina Kang

## Architecture

- **Website:** static site on S3
- **API:** API Gateway (HTTP API) with throttling and a JWT login check (Lambda authorizer); signing secret in Secrets Manager
- **Backend:** Lambda functions (login, submit, read, stats, lab-start, lab-result); data in DynamoDB and S3
- **Exploit Lab:** Fargate task (student app + pentester) in a private subnet with no internet route, reaching only S3, ECR and CloudWatch Logs through VPC endpoints; no task role, reports uploaded with a pre-signed URL
- **Monitoring:** CloudWatch alarms (Lambda errors/throttles, API 5xx) with SNS email alerts, and a CloudWatch dashboard
- **Infrastructure as code:** Terraform, with remote state in an encrypted, versioned S3 bucket using S3 lock files
- **CI:** GitHub Actions runs `terraform fmt`, `terraform validate` and unit tests on every pull request

## Repository layout

| Folder | Contents |
|---|---|
| `infra/bootstrap/` | Scripts that create the S3 buckets (state, data, website) |
| `infra/main/` | All Terraform for the platform |
| `infra/init.sh` | Connects Terraform to your account's state bucket |
| `services/` | Lambda functions (one folder each) and the scanner wrapper (`core/`) |
| `sandbox/` | Exploit Lab containers (target + pentester) |
| `frontend/` | Website files |
| `vendor/` | Provided course code (SAST scanner, pentester), unchanged |
| `scripts/` | Deploy, test-token and demo-user scripts |

## Deploying to your own AWS Academy Learner Lab account

**Prerequisites:** Terraform 1.11+, AWS CLI v2, Node.js 22+, Git, Docker (for the Exploit Lab images). Run commands in Git Bash.

1. Start the lab and put the credentials from **AWS Details** into `~/.aws/credentials` (they change every session).
2. Create the buckets (Terraform can't create S3 buckets in the Learner Lab):
   ```bash
   bash infra/bootstrap/create-state-bucket.sh
   bash infra/bootstrap/create-app-buckets.sh
   ```
3. Connect Terraform to your account's state bucket:
   ```bash
   bash infra/init.sh
   ```
4. Optional: create `infra/main/terraform.tfvars` with your email for alarm notifications (this file is not committed):
   ```hcl
   alert_email = "you@example.com"
   ```
5. Deploy everything:
   ```bash
   bash scripts/deploy.sh
   ```
   Confirm the SNS subscription email if you set `alert_email`.
6. Push the Exploit Lab images to ECR (needed once, and after changing the containers):
   ```bash
   ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
   REG=$ACCOUNT.dkr.ecr.us-east-1.amazonaws.com
   aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin $REG
   docker build --platform linux/amd64 --provenance=false -t $REG/securecode-lab-target:latest sandbox/target
   docker push $REG/securecode-lab-target:latest
   docker build --platform linux/amd64 --provenance=false -f sandbox/pentester/Dockerfile \
     --build-context runner=sandbox/pentester -t $REG/securecode-lab-pentester:latest vendor/pentest/backend
   docker push $REG/securecode-lab-pentester:latest
   ```

## Testing

```bash
cd infra/main
API=$(terraform output -raw api_url)
curl $API/health                 # expect {"status":"ok",...}
curl -i $API/me                  # expect 401 without a token
```

Create a demo user and log in:

```bash
read -s -p "Demo password: " DEMO_PASSWORD; echo; export DEMO_PASSWORD
bash scripts/create-user.sh demostudent student
curl -s -X POST $API/auth/login -H "Content-Type: application/json" \
  -d "{\"username\":\"demostudent\",\"password\":\"$DEMO_PASSWORD\"}"
```

Unit tests: `cd services/core && npm test` and `cd services/login && npm test`.

## Learner Lab notes

- **No custom IAM roles:** everything uses the existing `LabRole`; the Exploit Lab task has no task role on purpose.
- **S3 buckets:** Terraform's bucket resource is blocked by an account policy, so buckets are created with the CLI scripts and Terraform manages their settings.
- **Cost:** the three VPC interface endpoints cost about $0.72/day while they exist. Delete the sandbox resources when not needed.
- **Credentials expire every session,** which is why CI checks code but doesn't deploy.
- **Windows `curl` errors** about revocation: run `echo "ssl-no-revoke" >> ~/.curlrc`.
