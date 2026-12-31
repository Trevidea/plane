import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import useSWR from "swr";
import { ChevronDown, PanelsTopLeft, UserRound, UserRoundPlus, X } from "lucide-react";
import { Dialog } from "@headlessui/react";
import type { IRosterPlayer, TCoachingCardGroupAssignment } from "@plane/types";
import { Button, EModalWidth, ModalCore } from "@plane/ui";
import { cn } from "@plane/utils";
import { ConfirmationDialog } from "@/components/common/confirmation-dialog";
import type { Confirmation } from "@/components/common/confirmation-dialog";
import { UserGroupIcon } from "@/components/icons/user-group-icon";
import type { TCustomPlaylist } from "@/services/media-library.service";
import type { PlayAssignmentDraft, PlayAssignmentValues, PlayPublishPayload } from "@/services/playbook.service";
import { CreateCardContextFields } from "./create-card-context-fields";
import { CreateCardGroupPicker } from "./create-card-group-picker";
import {
  buildCardPlaylists,
  CARD_PRIORITY_OPTIONS,
  CARD_TYPE_OPTIONS,
  formatCardDuration,
  formatCardPlayer,
  hasCardContextMetadata,
  getLinkedCardPlayers,
  playDueDateMinimum,
} from "./create-card-model";
import type { CardContextValues, CardFormValues, CardPriority, CardType } from "./create-card-model";
import { CardClipThumbnail, CreateCardPreview } from "./create-card-preview";
import { CreateCardRosterPicker } from "./create-card-roster-picker";
import { CreateCardScrollArea } from "./create-card-scroll-area";
import type { SgTagRow } from "./types";
import { useCardRosterGroups } from "./use-card-roster-groups";

export type PlayRecipientPreview = {
  recipients: { id: string; name: string }[];
  card_count: number;
  recipient_version: string;
};
type PlaySource = {
  id: string;
  revision: number;
  name: string;
  diagram: string;
  unit: string;
  category: string;
  timeZone: string;
  publishBlockedReason?: string;
  initialFilm: string[];
  renderFilm: (selected: string[], onChange: (ids: string[]) => void, disabled: boolean) => ReactNode;
  draft: PlayAssignmentDraft;
  onSaveDraft: (content: PlayAssignmentValues) => Promise<void>;
  onDiscardDraft: () => Promise<void>;
  onPreview: (ids: string[], groups: TCoachingCardGroupAssignment[]) => Promise<PlayRecipientPreview>;
  onPublish: (payload: PlayPublishPayload) => Promise<void>;
};

type Props = {
  workspaceSlug: string;
  projectId: string;
  playlists: TCustomPlaylist[];
  rows: SgTagRow[];
  rosterPlayers: IRosterPlayer[];
  isRosterLoading: boolean;
  hasRosterError: boolean;
  onRetryRoster: () => void;
  onClose: () => void;
  onSubmit?: (values: CardFormValues) => Promise<void>;
  initialContext: CardContextValues;
  playSource?: PlaySource;
};

