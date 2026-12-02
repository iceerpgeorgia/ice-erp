-- Project P&L (planned / forecast profit and loss of a lift project), phase 1, 2026-12-02.
-- A P&L belongs to one project. Its rows are a matrix of financial codes with calculation rules,
-- copied from the template when the P&L is created; its columns are lift groups that will register
-- the project's jobs (phase 2). Calculation: lib/project-pnl/engine.ts.

-- 1) Lift specification columns on jobs (filled from the P&L's lift groups).
ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS model text,
  ADD COLUMN IF NOT EXISTS speed_ms numeric(6,2),
  ADD COLUMN IF NOT EXISTS stops integer,
  ADD COLUMN IF NOT EXISTS doors integer,
  ADD COLUMN IF NOT EXISTS shaft_width_mm integer,
  ADD COLUMN IF NOT EXISTS shaft_depth_mm integer,
  ADD COLUMN IF NOT EXISTS travel_mm integer,
  ADD COLUMN IF NOT EXISTS overhead_mm integer,
  ADD COLUMN IF NOT EXISTS pit_mm integer,
  ADD COLUMN IF NOT EXISTS car_width_mm integer,
  ADD COLUMN IF NOT EXISTS car_depth_mm integer,
  ADD COLUMN IF NOT EXISTS car_height_mm integer,
  ADD COLUMN IF NOT EXISTS door_width_mm integer,
  ADD COLUMN IF NOT EXISTS door_height_mm integer,
  ADD COLUMN IF NOT EXISTS door_type text,
  ADD COLUMN IF NOT EXISTS manufacturing_standard text;

-- 2) The default matrix every new P&L starts from.
CREATE TABLE IF NOT EXISTS pnl_template_lines (
  uuid                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  line_key             text NOT NULL UNIQUE,
  label                text NOT NULL,
  rule                 text NOT NULL CHECK (rule IN ('amount', 'per_floor', 'per_container', 'percent', 'subtotal')),
  value                numeric(20,8) NOT NULL DEFAULT 0,
  base_keys            text[] NOT NULL DEFAULT '{}',
  multiplier           numeric(12,6) NOT NULL DEFAULT 1,
  include_markup       boolean NOT NULL DEFAULT false,
  financial_code_uuid  uuid REFERENCES financial_codes(uuid) ON DELETE SET NULL,
  sort_order           integer NOT NULL DEFAULT 0,
  is_active            boolean NOT NULL DEFAULT true,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  updated_by           text
);

-- 3) A project's P&L.
CREATE TABLE IF NOT EXISTS project_pnls (
  uuid          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_uuid  uuid NOT NULL UNIQUE REFERENCES projects(project_uuid) ON DELETE CASCADE,
  markup_pct    numeric(8,4) NOT NULL DEFAULT 9.5,
  vat_pct       numeric(8,4) NOT NULL DEFAULT 20,
  round_to      numeric(12,2) NOT NULL DEFAULT 10,
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    text,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    text
);

-- The P&L's own copy of the matrix (editable per project).
CREATE TABLE IF NOT EXISTS project_pnl_lines (
  uuid                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pnl_uuid             uuid NOT NULL REFERENCES project_pnls(uuid) ON DELETE CASCADE,
  line_key             text NOT NULL,
  label                text NOT NULL,
  rule                 text NOT NULL CHECK (rule IN ('amount', 'per_floor', 'per_container', 'percent', 'subtotal')),
  value                numeric(20,8) NOT NULL DEFAULT 0,
  base_keys            text[] NOT NULL DEFAULT '{}',
  multiplier           numeric(12,6) NOT NULL DEFAULT 1,
  include_markup       boolean NOT NULL DEFAULT false,
  financial_code_uuid  uuid REFERENCES financial_codes(uuid) ON DELETE SET NULL,
  sort_order           integer NOT NULL DEFAULT 0,
  UNIQUE (pnl_uuid, line_key)
);

