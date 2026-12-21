import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import { ArrowLeft, ArrowRight, Check, Save } from "lucide-react";
import type {
  PlayDraft,
  PlayDraftContent,
  PlaySequenceStep,
  PlaybookConfig,
  ProgramAddress,
  SavedPlay,
} from "@/services/playbook.service";
import { diagramUrl, playbookError, playbookService, playbookStatus } from "@/services/playbook.service";
import {
  AddButton,
  AssignmentFields,
  BasicsFields,
  Counters,
  RemoveButton,
  TextField,
  TextRows,
  buttonClass,
  primaryClass,
} from "./fields";
import { DiagramField, FilmField } from "./media-fields";

const steps = ["Basics", "Diagram", "Who does what", "Steps and counters", "Coaching points", "Film", "Review"];

type FormContent = Omit<PlayDraftContent, "sequence"> & { sequence?: PlaySequenceStep[] };

function hydrate(draft: PlayDraft, config: PlaybookConfig): FormContent {
  const assignments = draft.content.assignments || [];
  return {
    ...draft.content,
    sequence: draft.content.sequence?.map((step) => (typeof step === "string" ? { id: uuidv4(), text: step } : step)),
    assignments: config.positions.length
      ? config.positions.map(({ id }) => assignments.find((row) => row.position === id) || { position: id })
      : draft.content.assignments,
  };
}

