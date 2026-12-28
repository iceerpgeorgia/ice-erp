-- A bank transaction bound to a salary accrual (payment IDs like NP_..._PRL122026, which exist only in
-- salary_accruals) lost its financial code: this trigger function looked the ID up in payments only and
-- wrote NULL when it found nothing. Ordinary payments behave exactly as before.
CREATE OR REPLACE FUNCTION public.sync_transaction_project_from_payment()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
    BEGIN
      IF NEW.payment_id IS NOT NULL AND NEW.project_uuid IS NULL THEN
        SELECT project_uuid, financial_code_uuid INTO NEW.project_uuid, NEW.financial_code_uuid
        FROM payments
        WHERE payment_id = NEW.payment_id
        LIMIT 1;

        IF NOT FOUND THEN
          SELECT financial_code_uuid INTO NEW.financial_code_uuid
          FROM salary_accruals
          WHERE payment_id = NEW.payment_id
          ORDER BY salary_month DESC
          LIMIT 1;
        END IF;
      END IF;

      RETURN NEW;
    END;
    $function$;
