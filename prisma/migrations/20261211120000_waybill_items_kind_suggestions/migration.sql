-- Step 6 of waybill item inventory matching ("same kind"), decided 2026-12-11. When steps 1-5 find
-- nothing, Claude suggests the inventory of the same kind of product (any size, brand or model), with
-- the item's own unit only. Suggest only. See lib/waybills/llm-kind-match.ts.
--   inventories.kind: a short English noun phrase naming what the item is ("drill bit", "elbow fitting"),
--     filled by Claude; NULL = not labelled yet.
--   rs_waybills_in_items.inventory_kind_checked_at: when step 6 looked at the item. An item re-queued for
--     steps 4-5 (inventory_llm_checked_at reset) is looked at again once steps 4-5 have run.
ALTER TABLE inventories ADD COLUMN IF NOT EXISTS kind text;
CREATE INDEX IF NOT EXISTS idx_inventories_insider_kind ON inventories (insider_uuid, kind) WHERE is_active;

ALTER TABLE rs_waybills_in_items ADD COLUMN IF NOT EXISTS inventory_kind_checked_at timestamptz;

ALTER TABLE rs_waybills_in_items
  DROP CONSTRAINT IF EXISTS rs_waybills_in_items_inventory_match_method_check,
  ADD CONSTRAINT rs_waybills_in_items_inventory_match_method_check
    CHECK (inventory_match_method IS NULL OR inventory_match_method IN ('exact', 'history', 'fuzzy', 'llm', 'expanded', 'kind'));
