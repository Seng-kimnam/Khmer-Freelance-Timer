ALTER TABLE public.app_users
  ADD COLUMN hourly_rate numeric(10, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.app_users
  ADD CONSTRAINT app_users_hourly_rate_check
  CHECK (hourly_rate >= 0 AND hourly_rate <= 100000);

ALTER TABLE public.memberships
  DROP CONSTRAINT memberships_role_check;

ALTER TABLE public.memberships
  ADD CONSTRAINT memberships_role_check
  CHECK (role IN ('manager', 'employee', 'freelancer'));