-- Lift groups: identical lifts with one factory price; the P&L's columns.
CREATE TABLE IF NOT EXISTS project_pnl_groups (
  uuid        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pnl_uuid    uuid NOT NULL REFERENCES project_pnls(uuid) ON DELETE CASCADE,
  name        text NOT NULL,
  sort_order  integer NOT NULL DEFAULT 0,
  quantity    integer NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  floors      integer NOT NULL DEFAULT 0,
  containers  numeric(12,6) NOT NULL DEFAULT 0,
  -- per-line value overrides: { "<line_key>": number }
  line_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- lift specification (same names as the jobs columns, plus capacity_kg and is_ff)
  spec        jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- names of the jobs this group registers (e.g. A1-L1, A1-L2)
  job_names   text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_project_pnl_lines_pnl ON project_pnl_lines (pnl_uuid, sort_order);
CREATE INDEX IF NOT EXISTS idx_project_pnl_groups_pnl ON project_pnl_groups (pnl_uuid, sort_order);

ALTER TABLE pnl_template_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_pnls ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_pnl_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_pnl_groups ENABLE ROW LEVEL SECURITY;

-- 4) Seed the template with the lift offer matrix (CALC sheet of the offer workbooks).
INSERT INTO pnl_template_lines (line_key, label, rule, value, base_keys, multiplier, include_markup, financial_code_uuid, sort_order)
SELECT t.line_key, t.label, t.rule, t.value, t.base_keys, t.multiplier, t.include_markup,
       (SELECT fc.uuid FROM financial_codes fc WHERE rtrim(fc.code, '.') = t.fc LIMIT 1), t.sort_order
FROM (VALUES
  ('factory',          'ლიფტების ღირებულება (ქარხნული)', 'amount',        0::numeric,               ARRAY[]::text[], 1::numeric, false, '2.1.1.1',   10),
  ('customs',          'საბაჟო გადასახადი',             'percent',       6,                        ARRAY['factory','transport','terminal'], 1, false, '2.1.1.5', 20),
  ('ei60',             'EI60 >>> E60',                  'per_floor',     -150,                     ARRAY[]::text[], 1, false, '2.1.1.1',   30),
  ('scaffolding',      'ხარაჩოები',                     'amount',        0,                        ARRAY[]::text[], 1, false, '2.1.1.16',  40),
  ('transport',        'ტრანსპორტირება',                'per_container', 9000,                     ARRAY[]::text[], 1, false, '2.1.1.2',   50),
  ('terminal',         'ტერმინალის მომსახურება',        'amount',        100,                      ARRAY[]::text[], 1, false, '2.1.1.5',   60),
  ('rent',             'ბინის ქირა',                    'amount',        0,                        ARRAY[]::text[], 1, false, '2.1.1.7',   70),
  ('install_discount', 'მონტაჟის ფასდაკლება',           'amount',        0,                        ARRAY[]::text[], 1, false, '2.1.1.3.1', 80),
  ('installation',     'მონტაჟი',                       'per_floor',     810,                      ARRAY[]::text[], 1, false, '2.1.1.3.1', 90),
  ('subtotal1',        'ერთეულის ქვეჯამი',              'subtotal',      0,                        ARRAY['factory','customs','ei60','scaffolding','transport','terminal','rent','install_discount','installation'], 1, false, NULL, 100),
  ('overhead',         'ზედნადები',                     'percent',       10,                       ARRAY['subtotal1'], 1, false, '2.1.1.12', 110),
  ('contingency',      'გაუთვალისწინებელი',             'percent',       3,                        ARRAY['subtotal1'], 1, false, '2.1.1.8',  120),
  ('subtotal2',        'ერთეულის ქვეჯამი (ზედნადებით)', 'subtotal',      0,                        ARRAY['subtotal1','overhead','contingency'], 1, false, NULL, 130),
  ('install_bonus',    'მონტაჟის ბონუსი',               'amount',        240.38461538,             ARRAY[]::text[], 1, false, '2.1.1.9',  140),
  ('sales_bonus',      'მოტანის ბონუსი',                'percent',       3,                        ARRAY['subtotal2','install_bonus','service_bonus'], 1.3, true, '2.1.1.10', 150),
  ('service_bonus',    'მომსახურების ბონუსი',           'amount',        312.5,                    ARRAY[]::text[], 1, false, '2.1.1.11', 160)
) AS t(line_key, label, rule, value, base_keys, multiplier, include_markup, fc, sort_order)
ON CONFLICT (line_key) DO NOTHING;
