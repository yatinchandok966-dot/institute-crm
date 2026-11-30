#!/usr/bin/env bash
set -euo pipefail

# Independent PostgreSQL Backup Script
# Uses DATABASE_URL_BACKUP (crm_backup_user with SELECT-only + BYPASSRLS).
# Never uses neondb_owner or prints credentials.

if [[ -z "${DATABASE_URL_BACKUP:-}" ]]; then
  echo '{"event":"backup_failed","reason":"DATABASE_URL_BACKUP is not set"}' >&2
  exit 1
fi

BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/institute_crm_${TIMESTAMP}.dump"
START_EPOCH="$(date +%s)"

cleanup_on_fail() {
  local exit_code=$?
  if [[ $exit_code -ne 0 ]]; then
    rm -f "$BACKUP_FILE"
    echo "{\"event\":\"backup_failed\",\"timestamp\":\"${TIMESTAMP}\",\"exitCode\":${exit_code}}" >&2
  fi
}
trap cleanup_on_fail EXIT

pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL_BACKUP" --file="$BACKUP_FILE"

if [[ ! -s "$BACKUP_FILE" ]]; then
  echo '{"event":"backup_failed","reason":"Dump file is empty"}' >&2
  exit 1
fi

# Validate archive readability and table of contents
TOC_COUNT="$(pg_restore --list "$BACKUP_FILE" | wc -l | tr -d ' ')"
if [[ "${TOC_COUNT:-0}" -lt 10 ]]; then
  echo "{\"event\":\"backup_failed\",\"reason\":\"Unexpectedly small pg_restore TOC\",\"tocCount\":${TOC_COUNT:-0}}" >&2
  exit 1
fi

END_EPOCH="$(date +%s)"
DURATION_SEC="$((END_EPOCH - START_EPOCH))"
SIZE_BYTES="$(wc -c < "$BACKUP_FILE" | tr -d ' ')"
SHA256_SUM="$(sha256sum "$BACKUP_FILE" | awk '{print $1}')"

echo "{\"event\":\"backup_succeeded\",\"timestamp\":\"${TIMESTAMP}\",\"file\":\"${BACKUP_FILE}\",\"sizeBytes\":${SIZE_BYTES},\"tocEntries\":${TOC_COUNT},\"sha256\":\"${SHA256_SUM}\",\"durationSec\":${DURATION_SEC}}"
