"use client";

import { useActionState } from "react";
import { ArrowRight, BriefcaseBusiness, Users, UserRound } from "lucide-react";
import { createCompanyAction } from "@/app/actions/tracker";
import { initialActionState } from "@/lib/action-state";
import { ActionFeedback } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";

export function CompanySetup({ name }: { name: string }) {
  const [state, action, pending] = useActionState(
    createCompanyAction,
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
          <BriefcaseBusiness size={22} />
        </span>
        <p className="eyebrow">Your next step</p>
        <h1>Bring your workday into focus.</h1>
        <p className="setup-intro">
          Welcome, {name}. Choose how you&apos;ll use Freelancer Timer KH and
          create a workspace that fits.
        </p>
        <form action={action} className="setup-form">
          <fieldset className="role-choice">
            <legend>How will you use Freelancer Timer KH?</legend>
            <label className="role-choice-card">
              <input type="radio" name="role" value="freelancer" required />
              <span className="role-choice-icon">
                <UserRound size={18} />
              </span>
              <span>
                <strong>Freelancer</strong>
                <small>Manage your own projects and track your time.</small>
              </span>
            </label>
            <label className="role-choice-card">
              <input type="radio" name="role" value="manager" required />
              <span className="role-choice-icon">
                <BriefcaseBusiness size={18} />
              </span>
              <span>
                <strong>Business owner</strong>
                <small>Create a team workspace and invite employees.</small>
              </span>
            </label>
          </fieldset>
          <label htmlFor="company-name">Workspace name</label>
          <input
            id="company-name"
            name="name"
            placeholder="e.g. Northstar Studio"
            minLength={2}
            maxLength={80}
            required
          />
          <ActionFeedback state={state} />
          <Button className="form-submit" type="submit" disabled={pending}>
            {pending ? "Creating workspace…" : "Create workspace"}{" "}
            <ArrowRight data-icon="inline-end" />
          </Button>
        </form>
        <div className="setup-divider">
          <span />
          or
          <span />
        </div>
        <p className="invite-link">
          <Users size={17} /> Have an invite? Open the invitation link your
          manager shared.
        </p>
        <p className="setup-footnote">
          Business owners can invite teammates. Freelancer workspaces stay
          focused on your own work.
        </p>
      </div>
    </main>
  );
}
