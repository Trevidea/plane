"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useParams, usePathname } from "next/navigation";
import { Send } from "lucide-react";
import { API_BASE_URL } from "@plane/constants";
import { getRosterIssue, subscribeRosterIssue } from "@plane/logger/diagnostics-browser";
import type { RosterIssue } from "@plane/logger/diagnostics-browser";
import { submissionLabel } from "@/components/profile/diagnostics/model";
import { operationEndpoint } from "@/helpers/workflow-diagnostics";
import { APIService } from "@/services/api.service";
import { AuthService } from "@/services/auth.service";
import { DiagnosticsService } from "@/services/diagnostics.service";

const auth = new AuthService();
class EnrollmentReports extends APIService {
  constructor() {
    super(API_BASE_URL);
  }
}
const service = new EnrollmentReports();
const diagnostics = new DiagnosticsService();
type Incident = {
  id: string;
  reference: string;
  support_reference?: string;
  analysis_status: string;
  submission_status: string;
  can_share: boolean;
};

export function RosterIssueReport() {
  const path = usePathname();
  const params = useParams();
  const workspace = typeof params.workspaceSlug === "string" ? params.workspaceSlug : "";
  const project = typeof params.projectId === "string" ? params.projectId : "";
  const issue = useSyncExternalStore(subscribeRosterIssue, getRosterIssue, () => null);
  const [selected, setSelected] = useState<RosterIssue | null>(null);
  const [incident, setIncident] = useState<Incident | null>(null);
  const [sharing, setSharing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const lastOperation = useRef<string>();
  const operationId = selected?.operationId;
  useEffect(() => {
    if (selected && !dialog.current?.open) dialog.current?.showModal();
  }, [selected]);
  useEffect(() => {
    if (!operationId || !workspace || !project) return;
    const controller = new AbortController();
    void diagnostics
      .operation<{ enabled: boolean; can_report: boolean; sharing_enabled: boolean }>(
        operationEndpoint(workspace, project, "capabilities"),
        undefined,
        controller.signal
      )
      .then((value) => {
        if (!controller.signal.aborted) setSharing(value.enabled && value.can_report && value.sharing_enabled);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSharing(false);
      });
    return () => controller.abort();
  }, [operationId, workspace, project]);
  if (!issue || issue.path !== path) return null;

  const canShare = incident?.can_share ?? sharing;
  const canSend = canShare && (!incident || ["not-submitted", "blocked"].includes(incident.submission_status));

  const submit = async (mode: "save" | "status" | "send") => {
    if (pending.current || !selected || (mode === "send" && !canSend)) return;
    pending.current = true;
    setBusy(true);
    setError("");
    let saved = incident;
    try {
      const { csrf_token } = await auth.requestCSRFToken();
      const update = async (
        body:
          | { mode: "save"; observation: RosterIssue["observation"] }
          | {
              mode: "status" | "send";
              incident_id: string;
            }
      ): Promise<Incident> => {
        const response = await service.post(
          "/api/player/enrollment-diagnostics/",
          { ...body, operation_id: selected.operationId },
          { timeout: 12_000, headers: { "X-CSRFToken": csrf_token } }
        );
        if (!response.data?.incident?.id) throw new Error("No report reference");
        setIncident(response.data.incident);
        return response.data.incident;
      };
      if (!saved && mode !== "status") saved = await update({ mode: "save", observation: selected.observation });
      if (saved && mode === "status") await update({ mode, incident_id: saved.id });
      if (saved && mode === "send" && ["not-submitted", "blocked"].includes(saved.submission_status)) {
        if (!saved.can_share) setError("Report saved locally. Support sharing is unavailable.");
        else await update({ mode, incident_id: saved.id });
      }
    } catch {
      setError(
        mode === "send" && saved
          ? "Your report is saved. Sharing could not be confirmed. You can retry sending the same report."
          : "Reporting is unavailable for this attempt. Your roster operation was not retried."
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="flex items-center gap-1.5 rounded border border-custom-border-200 px-2.5 py-1.5 text-sm"
        onClick={() => {
          if (lastOperation.current !== issue.operationId) {
            setIncident(null);
            setError("");
          }
          lastOperation.current = issue.operationId;
          setSelected(issue);
          setSharing(null);
        }}
      >
        <Send className="size-3.5" aria-hidden /> Report issue
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="roster-issue-title"
        onClose={() => setSelected(null)}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        className="m-auto w-[440px] max-w-[calc(100vw-2rem)] rounded-md border border-custom-border-200 bg-custom-background-100 p-5 text-custom-text-100 backdrop:bg-black/50"
      >
        <h2 id="roster-issue-title" className="font-semibold">
          Report roster issue
        </h2>
        {(!incident || canSend) && (
          <p className="mt-3 text-sm">
            Sharing sends only sanitized diagnostics, not the roster file or account details.
          </p>
        )}
        {incident && (
          <p role="status" className="mt-3 text-sm">
            {incident.support_reference || incident.reference} · Analysis: {incident.analysis_status} ·{" "}
            {error && incident.submission_status === "not-submitted"
              ? "Saved locally"
              : submissionLabel(incident.submission_status)}
          </p>
        )}
        {canShare === false && (!incident || incident.submission_status === "not-submitted") && (
          <p className="mt-3 text-sm">Support sharing is unavailable. Reports can still be saved locally.</p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-500">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2 text-sm">
          <button
            type="button"
            disabled={busy}
            className="rounded border px-3 py-2"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
          {incident ? (
            <button
              type="button"
              disabled={busy}
              className="rounded border px-3 py-2"
              onClick={() => void submit("status")}
            >
              Refresh status
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              className="rounded border px-3 py-2"
              onClick={() => void submit("save")}
            >
              Save locally
            </button>
          )}
          {canSend && (
            <button
              type="button"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded bg-custom-primary-100 px-3 py-2 text-white"
              onClick={() => void submit("send")}
            >
              <Send className="size-4" aria-hidden />
              {incident?.submission_status === "blocked" ? "Retry sending to Support" : "Send to Kanavio Support"}
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}
