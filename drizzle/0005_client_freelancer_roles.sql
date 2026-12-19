ALTER TABLE public.memberships
  DROP CONSTRAINT memberships_role_check;

UPDATE public.memberships
SET role = 'client'
WHERE role = 'manager';

UPDATE public.memberships
SET role = 'freelancer'
WHERE role = 'employee';

ALTER TABLE public.memberships
  ADD CONSTRAINT memberships_role_check
  CHECK (role IN ('client', 'freelancer'));

ALTER TABLE public.company_invites
  DROP CONSTRAINT company_invites_role_check;

UPDATE public.company_invites
SET role = 'freelancer'
WHERE role = 'employee';

ALTER TABLE public.company_invites
  ALTER COLUMN role SET DEFAULT 'freelancer';

ALTER TABLE public.company_invites
  ADD CONSTRAINT company_invites_role_check
  CHECK (role IN ('client', 'freelancer'));
