# Sasha's Lambdas (connected by Heet)

# ---------- securecode-login ----------
data "archive_file" "login" {
  type        = "zip"
  source_dir  = "${path.module}/../../services/login"
  output_path = "${path.module}/build/login.zip"
  excludes    = ["test"]   # tests aren't needed in the deployed function
}

resource "aws_lambda_function" "login" {
  function_name    = "securecode-login"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  timeout          = 10    # password hashing plus database lookup
  memory_size      = 256   # scrypt is CPU-heavy; more memory = faster CPU on Lambda
  filename         = data.archive_file.login.output_path
  source_code_hash = data.archive_file.login.output_base64sha256
  environment {
    variables = {
      USERS_TABLE    = aws_dynamodb_table.users.name
      JWT_SECRET_ARN = aws_secretsmanager_secret.jwt.arn
    }
  }
}