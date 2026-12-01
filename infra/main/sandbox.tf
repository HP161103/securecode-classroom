# Exploit Lab sandbox: private network, endpoints, image repos, cluster, task

variable "exploit_lab_enabled" {
  description = "Turns on the paid VPC endpoints the Exploit Lab needs"
  type        = bool
  default     = false
}

# --- Network: VPC with one private subnet and no internet route ---
resource "aws_vpc" "sandbox" {
  cidr_block           = "10.20.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true # needed for the interface endpoints
  tags                 = { Name = "securecode-sandbox" }
}

resource "aws_subnet" "sandbox_private" {
  vpc_id                  = aws_vpc.sandbox.id
  cidr_block              = "10.20.1.0/24"
  availability_zone       = "us-east-1a"
  map_public_ip_on_launch = false
  tags                    = { Name = "securecode-sandbox-private" }
}

# Route table with no internet gateway or NAT: only local traffic and S3
resource "aws_route_table" "sandbox_private" {
  vpc_id = aws_vpc.sandbox.id
  tags   = { Name = "securecode-sandbox-private" }
}

resource "aws_route_table_association" "sandbox_private" {
  subnet_id      = aws_subnet.sandbox_private.id
  route_table_id = aws_route_table.sandbox_private.id
}

# --- Security groups ---
# Lab task: nothing can connect in, and it can only reach the endpoints
resource "aws_security_group" "lab_task" {
  name        = "securecode-lab-task"
  description = "Exploit Lab task: no inbound, HTTPS to endpoints only"
  vpc_id      = aws_vpc.sandbox.id
}

resource "aws_security_group" "endpoints" {
  name        = "securecode-sandbox-endpoints"
  description = "VPC endpoints: HTTPS from the lab task only"
  vpc_id      = aws_vpc.sandbox.id
}

resource "aws_vpc_security_group_egress_rule" "lab_to_endpoints" {
  security_group_id            = aws_security_group.lab_task.id
  referenced_security_group_id = aws_security_group.endpoints.id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

resource "aws_vpc_security_group_egress_rule" "lab_to_s3" {
  security_group_id = aws_security_group.lab_task.id
  prefix_list_id    = aws_vpc_endpoint.s3.prefix_list_id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_ingress_rule" "endpoints_from_lab" {
  security_group_id            = aws_security_group.endpoints.id
  referenced_security_group_id = aws_security_group.lab_task.id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

# --- VPC endpoints: the lab's only ways out ---
# S3 (gateway, free): image layers, student code download, report upload
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.sandbox.id
  service_name      = "com.amazonaws.us-east-1.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.sandbox_private.id]
  tags              = { Name = "securecode-sandbox-s3" }
}

# ECR (pull the images) and CloudWatch Logs (write logs)
resource "aws_vpc_endpoint" "interface" {
  for_each            = var.exploit_lab_enabled ? toset(["ecr.api", "ecr.dkr", "logs"]) : toset([])
  vpc_id              = aws_vpc.sandbox.id
  service_name        = "com.amazonaws.us-east-1.${each.key}"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [aws_subnet.sandbox_private.id]
  security_group_ids  = [aws_security_group.endpoints.id]
  private_dns_enabled = true
  tags                = { Name = "securecode-sandbox-${each.key}" }
}

# --- Image repositories ---
resource "aws_ecr_repository" "lab" {
  for_each             = toset(["target", "pentester"])
  name                 = "securecode-lab-${each.key}"
  force_delete         = true # lets terraform destroy remove it with images inside
  image_scanning_configuration { scan_on_push = true }
}

# --- Cluster, logs, and the lab task ---
resource "aws_ecs_cluster" "lab" {
  name = "securecode-lab"
}

resource "aws_cloudwatch_log_group" "lab" {
  name              = "/ecs/securecode-lab"
  retention_in_days = 7
}

resource "aws_ecs_task_definition" "lab" {
  family                   = "securecode-lab"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "512"
  memory                   = "1024"
  execution_role_arn       = data.aws_iam_role.lab.arn
  # No task_role_arn on purpose: student code gets no AWS credentials

  container_definitions = jsonencode([
    {
      name        = "target"
      image       = "${aws_ecr_repository.lab["target"].repository_url}:latest"
      essential   = false # if student code crashes, the runner still writes a report
      environment = [{ name = "PORT", value = "4000" }]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.lab.name
          awslogs-region        = "us-east-1"
          awslogs-stream-prefix = "target"
        }
      }
    },
    {
      name        = "pentester"
      image       = "${aws_ecr_repository.lab["pentester"].repository_url}:latest"
      essential   = true # when the runner exits, the lab ends
      dependsOn   = [{ containerName = "target", condition = "START" }]
      environment = [{ name = "LAB_TIMEOUT_MS", value = "120000" }]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.lab.name
          awslogs-region        = "us-east-1"
          awslogs-stream-prefix = "pentester"
        }
      }
    }
  ])
}

