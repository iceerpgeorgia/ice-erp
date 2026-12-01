-- Payments Report "Send report" goes to one fixed mailing list, chosen on Admin -> Mailing Lists
-- (automatic email "Payments report"), instead of lists picked at send time (decided 2026-12-01).
ALTER TABLE email_type_lists DROP CONSTRAINT IF EXISTS email_type_lists_email_type_check;
ALTER TABLE email_type_lists ADD CONSTRAINT email_type_lists_email_type_check
  CHECK (email_type IN ('payment_attachment', 'ai_chat_request', 'unit_mapping', 'bank_export', 'payments_report'));

-- Every report sent before this went to the "Payments" list; keep sending there.
INSERT INTO email_type_lists (email_type, list_uuid)
SELECT 'payments_report', (SELECT uuid FROM mailing_lists WHERE name = 'Payments' AND is_active ORDER BY created_at LIMIT 1)
ON CONFLICT (email_type) DO NOTHING;
