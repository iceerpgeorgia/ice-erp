-- The forecast template starts blank (decided 2026-12-02): the matrix is built row by row on the
-- Forecast Template page (financial codes picked one by one, subtotals added by hand). The rows seeded
-- earlier today from the Ranshin workbook are removed; no forecast had been created from them.
DELETE FROM forecast_template_lines;
