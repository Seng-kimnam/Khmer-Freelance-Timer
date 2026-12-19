BEGIN;

WITH sessions_to_stop AS (
  SELECT
    session.id,
    GREATEST(
      session.started_at,
      LEAST(COALESCE(session.auto_stop_at, now()), now())
    ) AS stopped_at
  FROM public.work_sessions AS session
  INNER JOIN public.projects AS project
    ON project.id = session.project_id
   AND project.company_id = session.company_id
  INNER JOIN public.memberships AS freelancer_membership
    ON freelancer_membership.company_id = session.company_id
   AND freelancer_membership.clerk_user_id = session.clerk_user_id
   AND freelancer_membership.role = 'freelancer'
  WHERE session.status IN ('active', 'paused')
    AND EXISTS (
      SELECT 1
      FROM public.memberships AS client_membership
      WHERE client_membership.company_id = session.company_id
        AND client_membership.role = 'client'
    )
)
UPDATE public.time_entries AS entry
SET ended_at = GREATEST(entry.started_at, sessions_to_stop.stopped_at)
FROM sessions_to_stop
WHERE entry.session_id = sessions_to_stop.id
  AND entry.ended_at IS NULL;

UPDATE public.work_sessions AS session
SET
  status = 'stopped',
  ended_at = GREATEST(
    session.started_at,
    LEAST(COALESCE(session.auto_stop_at, now()), now())
  )
FROM public.projects AS project
INNER JOIN public.memberships AS freelancer_membership
  ON freelancer_membership.company_id = project.company_id
 AND freelancer_membership.role = 'freelancer'
WHERE session.project_id = project.id
  AND session.company_id = project.company_id
  AND session.clerk_user_id = freelancer_membership.clerk_user_id
  AND session.status IN ('active', 'paused')
  AND EXISTS (
    SELECT 1
    FROM public.memberships AS client_membership
    WHERE client_membership.company_id = session.company_id
      AND client_membership.role = 'client'
  );

DELETE FROM public.project_members AS project_member
USING public.projects AS project, public.memberships AS freelancer_membership
WHERE project_member.project_id = project.id
  AND freelancer_membership.company_id = project.company_id
  AND freelancer_membership.clerk_user_id = project_member.clerk_user_id
  AND freelancer_membership.role = 'freelancer'
  AND EXISTS (
    SELECT 1
    FROM public.memberships AS client_membership
    WHERE client_membership.company_id = project.company_id
      AND client_membership.role = 'client'
  );

COMMIT;
