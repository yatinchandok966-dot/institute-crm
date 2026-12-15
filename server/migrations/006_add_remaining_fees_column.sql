-- 006_add_remaining_fees_column.sql
-- Add remaining_fees column to fee_payments to record student's updated remaining fee after each payment

BEGIN;

ALTER TABLE fee_payments
  ADD COLUMN IF NOT EXISTS remaining_fees NUMERIC(10, 2);

COMMIT;
