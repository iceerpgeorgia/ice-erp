-- Containers per unit are often fractions like 55 containers ÷ 39 floors × 2.2; 6 decimals moved the
-- cost by a cent against the offer workbook. Keep 10 decimals.
ALTER TABLE project_forecast_groups ALTER COLUMN containers TYPE numeric(20,10);
