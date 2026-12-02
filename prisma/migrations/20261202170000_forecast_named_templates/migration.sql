-- Forecasts: named templates (decided 2026-12-02). A template is a named matrix of financial codes;
-- a forecast is created from one of them, picked by name, and keeps the template's name.
CREATE TABLE IF NOT EXISTS forecast_templates (
  uuid        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  description text,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);

ALTER TABLE forecast_templates ENABLE ROW LEVEL SECURITY;

-- The one template that exists so far (blank) becomes the first named template.
INSERT INTO forecast_templates (name, created_by, updated_by)
SELECT 'Default template', 'system', 'system'
WHERE NOT EXISTS (SELECT 1 FROM forecast_templates);

ALTER TABLE forecast_template_lines ADD COLUMN IF NOT EXISTS template_uuid uuid REFERENCES forecast_templates(uuid) ON DELETE CASCADE;
UPDATE forecast_template_lines SET template_uuid = (SELECT uuid FROM forecast_templates ORDER BY created_at LIMIT 1) WHERE template_uuid IS NULL;
ALTER TABLE forecast_template_lines DROP CONSTRAINT IF EXISTS pnl_template_lines_line_key_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_forecast_template_lines_template_key ON forecast_template_lines (template_uuid, line_key);
CREATE INDEX IF NOT EXISTS idx_forecast_template_lines_template ON forecast_template_lines (template_uuid, sort_order);

-- A forecast remembers which template (and its name) it was made from.
ALTER TABLE project_forecasts
  ADD COLUMN IF NOT EXISTS template_uuid uuid REFERENCES forecast_templates(uuid) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS template_name text;
