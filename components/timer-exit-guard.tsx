"use client";

import { useActionState, useCallback, useEffect, useId, useRef, useState } from "react";
import { useClerk } from "@clerk/nextjs";
import { LogOut, Settings, Square, X } from "lucide-react";
import { timerAction } from "@/app/actions/tracker";
import { ActionFeedback, useActionToast } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { initialActionState, type ActionState } from "@/lib/action-state";

export function TimerExitGuard({
  companyId,
  session,
  initials,
}: {
  companyId: string;
  session: { id: string; status: string } | null;
  initials: string;
}) {
  const clerk = useClerk();
  const showToast = useActionToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [signOutPending, setSignOutPending] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const stopAndSignOut = useCallback(async (_state: ActionState, formData: FormData) => {
    let result: ActionState;
    try {
      result = await timerAction(initialActionState, formData);
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? `Could not stop the timer: ${error.message}` : "Could not stop the timer. Please try again.",
      };
    }

    if (!result.ok) return result;

    try {
      window.dispatchEvent(new Event("app:timer-exit-confirmed"));
      await clerk.signOut({ redirectUrl: "/" });
      return result;
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error
          ? `Timer stopped, but sign-out failed: ${error.message}`
          : "Timer stopped, but sign-out failed. Please try again.",
      };
    }
  }, [clerk]);
  const [state, action, pending] = useActionState(stopAndSignOut, initialActionState);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (promptOpen && !dialog.open) dialog.showModal();
    if (!promptOpen && dialog.open) dialog.close();
  }, [promptOpen]);

  async function handleSignOut() {
    setMenuOpen(false);
    if (session?.status === "active") {
      setPromptOpen(true);
      return;
    }

    setSignOutPending(true);
    try {
      await clerk.signOut({ redirectUrl: "/" });
    } catch (error) {
      showToast({
        message: error instanceof Error ? `Could not sign out: ${error.message}` : "Could not sign out. Please try again.",
        ok: false,
      });
      setSignOutPending(false);
    }
  }

  return (
    <div className="timer-exit-control">
      <Button
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        aria-label="Account menu"
        className="timer-exit-trigger"
        disabled={signOutPending}
        onClick={() => setMenuOpen((open) => !open)}
        type="button"
        variant="ghost"
      >
        {initials}
      </Button>
      {menuOpen && (
        <div className="timer-exit-menu" role="menu">
          <button
            onClick={() => {
              setMenuOpen(false);
              clerk.openUserProfile();
            }}
            role="menuitem"
            type="button"
          >
            <Settings size={15} /> Account settings
          </button>
          <button onClick={handleSignOut} role="menuitem" type="button">
            <LogOut size={15} /> Sign out
          </button>
        </div>
      )}
      <dialog
        aria-labelledby={titleId}
        className="stop-timer-dialog"
        onCancel={() => setPromptOpen(false)}
        onClose={() => setPromptOpen(false)}
        ref={dialogRef}
      >
        <div className="stop-timer-dialog-head">
          <span className="stop-timer-icon"><Square size={19} /></span>
          <Button
            aria-label="Keep working"
            onClick={() => setPromptOpen(false)}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <X />
          </Button>
        </div>
        <h2 id={titleId}>Your timer is still running</h2>
        <p>Stop your timer before signing out so your work time is recorded correctly.</p>
        <form action={action}>
          <input name="companyId" type="hidden" value={companyId} />
          <input name="intent" type="hidden" value="stop" />
          <input name="sessionId" type="hidden" value={session?.id ?? ""} />
          <Button className="stop-timer-submit" disabled={pending || !session} type="submit">
            <Square data-icon="inline-start" />
            {pending ? "Stopping timer…" : "Stop timer & sign out"}
          </Button>
          <Button
            className="stop-timer-cancel"
            disabled={pending}
            onClick={() => setPromptOpen(false)}
            type="button"
            variant="outline"
          >
            Keep working
          </Button>
          <ActionFeedback state={state} />
        </form>
      </dialog>
    </div>
  );
}
