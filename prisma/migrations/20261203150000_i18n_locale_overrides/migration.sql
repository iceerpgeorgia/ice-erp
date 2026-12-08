-- Bilingual app (Georgian default, English): each user's language and admins' text corrections.
-- Added 2026-12-03. Read and written with raw SQL (lib/i18n/server.ts); no Prisma model changes.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'ka';
ALTER TABLE "User" DROP CONSTRAINT IF EXISTS user_locale_check;
ALTER TABLE "User" ADD CONSTRAINT user_locale_check CHECK (locale IN ('ka', 'en'));

-- An admin's correction of one text in one language (Glossary page). It wins over the text in
-- lib/i18n/dictionary.ts; deleting the row returns to that text.
CREATE TABLE IF NOT EXISTS i18n_overrides (
  key         text        NOT NULL,
  locale      text        NOT NULL CHECK (locale IN ('ka', 'en')),
  text        text        NOT NULL,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (key, locale)
);

ALTER TABLE i18n_overrides ENABLE ROW LEVEL SECURITY;
