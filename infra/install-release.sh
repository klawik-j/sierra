#!/bin/bash
# Installs releases/current.tgz on the instance. Uploaded and invoked by scripts/deploy.sh via SSM.
#   [ALLOW_SIGNUP=true|false] [SECRETS_PARAMETER=/sierra/secrets-key] [KSEF_TEST_ORGS=<ids>] install-release.sh <releases-bucket> [seed-password]
set -euo pipefail
BUCKET=$1
SEED_PASSWORD=${2:-}
APP_DIR=/opt/sierra

# Public sign-up switch; the value on the instance is kept when the variable is not passed.
if [ -n "${ALLOW_SIGNUP:-}" ]; then
  sed -i '/^ALLOW_SIGNUP=/d' /etc/sierra.env
  echo "ALLOW_SIGNUP=$ALLOW_SIGNUP" >> /etc/sierra.env
fi

set -a
# shellcheck disable=SC1091
. /etc/sierra.env
set +a

# Sets KEY=VALUE in /etc/sierra.env (read by the service at start), replacing an earlier value.
set_env() {
  sed -i "/^$1=/d" /etc/sierra.env
  printf '%s=%s\n' "$1" "$2" >> /etc/sierra.env
}

# The key that encrypts farms' secrets, from SSM Parameter Store (a SecureString Terraform made). Never printed.
# scripts/deploy.sh passes the parameter's name and a failure stops the deploy; on a replaced instance (user data) the
# default name is tried.
if [ -n "${SECRETS_PARAMETER:-}" ]; then
  # A permission granted by the same Terraform apply can take a moment to reach the instance.
  for attempt in 1 2 3 4 5 6; do
    SECRETS_KEY_VALUE=$(aws ssm get-parameter --name "$SECRETS_PARAMETER" --with-decryption --query Parameter.Value --output text 2>/dev/null || true)
    [ -n "$SECRETS_KEY_VALUE" ] && break
    [ "$attempt" = 6 ] || sleep 10
  done
  [ -n "$SECRETS_KEY_VALUE" ] || { echo "cannot read $SECRETS_PARAMETER"; exit 1; }
else
  SECRETS_KEY_VALUE=$(aws ssm get-parameter --name /sierra/secrets-key --with-decryption --query Parameter.Value --output text 2>/dev/null || true)
  [ -n "$SECRETS_KEY_VALUE" ] || echo "warning: no secrets key in SSM; KSeF cannot be connected"
fi
if [ -n "$SECRETS_KEY_VALUE" ]; then set_env SECRETS_KEY "$SECRETS_KEY_VALUE"; fi
unset SECRETS_KEY_VALUE

# Farms that may use the KSeF TEST environment (Terraform variable ksef_test_orgs); kept when not passed.
if [ -n "${KSEF_TEST_ORGS+set}" ]; then
  set_env KSEF_TEST_ORGS "$KSEF_TEST_ORGS"
fi

TARGET="$APP_DIR/releases/$(date +%Y%m%d%H%M%S)"
PREV=$(readlink -f "$APP_DIR/current" || true)
mkdir -p "$TARGET"
aws s3 cp "s3://$BUCKET/releases/current.tgz" /tmp/release.tgz --only-show-errors
tar -xzf /tmp/release.tgz -C "$TARGET"
rm -f /tmp/release.tgz

# npm ci takes minutes on a t4g.nano; reuse dependencies when the lockfile is unchanged.
if [ -n "$PREV" ] && [ -d "$PREV/node_modules" ] && cmp -s "$PREV/package-lock.json" "$TARGET/package-lock.json"; then
  cp -a "$PREV/node_modules" "$TARGET/"
else
  (cd "$TARGET" && HOME=/tmp npm ci --omit=dev --no-audit --no-fund --loglevel=error)
fi
chown -R sierra:sierra "$TARGET"

if [ -n "$SEED_PASSWORD" ]; then
  (cd "$TARGET" && sudo -u sierra env DATABASE_URL="$DATABASE_URL" STORAGE_DRIVER="$STORAGE_DRIVER" S3_BUCKET="$S3_BUCKET" S3_REGION="$S3_REGION" SEED_PASSWORD="$SEED_PASSWORD" node apps/api/dist/db/seed.js)
fi

ln -sfn "$TARGET" "$APP_DIR/current"
systemctl restart sierra
ls -1dt "$APP_DIR"/releases/* | tail -n +4 | xargs -r rm -rf
echo "deployed $TARGET"
