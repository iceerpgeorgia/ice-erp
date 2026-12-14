-- Locks on emitted handovers. 20260608000000_add_handover_emissions declared the first two, but they
-- were missing from the production database (found 2026-12-14), so only the app protected the records.

-- 1. An emitted distribution cannot be changed or deleted (a row not yet emitted can still be emitted).
CREATE OR REPLACE FUNCTION prevent_emitted_record_updates() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.emission_uuid IS NOT NULL THEN
    RAISE EXCEPTION 'This distribution belongs to an emitted handover and cannot be changed (emission %)', OLD.emission_uuid;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION prevent_emitted_record_deletion() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.emission_uuid IS NOT NULL THEN
    RAISE EXCEPTION 'This distribution belongs to an emitted handover and cannot be deleted (emission %)', OLD.emission_uuid;
  END IF;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS prevent_emitted_payments_jobs_update ON payments_jobs;
CREATE TRIGGER prevent_emitted_payments_jobs_update BEFORE UPDATE ON payments_jobs
FOR EACH ROW EXECUTE FUNCTION prevent_emitted_record_updates();

DROP TRIGGER IF EXISTS prevent_emitted_payments_jobs_delete ON payments_jobs;
CREATE TRIGGER prevent_emitted_payments_jobs_delete BEFORE DELETE ON payments_jobs
FOR EACH ROW EXECUTE FUNCTION prevent_emitted_record_deletion();

-- 2. The emission records themselves are permanent.
CREATE OR REPLACE FUNCTION prevent_handover_emission_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'Emitted handovers are permanent: % on % is not allowed', TG_OP, TG_TABLE_NAME;
END $$;

DROP TRIGGER IF EXISTS prevent_handover_emissions_change ON handover_emissions;
CREATE TRIGGER prevent_handover_emissions_change BEFORE UPDATE OR DELETE ON handover_emissions
FOR EACH ROW EXECUTE FUNCTION prevent_handover_emission_change();

DROP TRIGGER IF EXISTS prevent_handover_emission_jobs_change ON handover_emission_jobs;
CREATE TRIGGER prevent_handover_emission_jobs_change BEFORE UPDATE OR DELETE ON handover_emission_jobs
FOR EACH ROW EXECUTE FUNCTION prevent_handover_emission_change();

-- 3. An emitted job stays attached to its project and cannot be removed from the Jobs list.
--    (Deleting the job or project rows is already refused by the foreign keys.)
CREATE OR REPLACE FUNCTION prevent_emitted_job_unbind() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM handover_emission_jobs h
             WHERE h.job_uuid = OLD.job_uuid AND h.project_uuid = OLD.project_uuid)
     AND (TG_OP = 'DELETE' OR NEW.job_uuid <> OLD.job_uuid OR NEW.project_uuid <> OLD.project_uuid) THEN
    RAISE EXCEPTION 'The handover of this job was emitted in this project, so it cannot be detached (job %)', OLD.job_uuid;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS prevent_emitted_job_unbind ON job_projects;
CREATE TRIGGER prevent_emitted_job_unbind BEFORE UPDATE OR DELETE ON job_projects
FOR EACH ROW EXECUTE FUNCTION prevent_emitted_job_unbind();

CREATE OR REPLACE FUNCTION prevent_emitted_job_deactivation() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM handover_emission_jobs h WHERE h.job_uuid = OLD.job_uuid) THEN
    RAISE EXCEPTION 'The handover of this job was emitted, so it cannot be deleted (job %)', OLD.job_uuid;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS prevent_emitted_job_deactivation ON jobs;
CREATE TRIGGER prevent_emitted_job_deactivation BEFORE UPDATE ON jobs
FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION prevent_emitted_job_deactivation();