export function DraftForm({
  address,
  config,
  initial,
  onExit,
  onCreate,
}: {
  address: ProgramAddress;
  config: PlaybookConfig;
  initial: PlayDraft;
  onExit: () => void;
  onCreate: (play: SavedPlay, assign: boolean) => void;
}) {
  const [content, setContent] = useState(() => hydrate(initial, config));
  const latest = useRef(content);
  const acknowledged = useRef(JSON.stringify({ ...content, sequence: initial.content.sequence }));
  const server = useRef(initial);
  const pending = useRef<Promise<PlayDraft> | null>(null);
  const [saved, setSaved] = useState(initial);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [discard, setDiscard] = useState(false);
  const dirty = JSON.stringify(content) !== acknowledged.current;
  const { workspaceSlug, projectId } = address;

  const update = (patch: Partial<FormContent>) => {
    const value = { ...latest.current, ...patch };
    latest.current = value;
    setContent(value);
    if (!conflict) setError("");
  };

  const save = useCallback(async () => {
    if (pending.current) await pending.current;
    const payload = latest.current;
    const serialized = JSON.stringify(payload);
    if (serialized === acknowledged.current) return server.current;
    setSaving(true);
    const request = playbookService.saveDraft(
      { workspaceSlug, projectId },
      initial.id,
      server.current.revision,
      payload
    );
    pending.current = request;
    try {
      const response = await request;
      acknowledged.current = serialized;
      server.current = response;
      setSaved(response);
      setError("");
      return response;
    } catch (reason) {
      setError(playbookError(reason));
      setConflict(playbookStatus(reason) === 409);
      throw reason;
    } finally {
      if (pending.current === request) pending.current = null;
      setSaving(false);
    }
  }, [workspaceSlug, projectId, initial.id]);

  useEffect(() => {
    if (!dirty || busy || conflict || error) return;
    const timeout = window.setTimeout(() => void save().catch(() => undefined), 650);
    return () => window.clearTimeout(timeout);
  }, [busy, conflict, content, dirty, error, save]);

  useEffect(() => {
    if (!dirty && !saving && !busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving, busy]);

  const perform = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (reason) {
      setError(playbookError(reason));
      setConflict(playbookStatus(reason) === 409);
      throw new Error(playbookError(reason));
    } finally {
      setBusy(false);
    }
  };
  const withSave = async (action: (draft: PlayDraft) => Promise<void>) => {
    await perform(async () => {
      const result = await save();
      await action(result);
    });
  };
  const create = (assign: boolean) =>
    withSave(async (draft) => onCreate(await playbookService.createPage(address, draft.id, draft.revision), assign));
  const saveDiagram = (image?: Blob, stepId?: string) =>
    withSave(async (draft) => {
      const result = image
        ? await playbookService.uploadDiagram(address, draft.id, draft.revision, image, stepId)
        : await playbookService.removeDiagram(address, draft.id, draft.revision, stepId);
      server.current = result;
      setSaved(result);
      setError("");
    });
  const reload = () =>
    perform(async () => {
      const result = await playbookService.draft(address, initial.id);
      const next = hydrate(result, config);
      server.current = result;
      acknowledged.current = JSON.stringify({ ...next, sequence: result.content.sequence });
      latest.current = next;
      setContent(next);
      setSaved(result);
      setConflict(false);
      setError("");
    });
  const basics = content.basics || {};
  const assignments = content.assignments || [];
  const chosenUnit = config.units.find((unit) => unit.id === basics.unit);
  const positions = assignments.map((row) => row.position?.trim().toLowerCase() || "");
  const readiness = [
    Boolean(
      basics.name?.trim() &&
        basics.unit?.trim() &&
        (!chosenUnit?.categories.length || chosenUnit.categories.includes(basics.category || ""))
    ),
    saved.has_diagram,
    Boolean(
      positions.every(Boolean) &&
        new Set(positions).size === positions.length &&
        assignments.some((row) => !row.not_in_play) &&
        assignments.every((row) => row.not_in_play || row.job?.trim())
    ),
  ];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-custom-border-200 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            title="Back to Playbook"
            aria-label="Back to Playbook"
            className={buttonClass}
            disabled={busy || conflict}
            onClick={() => void withSave(async () => onExit()).catch(() => undefined)}
          >
            <ArrowLeft size={16} />
          </button>
          <div className="min-w-0">
            <h1 className="break-words font-semibold">{basics.name?.trim() || "New play"}</h1>
            <p className="text-xs text-custom-text-300">{config.sport || "Playbook"} · Private draft</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span role="status" className="text-xs text-custom-text-300">
            {saving ? "Saving…" : conflict ? "Out of date" : dirty ? "Unsaved changes" : "Draft saved"}
          </span>
          <button
            type="button"
            className={buttonClass}
            disabled={busy || saving || conflict || (!dirty && !error)}
            onClick={() => void save().catch(() => undefined)}
          >
            <Save size={15} />
            Save draft
          </button>
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-5 sm:px-6 md:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="Play form steps">
          <ol className="grid gap-1">
            {steps.map((title, index) => (
              <li key={title}>
                <button
                  type="button"
                  disabled={busy}
                  aria-current={step === index ? "step" : undefined}
                  className={`flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-sm hover:bg-custom-background-90 ${step === index ? "bg-custom-background-90 font-semibold text-custom-primary-100" : ""}`}
                  onClick={() => setStep(index)}
                >
                  <span className="w-5 shrink-0 text-center tabular-nums">{index + 1}</span>
                  <span className="flex-1">{title}</span>
                  {readiness[index] && <Check size={14} aria-label="Complete" />}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <main className="min-w-0 max-w-3xl border-custom-border-200 md:border-l md:pl-5">
          <h2 className="mb-4 text-lg font-semibold">{steps[step]}</h2>
          {error && (
            <div role="alert" className="mb-3 flex flex-wrap items-center gap-2 text-sm text-red-600 dark:text-red-400">
              {error}
              {conflict && (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Reload the saved draft and discard these unsaved changes?"))
                      void reload().catch(() => undefined);
                  }}
                >
                  Reload saved draft
                </button>
              )}
            </div>
          )}
          <fieldset disabled={busy || discard} className="grid min-w-0 gap-4">
            {step === 0 && (
              <BasicsFields value={basics} config={config} onChange={(value) => update({ basics: value })} />
            )}
            {step === 1 && (
              <>
                <DiagramField
                  savedUrl={saved.has_diagram ? diagramUrl(address, saved.id, "drafts", saved.revision) : undefined}
                  onUpload={saveDiagram}
                  onRemove={() => saveDiagram()}
                />
                <TextField
                  label="Caption (optional)"
                  value={content.diagram_caption}
                  maxLength={400}
                  onChange={(diagram_caption) => update({ diagram_caption })}
                />
              </>
            )}
            {step === 2 && (
              <AssignmentFields rows={assignments} config={config} onChange={(rows) => update({ assignments: rows })} />
            )}
            {step === 3 && (
              <>
                <section className="grid gap-3" aria-label="Sequence steps">
                  {content.sequence?.map((item, index) => (
                    <div key={item.id} className="grid gap-2 border-b border-custom-border-200 pb-3">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                        <TextField
                          label={`Sequence step ${index + 1}`}
                          value={item.text}
                          maxLength={500}
                          area
                          onChange={(text) =>
                            update({
                              sequence: content.sequence?.map((row) => (row.id === item.id ? { ...row, text } : row)),
                            })
                          }
                        />
                        <RemoveButton
                          label={`Remove sequence step ${index + 1}`}
                          onClick={() => update({ sequence: content.sequence?.filter((row) => row.id !== item.id) })}
                        />
                      </div>
                      <details>
                        <summary className="cursor-pointer text-sm">Step diagram (optional)</summary>
                        <DiagramField
                          savedUrl={
                            saved.illustrated_steps.includes(item.id)
                              ? diagramUrl(address, saved.id, "drafts", saved.revision, item.id)
                              : undefined
                          }
                          onUpload={(image) => saveDiagram(image, item.id)}
                          onRemove={() => saveDiagram(undefined, item.id)}
                        />
                      </details>
                    </div>
                  ))}
                  <div>
                    <AddButton
                      disabled={(content.sequence?.length || 0) >= 24}
                      label="Add sequence step"
                      onClick={() => update({ sequence: [...(content.sequence || []), { id: uuidv4(), text: "" }] })}
                    />
                  </div>
                </section>
                <Counters rows={content.counters || []} onChange={(counters) => update({ counters })} />
              </>
            )}
            {step === 4 && (
              <>
                <TextRows
                  label="Coaching point"
                  rows={content.coaching_points || []}
                  maxLength={400}
                  onChange={(coaching_points) => update({ coaching_points })}
                />
                <TextRows
                  label="Use it when"
                  rows={content.use_when || []}
                  maxLength={400}
                  onChange={(use_when) => update({ use_when })}
                />
              </>
            )}
            {step === 5 && (
              <FilmField address={address} selected={content.film || []} onChange={(film) => update({ film })} />
            )}
            {step === 6 && (
              <dl className="divide-y divide-custom-border-200 border-y border-custom-border-200 text-sm">
                {steps.slice(0, -1).map((title, index) => {
                  const selected = [
                    ...readiness,
                    Boolean(
                      content.sequence?.some((row) => row.text.trim()) ||
                        content.counters?.some((r) => r.if_they && r.we)
                    ),
                    Boolean(content.coaching_points?.some(Boolean) || content.use_when?.some(Boolean)),
                    Boolean(content.film?.length),
                  ][index];
                  return (
                    <div key={title} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <dt className="font-medium">{title}</dt>
                      <dd className="flex items-center gap-3">
                        <span>{selected ? "Complete" : index < 3 ? "Required" : "Skipped"}</span>
                        <button
                          type="button"
                          aria-label={`Edit ${title}`}
                          className={buttonClass}
                          onClick={() => setStep(index)}
                        >
                          Edit
                        </button>
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
          </fieldset>
          <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-custom-border-200 pt-4">
            {discard ? (
              <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Confirm discard">
                Discard this draft?
                <button type="button" className={buttonClass} disabled={busy} onClick={() => setDiscard(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className={buttonClass}
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      await playbookService.discardDraft(address, initial.id);
                      onExit();
                    }).catch(() => undefined)
                  }
                >
                  Discard draft
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="text-sm text-red-600 hover:underline dark:text-red-400"
                disabled={busy || saving}
                onClick={() => setDiscard(true)}
              >
                Discard draft
              </button>
            )}
            {!discard && (
              <div className="ml-auto flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonClass}
                  disabled={step === 0 || busy}
                  onClick={() => setStep(step - 1)}
                >
                  Back
                </button>
                {step < 6 ? (
                  <button type="button" className={primaryClass} disabled={busy} onClick={() => setStep(step + 1)}>
                    Next
                    <ArrowRight size={15} />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={!readiness.every(Boolean) || busy || conflict}
                      onClick={() => void create(false).catch(() => undefined)}
                    >
                      Create page
                    </button>
                    <button
                      type="button"
                      className={primaryClass}
                      disabled={!readiness.every(Boolean) || busy || conflict}
                      onClick={() => void create(true).catch(() => undefined)}
                    >
                      Create and assign
                    </button>
                  </>
                )}
              </div>
            )}
          </footer>
        </main>
      </div>
    </div>
  );
}
