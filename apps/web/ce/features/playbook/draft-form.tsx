import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { v4 as uuidv4 } from "uuid";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  Film,
  Image,
  ListOrdered,
  Lock,
  Save,
  Tag,
  Trash2,
  Users,
} from "lucide-react";
import { Tooltip } from "@plane/propel/tooltip";
import { ConfirmationDialog } from "@/components/common/confirmation-dialog";
import type { Confirmation } from "@/components/common/confirmation-dialog";
import type { PlayDraft, PlaybookConfig, ProgramAddress, SavedPlay } from "@/services/playbook.service";
import {
  diagramUrl,
  playbookDraftKey,
  playbookError,
  playbookService,
  playbookStatus,
} from "@/services/playbook.service";
import styles from "./draft-controls.module.css";
import { DraftReview } from "./draft-summary";
import type { DraftContent } from "./draft-summary";
import { getDraftIssues } from "./draft-validation";
import type { DraftField } from "./draft-validation";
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

const steps = [
  { title: "Basics", icon: Tag },
  { title: "Diagram", icon: Image },
  { title: "Who does what", icon: Users },
  { title: "Steps and counters", icon: ListOrdered },
  { title: "Coaching points", icon: BookOpen },
  { title: "Film", icon: Film },
  { title: "Review", icon: ClipboardCheck },
];

const workspaceColumns = "@[46rem]/play-draft:grid-cols-[12rem_minmax(0,68rem)]";

