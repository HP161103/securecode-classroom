# ---------- Lambdas Heet owns ----------
data "archive_file" "health" {
  type        = "zip"
  source_dir  = "${path.module}/../../services/health"
  output_path = "${path.module}/build/health.zip"
}

resource "aws_lambda_function" "health" {
  function_name    = "securecode-health"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  filename         = data.archive_file.health.output_path
  source_code_hash = data.archive_file.health.output_base64sha256
}

data "archive_file" "authorizer" {
  type        = "zip"
  source_dir  = "${path.module}/../../services/authorizer"
  output_path = "${path.module}/build/authorizer.zip"
}

resource "aws_lambda_function" "authorizer" {
  function_name    = "securecode-authorizer"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  filename         = data.archive_file.authorizer.output_path
  source_code_hash = data.archive_file.authorizer.output_base64sha256
  environment {
    variables = { JWT_SECRET_ARN = aws_secretsmanager_secret.jwt.arn }
  }
}

# ---------- The API ----------
resource "aws_apigatewayv2_api" "http" {
  name          = "securecode-api"
  protocol_type = "HTTP"
  cors_configuration {
    allow_origins = [
      "http://${aws_s3_bucket_website_configuration.site.website_endpoint}", # our website
      "http://localhost:5500",                                               # local testing (VS Code Live Server)
      "http://127.0.0.1:5500",
    ]
    allow_methods = ["GET", "POST", "OPTIONS"]
    allow_headers = ["authorization", "content-type"]
  }
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = "$default"
  auto_deploy = true

  # Throttling for the whole API
  default_route_settings {
    throttling_rate_limit  = 20 # requests per second
    throttling_burst_limit = 50 # short spikes
  }

  # Lower limit for the stats route: uncomment when Sasha's stats route exists
  # route_settings {
  #   route_key              = "GET /assignments/{id}/stats"
  #   throttling_rate_limit  = 2
  #   throttling_burst_limit = 5
  # }
}

# ---------- Login check (authorizer) ----------
resource "aws_apigatewayv2_authorizer" "jwt" {
  api_id                            = aws_apigatewayv2_api.http.id
  name                              = "jwt"
  authorizer_type                   = "REQUEST"
  authorizer_uri                    = aws_lambda_function.authorizer.invoke_arn
  identity_sources                  = ["$request.header.Authorization"]
  authorizer_payload_format_version = "2.0"
  enable_simple_responses           = true
  authorizer_result_ttl_in_seconds  = 300 # cache results for 5 minutes
}

resource "aws_lambda_permission" "authorizer" {
  statement_id  = "AllowAPIGatewayAuthorizer"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.authorizer.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*"
}

# ---------- Routes ----------
# Teammates add their routes here in their PRs.
# fn = the Lambda resource, auth = whether a login token is required.
locals {
  routes = {
    "GET /health" = { fn = aws_lambda_function.health, auth = false }
    "GET /me"     = { fn = aws_lambda_function.health, auth = true } # test route for the authorizer

    # Sasha:
    "POST /auth/login"               = { fn = aws_lambda_function.login,     auth = false }
    "POST /submissions"              = { fn = aws_lambda_function.submit,    auth = true }
    "GET /submissions/{id}"          = { fn = aws_lambda_function.read,      auth = true }
    "GET /students/me/submissions"   = { fn = aws_lambda_function.read,      auth = true }
    "GET /assignments/{id}/stats"    = { fn = aws_lambda_function.stats,     auth = true }
    # Christina:
    "POST /submissions/{id}/exploit" = { fn = aws_lambda_function.lab_start, auth = true }
  }
}

resource "aws_apigatewayv2_integration" "route" {
  for_each               = local.routes
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = each.value.fn.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "route" {
  for_each           = local.routes
  api_id             = aws_apigatewayv2_api.http.id
  route_key          = each.key
  target             = "integrations/${aws_apigatewayv2_integration.route[each.key].id}"
  authorization_type = each.value.auth ? "CUSTOM" : "NONE"
  authorizer_id      = each.value.auth ? aws_apigatewayv2_authorizer.jwt.id : null
}

resource "aws_lambda_permission" "route" {
  for_each      = toset(distinct([for r in local.routes : r.fn.function_name]))
  statement_id  = "AllowAPIGateway"
  action        = "lambda:InvokeFunction"
  function_name = each.value
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*"
}

output "api_url" { value = aws_apigatewayv2_api.http.api_endpoint }