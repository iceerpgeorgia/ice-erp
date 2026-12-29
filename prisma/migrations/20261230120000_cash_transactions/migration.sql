-- Cash ledger (decided 2026-12-29): cash transactions held by employees, counted everywhere bank
-- transactions are. The columns the reports read have the same names and types as in the raw bank
-- tables, so the table joins their UNIONs as it is (lib/source-tables.ts, CASH_TABLE).

CREATE TABLE IF NOT EXISTS cash_transactions (
  id                          bigserial PRIMARY KEY,
  uuid                        uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  raw_record_uuid             uuid GENERATED ALWAYS AS (uuid) STORED,
  -- whose cash it is: the employee holding it, and the company (insider) it belongs to
  employee_uuid               uuid NOT NULL REFERENCES counteragents(counteragent_uuid) ON DELETE RESTRICT,
  insider_uuid                uuid NOT NULL REFERENCES counteragents(counteragent_uuid) ON DELETE RESTRICT,
  -- the split and payment pickers scope by "account"; for cash that is the company
  bank_account_uuid           uuid GENERATED ALWAYS AS (insider_uuid) STORED,
  dockey                      text GENERATED ALWAYS AS ('CASH'::text) STORED,
  entriesid                   text GENERATED ALWAYS AS (id::text) STORED,
  transaction_date            text NOT NULL CHECK (transaction_date ~ '^\d{4}-\d{2}-\d{2}$'),
  correction_date             date,
  description                 text,
  comment                     text,
  counteragent_uuid           uuid REFERENCES counteragents(counteragent_uuid) ON DELETE RESTRICT,
  counteragent_account_number text,
  counteragent_processed      boolean,
  project_uuid                uuid REFERENCES projects(project_uuid) ON DELETE RESTRICT,
  financial_code_uuid         uuid REFERENCES financial_codes(uuid) ON DELETE RESTRICT,
  account_currency_uuid       uuid NOT NULL REFERENCES currencies(uuid) ON DELETE RESTRICT,
  account_currency_amount     numeric NOT NULL CHECK (account_currency_amount <> 0),
  nominal_currency_uuid       uuid NOT NULL REFERENCES currencies(uuid) ON DELETE RESTRICT,
  nominal_amount              numeric NOT NULL,
  exchange_rate               numeric,
  nominal_exchange_rate       numeric,
  payment_id                  text,
  parsing_lock                boolean DEFAULT true,
  -- kept empty; present because the bank queries read them
  processing_case             text,
  applied_rule_id             integer,
  docinformation              text,
  docnomination               text,
  docvaluedate                text,
  conversion_id               uuid,
  -- cash received from (or returned to) a bank account: the bank transaction it mirrors
  source_bank_table           text,
  source_bank_uuid            uuid UNIQUE,
  created_by                  text,
  created_at                  timestamp without time zone NOT NULL DEFAULT now(),
  updated_at                  timestamp without time zone NOT NULL DEFAULT now(),
  -- the bank side is what pays: a mirrored entry only moves the employee's balance
  CONSTRAINT cash_bank_link_not_payment CHECK (
    source_bank_uuid IS NULL
    OR (payment_id IS NULL AND counteragent_uuid IS NULL AND project_uuid IS NULL AND financial_code_uuid IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_cash_tx_employee ON cash_transactions (employee_uuid, account_currency_uuid);
CREATE INDEX IF NOT EXISTS idx_cash_tx_insider ON cash_transactions (insider_uuid);
CREATE INDEX IF NOT EXISTS idx_cash_tx_date ON cash_transactions (transaction_date);
CREATE INDEX IF NOT EXISTS idx_cash_tx_payment ON cash_transactions (payment_id);
CREATE INDEX IF NOT EXISTS idx_cash_tx_counteragent ON cash_transactions (counteragent_uuid);
CREATE INDEX IF NOT EXISTS idx_cash_tx_project ON cash_transactions (project_uuid);

DROP TRIGGER IF EXISTS sync_project_from_payment_cash ON cash_transactions;
CREATE TRIGGER sync_project_from_payment_cash
  BEFORE INSERT OR UPDATE ON cash_transactions
  FOR EACH ROW EXECUTE FUNCTION sync_transaction_project_from_payment();

DROP TRIGGER IF EXISTS cash_correction_date_not_equal ON cash_transactions;
CREATE TRIGGER cash_correction_date_not_equal
  BEFORE INSERT OR UPDATE OF correction_date, transaction_date ON cash_transactions
  FOR EACH ROW EXECUTE FUNCTION enforce_correction_date_not_equal_transaction();

-- A split or distributed cash transaction keeps its amount and cannot be deleted, otherwise its
-- parts or job distributions would point at nothing or no longer add up.
CREATE OR REPLACE FUNCTION guard_cash_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.account_currency_amount = OLD.account_currency_amount
     AND NEW.account_currency_uuid = OLD.account_currency_uuid THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM bank_transaction_batches b WHERE b.raw_record_uuid::text = OLD.uuid::text) THEN
    RAISE EXCEPTION 'cash_transaction_split' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM payments_jobs j WHERE j.raw_record_uuid = OLD.uuid) THEN
    RAISE EXCEPTION 'cash_transaction_distributed' USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS guard_cash_transaction ON cash_transactions;
CREATE TRIGGER guard_cash_transaction
  BEFORE UPDATE OR DELETE ON cash_transactions
  FOR EACH ROW EXECUTE FUNCTION guard_cash_transaction();

-- A payment with cash bound to it cannot be deleted (the bank tables are checked by the existing
-- prevent_payment_delete_with_transactions, which is left as it is). Its project follows, because
-- projects with payments are checked through their payments and by the foreign key above.
CREATE OR REPLACE FUNCTION prevent_payment_delete_with_cash() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM cash_transactions c WHERE c.payment_id = OLD.payment_id) THEN
    RAISE EXCEPTION 'Cannot delete payment "%": it has attached cash transactions. Unlink them first.', OLD.payment_id;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS prevent_payment_delete_with_cash ON payments;
CREATE TRIGGER prevent_payment_delete_with_cash
  BEFORE DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION prevent_payment_delete_with_cash();

ALTER TABLE cash_transactions ENABLE ROW LEVEL SECURITY;
