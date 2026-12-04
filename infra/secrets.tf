# The key that encrypts what farms entrust to Sierra (their KSeF tokens) in the database: 32 random bytes, kept as a
# SecureString in SSM Parameter Store and written into /etc/sierra.env as SECRETS_KEY by install-release.sh. Losing or
# replacing it makes every stored token unreadable (farms then paste theirs again), hence prevent_destroy. To rotate:
# move the old value to SECRETS_KEY_PREVIOUS on the instance, replace this one, and the app seals tokens again as it syncs.
resource "random_bytes" "secrets_key" {
  length = 32
}

resource "aws_ssm_parameter" "secrets_key" {
  name        = "/${var.project_name}/secrets-key"
  description = "AES-256 key (base64) encrypting farms' secrets in the ${var.project_name} database"
  type        = "SecureString"
  value       = random_bytes.secrets_key.base64

  lifecycle {
    prevent_destroy = true
  }
}
