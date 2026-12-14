-- A handover can be emitted for a certified lift that has no payments (decided 2026-12-14). Until now an
-- emission was stored only on payments_jobs, so a lift without distributions could never be emitted.
-- One row per lift of every emission, with or without distributions. cert_date: the certificate date it
-- was emitted for (NULL for emissions made before this table).
CREATE TABLE IF NOT EXISTS handover_emission_jobs (
  emission_uuid uuid NOT NULL REFERENCES handover_emissions(uuid) ON DELETE RESTRICT,
  job_uuid uuid NOT NULL REFERENCES jobs(job_uuid) ON DELETE RESTRICT,
  project_uuid uuid NOT NULL REFERENCES projects(project_uuid) ON DELETE RESTRICT,
  cert_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (emission_uuid, job_uuid, project_uuid)
);
CREATE INDEX IF NOT EXISTS idx_handover_emission_jobs_project_job ON handover_emission_jobs (project_uuid, job_uuid);

-- Not readable through the public Supabase API.
ALTER TABLE handover_emission_jobs ENABLE ROW LEVEL SECURITY;

-- Lifts of the emissions made so far.
INSERT INTO handover_emission_jobs (emission_uuid, job_uuid, project_uuid, created_at)
SELECT emission_uuid, job_uuid, project_uuid, min(emission_date)
FROM payments_jobs
WHERE emission_uuid IS NOT NULL
GROUP BY 1, 2, 3
ON CONFLICT DO NOTHING;
