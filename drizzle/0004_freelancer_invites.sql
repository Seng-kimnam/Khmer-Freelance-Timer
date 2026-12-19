ALTER TABLE public.company_invites
  DROP CONSTRAINT company_invites_role_check;

ALTER TABLE public.company_invites
  ADD CONSTRAINT company_invites_role_check
  CHECK (role IN ('employee', 'freelancer'));
