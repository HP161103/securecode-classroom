# A random secret used to sign and check login tokens (JWTs)
resource "random_password" "jwt" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "jwt" {
  name                    = "securecode/jwt-secret"
  recovery_window_in_days = 0   # lets us delete and recreate it quickly in the lab
}

resource "aws_secretsmanager_secret_version" "jwt" {
  secret_id     = aws_secretsmanager_secret.jwt.id
  secret_string = random_password.jwt.result
}

output "jwt_secret_arn" { value = aws_secretsmanager_secret.jwt.arn }