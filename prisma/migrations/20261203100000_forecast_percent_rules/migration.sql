-- Forecasts (decided 2026-12-03): "% of lines" becomes two rules:
--   percent_costs: % of the chosen rows (a costs subtotal), the old 'percent'
--   percent_sales: % of net sales (the unit price without VAT), a sales cost that lowers profit.
ALTER TABLE forecast_template_lines DROP CONSTRAINT IF EXISTS forecast_template_lines_rule_check;
ALTER TABLE project_forecast_lines DROP CONSTRAINT IF EXISTS project_forecast_lines_rule_check;
UPDATE forecast_template_lines SET rule = 'percent_costs' WHERE rule = 'percent';
UPDATE project_forecast_lines SET rule = 'percent_costs' WHERE rule = 'percent';
ALTER TABLE forecast_template_lines ADD CONSTRAINT forecast_template_lines_rule_check
  CHECK (rule IN ('amount', 'per_floor', 'per_container', 'percent_costs', 'percent_sales', 'subtotal', 'unit_price', 'share'));
ALTER TABLE project_forecast_lines ADD CONSTRAINT project_forecast_lines_rule_check
  CHECK (rule IN ('amount', 'per_floor', 'per_container', 'percent_costs', 'percent_sales', 'subtotal', 'unit_price', 'share'));
