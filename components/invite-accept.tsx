"use client";

import { useActionState } from "react";
import { ArrowRight, Check, Users } from "lucide-react";
import { acceptInviteAction } from "@/app/actions/tracker";
import { initialActionState } from "@/lib/action-state";
import { ActionFeedback } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";

export function InviteAccept({
  token,
  email,
}: {
  token: string;
  email: string;
}) {
  const [state, action, pending] = useActionState(
    acceptInviteAction,
    initialActionState,
  );
  return (
    <main className="setup-page">
      <div className="setup-card">
        <a className="brand-lockup" href="/">
          <span className="brand-mark">
            <span />
          </span>
          <span className="brand-name">Freelancer Timer KH</span>
        </a>
        <span className="setup-icon">
          <Users size={22} />
        </span>
        <p className="eyebrow">A place on the team</p>
        <h1>You&apos;re invited.</h1>
        <p className="setup-intro">
          This invitation is for <strong>{email}</strong>. Accept it to join the
          workspace as a team member.
        </p>
        <form action={action} className="setup-form">
          <input type="hidden" name="token" value={token} />
          <ActionFeedback state={state} />
          <Button
            className="form-submit"
            type="submit"
            disabled={pending || state.ok}
          >
            {state.ok
              ? "Invitation accepted"
              : pending
                ? "Joining workspace…"
                : "Accept invitation"}{" "}
            {state.ok ? (
              <Check data-icon="inline-end" />
            ) : (
              <ArrowRight data-icon="inline-end" />
            )}
          </Button>
        </form>
        <p className="setup-footnote">
          Invitation links expire after seven days and can only be used by the
          invited email.
        </p>
      </div>
    </main>
  );
}
