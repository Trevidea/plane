import { useMemo, useState } from "react";
import { ChevronDown, PanelsTopLeft, UserRound, X } from "lucide-react";
import { Dialog } from "@headlessui/react";
import type { IRosterPlayer } from "@plane/types";
import { Button, EModalWidth, ModalCore } from "@plane/ui";
import { cn } from "@plane/utils";
import { UserGroupIcon } from "@/components/icons/user-group-icon";
import type { TCustomPlaylist } from "@/services/media-library.service";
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
} from "./create-card-model";
import type { CardContextValues, CardFormValues, CardPriority, CardType } from "./create-card-model";
import { CardClipThumbnail, CreateCardPreview } from "./create-card-preview";
import { CreateCardRosterPicker } from "./create-card-roster-picker";
import { CreateCardScrollArea } from "./create-card-scroll-area";
import type { SgTagRow } from "./types";
import { useCardRosterGroups } from "./use-card-roster-groups";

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
}: Props) => {
  const groups = useMemo(() => buildCardPlaylists(playlists, rows), [playlists, rows]);
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(() => groups[0]?.id ?? null);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [assignmentType, setAssignmentType] = useState<"player" | "group">("player");
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [feedback, setFeedback] = useState("");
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
  const [submitError, setSubmitError] = useState("");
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
  const canSubmit =
    Boolean(onSubmit) &&
    title.trim().length > 0 &&
    totalTags > 0 &&
    (assignmentType !== "group" || !selectedGroupIds.length || (!groupLoading && !groupError && !groupUnavailable)) &&
    !isSubmitting;
  const handleClose = () => {
    if (!isSubmitting) onClose();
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
          if (!canSubmit || !onSubmit) return;
          setIsSubmitting(true);
          setSubmitError("");
          try {
            await onSubmit({
              playerIds: assignmentType === "player" ? selectedPlayers.map((player) => player.id) : [],
              recipientGroups: assignmentType === "group" ? selectedGroups.map((group) => group.assignment) : [],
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
              error && typeof error === "object"
                ? Object.values(error)
                    .flat()
                    .filter((message): message is string => typeof message === "string")
                : [];
            setSubmitError(
              messages[0] || "Unable to send this card. Your selections and feedback are still here; please try again."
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
            disabled={isSubmitting}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-custom-border-200 text-custom-text-300 hover:bg-custom-background-90 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pb-5">
          <div className="grid items-start gap-5 md:grid-cols-[280px_minmax(0,1fr)]">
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
            <div className="min-w-0 space-y-4">
              <fieldset disabled={isSubmitting}>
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
                  onChange={setSelectedPlayerIds}
                  isLoading={isRosterLoading}
                  hasError={hasRosterError}
                  onRetry={onRetryRoster}
                />
              ) : (
                <CreateCardGroupPicker
                  groups={groupOptions.groups}
                  selectedIds={selectedGroupIds}
                  onChange={setSelectedGroupIds}
                  isLoading={groupLoading}
                  hasError={groupError}
                  onRetry={() => {
                    if (hasRosterError) onRetryRoster();
                    void groupOptions.refresh().catch(() => undefined);
                  }}
                  disabled={isSubmitting}
                />
              )}
              <CreateCardContextFields
                value={context}
                initialValue={initialContext}
                onChange={(field, value) => {
                  if (hasCardContextMetadata(initialContext[field])) return;
                  setContextOverrides((current) => ({ ...current, [field]: value }));
                }}
                disabled={isSubmitting}
              />
              <section>
                <label htmlFor="create-card-title" className="text-sm text-custom-text-200">
                  Title <span className="text-red-500">*</span>
                </label>
                <input
                  id="create-card-title"
                  type="text"
                  value={title}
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
                  Feedback
                </label>
                <textarea
                  id="create-card-feedback"
                  value={feedback}
                  onChange={(event) => setFeedback(event.target.value)}
                  placeholder="Add feedback for this session…"
                  className="mt-2 min-h-20 w-full resize-y rounded-lg border border-custom-border-300 bg-custom-background-90 p-3 text-sm text-custom-text-100 outline-none placeholder:text-custom-text-300 focus:border-custom-primary-100"
                />
              </section>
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
                            onClick={() => setExpandedGroupId((current) => (current === group.id ? null : group.id))}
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
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-custom-border-200 px-5 py-3">
          <div className="min-w-0 flex-1 text-[11px] text-custom-text-300">
            <p>
              {assignmentType === "group"
                ? groupName
                  ? `Recipients: ${groupName}`
                  : "No recipients yet. This card will stay in the first stage."
                : selectedPlayers.length
                  ? `Recipients: ${selectedPlayers.map(formatCardPlayer).join(", ")}`
                  : "No recipients yet. This card will stay in the first stage."}
            </p>
            {!onSubmit && (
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
          <div className="flex items-center gap-2">
            <Button
              unstyled
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="rounded-lg border border-custom-border-300 px-3 py-2 text-sm text-custom-text-100 hover:bg-custom-background-90 disabled:opacity-40"
            >
              Cancel
            </Button>
            <Button
              unstyled
              type="submit"
              disabled={!canSubmit}
              aria-describedby={!onSubmit ? "create-card-submit-status" : undefined}
              className="inline-flex items-center gap-2 rounded-lg bg-custom-primary-100 px-3 py-2 text-sm font-medium text-white hover:bg-custom-primary-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <PanelsTopLeft className="h-3.5 w-3.5" />
              {isSubmitting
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
    </ModalCore>
  );
};
