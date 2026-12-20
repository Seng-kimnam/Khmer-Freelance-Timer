"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileCheck2, FileUp, X } from "lucide-react";
import { submitMonthlyTimesheetAction } from "@/app/actions/tracker";
import { ActionFeedback } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";

const MAX_FILE_SIZE = 800_000;

function formatFileSize(bytes: number) {
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export function SubmitTimesheetForm({ companyId }: { companyId: string }) {
  const router = useRouter();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [state, action, pending] = useActionState(
    submitMonthlyTimesheetAction,
    initialActionState,
  );

  useEffect(() => {
    if (!state.ok) return;
    setSelectedFile(null);
    if (inputRef.current) inputRef.current.value = "";
    router.refresh();
  }, [router, state]);

  function chooseFile(file?: File) {
    if (!file) return false;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setSelectedFile(null);
      setFileError("Choose a CSV file.");
      return false;
    }
    if (file.size > MAX_FILE_SIZE) {
      setSelectedFile(null);
      setFileError("The CSV must be smaller than 800 KB.");
      return false;
    }
    setSelectedFile(file);
    setFileError(null);
    return true;
  }

  function removeFile() {
    setSelectedFile(null);
    setFileError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleDrop(event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (!chooseFile(file) || !inputRef.current || !file) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    inputRef.current.files = transfer.files;
  }

  return (
    <form action={action} className="timesheet-submission-card">
      <input name="companyId" type="hidden" value={companyId} />
      <div className="timesheet-submission-heading">
        <span className="timesheet-submission-icon" aria-hidden="true">
          <FileUp size={19} />
        </span>
        <div>
          <h3>Submit monthly timesheet</h3>
          <p>Send your CSV directly to the client for review.</p>
        </div>
      </div>

      <label
        className={`timesheet-upload-dropzone${selectedFile ? " has-file" : ""}${pending ? " pending" : ""}`}
        htmlFor={inputId}
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleDrop}
      >
        <input
          accept=".csv,text/csv"
          className="timesheet-upload-input"
          disabled={pending}
          id={inputId}
          name="timesheetFile"
          onChange={(event) => chooseFile(event.currentTarget.files?.[0])}
          ref={inputRef}
          required
          type="file"
        />
        {selectedFile ? (
          <FileCheck2 aria-hidden="true" size={22} />
        ) : (
          <FileUp aria-hidden="true" size={22} />
        )}
        <strong>
          {selectedFile ? "CSV ready to submit" : "Choose a CSV or drop it here"}
        </strong>
        <span>Monthly timesheet · up to 800 KB</span>
      </label>

      {selectedFile && (
        <div className="timesheet-selected-file" role="status">
          <FileCheck2 aria-hidden="true" size={16} />
          <span>
            <strong>{selectedFile.name}</strong>
            <small>{formatFileSize(selectedFile.size)}</small>
          </span>
          <Button
            aria-label="Remove selected file"
            disabled={pending}
            onClick={removeFile}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <X />
          </Button>
        </div>
      )}

      {fileError && (
        <p className="timesheet-upload-error" role="alert">
          {fileError}
        </p>
      )}

      <div className="timesheet-submission-footer">
        <p>Submitting again replaces your file for that month.</p>
        <Button disabled={!selectedFile || Boolean(fileError) || pending} type="submit">
          {pending ? "Submitting…" : "Submit timesheet"}
        </Button>
      </div>
      <ActionFeedback state={state} />
    </form>
  );
}
