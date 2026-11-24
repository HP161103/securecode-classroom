# DynamoDB tables for SecureCode Classroom (owner: Sasha)

resource "aws_dynamodb_table" "submissions" {
  name         = "securecode-submissions"
  billing_mode = "PAY_PER_REQUEST" # no cost when idle
  hash_key     = "submissionId"

  attribute {
    name = "submissionId"
    type = "S"
  }

  attribute {
    name = "studentId"
    type = "S"
  }

  attribute {
    name = "assignmentId"
    type = "S"
  }

  attribute {
    name = "createdAt"
    type = "S"
  }

  # A student's history, and their previous attempt (for fixed / still present / new)
  global_secondary_index {
    name            = "byStudent"
    hash_key        = "studentId"
    range_key       = "createdAt"
    projection_type = "ALL"
  }

  # Instructor stats for one assignment
  global_secondary_index {
    name            = "byAssignment"
    hash_key        = "assignmentId"
    range_key       = "createdAt"
    projection_type = "ALL"
  }
}

resource "aws_dynamodb_table" "users" {
  name         = "securecode-users"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "username"

  attribute {
    name = "username"
    type = "S"
  }
}

output "submissions_table_name" { value = aws_dynamodb_table.submissions.name }
output "users_table_name" { value = aws_dynamodb_table.users.name }