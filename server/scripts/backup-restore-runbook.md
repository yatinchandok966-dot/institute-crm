# Backup, Restore & Incident Runbook — EduPulse Institute CRM

## 1. Recovery Objectives & Retention
- **RPO (Recovery Point Objective):**
  - **Neon PITR:** 6 hours continuous point-in-time recovery (`history_retention_seconds = 21600`).
  - **Independent `pg_dump`:** Every 6 hours via `.github/workflows/db-backup.yml` using `DATABASE_URL_BACKUP` (`crm_backup_user` with `SELECT`-only + `BYPASSRLS`).
- **RTO (Recovery Time Objective):** ≤ 30 minutes (verified via `restore-verify.sh`).
- **Retention:**
  - GitHub Actions private backup artifacts: 30 days (90 days recommended in external encrypted object storage).

## 2. Backup Execution
- Script: `server/scripts/backup-db.sh`
- Credential: `DATABASE_URL_BACKUP` (`crm_backup_user`, read-only, never stored in Vercel runtime).
- Validation: Checks non-empty `.dump` file, verifies `pg_restore --list` TOC count, and outputs SHA-256 + byte size telemetry.

## 3. Restoration Procedures

### Option A — Within 6 Hours (Neon PITR)
1. Open Neon Console → Project `dawn-violet-15349691` → **Branches → Create Branch → Time / LSN**.
2. Select the exact timestamp prior to the incident.
3. Verify row counts and integrity on the restored branch.
4. Update Vercel `DATABASE_URL` to the restored branch's `crm_app_user` connection string and redeploy.

### Option B — Beyond 6 Hours (`pg_restore` from `pg_dump`)
1. Download the latest verified `.dump` artifact and check its SHA-256 checksum.
2. Create a clean Neon branch and restore using `DATABASE_URL_ADMIN`:
   ```bash
   pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$NEW_BRANCH_ADMIN_URL" institute_crm_YYYYMMDDTHHMMSSZ.dump
   ```
3. Re-apply `003_roles_and_privileges.sql` (and `004_finalize_integrity.sql` if active) on the new branch and set role passwords.
4. Run `server/scripts/restore-verify.sh` or verify table row counts, triggers, and RLS policies.
5. Update Vercel `DATABASE_URL` to the new branch's `crm_app_user` URL and redeploy.

## 4. Credential Rotation Procedure
1. Rotate compromised credential in Neon Console (`neondb_owner`, `crm_app_user`, or `crm_backup_user`).
2. Update `DATABASE_URL` in Vercel (runtime) or `DATABASE_URL_BACKUP` in GitHub Secrets (CI).
3. Rotate `SESSION_SECRET` / `MFA_ENCRYPTION_KEY` in Vercel if application secrets were exposed, and revoke active `crm_sessions` (`UPDATE crm_sessions SET revoked_at = NOW()`).
