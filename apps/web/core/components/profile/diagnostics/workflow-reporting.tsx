"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useParams } from "next/navigation";
import { AlertTriangle, Send, X } from "lucide-react";
import {
  activateWorkflowDiagnostics,
  operationEndpoint,
  playbookWorkflowLabels,
  validWorkflowPolicy,
  WorkflowObserver,
} from "@/helpers/workflow-diagnostics";
import { useUserReadOnly } from "@/hooks/use-user-readonly";
import { DiagnosticsService } from "@/services/diagnostics.service";
import { submissionLabel } from "./model";

const service = new DiagnosticsService();
type Incident = {
  id: string;
  reference: string;
  support_reference?: string;
  submission_status: string;
  analysis_status: string;
  can_share?: boolean;
  support_update?: { update: { status: string } | null } | null;
};
function Notice({ observer, sharing }: { observer: WorkflowObserver; sharing: boolean }) {
  const notice = useSyncExternalStore(observer.subscribe, observer.getSnapshot, () => null);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const [incident, setIncident] = useState<Incident | null>(null),
    [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false),
    latest = useRef(notice?.operation_id);
  latest.current = notice?.operation_id;
  useEffect(() => {
    setOpen(false);
    setIncident(null);
    setError("");
  }, [notice?.operation_id]);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
    return () => {
      if (element.open) element.close();
    };
  }, [open]);
  if (!notice) return null;
  const labels = {
    upload: "Upload",
    playback: "Playback",
    "coaching-card": "Card request",
    "media-finalization": "Media processing",
  };
  const title = `${notice.workflow_step ? playbookWorkflowLabels[notice.workflow_step] : labels[notice.action]} ${notice.status === "completed-late" ? "confirmed after a delay" : notice.status === "failed" ? "reported a failure" : notice.status === "unverified" ? "confirmation is unverified" : notice.action === "upload" ? "progress was delayed" : "is taking longer than expected"}`;
  const canShare = incident?.can_share ?? sharing;
  const canSend = canShare && (!incident || ["not-submitted", "blocked"].includes(incident.submission_status));
  const request = async (mode: "save" | "send" | "status") => {
    if (pending.current || (mode === "send" && !canSend)) return;
    pending.current = true;
    setBusy(true);
    setError("");
    const operation = notice.operation_id;
    const update = async (view: "report" | "incident" | "submit", body?: unknown, id?: string) => {
      const result = await service.operation<{ incident: Incident }>(
        operationEndpoint(observer.workspace, observer.project, view, id),
        body
      );
      if (!result.incident?.id) throw new Error("No report reference");
      if (latest.current === operation) setIncident(result.incident);
      return result.incident;
    };
    let saved = incident;
    try {
      if (!saved && mode !== "status") {
        saved = await update("report", {
          action: notice.action,
          operation_id: operation,
          occurred_at: notice.occurred_at,
          elapsed_ms: observer.elapsed(operation),
          reason: notice.status === "failed" ? "failed" : notice.status === "unverified" ? "manual" : "slow",
          share: false,
        });
      }
      if (latest.current !== operation || !saved) return;
      if (mode === "status") await update("incident", undefined, saved.id);
      if (mode === "send" && ["not-submitted", "blocked"].includes(saved.submission_status)) {
        if (saved.can_share === false) setError("Report saved locally. Support sharing is unavailable.");
        else await update("submit", { consent: true }, saved.id);
      }
    } catch {
      if (latest.current === operation)
        setError(
          mode === "send" && saved
            ? "Your report is saved. Sharing could not be confirmed. You can retry sending the same report."
            : "Report status is unavailable. The operation was not retried."
        );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <aside
        aria-label="Operation confirmation issue"
        className="fixed bottom-5 right-4 z-[90] w-[360px] max-w-[calc(100vw-2rem)] rounded-md border border-amber-500/40 bg-custom-background-100 p-4 text-custom-text-100 shadow-lg"
      >
        <p role="status" className="flex items-start gap-2 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-amber-600" aria-hidden />
          {title}
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={observer.ignore}
            className="rounded border border-custom-border-200 px-3 py-1.5 text-sm"
          >
            Ignore
          </button>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex items-center gap-2 rounded bg-custom-primary-100 px-3 py-1.5 text-sm text-white"
          >
            <Send className="size-3.5" aria-hidden />
            Report issue
          </button>
        </div>
      </aside>
      <dialog
        ref={dialog}
        aria-labelledby="workflow-report-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
          else setOpen(false);
        }}
        onClose={() => setOpen(false)}
        className="m-auto w-[460px] max-w-[calc(100vw-2rem)] rounded-md border border-custom-border-200 bg-custom-background-100 p-5 text-custom-text-100 shadow-xl backdrop:bg-black/50"
      >
        <div className="flex items-center justify-between">
          <h2 id="workflow-report-title" className="text-base font-semibold">
            Report issue
          </h2>
          <button type="button" disabled={busy} onClick={() => setOpen(false)} aria-label="Close report dialog">
            <X className="size-4" />
          </button>
        </div>
        <p className="mt-3 text-sm">
          {title}. Only sanitized diagnostics are included, not video, file names or account details.
        </p>
        {incident ? (
          <div role="status" className="mt-3 text-sm">
            <p>{incident.support_reference || incident.reference}</p>
            <p>
              {error && incident.submission_status === "not-submitted"
                ? "Saved locally"
                : submissionLabel(incident.submission_status)}
            </p>
            <p>Analysis: {incident.analysis_status}</p>
            {incident.support_update?.update ? (
              <p>Support: {incident.support_update.update.status.replaceAll("-", " ")}</p>
            ) : null}
          </div>
        ) : null}
        {!canShare && (!incident || incident.submission_status === "not-submitted") ? (
          <p className="mt-3 text-sm">Support sharing is unavailable. Reports can still be saved locally.</p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 text-sm text-red-500">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setOpen(false)}
            className="rounded border border-custom-border-200 px-3 py-2 text-sm"
          >
            Close
          </button>
          {incident ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void request("status")}
              className="rounded border border-custom-border-200 px-3 py-2 text-sm"
            >
              Refresh status
            </button>
          ) : null}
          {!incident ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void request("save")}
              className="rounded border border-custom-border-200 px-3 py-2 text-sm"
            >
              Save locally
            </button>
          ) : null}
          {canSend ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void request("send")}
              className="inline-flex items-center gap-2 rounded bg-custom-primary-100 px-3 py-2 text-sm text-white"
            >
              <Send className="size-4" aria-hidden />
              {incident?.submission_status === "blocked" ? "Retry sending to Support" : "Send to Kanavio Support"}
            </button>
          ) : null}
        </div>
      </dialog>
    </>
  );
}

