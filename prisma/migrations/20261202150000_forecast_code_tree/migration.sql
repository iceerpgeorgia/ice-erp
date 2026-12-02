-- Forecasts: the matrix follows the chart of financial codes (decided 2026-12-02).
-- * parent_key: the line a line sits under (a parent code whose picked child codes it sums, or the
--   placement of a subtotal).
-- * new rules: unit_price (a bundle income code = the unit selling price incl. VAT) and share
--   (a bundle's child code = value % of its parent).
-- * the template becomes a tree: 2.1.1 with the CALC cost lines under it, then the income bundle 1.1.1
--   with its child codes as shares (15 / 35 / 20 / 20 / 10 / 0, the workbook's cash-flow stages).

ALTER TABLE forecast_template_lines ADD COLUMN IF NOT EXISTS parent_key text;
ALTER TABLE project_forecast_lines ADD COLUMN IF NOT EXISTS parent_key text;

ALTER TABLE forecast_template_lines DROP CONSTRAINT IF EXISTS pnl_template_lines_rule_check;
ALTER TABLE forecast_template_lines DROP CONSTRAINT IF EXISTS forecast_template_lines_rule_check;
ALTER TABLE forecast_template_lines ADD CONSTRAINT forecast_template_lines_rule_check
  CHECK (rule IN ('amount', 'per_floor', 'per_container', 'percent', 'subtotal', 'unit_price', 'share'));
ALTER TABLE project_forecast_lines DROP CONSTRAINT IF EXISTS project_pnl_lines_rule_check;
ALTER TABLE project_forecast_lines DROP CONSTRAINT IF EXISTS project_forecast_lines_rule_check;
ALTER TABLE project_forecast_lines ADD CONSTRAINT project_forecast_lines_rule_check
  CHECK (rule IN ('amount', 'per_floor', 'per_container', 'percent', 'subtotal', 'unit_price', 'share'));

-- Template as a tree.
INSERT INTO forecast_template_lines (line_key, label, rule, value, financial_code_uuid, sort_order, parent_key)
SELECT 'fc_2_1_1', coalesce(fc.validation, fc.code), 'amount', 0, fc.uuid, 5, NULL
  FROM financial_codes fc WHERE rtrim(fc.code, '.') = '2.1.1'
ON CONFLICT (line_key) DO NOTHING;

UPDATE forecast_template_lines SET parent_key = 'fc_2_1_1'
 WHERE line_key IN ('factory','customs','ei60','scaffolding','transport','terminal','rent','install_discount','installation',
                    'subtotal1','overhead','contingency','subtotal2','install_bonus','sales_bonus','service_bonus');

INSERT INTO forecast_template_lines (line_key, label, rule, value, financial_code_uuid, sort_order, parent_key)
SELECT 'fc_1_1_1', coalesce(fc.validation, fc.code), 'unit_price', 0, fc.uuid, 1000, NULL
  FROM financial_codes fc WHERE rtrim(fc.code, '.') = '1.1.1'
ON CONFLICT (line_key) DO NOTHING;

INSERT INTO forecast_template_lines (line_key, label, rule, value, financial_code_uuid, sort_order, parent_key)
SELECT 'fc_' || replace(rtrim(fc.code, '.'), '.', '_'), coalesce(fc.validation, fc.code), 'share', s.pct, fc.uuid, 1000 + s.n * 10, 'fc_1_1_1'
  FROM (VALUES ('1.1.1.1', 15, 1), ('1.1.1.2', 35, 2), ('1.1.1.3', 20, 3), ('1.1.1.4', 20, 4), ('1.1.1.5', 10, 5), ('1.1.1.6', 0, 6)) AS s(code, pct, n)
  JOIN financial_codes fc ON rtrim(fc.code, '.') = s.code
ON CONFLICT (line_key) DO NOTHING;
