output "url" {
  value = "https://${aws_cloudfront_distribution.app.domain_name}"
}

output "instance_id" {
  value = aws_instance.app.id
}

output "releases_bucket" {
  value = aws_s3_bucket.releases.id
}

output "files_bucket" {
  value = aws_s3_bucket.files.id
}

output "distribution_id" {
  value = aws_cloudfront_distribution.app.id
}

output "secrets_parameter" {
  description = "SSM parameter holding the key that encrypts farms' secrets (install-release.sh writes it into /etc/sierra.env)."
  value       = aws_ssm_parameter.secrets_key.name
}

output "ksef_test_orgs" {
  value = var.ksef_test_orgs
}
