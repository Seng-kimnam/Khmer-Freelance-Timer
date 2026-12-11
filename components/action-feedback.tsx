"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, Check, X } from "lucide-react";
import type { ActionState } from "@/lib/action-state";

type ActionToast = {
  id: number;
  message: string;
  ok: boolean;
};

type ActionToastNotice = Omit<ActionToast, "id">;
type ShowActionToast = (notice: ActionToastNotice) => void;

const ActionToastContext = createContext<ShowActionToast | null>(null);

export function ActionFeedback({ state }: { state: ActionState }) {
  const showToast = useContext(ActionToastContext);

  useEffect(() => {
    if (state.message) showToast?.({ message: state.message, ok: state.ok });
  }, [showToast, state]);

  if (!state.message) return null;

  return (
    <p
      aria-hidden="true"
      className={state.ok ? "form-message success" : "form-message error"}
    >
      {state.message}
    </p>
  );
}

export function useActionToast() {
  const showToast = useContext(ActionToastContext);
  if (!showToast) throw new Error("useActionToast must be used within ActionToastProvider.");
  return showToast;
}

export function ActionToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ActionToast | null>(null);
  const nextId = useRef(0);

  const showToast = useCallback<ShowActionToast>((notice) => {
    setToast({ ...notice, id: ++nextId.current });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  return (
    <ActionToastContext.Provider value={showToast}>
      {children}
      {toast && (
        <div className="action-toast-viewport">
          <div
            className={`action-toast ${toast.ok ? "success" : "error"}`}
            key={toast.id}
            role={toast.ok ? "status" : "alert"}
          >
            <span className="action-toast-icon" aria-hidden="true">
              {toast.ok ? <Check size={17} /> : <AlertCircle size={17} />}
            </span>
            <p>{toast.message}</p>
            <button
              aria-label="Dismiss notification"
              className="action-toast-dismiss"
              onClick={() => setToast(null)}
              type="button"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}
    </ActionToastContext.Provider>
  );
}
