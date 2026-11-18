# The bucket was created by the CLI script; Terraform manages its settings.
resource "aws_s3_bucket_public_access_block" "site" {
  bucket                  = local.site_bucket
  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = false   # allow the public-read policy below
  restrict_public_buckets = false
}

resource "aws_s3_bucket_website_configuration" "site" {
  bucket = local.site_bucket
  index_document { suffix = "index.html" }
}

resource "aws_s3_bucket_policy" "site" {
  bucket     = local.site_bucket
  depends_on = [aws_s3_bucket_public_access_block.site]
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "PublicReadWebsite"
      Effect    = "Allow"
      Principal = "*"
      Action    = "s3:GetObject"
      Resource  = "arn:aws:s3:::${local.site_bucket}/*"
    }]
  })
}

# Tells the website pages where the API is
resource "local_file" "frontend_config" {
  filename = "${path.module}/../../frontend/config.js"
  content  = "window.API_URL = '${aws_apigatewayv2_api.http.api_endpoint}';\n"
}

output "website_url" {
  value = "http://${aws_s3_bucket_website_configuration.site.website_endpoint}"
}