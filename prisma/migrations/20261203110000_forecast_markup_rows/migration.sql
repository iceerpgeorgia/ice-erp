-- Forecasts (decided 2026-12-03): markup becomes a row, not a single % of all costs.
-- A markup row has its own % (value) and the rows it applies to (base_keys), set in each forecast.
-- The template keeps the row's structure only (base_keys empty, value 0).
ALTER TABLE forecast_template_lines DROP CONSTRAINT IF EXISTS forecast_template_lines_rule_check;
ALTER TABLE project_forecast_lines DROP CONSTRAINT IF EXISTS project_forecast_lines_rule_check;
ALTER TABLE forecast_template_lines ADD CONSTRAINT forecast_template_lines_rule_check
  CHECK (rule IN ('amount', 'per_floor', 'per_container', 'percent_costs', 'percent_sales', 'markup', 'subtotal', 'unit_price', 'share'));
ALTER TABLE project_forecast_lines ADD CONSTRAINT project_forecast_lines_rule_check
  CHECK (rule IN ('amount', 'per_floor', 'per_container', 'percent_costs', 'percent_sales', 'markup', 'subtotal', 'unit_price', 'share'));

-- Existing forecasts: their global markup % becomes a markup row over every cost row, so their figures stay the same.
-- Cost rows = leaves that are not subtotal / unit price / share / % of net sales / markup and not income codes.
INSERT INTO project_forecast_lines (forecast_uuid, line_key, label, rule, value, base_keys, multiplier, include_markup, financial_code_uuid, sort_order, parent_key)
SELECT f.uuid, 'markup', 'ფასნამატი', 'markup', coalesce(f.markup_pct, 0),
  coalesce((
    SELECT array_agg(l.line_key)
      FROM project_forecast_lines l
      LEFT JOIN financial_codes fc ON fc.uuid = l.financial_code_uuid
     WHERE l.forecast_uuid = f.uuid
       AND l.rule NOT IN ('subtotal', 'unit_price', 'share', 'percent_sales', 'markup')
       AND NOT coalesce(fc.is_income, false)
       AND NOT EXISTS (SELECT 1 FROM project_forecast_lines c WHERE c.forecast_uuid = f.uuid AND c.parent_key = l.line_key)
  ), '{}'::text[]),
  1, false, NULL, 9999, NULL
  FROM project_forecasts f
 WHERE NOT EXISTS (SELECT 1 FROM project_forecast_lines m WHERE m.forecast_uuid = f.uuid AND (m.rule = 'markup' OR m.line_key = 'markup'));
