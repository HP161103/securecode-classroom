# Sasha's Lambdas: submit, read and stats.
# (securecode-login is in lambdas-core.tf, connected by Heet.)
# Same pattern as login: LabRole, nodejs22.x, handler index.handler.
#
# The routes are added in api.tf (see the route lines at the bottom of this file).

data "aws_caller_identity" "sasha" {}

locals {
  sasha_data_bucket = "securecode-data-${data.aws_caller_identity.sasha.account_id}"
}

# ---------- securecode-submit ----------
# submit imports the scanner from services/core and vendor/sast, which sit outside
# its own folder, so it is bundled into ONE file first:
#   (cd services/submit && npm install && npm run build)   -> services/submit/dist/index.mjs
# scripts/deploy.sh runs that before terraform apply.
data "archive_file" "submit" {
  type        = "zip"
  source_dir  = "${path.module}/../../services/submit/dist"
  output_path = "${path.module}/build/submit.zip"
}

resource "aws_lambda_function" "submit" {
  function_name    = "securecode-submit"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  timeout          = 15    # scan + S3 save + two DynamoDB calls
  memory_size      = 512   # the scanner's regex checks are CPU-bound
  filename         = data.archive_file.submit.output_path
  source_code_hash = data.archive_file.submit.output_base64sha256

  environment {
    variables = {
      SUBMISSIONS_TABLE = aws_dynamodb_table.submissions.name
      DATA_BUCKET       = local.sasha_data_bucket
    }
  }
}

# ---------- securecode-read ----------
data "archive_file" "read" {
  type        = "zip"
  source_dir  = "${path.module}/../../services/read"
  output_path = "${path.module}/build/read.zip"
  excludes    = ["test", "package.json"]
}

resource "aws_lambda_function" "read" {
  function_name    = "securecode-read"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  timeout          = 10
  memory_size      = 256
  filename         = data.archive_file.read.output_path
  source_code_hash = data.archive_file.read.output_base64sha256

  environment {
    variables = {
      SUBMISSIONS_TABLE = aws_dynamodb_table.submissions.name
    }
  }
}

# ---------- securecode-stats ----------
# Kept separate from submit so a slow dashboard query can't use up the Lambda
# capacity students need at a deadline.
data "archive_file" "stats" {
  type        = "zip"
  source_dir  = "${path.module}/../../services/stats"
  output_path = "${path.module}/build/stats.zip"
  excludes    = ["test", "package.json"]
}

resource "aws_lambda_function" "stats" {
  function_name    = "securecode-stats"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  timeout          = 15
  memory_size      = 256
  filename         = data.archive_file.stats.output_path
  source_code_hash = data.archive_file.stats.output_base64sha256

  environment {
    variables = {
      SUBMISSIONS_TABLE = aws_dynamodb_table.submissions.name
    }
  }
}

# ---------- routes (add these in api.tf, in the routes map) ----------
#   "POST /submissions"             = { fn = aws_lambda_function.submit, auth = true }
#   "GET /submissions/{id}"         = { fn = aws_lambda_function.read,   auth = true }
#   "GET /students/me/submissions"  = { fn = aws_lambda_function.read,   auth = true }
#   "GET /assignments/{id}/stats"   = { fn = aws_lambda_function.stats,  auth = true }