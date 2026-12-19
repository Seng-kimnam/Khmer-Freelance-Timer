ALTER TABLE public.memberships
  ADD COLUMN weekly_hour_limit_minutes integer;

ALTER TABLE public.memberships
  ADD CONSTRAINT memberships_weekly_hour_limit_check
  CHECK (
    weekly_hour_limit_minutes IS NULL
    OR (
      weekly_hour_limit_minutes >= 0
      AND weekly_hour_limit_minutes <= 10080
      AND weekly_hour_limit_minutes % 15 = 0
    )
  );

ALTER TABLE public.work_sessions
  ADD COLUMN auto_stop_at timestamptz;

ALTER TABLE public.work_sessions
  ADD COLUMN weekly_limit_week_start date;

ALTER TABLE public.time_entries
  ADD COLUMN auto_stop_at timestamptz;

CREATE TABLE public.time_activity_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  recipient_user_id text NOT NULL REFERENCES public.app_users(clerk_user_id) ON DELETE CASCADE,
  actor_user_id text NOT NULL REFERENCES public.app_users(clerk_user_id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('started', 'stopped')),
  event_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX time_activity_alerts_recipient_company_event_idx
  ON public.time_activity_alerts(recipient_user_id, company_id, event_at);

CREATE TABLE public.period_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  clerk_user_id text NOT NULL REFERENCES public.app_users(clerk_user_id) ON DELETE CASCADE,
  period_type text NOT NULL CHECK (period_type IN ('weekly', 'monthly')),
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  summary text NOT NULL,
  total_seconds integer NOT NULL CHECK (total_seconds >= 0),
  entries_snapshot jsonb NOT NULL,
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'approved', 'disputed')),
  reviewed_by text REFERENCES public.app_users(clerk_user_id) ON DELETE SET NULL,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT period_reports_company_user_period_key
    UNIQUE (company_id, clerk_user_id, period_type, period_start)
);

CREATE INDEX period_reports_company_period_idx
  ON public.period_reports(company_id, period_start, status);
