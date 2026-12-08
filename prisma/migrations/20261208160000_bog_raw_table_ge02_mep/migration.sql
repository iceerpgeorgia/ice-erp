-- Raw statement table for the BOG GEL account GE02BG0000000611652025 of insider MEP
-- (bank_accounts id 23, created 2026-12-08). Same columns as the other BOG raw tables, with its
-- own id sequence (earlier copies shared another table's sequence), the indexes and triggers of
-- the main BOG GEL table, and row level security on.

CREATE SEQUENCE IF NOT EXISTS "GE02BG0000000611652025_BOG_GEL_id_seq";

CREATE TABLE IF NOT EXISTS "GE02BG0000000611652025_BOG_GEL"
  (LIKE "GE78BG0000000893486000_BOG_GEL" INCLUDING DEFAULTS INCLUDING CONSTRAINTS);

ALTER TABLE "GE02BG0000000611652025_BOG_GEL"
  ALTER COLUMN id SET DEFAULT nextval('"GE02BG0000000611652025_BOG_GEL_id_seq"');
ALTER SEQUENCE "GE02BG0000000611652025_BOG_GEL_id_seq" OWNED BY "GE02BG0000000611652025_BOG_GEL".id;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public."GE02BG0000000611652025_BOG_GEL"'::regclass AND contype = 'p'
  ) THEN
    ALTER TABLE "GE02BG0000000611652025_BOG_GEL" ADD PRIMARY KEY (id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ge02_bog_gel_ba_txdate ON "GE02BG0000000611652025_BOG_GEL" (bank_account_uuid, transaction_date);
CREATE INDEX IF NOT EXISTS idx_ge02_bog_gel_txdate ON "GE02BG0000000611652025_BOG_GEL" (transaction_date);
CREATE INDEX IF NOT EXISTS idx_ge02_bog_gel_payment_id ON "GE02BG0000000611652025_BOG_GEL" (payment_id);
CREATE INDEX IF NOT EXISTS idx_ge02_bog_gel_ba_text ON "GE02BG0000000611652025_BOG_GEL" ((bank_account_uuid::text));
CREATE INDEX IF NOT EXISTS idx_ge02_bog_gel_txdate_immut ON "GE02BG0000000611652025_BOG_GEL" (text_to_date_immutable(transaction_date));
CREATE INDEX IF NOT EXISTS idx_ge02_bog_gel_raw_record_uuid ON "GE02BG0000000611652025_BOG_GEL" (raw_record_uuid);

DROP TRIGGER IF EXISTS sync_project_from_payment_ge02bg0000000611652025_bog_gel ON "GE02BG0000000611652025_BOG_GEL";
CREATE TRIGGER sync_project_from_payment_ge02bg0000000611652025_bog_gel
  BEFORE INSERT OR UPDATE ON "GE02BG0000000611652025_BOG_GEL"
  FOR EACH ROW EXECUTE FUNCTION sync_transaction_project_from_payment();

DROP TRIGGER IF EXISTS trg_recompute_bank_balances ON "GE02BG0000000611652025_BOG_GEL";
CREATE TRIGGER trg_recompute_bank_balances
  AFTER INSERT OR DELETE OR UPDATE ON "GE02BG0000000611652025_BOG_GEL"
  FOR EACH ROW EXECUTE FUNCTION trg_recompute_bank_account_balance_periods_from_raw();

DROP TRIGGER IF EXISTS trigger_bog_correction_date_not_equal ON "GE02BG0000000611652025_BOG_GEL";
CREATE TRIGGER trigger_bog_correction_date_not_equal
  BEFORE INSERT OR UPDATE OF correction_date, transaction_date ON "GE02BG0000000611652025_BOG_GEL"
  FOR EACH ROW EXECUTE FUNCTION enforce_correction_date_not_equal_transaction();

ALTER TABLE "GE02BG0000000611652025_BOG_GEL" ENABLE ROW LEVEL SECURITY;

UPDATE bank_accounts
   SET raw_table_name = 'GE02BG0000000611652025_BOG_GEL', updated_at = now()
 WHERE account_number = 'GE02BG0000000611652025'
   AND raw_table_name IS NULL;
