terraform {
  required_version = ">= 1.11"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 6.0" }
    random  = { source = "hashicorp/random", version = "~> 3.6" }
    archive = { source = "hashicorp/archive", version = "~> 2.4" }
    local   = { source = "hashicorp/local", version = "~> 2.5" }
  }

  # The bucket name is passed in by infra/init.sh, so each account uses its own.
  backend "s3" {
    key          = "prod/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" { region = "us-east-1" }

# Reuse the existing LabRole (the Learner Lab blocks creating roles)
data "aws_iam_role" "lab" { name = "LabRole" }
data "aws_caller_identity" "me" {}

locals {
  account     = data.aws_caller_identity.me.account_id
  data_bucket = "securecode-data-${local.account}"
  site_bucket = "securecode-site-${local.account}"
}

output "lab_role_arn" { value = data.aws_iam_role.lab.arn }