function hydrate(draft: PlayDraft, config: PlaybookConfig): DraftContent {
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
  onCreate: (play: SavedPlay) => void;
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
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [pendingCrops, setPendingCrops] = useState<string[]>([]);
  const scroll = useRef<HTMLDivElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const stepFocus = useRef<{ field?: DraftField } | null>(null);
  const stepHeadingId = useId();
  const createHintId = useId();
  const dirty = JSON.stringify(content) !== acknowledged.current;
  const { workspaceSlug, projectId } = address;
  const { mutate } = useSWRConfig();

  const cacheSavedDraft = useCallback(
    (draft: PlayDraft) => {
      void mutate(playbookDraftKey({ workspaceSlug, projectId }, draft.id), draft, { revalidate: false });
    },
    [mutate, workspaceSlug, projectId]
  );

  const update = (patch: Partial<DraftContent>) => {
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
      cacheSavedDraft(response);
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
  }, [workspaceSlug, projectId, initial.id, cacheSavedDraft]);

  useEffect(() => {
    if (!dirty || busy || conflict || error) return;
    const timeout = window.setTimeout(() => void save().catch(() => undefined), 650);
    return () => window.clearTimeout(timeout);
  }, [busy, conflict, content, dirty, error, save]);

  useEffect(() => {
    const request = stepFocus.current;
    if (!request) return;
    stepFocus.current = null;
    scroll.current?.scrollTo({ top: 0 });
    const field =
      request.field && scroll.current?.querySelector<HTMLElement>(`[data-playbook-field="${request.field}"]`);
    if (field) {
      field.focus({ preventScroll: true });
      (field.closest("label") || field).scrollIntoView({ block: "nearest", inline: "nearest" });
    } else {
      stepHeading.current?.focus({ preventScroll: true });
    }
  }, [step]);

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
  const createAndAssign = () =>
    withSave(async (draft) => onCreate(await playbookService.createPage(address, draft.id, draft.revision)));
  const saveDiagram = (image?: Blob, stepId?: string) =>
    withSave(async (draft) => {
      const result = image
        ? await playbookService.uploadDiagram(address, draft.id, draft.revision, image, stepId)
        : await playbookService.removeDiagram(address, draft.id, draft.revision, stepId);
      server.current = result;
      setSaved(result);
      cacheSavedDraft(result);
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
      cacheSavedDraft(result);
      setConflict(false);
      setError("");
    });
  const basics = content.basics || {};
  const assignments = content.assignments || [];
  const chosenUnit = config.units.find((unit) => unit.id === basics.unit);
  const issues = getDraftIssues(content, config, saved.has_diagram, saved.illustrated_steps);
  const readiness = [0, 1, 2].map((index) => !issues.some((issue) => issue.step === index));
  const createBlocked = issues.length > 0 || busy || conflict;
  const sequenceIncomplete = issues.some((issue) => issue.step === 3);
  const requiredHint = issues.length > 1 ? "Complete the required fields above." : issues[0]?.message;
  const createHint = conflict ? "Reload the saved draft before creating a play." : requiredHint;
  const completed = [
    ...readiness,
    Boolean(
      !sequenceIncomplete &&
        (content.sequence?.some((row) => row.text.trim()) ||
          content.counters?.some((row) => row.if_they?.trim() && row.we?.trim()))
    ),
    Boolean(content.coaching_points?.some((point) => point.trim()) || content.use_when?.some((when) => when.trim())),
    Boolean(content.film?.length),
  ];
  const requiredCount = readiness.filter(Boolean).length;
  const currentStep = steps[step];
  const StepIcon = currentStep.icon;
  const isReview = step === steps.length - 1;
  const draftDiagram = saved.has_diagram ? diagramUrl(address, saved.id, "drafts", saved.revision) : undefined;
  const stepDiagram = (id: string) =>
    saved.illustrated_steps.includes(id) ? diagramUrl(address, saved.id, "drafts", saved.revision, id) : undefined;
  const setCropPending = (id: string, pending: boolean) =>
    setPendingCrops((ids) => (pending ? (ids.includes(id) ? ids : [...ids, id]) : ids.filter((item) => item !== id)));
  const discardCropsThen = (action: () => void, hasPendingCrop = pendingCrops.length > 0) => {
    if (!hasPendingCrop) return action();
    setConfirmation({
      title: "Discard diagram changes?",
      description: "The crop you haven't applied will be lost.",
      confirmLabel: "Discard changes",
      cancelLabel: "Keep editing",
      onConfirm: action,
    });
  };
  const moveToStep = (index: number, field?: DraftField) => {
    if (index === step) return;
    discardCropsThen(() => {
      setPendingCrops([]);
      stepFocus.current = { field };
      setStep(index);
    });
  };

  return (
    <div
      className={`${styles.form} @container/play-draft flex h-full min-h-0 min-w-0 flex-col bg-custom-background-100 text-custom-text-100`}
    >
      <header className="shrink-0 border-b border-custom-border-200">
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2 @[46rem]/play-draft:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              title="Back to Pages"
              aria-label="Back to Pages"
              className={`${buttonClass} size-9 shrink-0 px-0`}
              disabled={busy || conflict}
              onClick={() => discardCropsThen(() => void withSave(async () => onExit()).catch(() => undefined))}
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0">
              <h1 className="break-words text-base font-semibold leading-tight">New play</h1>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-custom-text-200">
                <Lock size={11} className="shrink-0" aria-hidden="true" />
                Private draft
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span role="status" className="flex items-center gap-1.5 text-xs text-custom-text-200">
              <span
                aria-hidden="true"
                className={`size-1.5 shrink-0 rounded-full ${saving || dirty || conflict || error ? "bg-amber-500" : "bg-emerald-500"}`}
              />
              {saving ? "Saving…" : conflict ? "Out of date" : dirty ? "Unsaved changes" : "Draft saved"}
            </span>
            <button
              type="button"
              className={`${buttonClass} px-2`}
              title="Save draft"
              aria-label="Save draft"
              disabled={busy || saving || conflict || (!dirty && !error)}
              onClick={() => void save().catch(() => undefined)}
            >
              <Save size={15} />
              <span className="hidden @[34rem]/play-draft:inline">Save draft</span>
            </button>
          </div>
        </div>
      </header>
      <div ref={scroll} className="min-h-0 flex-1 overflow-auto">
        <div className={`grid w-full items-start px-4 @[46rem]/play-draft:px-6 ${workspaceColumns}`}>
          <div className="border-b border-custom-border-200 py-3 @[46rem]/play-draft:hidden">
            <label className="relative flex items-center gap-3 text-xs font-medium text-custom-text-200">
              <span className="shrink-0">
                Step {step + 1} of {steps.length}
              </span>
              <select
                aria-label="Play form step"
                value={step}
                disabled={busy || discard}
                onChange={(event) => moveToStep(Number(event.target.value))}
                className="playbook-input min-h-9 min-w-0 flex-1 appearance-none rounded-md border border-custom-border-200 bg-custom-background-100 pl-3 pr-8 text-sm font-medium text-custom-text-100"
              >
                {steps.map(({ title }, index) => (
                  <option key={title} value={index}>
                    {title}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-3" />
            </label>
          </div>
          <nav
            aria-label="Play form steps"
            className="sticky top-0 hidden min-w-0 bg-custom-background-100 py-6 pr-4 @[46rem]/play-draft:block"
          >
            <div className="mb-4 grid gap-2 px-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Play setup</p>
                <span className="text-xs tabular-nums text-custom-text-200">{requiredCount}/3 required</span>
              </div>
              <div
                role="progressbar"
                aria-label="Required sections complete"
                aria-valuenow={requiredCount}
                aria-valuemin={0}
                aria-valuemax={3}
                className="grid grid-cols-3 gap-1"
              >
                {readiness.map((complete, index) => (
                  <span
                    key={index}
                    aria-hidden="true"
                    className={`h-1 rounded-full ${complete ? "bg-custom-primary-100" : "bg-custom-background-90"}`}
                  />
                ))}
              </div>
            </div>
            <ol className="grid gap-1">
              {steps.map(({ title }, index) => (
                <li
                  key={title}
                  className={index === 3 || index === 6 ? "mt-2 border-t border-custom-border-200 pt-2" : ""}
                >
                  <button
                    type="button"
                    disabled={busy || discard}
                    aria-label={`${index + 1} ${title}`}
                    aria-current={step === index ? "step" : undefined}
                    className={`group flex min-h-10 w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-sm hover:bg-custom-background-90 ${step === index ? "bg-custom-primary-100/10 font-semibold text-custom-primary-100" : "text-custom-text-200"}`}
                    onClick={() => moveToStep(index)}
                  >
                    <span
                      className={`grid size-6 shrink-0 place-items-center rounded text-xs tabular-nums ${step === index ? "bg-custom-primary-100 text-white" : completed[index] ? "text-custom-primary-100" : "bg-custom-background-90 text-custom-text-200"}`}
                    >
                      {completed[index] ? <Check size={13} aria-hidden="true" /> : index + 1}
                    </span>
                    <span className="min-w-0 flex-1 break-words leading-snug">{title}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <section
            aria-labelledby={stepHeadingId}
            className="min-w-0 border-custom-border-200 pb-7 pt-5 @[46rem]/play-draft:min-h-full @[46rem]/play-draft:border-l @[46rem]/play-draft:px-6 @[46rem]/play-draft:pt-6"
          >
            <div className="mb-5 flex items-center gap-3 border-b border-custom-border-200 pb-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-md bg-custom-primary-100/10 text-custom-primary-100">
                <StepIcon size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="mb-0.5 text-xs font-medium text-custom-text-200">
                  {isReview ? "Final step" : step < 3 ? "Required" : "Optional"}
                </p>
                <h2
                  ref={stepHeading}
                  id={stepHeadingId}
                  tabIndex={-1}
                  className="break-words text-xl font-semibold focus:outline-none"
                >
                  {currentStep.title}
                </h2>
              </div>
            </div>
            {error && (
              <div
                role="alert"
                className="mb-3 flex flex-wrap items-center gap-2 text-sm text-red-600 dark:text-red-400"
              >
                {error}
                {conflict && (
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={busy}
                    onClick={() =>
                      setConfirmation({
                        title: "Reload saved draft?",
                        description: "This will replace your unsaved changes with the latest saved version.",
                        confirmLabel: "Reload draft",
                        onConfirm: () => void reload().catch(() => undefined),
                      })
                    }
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
                    main
                    savedUrl={draftDiagram}
                    onUpload={saveDiagram}
                    onRemove={() => saveDiagram()}
                    onPendingChange={(pending) => setCropPending("main", pending)}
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
                <AssignmentFields
                  rows={assignments}
                  config={config}
                  onChange={(rows) => update({ assignments: rows })}
                />
              )}
              {step === 3 && (
                <>
                  <section className="grid gap-3" aria-label="Sequence steps">
                    <h3 className="text-sm font-semibold">Sequence</h3>
                    {content.sequence?.map((item, index) => (
                      <div key={item.id} className="grid gap-2 border-b border-custom-border-200 pb-3">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                          <TextField
                            label={`Sequence step ${index + 1}`}
                            draftField={`step-text-${index}`}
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
                            onClick={() =>
                              discardCropsThen(() => {
                                setCropPending(item.id, false);
                                update({ sequence: latest.current.sequence?.filter((row) => row.id !== item.id) });
                              }, pendingCrops.includes(item.id))
                            }
                          />
                        </div>
                        <details className="group">
                          <summary
                            className={`${buttonClass} w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
                          >
                            <ChevronRight size={14} aria-hidden="true" className="group-open:rotate-90" />
                            Step diagram (optional)
                          </summary>
                          <div className="mt-2">
                            <DiagramField
                              savedUrl={stepDiagram(item.id)}
                              compact
                              onUpload={(image) => saveDiagram(image, item.id)}
                              onRemove={() => saveDiagram(undefined, item.id)}
                              onPendingChange={(pending) => setCropPending(item.id, pending)}
                            />
                          </div>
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
                    addLabel="Add coaching point"
                    rows={content.coaching_points || []}
                    maxLength={400}
                    onChange={(coaching_points) => update({ coaching_points })}
                  />
                  <TextRows
                    label="Use it when"
                    addLabel="Add situation"
                    rows={content.use_when || []}
                    maxLength={400}
                    onChange={(use_when) => update({ use_when })}
                  />
                </>
              )}
              {step === 5 && (
                <FilmField address={address} selected={content.film || []} onChange={(film) => update({ film })} />
              )}
              {isReview && (
                <>
                  {issues.length > 0 && (
                    <div
                      className="rounded-md bg-custom-background-90 px-3 py-3"
                      role="group"
                      aria-label="Required before creating a play"
                    >
                      <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold">
                        <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-custom-text-200" />
                        Required before creating a play
                      </h3>
                      <ul className="ml-6 grid gap-0.5">
                        {issues.map(({ field, step, message }) => (
                          <li key={field}>
                            <button
                              type="button"
                              className="inline-flex min-h-8 w-fit items-center gap-1 text-left text-sm text-custom-primary-100 underline-offset-4 hover:underline focus-visible:underline"
                              onClick={() => moveToStep(step, field)}
                            >
                              <span>{message}</span>
                              <ChevronRight size={14} aria-hidden="true" className="shrink-0" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <DraftReview
                    content={content}
                    config={config}
                    unit={chosenUnit?.label || basics.unit}
                    diagramUrl={draftDiagram}
                    stepDiagram={stepDiagram}
                    completed={completed}
                    sequenceIncomplete={sequenceIncomplete}
                    onEdit={moveToStep}
                  />
                </>
              )}
            </fieldset>
          </section>
        </div>
      </div>
      <footer className="shrink-0 border-t border-custom-border-200 bg-custom-background-100">
        <div
          className={`flex min-h-16 flex-wrap items-center justify-between gap-2 px-4 py-2 @[46rem]/play-draft:grid @[46rem]/play-draft:justify-start @[46rem]/play-draft:gap-0 @[46rem]/play-draft:px-6 ${workspaceColumns}`}
        >
          {discard ? (
            <div
              className="flex flex-wrap items-center gap-2 text-sm @[46rem]/play-draft:col-span-2"
              role="group"
              aria-label="Confirm discard"
            >
              <span className="font-medium">Discard this draft?</span>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => setDiscard(false)}>
                Cancel
              </button>
              <button
                type="button"
                className={`${buttonClass} playbook-remove`}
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
              aria-label="Discard draft"
              title="Discard draft"
              className={`${buttonClass} justify-self-start`}
              disabled={busy || saving}
              onClick={() => setDiscard(true)}
            >
              <Trash2 size={16} aria-hidden="true" />
              <span className="hidden @[34rem]/play-draft:inline">Discard draft</span>
            </button>
          )}
          {!discard && (
            <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 @[46rem]/play-draft:col-start-2 @[46rem]/play-draft:row-start-1 @[46rem]/play-draft:ml-0 @[46rem]/play-draft:px-6">
              {isReview && createHint && (
                <span id={createHintId} className="sr-only">
                  {createHint}
                </span>
              )}
              <button
                type="button"
                className={buttonClass}
                aria-label="Back"
                title="Back"
                disabled={step === 0 || busy}
                onClick={() => moveToStep(step - 1)}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                <span className="hidden @[34rem]/play-draft:inline">Back</span>
              </button>
              {!isReview ? (
                <button type="button" className={primaryClass} disabled={busy} onClick={() => moveToStep(step + 1)}>
                  Next
                  <ArrowRight size={15} />
                </button>
              ) : (
                <Tooltip disabled={!createHint} tooltipContent={createHint && <span role="tooltip">{createHint}</span>}>
                  <span
                    className={`flex flex-wrap items-center justify-end gap-1.5 ${createHint ? "cursor-not-allowed [&>button]:pointer-events-none" : ""}`}
                  >
                    <button
                      type="button"
                      className={primaryClass}
                      aria-describedby={createHint ? createHintId : undefined}
                      disabled={createBlocked}
                      onClick={() => void createAndAssign().catch(() => undefined)}
                    >
                      Create and assign
                    </button>
                  </span>
                </Tooltip>
              )}
            </div>
          )}
        </div>
      </footer>
      <ConfirmationDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  );
}
