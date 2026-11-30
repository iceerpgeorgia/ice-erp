-- BOG bank files sent after payments of a sent report are confirmed (Payments Report opened from the
-- report's email link). One email per confirmation, one .xlsx per insider, to the list chosen for the
-- automatic email "bank_export" on /admin/mailing-lists. Every send is logged here.
ALTER TABLE email_type_lists DROP CONSTRAINT IF EXISTS email_type_lists_email_type_check;
ALTER TABLE email_type_lists ADD CONSTRAINT email_type_lists_email_type_check
  CHECK (email_type IN ('payment_attachment', 'ai_chat_request', 'unit_mapping', 'bank_export'));
INSERT INTO email_type_lists (email_type, list_uuid) VALUES ('bank_export', NULL) ON CONFLICT (email_type) DO NOTHING;

CREATE TABLE IF NOT EXISTS bank_export_sends (
  id            bigserial PRIMARY KEY,
  report_id     bigint REFERENCES payment_report_sends(id) ON DELETE SET NULL,
  sent_by_id    text,
  sent_by_email text,
  sent_by_name  text,
  sent_at       timestamptz NOT NULL DEFAULT now(),
  payment_ids   text[] NOT NULL,
  files         jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{ insiderUuid, insiderName, fileName, rows }]
  recipients    jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{ userId, email, name, status, error }]
  status        text NOT NULL CHECK (status IN ('sent', 'partial', 'failed'))
);
CREATE INDEX IF NOT EXISTS idx_bank_export_sends_report ON bank_export_sends (report_id);
ALTER TABLE bank_export_sends ENABLE ROW LEVEL SECURITY;