export const CreateCardModal = ({
  workspaceSlug,
  projectId,
  playlists,
  rows,
  rosterPlayers,
  isRosterLoading,
  hasRosterError,
  onRetryRoster,
  onClose,
  onSubmit,
  initialContext,
  playSource,
}: Props) => {
  const groups = useMemo(() => buildCardPlaylists(playlists, rows), [playlists, rows]);
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(() => groups[0]?.id ?? null);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState(playSource?.draft.content?.player_ids ?? []);
  const [assignmentType, setAssignmentType] = useState<"player" | "group">(
    playSource?.draft.content?.recipient_groups.length ? "group" : "player"
  );
  const [selectedGroupIds, setSelectedGroupIds] = useState(() =>
    (playSource?.draft.content?.recipient_groups ?? []).flatMap((group) =>
      "roster_group_id" in group ? [group.roster_group_id] : [`position:${group.position_group}`]
    )
  );
  const [title, setTitle] = useState(playSource?.draft.content?.title ?? playSource?.name ?? "");
  const [feedback, setFeedback] = useState(playSource?.draft.content?.note ?? "");
  const [dueDate, setDueDate] = useState(playSource?.draft.content?.due_date ?? "");
  const [dateCheckedAt, setDateCheckedAt] = useState(() => new Date());
  const [filmIds, setFilmIds] = useState(
    playSource?.draft.content ? (playSource.draft.content.film_approval_ids ?? []) : (playSource?.initialFilm ?? [])
  );
  const [reviewChangedRecipients, setReviewChangedRecipients] = useState(false);
  const [cardType, setCardType] = useState<CardType>("Correction");
  const [priority, setPriority] = useState<CardPriority>("Standard");
  const [contextOverrides, setContextOverrides] = useState<Partial<CardContextValues>>({});
  const contextValue = (field: keyof CardContextValues) => {
    const sourceValue = initialContext[field];
    return hasCardContextMetadata(sourceValue) ? sourceValue : (contextOverrides[field] ?? sourceValue);
  };
  const context: CardContextValues = {
    sport: contextValue("sport"),
    level: contextValue("level"),
    program: contextValue("program"),
    season: contextValue("season"),
  };
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftNotice, setDraftNotice] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [retryPayload, setRetryPayload] = useState<PlayPublishPayload | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const linkedPlayers = useMemo(() => getLinkedCardPlayers(rosterPlayers), [rosterPlayers]);
  const selectedPlayers = useMemo(
    () => selectedPlayerIds.flatMap((id) => linkedPlayers.find((player) => player.id === id) ?? []),
    [linkedPlayers, selectedPlayerIds]
  );
  const includedPlaylists = useMemo(() => groups.filter((group) => group.clips.length > 0), [groups]);
  const groupOptions = useCardRosterGroups(workspaceSlug, projectId, rosterPlayers, assignmentType === "group");
  const selectedGroups = selectedGroupIds.flatMap((id) => groupOptions.groups.find((group) => group.id === id) ?? []);
  const groupName = assignmentType === "group" ? selectedGroups.map((group) => group.name).join(", ") : "";
  const totalTags = includedPlaylists.reduce((total, group) => total + group.clips.length, 0);
  const groupLoading = isRosterLoading || groupOptions.isLoading;
  const groupError = hasRosterError || Boolean(groupOptions.error);
  const groupUnavailable = selectedGroups.filter((group) => group.playerCount > 0).length !== selectedGroupIds.length;
  const pickedIds = assignmentType === "player" ? selectedPlayers.map((player) => player.id) : [];
  const pickedGroups = assignmentType === "group" ? selectedGroups.map((group) => group.assignment) : [];
  const hasRecipientSelection =
    assignmentType === "player"
      ? pickedIds.length > 0 && !isRosterLoading && !hasRosterError
      : pickedGroups.length > 0 && !groupLoading && !groupError && !groupUnavailable;
  const recipientPreview = useSWR(
    playSource && hasRecipientSelection
      ? [
          "play-assignment-recipients",
          workspaceSlug,
          projectId,
          playSource.id,
          playSource.revision,
          pickedIds,
          pickedGroups,
        ]
      : null,
    playSource ? () => playSource.onPreview(pickedIds, pickedGroups) : null,
    {
      dedupingInterval: 0,
      keepPreviousData: false,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      shouldRetryOnError: false,
    }
  );
  const confirmed =
    hasRecipientSelection && !recipientPreview.isValidating && !recipientPreview.error
      ? recipientPreview.data
      : undefined;
  const recipientLabel = confirmed
    ? `${confirmed.card_count} ${confirmed.card_count === 1 ? "player" : "players"}`
    : null;
  const resetRecipientFeedback = () => {
    if (!playSource) return;
    setReviewChangedRecipients(false);
    setSubmitError("");
  };
  const minimumDueDate = playSource ? playDueDateMinimum(playSource.timeZone, dateCheckedAt) : undefined;
  const dueDateInPast = Boolean(minimumDueDate && dueDate && dueDate < minimumDueDate && !retryPayload);
  const draftValues: PlayAssignmentValues = {
    title: title.trim(),
    note: feedback.trim(),
    due_date: dueDate || null,
    film_approval_ids: filmIds,
    player_ids: assignmentType === "player" ? selectedPlayerIds : [],
    recipient_groups:
      assignmentType === "group"
        ? selectedGroupIds.map((id) =>
            id.startsWith("position:") ? { position_group: id.slice("position:".length) } : { roster_group_id: id }
          )
        : [],
  };
  const draftSnapshot = JSON.stringify(draftValues);
  const [savedSnapshot, setSavedSnapshot] = useState(draftSnapshot);
  const unsavedDraft = Boolean(playSource && draftSnapshot !== savedSnapshot);
  const canSubmit =
    !isSubmitting &&
    !savingDraft &&
    !dueDateInPast &&
    (Boolean(retryPayload) ||
      ((playSource ? Boolean(confirmed?.card_count) : Boolean(onSubmit) && totalTags > 0) &&
        !playSource?.publishBlockedReason &&
        title.trim().length > 0 &&
        (assignmentType !== "group" ||
          !selectedGroupIds.length ||
          (!groupLoading && !groupError && !groupUnavailable))));
  const handleClose = () => {
    if (isSubmitting || savingDraft || confirmation) return;
    if (retryPayload || unsavedDraft) {
      setConfirmation({
        title: retryPayload ? "Close without checking publish?" : "Close without saving?",
        description: retryPayload
          ? "This assignment may already have been published. Retry the publish to check whether the cards were created."
          : "Changes since your last save will be lost.",
        confirmLabel: retryPayload ? "Close assignment" : "Close without saving",
        cancelLabel: "Keep editing",
        onConfirm: onClose,
      });
      return;
    }
    onClose();
  };
  const checkDueDate = () => {
    if (!playSource || !dueDate || retryPayload) return true;
    const now = new Date();
    setDateCheckedAt(now);
    return dueDate >= playDueDateMinimum(playSource.timeZone, now);
  };
  const saveDraft = async () => {
    if (!playSource || isSubmitting || savingDraft || retryPayload || !checkDueDate()) return;
    setSavingDraft(true);
    setDraftNotice("");
    setSubmitError("");
    try {
      await playSource.onSaveDraft(draftValues);
      setSavedSnapshot(draftSnapshot);
      setDraftNotice("Draft saved");
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Unable to save this draft.");
    } finally {
      setSavingDraft(false);
    }
  };
  const discardDraft = async () => {
    if (!playSource || isSubmitting || savingDraft || retryPayload) return;
    setSavingDraft(true);
    try {
      await playSource.onDiscardDraft();
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Unable to discard this draft.");
      setSavingDraft(false);
    }
  };

  return (
    <ModalCore
      isOpen
      handleClose={handleClose}
      width={EModalWidth.XXXXL}
      backdropClassName="bg-black/55 backdrop-blur-[8px]"
      className="border border-custom-border-300 ring-1 ring-white/15 shadow-[0_24px_80px_rgba(0,0,0,0.55)]"
    >
      <form
        className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!checkDueDate() || !canSubmit) return;
          setIsSubmitting(true);
          setSubmitError("");
          try {
            if (playSource) {
              const payload =
                retryPayload ??
                (confirmed && {
                  player_ids: pickedIds,
                  recipient_groups: pickedGroups,
                  preview_player_ids: confirmed.recipients.map((player) => player.id),
                  recipient_version: confirmed.recipient_version,
                  assignment_draft_revision: playSource.draft.revision,
                  assignment_draft_id: playSource.draft.id,
                  title: title.trim(),
                  note: feedback.trim(),
                  due_date: dueDate || null,
                  film_approval_ids: filmIds,
                });
              if (!payload) return;
              setRetryPayload(payload);
              try {
                await playSource.onPublish(payload);
                onClose();
              } catch (error) {
                if (error instanceof PlayPublishRejected) {
                  const refreshed = await recipientPreview.mutate().catch(() => undefined);
                  setRetryPayload(null);
                  if (refreshed && refreshed.recipient_version !== payload.recipient_version) {
                    setReviewChangedRecipients(true);
                    return;
                  }
                }
                throw error;
              }
              return;
            }
            if (!onSubmit) return;
            await onSubmit({
              playerIds: pickedIds,
              recipientGroups: pickedGroups,
              context,
              title: title.trim(),
              feedback: feedback.trim(),
              cardType,
              priority,
              playlists: includedPlaylists.map((group) => ({
                id: group.id,
                clipIds: group.clips.map((clip) => clip.id),
              })),
            });
            onClose();
          } catch (error) {
            const messages =
              playSource && error instanceof Error
                ? [error.message]
                : error && typeof error === "object"
                  ? Object.values(error)
                      .flat()
                      .filter((message): message is string => typeof message === "string")
                  : [];
            setSubmitError(
              messages[0] ||
                (playSource
                  ? "Unable to assign this play."
                  : "Unable to send this card. Your selections and feedback are still here; please try again.")
            );
          } finally {
            setIsSubmitting(false);
          }
        }}
      >
        <div className="flex shrink-0 items-center justify-between px-5 pb-3 pt-4">
          <Dialog.Title as="h2" className="text-xl font-semibold text-custom-text-100">
            Create Card
          </Dialog.Title>
          <Button
            unstyled
            type="button"
            aria-label="Close create card"
            onClick={handleClose}
            disabled={isSubmitting || savingDraft}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-custom-border-200 text-custom-text-300 hover:bg-custom-background-90 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pb-5">
          <div className="grid items-start gap-5 md:grid-cols-[280px_minmax(0,1fr)]">
            {playSource ? (
              <aside className="min-w-0 space-y-2 md:border-r md:border-custom-border-200 md:pr-5">
                <span className="rounded border border-custom-border-200 px-2 py-0.5 text-xs font-semibold">Play</span>
                <p className="break-words font-semibold">{playSource.name}</p>
                <p className="break-words text-xs text-custom-text-300">
                  {[playSource.unit, playSource.category].filter(Boolean).join(" · ")}
                </p>
                {/* The authenticated Playbook image is served by the API, not the public optimizer. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={playSource.diagram}
                  alt="Attached play diagram"
                  className="max-h-52 w-full rounded object-contain"
                />
                {playSource.renderFilm(filmIds, setFilmIds, isSubmitting || savingDraft || Boolean(retryPayload))}
              </aside>
            ) : (
              <CreateCardPreview
                players={selectedPlayers}
                groupName={groupName}
                playlists={includedPlaylists}
                title={title}
                feedback={feedback}
                cardType={cardType}
                priority={priority}
                context={context}
              />
            )}
            <div className="min-w-0 space-y-4">
              <fieldset disabled={isSubmitting || savingDraft || Boolean(retryPayload)}>
                <legend className="text-sm text-custom-text-200">Assign to</legend>
                <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-custom-border-300 bg-custom-background-90 p-2">
                  <label className="min-w-0 cursor-pointer">
                    <input
                      type="radio"
                      name="card-assignment"
                      value="player"
                      checked={assignmentType === "player"}
                      onChange={() => {
                        setAssignmentType("player");
                        setSelectedGroupIds([]);
                        resetRecipientFeedback();
                      }}
                      className="peer sr-only"
                    />
                    <span className="flex min-h-9 items-center justify-center gap-2 rounded-md border border-transparent px-3 py-2 text-sm text-custom-text-200 transition-colors hover:bg-custom-background-80 peer-checked:border-custom-primary-100 peer-checked:bg-custom-primary-10 peer-checked:text-custom-primary-100 peer-focus-visible:ring-2 peer-focus-visible:ring-custom-primary-100 peer-disabled:cursor-not-allowed peer-disabled:opacity-40">
                      <UserRound aria-hidden="true" className="h-4 w-4 shrink-0" />
                      Player
                    </span>
                  </label>
                  <label className="min-w-0 cursor-pointer">
                    <input
                      type="radio"
                      name="card-assignment"
                      value="group"
                      checked={assignmentType === "group"}
                      onChange={() => {
                        setAssignmentType("group");
                        setSelectedPlayerIds([]);
                        resetRecipientFeedback();
                      }}
                      className="peer sr-only"
                    />
                    <span className="flex min-h-9 items-center justify-center gap-2 rounded-md border border-transparent px-3 py-2 text-sm text-custom-text-200 transition-colors hover:bg-custom-background-80 peer-checked:border-custom-primary-100 peer-checked:bg-custom-primary-10 peer-checked:text-custom-primary-100 peer-focus-visible:ring-2 peer-focus-visible:ring-custom-primary-100 peer-disabled:cursor-not-allowed peer-disabled:opacity-40">
                      <UserGroupIcon className="size-4 shrink-0" />
                      Group
                    </span>
                  </label>
                </div>
              </fieldset>
              {assignmentType === "player" ? (
                <CreateCardRosterPicker
                  players={linkedPlayers}
                  selectedPlayers={selectedPlayers}
                  onChange={(ids) => {
                    if (playSource && (isSubmitting || savingDraft || retryPayload)) return;
                    setSelectedPlayerIds(ids);
                    resetRecipientFeedback();
                  }}
                  isLoading={isRosterLoading || Boolean(retryPayload) || (Boolean(playSource) && isSubmitting)}
                  hasError={hasRosterError}
                  onRetry={onRetryRoster}
                />
              ) : (
                <CreateCardGroupPicker
                  groups={groupOptions.groups}
                  selectedIds={selectedGroupIds}
                  onChange={(ids) => {
                    setSelectedGroupIds(ids);
                    resetRecipientFeedback();
                  }}
                  isLoading={groupLoading}
                  hasError={groupError}
                  onRetry={() => {
                    if (hasRosterError) onRetryRoster();
                    void groupOptions.refresh().catch(() => undefined);
                  }}
                  disabled={isSubmitting || savingDraft || Boolean(retryPayload)}
                />
              )}
              {playSource && hasRecipientSelection && !retryPayload && (
                <div className="space-y-2 text-xs text-custom-text-200">
                  {recipientPreview.isValidating && (
                    <div role="status">
                      <span className="sr-only">Checking recipients</span>
                      <div
                        aria-hidden="true"
                        className="h-3 w-28 rounded bg-custom-background-80 motion-safe:animate-pulse"
                      />
                    </div>
                  )}
                  {!recipientPreview.isValidating && recipientPreview.error && (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <p role="alert" className="text-red-600 dark:text-red-400">
                        {recipientPreview.error instanceof Error
                          ? recipientPreview.error.message
                          : "Unable to check recipients."}
                      </p>
                      <Button
                        unstyled
                        type="button"
                        onClick={() => void recipientPreview.mutate().catch(() => undefined)}
                        className="text-custom-primary-100 hover:underline"
                      >
                        Retry
                      </Button>
                    </div>
                  )}
                  {confirmed && reviewChangedRecipients && (
                    <p role="alert" className="font-medium">
                      Recipients changed. Review the updated list before assigning.
                    </p>
                  )}
                  {confirmed && (assignmentType === "group" || reviewChangedRecipients) && (
                    <details
                      key={confirmed.recipient_version}
                      className="group"
                      open={reviewChangedRecipients || undefined}
                    >
                      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded py-1 font-medium hover:text-custom-text-100 focus-visible:ring-1 focus-visible:ring-custom-primary-100 [&::-webkit-details-marker]:hidden">
                        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 -rotate-90 group-open:rotate-0" />
                        View recipients ({confirmed.card_count})
                      </summary>
                      <ul
                        aria-label="Assignment recipients"
                        className="max-h-32 space-y-1 overflow-y-auto overscroll-contain border-l border-custom-border-200 pl-3"
                      >
                        {confirmed.recipients.map((player) => (
                          <li key={player.id} className="break-words">
                            {player.name}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              )}
              {!playSource && (
                <CreateCardContextFields
                  value={context}
                  initialValue={initialContext}
                  onChange={(field, value) => {
                    if (hasCardContextMetadata(initialContext[field])) return;
                    setContextOverrides((current) => ({ ...current, [field]: value }));
                  }}
                  disabled={isSubmitting}
                />
              )}
              <section>
                <label htmlFor="create-card-title" className="text-sm text-custom-text-200">
                  Title <span className="text-red-500">*</span>
                </label>
                <input
                  id="create-card-title"
                  type="text"
                  value={title}
                  readOnly={savingDraft || Boolean(retryPayload) || (Boolean(playSource) && isSubmitting)}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="e.g. Red-zone footwork review"
                  maxLength={255}
                  required
                  autoFocus
                  className="mt-2 h-10 w-full rounded-lg border border-custom-border-300 bg-custom-background-90 px-3 text-sm text-custom-text-100 outline-none placeholder:text-custom-text-300 focus:border-custom-primary-100"
                />
              </section>
              <section>
                <label htmlFor="create-card-feedback" className="text-sm text-custom-text-200">
                  {playSource ? "Coaching note (optional)" : "Feedback"}
                </label>
                <textarea
                  id="create-card-feedback"
                  value={feedback}
                  maxLength={playSource ? 5000 : undefined}
                  readOnly={savingDraft || Boolean(retryPayload) || (Boolean(playSource) && isSubmitting)}
                  onChange={(event) => setFeedback(event.target.value)}
                  placeholder={playSource ? undefined : "Add feedback for this session…"}
                  className="mt-2 min-h-20 w-full resize-y rounded-lg border border-custom-border-300 bg-custom-background-90 p-3 text-sm text-custom-text-100 outline-none placeholder:text-custom-text-300 focus:border-custom-primary-100"
                />
              </section>
              {playSource ? (
                <div>
                  <label htmlFor="create-card-due-date" className="block text-sm text-custom-text-200">
                    Due date (optional)
                  </label>
                  <input
                    id="create-card-due-date"
                    type="date"
                    min={minimumDueDate}
                    value={dueDate}
                    aria-invalid={dueDateInPast || undefined}
                    aria-describedby={dueDateInPast ? "create-card-due-date-error" : undefined}
                    readOnly={savingDraft || Boolean(retryPayload) || isSubmitting}
                    onFocus={() => setDateCheckedAt(new Date())}
                    onChange={(event) => {
                      setDateCheckedAt(new Date());
                      setDueDate(event.target.value);
                    }}
                    className="mt-2 block w-full rounded border border-custom-border-300 bg-custom-background-90 px-3 py-2"
                  />
                  {dueDateInPast && (
                    <p
                      id="create-card-due-date-error"
                      role="alert"
                      className="mt-1 text-xs text-red-600 dark:text-red-400"
                    >
                      Due date must be today or later.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <fieldset>
                    <legend className="text-sm text-custom-text-200">Card Type</legend>
                    <div className="mt-2 flex flex-wrap gap-2 rounded-lg border border-custom-border-300 bg-custom-background-90 p-2">
                      {CARD_TYPE_OPTIONS.map((option) => (
                        <label key={option} className="cursor-pointer">
                          <input
                            type="radio"
                            name="card-type"
                            value={option}
                            checked={cardType === option}
                            onChange={() => setCardType(option)}
                            className="peer sr-only"
                          />
                          <span className="inline-flex rounded-md border border-custom-border-300 px-3 py-1.5 text-xs text-custom-text-300 transition-colors peer-checked:border-custom-primary-100 peer-checked:bg-custom-primary-10 peer-checked:text-custom-primary-100 peer-focus-visible:ring-2 peer-focus-visible:ring-custom-primary-100">
                            {option}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend className="text-sm text-custom-text-200">Priority</legend>
                    <div className="mt-2 flex flex-wrap gap-2 rounded-lg border border-custom-border-300 bg-custom-background-90 p-2">
                      {CARD_PRIORITY_OPTIONS.map((option) => (
                        <label key={option} className="cursor-pointer">
                          <input
                            type="radio"
                            name="card-priority"
                            value={option}
                            checked={priority === option}
                            onChange={() => setPriority(option)}
                            className="peer sr-only"
                          />
                          <span className="inline-flex rounded-md border border-custom-border-300 px-3 py-1.5 text-xs text-custom-text-300 transition-colors peer-checked:border-custom-primary-100 peer-checked:bg-custom-primary-10 peer-checked:text-custom-primary-100 peer-focus-visible:ring-2 peer-focus-visible:ring-custom-primary-100">
                            {option}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <section aria-label="Play Context">
                    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <h3 className="text-sm text-custom-text-200">Play Context</h3>
                        <span className="text-[11px] text-custom-text-300">playlists & tags included in this card</span>
                      </div>
                      <span className="text-[11px] text-custom-text-300" aria-live="polite">
                        {totalTags} tags
                      </span>
                    </div>
                    <div className="space-y-2">
                      {groups.map((group) => {
                        const isCollapsed = expandedGroupId !== group.id;
                        const listId = `card-playlist-clips-${group.id}`;
                        return (
                          <div
                            key={group.id}
                            className="overflow-hidden rounded-lg border border-custom-border-300 bg-custom-background-90"
                          >
                            <div className="flex min-h-10 items-center gap-2 px-3">
                              <Button
                                unstyled
                                type="button"
                                onClick={() =>
                                  setExpandedGroupId((current) => (current === group.id ? null : group.id))
                                }
                                aria-expanded={!isCollapsed}
                                aria-controls={listId}
                                className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left"
                              >
                                <span className="truncate text-sm text-custom-text-100" title={group.name}>
                                  {group.name}
                                </span>
                                <span className="shrink-0 text-[11px] text-custom-text-300">
                                  <span className="text-custom-primary-100">{group.clips.length}</span> tag
                                  {group.clips.length === 1 ? "" : "s"}
                                </span>
                                <ChevronDown
                                  className={cn(
                                    "ml-auto h-3.5 w-3.5 shrink-0 text-custom-text-300 transition-transform",
                                    isCollapsed && "-rotate-90"
                                  )}
                                />
                              </Button>
                            </div>
                            <CreateCardScrollArea
                              id={listId}
                              hidden={isCollapsed}
                              className="max-h-[min(38dvh,360px)] border-t border-custom-border-200"
                              message="Scroll for more tags"
                              refreshKey={`${group.clips.length}:${isCollapsed}`}
                            >
                              {group.clips.length ? (
                                group.clips.map((clip) => (
                                  <div
                                    key={clip.key}
                                    className="flex items-center gap-2 py-2 pl-5 pr-3 hover:bg-custom-background-80 sm:pl-8"
                                  >
                                    <CardClipThumbnail clip={clip} className="h-9 w-14" />
                                    <span className="min-w-0 flex-1">
                                      <span
                                        className="block truncate text-xs uppercase text-custom-text-100"
                                        title={clip.title}
                                      >
                                        {clip.title}
                                      </span>
                                      <span className="mt-0.5 flex flex-wrap items-center gap-x-1 text-[10px] text-custom-text-200">
                                        {[clip.team, clip.detail].filter(Boolean).join(" | ")}
                                        {clip.result && <span className="text-custom-primary-100">{clip.result}</span>}
                                        {clip.secondaryDetail && <span> | {clip.secondaryDetail}</span>}
                                      </span>
                                    </span>
                                    <span
                                      className="shrink-0 text-[11px] tabular-nums text-custom-text-300"
                                      title={clip.timecode}
                                    >
                                      {formatCardDuration(clip.durationSeconds)}
                                    </span>
                                  </div>
                                ))
                              ) : (
                                <p className="px-3 py-4 text-xs text-custom-text-300">
                                  No saved tags are available for this playlist.
                                </p>
                              )}
                            </CreateCardScrollArea>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-custom-border-200 px-5 py-3">
          <div
            className={cn(
              "min-w-0 text-[11px] text-custom-text-300",
              playSource ? "basis-full sm:flex-1 sm:basis-0" : "flex-1"
            )}
          >
            {playSource ? (
              <div id="create-card-submit-status">
                {playSource.publishBlockedReason && <p role="status">{playSource.publishBlockedReason}</p>}
                {retryPayload && submitError && <p>Retry this publish to confirm whether the cards were created.</p>}
                {(unsavedDraft || draftNotice) && <p role="status">{unsavedDraft ? "Unsaved changes" : draftNotice}</p>}
              </div>
            ) : (
              <p>
                {assignmentType === "group"
                  ? groupName
                    ? `Recipients: ${groupName}`
                    : "No recipients yet. This card will stay in the first stage."
                  : selectedPlayers.length
                    ? `Recipients: ${selectedPlayers.map(formatCardPlayer).join(", ")}`
                    : "No recipients yet. This card will stay in the first stage."}
              </p>
            )}
            {!onSubmit && !playSource && (
              <p id="create-card-submit-status" className="mt-1">
                Creating coaching cards is not available yet.
              </p>
            )}
            {submitError && (
              <p role="alert" className="mt-1 text-red-500">
                {submitError}
              </p>
            )}
          </div>
          <div className={cn("flex flex-wrap items-center gap-2", playSource && "ml-auto justify-end")}>
            {playSource && (
              <>
                {playSource.draft.revision > 0 && (
                  <Button
                    type="button"
                    variant="link-neutral"
                    size="sm"
                    disabled={isSubmitting || savingDraft || Boolean(retryPayload)}
                    onClick={() =>
                      setConfirmation({
                        title: "Discard assignment draft?",
                        description: "The saved draft and any unsaved changes will be deleted.",
                        confirmLabel: "Discard draft",
                        onConfirm: () => void discardDraft(),
                      })
                    }
                  >
                    Discard draft
                  </Button>
                )}
                <Button
                  type="button"
                  variant="neutral-primary"
                  size="sm"
                  disabled={isSubmitting || savingDraft || Boolean(retryPayload) || dueDateInPast}
                  onClick={() => void saveDraft()}
                >
                  {savingDraft ? "Saving…" : "Save draft"}
                </Button>
              </>
            )}
            <Button
              unstyled
              type="button"
              onClick={handleClose}
              disabled={isSubmitting || savingDraft}
              className="rounded-lg border border-custom-border-300 px-3 py-2 text-sm text-custom-text-100 hover:bg-custom-background-90 disabled:opacity-40"
            >
              Cancel
            </Button>
            <Button
              unstyled
              type="submit"
              disabled={!canSubmit}
              aria-describedby={playSource || !onSubmit ? "create-card-submit-status" : undefined}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg bg-custom-primary-100 px-3 py-2 text-sm font-medium text-white hover:bg-custom-primary-200 disabled:cursor-not-allowed disabled:opacity-50",
                playSource && "min-w-40 justify-center"
              )}
            >
              {playSource ? (
                <UserRoundPlus aria-hidden="true" className="size-3.5 shrink-0" />
              ) : (
                <PanelsTopLeft className="h-3.5 w-3.5" />
              )}
              {playSource
                ? isSubmitting
                  ? "Assigning…"
                  : retryPayload
                    ? "Retry publish"
                    : recipientLabel
                      ? `Assign to ${recipientLabel}`
                      : "Assign play"
                : isSubmitting
                  ? "Saving…"
                  : groupName
                    ? `Save & Send to ${selectedGroups.length > 1 ? `${selectedGroups.length} groups` : groupName}`
                    : selectedPlayers.length
                      ? `Save & Send to ${selectedPlayers.length} Player${selectedPlayers.length === 1 ? "" : "s"}`
                      : "Save Card"}
            </Button>
          </div>
        </div>
      </form>
      <ConfirmationDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </ModalCore>
  );
};

export class PlayPublishRejected extends Error {}
