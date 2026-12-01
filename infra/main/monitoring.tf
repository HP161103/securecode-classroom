# Monitoring: email alerts, alarms and a dashboard (owner: Heet)

# Email for alerts. Set in terraform.tfvars (not committed to Git).
# If left empty, no email subscription is created (handy for teammates' accounts).
variable "alert_email" {
  description = "Email address that receives alarm notifications"
  type        = string
  default     = ""
}

# ---------- Where alerts go ----------
resource "aws_sns_topic" "alerts" {
  name = "securecode-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.alert_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# ---------- Which Lambda functions to watch ----------
# Add a line here whenever a teammate's Lambda is connected.
locals {
  monitored_functions = {
    health     = aws_lambda_function.health.function_name
    authorizer = aws_lambda_function.authorizer.function_name
    login      = aws_lambda_function.login.function_name
  }
}

# Alarm if a function throws an error (any error in a 5-minute window)
resource "aws_cloudwatch_metric_alarm" "lambda_errors" {
  for_each            = local.monitored_functions
  alarm_name          = "securecode-${each.key}-errors"
  alarm_description   = "Lambda ${each.value} threw an error"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = each.value }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching" # no traffic is not a problem
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn] # also email when it recovers
}

# Alarm if requests get throttled (the Learner Lab allows only 10 Lambdas at once)
resource "aws_cloudwatch_metric_alarm" "lambda_throttles" {
  for_each            = local.monitored_functions
  alarm_name          = "securecode-${each.key}-throttles"
  alarm_description   = "Lambda ${each.value} is being throttled"
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  dimensions          = { FunctionName = each.value }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

# Alarm if the API returns server errors (5xx)
resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name          = "securecode-api-5xx"
  alarm_description   = "The API returned server errors"
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  dimensions          = { ApiId = aws_apigatewayv2_api.http.id, Stage = "$default" }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

# ---------- Dashboard: one page with the key charts ----------
resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = "securecode"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "metric", x = 0, y = 0, width = 12, height = 6
        properties = {
          title  = "API requests and errors"
          region = "us-east-1", stat = "Sum", period = 300
          metrics = [
            ["AWS/ApiGateway", "Count", "ApiId", aws_apigatewayv2_api.http.id, "Stage", "$default"],
            ["AWS/ApiGateway", "4xx", "ApiId", aws_apigatewayv2_api.http.id, "Stage", "$default"],
            ["AWS/ApiGateway", "5xx", "ApiId", aws_apigatewayv2_api.http.id, "Stage", "$default"]
          ]
        }
      },
      {
        type = "metric", x = 12, y = 0, width = 12, height = 6
        properties = {
          title  = "API response time (ms)"
          region = "us-east-1", stat = "Average", period = 300
          metrics = [
            ["AWS/ApiGateway", "Latency", "ApiId", aws_apigatewayv2_api.http.id, "Stage", "$default"]
          ]
        }
      },
      {
        type = "metric", x = 0, y = 6, width = 12, height = 6
        properties = {
          title   = "Lambda invocations"
          region  = "us-east-1", stat = "Sum", period = 300
          metrics = [for fn in values(local.monitored_functions) : ["AWS/Lambda", "Invocations", "FunctionName", fn]]
        }
      },
      {
        type = "metric", x = 12, y = 6, width = 12, height = 6
        properties = {
          title   = "Lambda errors"
          region  = "us-east-1", stat = "Sum", period = 300
          metrics = [for fn in values(local.monitored_functions) : ["AWS/Lambda", "Errors", "FunctionName", fn]]
        }
      }
    ]
  })
}

output "dashboard_url" {
  value = join("", [
    "https://us-east-1.console.aws.amazon.com/cloudwatch/home",
    "?region=us-east-1#dashboards/dashboard/securecode",
  ])
}