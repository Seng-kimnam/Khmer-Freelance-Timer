BEGIN;

CREATE TABLE public.submitted_timesheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  freelancer_id text NOT NULL REFERENCES public.app_users(clerk_user_id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  file_checksum text NOT NULL,
  checksum_verified boolean NOT NULL,
  csv_content text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT submitted_timesheets_company_freelancer_period_key
    UNIQUE (company_id, freelancer_id, period_start)
);

CREATE INDEX submitted_timesheets_company_period_idx
  ON public.submitted_timesheets(company_id, period_start);

COMMIT;