# --- Values the lab-start Lambda will need ---
output "lab_cluster_name" { value = aws_ecs_cluster.lab.name }
output "lab_task_definition" { value = aws_ecs_task_definition.lab.family }
output "lab_subnet_id" { value = aws_subnet.sandbox_private.id }
output "lab_security_group_id" { value = aws_security_group.lab_task.id }
output "lab_ecr_urls" { value = { for k, r in aws_ecr_repository.lab : k => r.repository_url } }

# --- lab-start Lambda ---
data "archive_file" "lab_start" {
  type        = "zip"
  source_dir  = "${path.module}/../../services/lab-start"
  output_path = "${path.module}/build/lab-start.zip"
}

resource "aws_lambda_function" "lab_start" {
  function_name    = "securecode-lab-start"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  timeout          = 15
  filename         = data.archive_file.lab_start.output_path
  source_code_hash = data.archive_file.lab_start.output_base64sha256
  environment {
    variables = {
      LAB_ENABLED       = tostring(var.exploit_lab_enabled)
      SUBMISSIONS_TABLE = aws_dynamodb_table.submissions.name
      DATA_BUCKET       = local.data_bucket
      CLUSTER_NAME      = aws_ecs_cluster.lab.name
      TASK_DEFINITION   = aws_ecs_task_definition.lab.family
      SUBNET_ID         = aws_subnet.sandbox_private.id
      SECURITY_GROUP_ID = aws_security_group.lab_task.id
    }
  }
}

# --- lab-result Lambda, triggered when a lab task stops ---
data "archive_file" "lab_result" {
  type        = "zip"
  source_dir  = "${path.module}/../../services/lab-result"
  output_path = "${path.module}/build/lab-result.zip"
}

resource "aws_lambda_function" "lab_result" {
  function_name    = "securecode-lab-result"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  timeout          = 10
  filename         = data.archive_file.lab_result.output_path
  source_code_hash = data.archive_file.lab_result.output_base64sha256
  environment {
    variables = {
      SUBMISSIONS_TABLE = aws_dynamodb_table.submissions.name
      DATA_BUCKET       = local.data_bucket
    }
  }
}

resource "aws_cloudwatch_event_rule" "lab_stopped" {
  name        = "securecode-lab-stopped"
  description = "A lab task in the securecode-lab cluster stopped"
  event_pattern = jsonencode({
    source        = ["aws.ecs"]
    "detail-type" = ["ECS Task State Change"]
    detail = {
      clusterArn = [aws_ecs_cluster.lab.arn]
      lastStatus = ["STOPPED"]
    }
  })
}

resource "aws_cloudwatch_event_target" "lab_stopped" {
  rule = aws_cloudwatch_event_rule.lab_stopped.name
  arn  = aws_lambda_function.lab_result.arn
}

resource "aws_lambda_permission" "lab_result_events" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.lab_result.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.lab_stopped.arn
}