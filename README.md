\# SecureCode Classroom



A cloud platform (AWS) where students submit JavaScript code and get instant security feedback from a SAST scanner. In the \*\*Exploit Lab\*\*, their app runs in an isolated sandbox and gets attacked by a pentester, so they can see their vulnerability being exploited and then confirm the fix.



CS6620 Cloud Computing · Team 14: Sasha Kakkassery, Heet Pravinchandra Patel, Christina Kang



\## Architecture



\- \*\*Website:\*\* static site on S3

\- \*\*API:\*\* API Gateway (HTTP API) with throttling and a JWT login check (Lambda authorizer); signing secret in Secrets Manager

\- \*\*Backend:\*\* Lambda functions (login, submit, read, stats, lab-start, lab-result); data in DynamoDB and S3

\- \*\*Exploit Lab:\*\* Fargate task (student app + pentester) in a private subnet with no internet route, reaching only S3, ECR and CloudWatch Logs through VPC endpoints; no task role, reports uploaded with a pre-signed URL

\- \*\*Monitoring:\*\* CloudWatch alarms (Lambda errors/throttles, API 5xx) with SNS email alerts, and a CloudWatch dashboard

\- \*\*Infrastructure as code:\*\* Terraform, with remote state in an encrypted, versioned S3 bucket using S3 lock files

\- \*\*CI:\*\* GitHub Actions runs `terraform fmt`, `terraform validate` and unit tests on every pull request



\## Repository layout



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



\## Deploying to your own AWS Academy Learner Lab account



\*\*Prerequisites:\*\* Terraform 1.11+, AWS CLI v2, Node.js 22+, Git, Docker (for the Exploit Lab images). Run commands in Git Bash.



1\. Start the lab and put the credentials from \*\*AWS Details\*\* into `\~/.aws/credentials` (they change every session).

2\. Create the buckets (Terraform can't create S3 buckets in the Learner Lab):

&#x20;  ```bash

&#x20;  bash infra/bootstrap/create-state-bucket.sh

&#x20;  bash infra/bootstrap/create-app-buckets.sh

&#x20;  ```

3\. Connect Terraform to your account's state bucket:

&#x20;  ```bash

&#x20;  bash infra/init.sh

&#x20;  ```

4\. Optional: create `infra/main/terraform.tfvars` with your email for alarm notifications (this file is not committed):

&#x20;  ```hcl

&#x20;  alert\_email = "you@example.com"

&#x20;  ```

5\. Deploy everything:

&#x20;  ```bash

&#x20;  bash scripts/deploy.sh

&#x20;  ```

&#x20;  Confirm the SNS subscription email if you set `alert\_email`.

6\. Push the Exploit Lab images to ECR (needed once, and after changing the containers):

&#x20;  ```bash

&#x20;  ACCOUNT=$(aws sts get-caller-identity --query Account --output text)

&#x20;  REG=$ACCOUNT.dkr.ecr.us-east-1.amazonaws.com

&#x20;  aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin $REG

&#x20;  docker build --platform linux/amd64 --provenance=false -t $REG/securecode-lab-target:latest sandbox/target

&#x20;  docker push $REG/securecode-lab-target:latest

&#x20;  docker build --platform linux/amd64 --provenance=false -f sandbox/pentester/Dockerfile \\

&#x20;    --build-context runner=sandbox/pentester -t $REG/securecode-lab-pentester:latest vendor/pentest/backend

&#x20;  docker push $REG/securecode-lab-pentester:latest

&#x20;  ```



\## Testing



```bash

cd infra/main

API=$(terraform output -raw api\_url)

curl $API/health                 # expect {"status":"ok",...}

curl -i $API/me                  # expect 401 without a token

```



Create a demo user and log in:



```bash

read -s -p "Demo password: " DEMO\_PASSWORD; echo; export DEMO\_PASSWORD

bash scripts/create-user.sh demostudent student

curl -s -X POST $API/auth/login -H "Content-Type: application/json" \\

&#x20; -d

