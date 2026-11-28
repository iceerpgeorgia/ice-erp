-- Mailing lists (members are app users) used by the Payments Report "Send report" action and by
-- the automatic emails, plus the log of sent payment reports. Managed on /admin/mailing-lists.
CREATE TABLE IF NOT EXISTS mailing_lists (
  id          bigserial PRIMARY KEY,
  uuid        uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  name        text NOT NULL UNIQUE,
  description text,
  is_active   boolean NOT NULL DEFAULT true,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mailing_list_members (
  list_uuid uuid NOT NULL REFERENCES mailing_lists(uuid) ON DELETE CASCADE,
  user_id   text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  added_by  text,
  added_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (list_uuid, user_id)
);

-- Which list each automatic email goes to. No row (or a NULL list) = nobody but the fixed extras
-- (for the document email: the person who attached the document).
CREATE TABLE IF NOT EXISTS email_type_lists (
  email_type text PRIMARY KEY CHECK (email_type IN ('payment_attachment', 'ai_chat_request', 'unit_mapping')),
  list_uuid  uuid REFERENCES mailing_lists(uuid) ON DELETE SET NULL,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One row per "Send report" from the Payments Report: who sent it, to which lists and people, which
-- payments with the figures as sent, and the delivery result per recipient.
CREATE TABLE IF NOT EXISTS payment_report_sends (
  id            bigserial PRIMARY KEY,
  sent_by_id    text,
  sent_by_email text,
  sent_by_name  text,
  sent_at       timestamptz NOT NULL DEFAULT now(),
  lists         jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{ uuid, name }]
  recipients    jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{ userId, email, name, status, error }]
  payment_ids   text[] NOT NULL,
  rows          jsonb NOT NULL DEFAULT '[]'::jsonb,   -- the report rows exactly as sent
  max_date      date,
  subject       text NOT NULL,
  message       text,
  status        text NOT NULL CHECK (status IN ('sent', 'partial', 'failed'))
);
CREATE INDEX IF NOT EXISTS idx_payment_report_sends_sent_at ON payment_report_sends (sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_report_sends_payment_ids ON payment_report_sends USING gin (payment_ids);

-- Keep these out of Supabase's public API; the app uses them through Prisma as the owner.
ALTER TABLE mailing_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE mailing_list_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_type_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_report_sends ENABLE ROW LEVEL SECURITY;

-- Start from today's recipients so the automatic emails keep reaching the same people.
INSERT INTO mailing_lists (name, description)
VALUES ('Payment notifications', 'Users who get the email when a document is attached to a payment (was the Notifications switch on Users).'),
       ('Admins', 'Admins and system admins: AI chat requests and RS unit mapping emails.')
ON CONFLICT (name) DO NOTHING;

INSERT INTO mailing_list_members (list_uuid, user_id)
SELECT l.uuid, u.id
  FROM mailing_lists l, "User" u
 WHERE l.name = 'Payment notifications' AND u.payment_notifications = true
ON CONFLICT DO NOTHING;

INSERT INTO mailing_list_members (list_uuid, user_id)
SELECT l.uuid, u.id
  FROM mailing_lists l, "User" u
 WHERE l.name = 'Admins' AND u.role IN ('admin', 'system_admin')
ON CONFLICT DO NOTHING;

INSERT INTO email_type_lists (email_type, list_uuid)
SELECT 'payment_attachment', uuid FROM mailing_lists WHERE name = 'Payment notifications'
UNION ALL
SELECT 'ai_chat_request', uuid FROM mailing_lists WHERE name = 'Admins'
UNION ALL
SELECT 'unit_mapping', uuid FROM mailing_lists WHERE name = 'Admins'
ON CONFLICT (email_type) DO NOTHING;
