terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
  backend "s3" {
    bucket       = "securecode-tfstate-352502673376"
    key          = "prod/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true   # stops two people changing things at once
  }
}

provider "aws" { region = "us-east-1" }

# Look up the existing LabRole instead of creating roles
data "aws_iam_role" "lab" { name = "LabRole" }

output "lab_role_arn" { value = data.aws_iam_role.lab.arn }
