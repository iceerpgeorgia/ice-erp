-- Project jobs (decided 2026-12-03): the factory cost of one lift, as stated in the offer.
-- Kept apart from selling_price (the price to the customer).
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS factory_cost NUMERIC(18, 2);