export function WorkflowReporting() {
  const params = useParams();
  const readOnly = useUserReadOnly();
  const workspace = typeof params.workspaceSlug === "string" ? params.workspaceSlug : "";
  const project = typeof params.projectId === "string" ? params.projectId : "";
  const [channel, setChannel] = useState<{ observer: WorkflowObserver; sharing: boolean } | null>(null);
  useEffect(() => {
    setChannel(null);
    if (readOnly || !workspace || !project) return;
    const controller = new AbortController();
    let dispose: (() => void) | undefined;
    const endpoint = (view: string) => operationEndpoint(workspace, project, view);
    void service
      .operation<{ enabled: boolean; can_report: boolean; sharing_enabled: boolean; operation_policy?: unknown }>(
        endpoint("capabilities"),
        undefined,
        controller.signal
      )
      .then((capabilities) => {
        if (
          controller.signal.aborted ||
          !capabilities.enabled ||
          !capabilities.can_report ||
          !validWorkflowPolicy(capabilities.operation_policy)
        )
          return;
        const observer = new WorkflowObserver(workspace, project, capabilities.operation_policy, (body) => {
          void service.operation(endpoint("measurement"), body).catch(() => undefined);
        });
        dispose = activateWorkflowDiagnostics(observer);
        const suspend = () => {
          if (document.visibilityState !== "visible" || !navigator.onLine) observer.suspend();
        };
        document.addEventListener("visibilitychange", suspend);
        window.addEventListener("offline", suspend);
        const release = dispose;
        dispose = () => {
          release();
          document.removeEventListener("visibilitychange", suspend);
          window.removeEventListener("offline", suspend);
        };
        setChannel({ observer, sharing: capabilities.sharing_enabled });
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      dispose?.();
    };
  }, [workspace, project, readOnly]);
  return !readOnly && channel?.observer.workspace === workspace && channel.observer.project === project ? (
    <Notice key={`${workspace}/${project}`} observer={channel.observer} sharing={channel.sharing} />
  ) : null;
}
