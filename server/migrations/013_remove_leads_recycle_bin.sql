-- Migration 013: Remove Leads Recycle Bin & Soft-Delete Columns
-- Removes archived soft-deleted leads and drops deleted_at / deleted_by from leads.

BEGIN;

DELETE FROM leads
WHERE deleted_at IS NOT NULL;

ALTER TABLE leads
  DROP COLUMN IF EXISTS deleted_at,
  DROP COLUMN IF EXISTS deleted_by;

COMMIT;
