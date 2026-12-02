-- The module is called "Forecasts" (decided 2026-12-02): rename the P&L tables created an hour earlier
-- by 20261202120000_project_pnl (still empty apart from the template seed).
ALTER TABLE pnl_template_lines RENAME TO forecast_template_lines;
ALTER TABLE project_pnls RENAME TO project_forecasts;
ALTER TABLE project_pnl_lines RENAME TO project_forecast_lines;
ALTER TABLE project_pnl_groups RENAME TO project_forecast_groups;
ALTER TABLE project_forecast_lines RENAME COLUMN pnl_uuid TO forecast_uuid;
ALTER TABLE project_forecast_groups RENAME COLUMN pnl_uuid TO forecast_uuid;
ALTER INDEX idx_project_pnl_lines_pnl RENAME TO idx_project_forecast_lines_forecast;
ALTER INDEX idx_project_pnl_groups_pnl RENAME TO idx_project_forecast_groups_forecast;
