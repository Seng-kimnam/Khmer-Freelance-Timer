BEGIN;

CREATE TABLE public.imported_timesheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  freelancer_id text NOT NULL REFERENCES public.app_users(clerk_user_id) ON DELETE CASCADE,
  imported_by text NOT NULL REFERENCES public.app_users(clerk_user_id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  file_checksum text NOT NULL,
  computed_checksum text NOT NULL,
  checksum_verified boolean NOT NULL,
  report_data jsonb NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT imported_timesheets_company_freelancer_period_key
    UNIQUE (company_id, freelancer_id, period_start)
);

CREATE INDEX imported_timesheets_company_period_idx
  ON public.imported_timesheets(company_id, period_start);

COMMIT;
