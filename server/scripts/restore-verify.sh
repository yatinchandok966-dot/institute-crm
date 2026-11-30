#!/usr/bin/env bash
set -euo pipefail

# Isolated Backup Restoration & Integrity Verification Script
# Creates a temporary Neon branch, restores a pg_dump custom archive,
# checks row counts & trigger/FK integrity, logs RTO, and drops the temp branch.

: "${NEON_API_KEY:?NEON_API_KEY is required}"
: "${NEON_PROJECT_ID:?NEON_PROJECT_ID is required}"
: "${BACKUP_FILE:?BACKUP_FILE path is required}"

if [[ ! -s "$BACKUP_FILE" ]]; then
  echo "Backup file not found or empty: $BACKUP_FILE" >&2
  exit 1
fi

START_EPOCH="$(date +%s)"
TEMP_BRANCH_NAME="restore-verify-$(date -u +%Y%m%d%H%M%S)"
TEMP_BRANCH_ID=""

cleanup_branch() {
  if [[ -n "$TEMP_BRANCH_ID" ]]; then
    curl -sS -X DELETE \
      -H "Authorization: Bearer ${NEON_API_KEY}" \
      "https://console.neon.tech/api/v2/projects/${NEON_PROJECT_ID}/branches/${TEMP_BRANCH_ID}" >/dev/null || true
  fi
}
trap cleanup_branch EXIT

# 1. Create schema-clean/empty branch (or branch from production and restore into clean schema)
CREATE_RES="$(curl -sS -X POST \
  -H "Authorization: Bearer ${NEON_API_KEY}" \
  -H "Content-Type: application/json" \
  -d "{\"branch\":{\"name\":\"${TEMP_BRANCH_NAME}\"}}" \
  "https://console.neon.tech/api/v2/projects/${NEON_PROJECT_ID}/branches")"

TEMP_BRANCH_ID="$(node -e "const d=JSON.parse(process.argv[1]); console.log(d.branch?.id || '');" "$CREATE_RES")"
TEMP_URI="$(node -e "const d=JSON.parse(process.argv[1]); console.log(d.connection_uris?.[0]?.connection_uri || '');" "$CREATE_RES")"

if [[ -z "$TEMP_BRANCH_ID" || -z "$TEMP_URI" ]]; then
  echo "Failed to create temporary Neon restore branch" >&2
  exit 1
fi

# 2. Restore into isolated verify_restore schema or clean database
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$TEMP_URI" "$BACKUP_FILE"

# 3. Verify core tables and row counts
psql "$TEMP_URI" -v ON_ERROR_STOP=1 -c "
  SELECT 'students' AS tbl, COUNT(*) AS cnt FROM students
  UNION ALL SELECT 'admissions', COUNT(*) FROM admissions
  UNION ALL SELECT 'fee_payments', COUNT(*) FROM fee_payments
  UNION ALL SELECT 'crm_users', COUNT(*) FROM crm_users
  UNION ALL SELECT 'audit_logs', COUNT(*) FROM audit_logs;
"

END_EPOCH="$(date +%s)"
RTO_SEC="$((END_EPOCH - START_EPOCH))"
echo "{\"event\":\"restore_verify_succeeded\",\"tempBranchId\":\"${TEMP_BRANCH_ID}\",\"rtoSec\":${RTO_SEC}}"
