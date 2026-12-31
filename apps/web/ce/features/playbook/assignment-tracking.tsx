"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { draggable, dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import {
  Archive,
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Layers3,
  MoreHorizontal,
  UsersRound,
} from "lucide-react";
import { Dialog, Menu } from "@headlessui/react";
import { Tooltip } from "@plane/propel/tooltip";
import { CustomMenu, EModalWidth, Loader, ModalCore } from "@plane/ui";
import { CoachingCardKanbanDetails } from "@/components/issues/issue-layouts/kanban/coaching-card-details";
import { COACHING_CARD_TYPES } from "@/components/issues/issue-layouts/kanban/coaching-card-types";
import { KanbanColumn } from "@/components/issues/issue-layouts/kanban/column";
import { HeaderGroupByCard } from "@/components/issues/issue-layouts/kanban/headers/group-by-card";
import { beginWorkflow } from "@/helpers/workflow-diagnostics";
import { useProject } from "@/hooks/store/use-project";
import { buildArtifactFileUrl } from "@/plane-web/features/media-library/utils/media-artifact-url";
import type {
  PlayAssignmentStage,
  PlayAssignmentDraftRow,
  PlayBoardCard,
  PlayBoardPage,
  PlayFilm,
  ProgramAddress,
} from "@/services/playbook.service";
import { playAssignmentsKey, playbookError, playbookService } from "@/services/playbook.service";
import { buttonClass, primaryClass } from "./fields";
import { FilmField } from "./media-fields";
import type { PlayAssignmentFilters } from "./routes";
import {
  playAssignmentsPath,
  playbookDetailPath,
  programPagesPath,
  programWorkItemsPath,
  publishedPlayPath,
} from "./routes";

const stages = ["shared", "studied", "practiced", "competition"] as const;
const secondaryStages = ["legacy_verified", "unavailable"] as const;
type CoachStage = "practiced" | "competition";
const nextStage = (stage: PlayAssignmentStage): CoachStage | undefined =>
  stage === "studied" ? "practiced" : stage === "practiced" ? "competition" : undefined;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const formatDate = (value: string) => dateFormat.format(new Date(value.length === 10 ? `${value}T00:00:00` : value));

function stageLabels(sport: string): Record<PlayAssignmentStage, string> {
  const key = sport.trim().toLowerCase();
  const competition = ["basketball", "football", "american football", "baseball", "softball"].includes(key)
    ? "Ran in game"
    : ["soccer", "volleyball", "tennis", "rugby"].includes(key)
      ? "Used in match"
      : "Used in competition";
  return {
    shared: "Shared",
    studied: "Studied",
    practiced: "Practiced",
    competition,
    legacy_verified: "Verified (legacy)",
    unavailable: "Stage unavailable",
  };
}

function filmUrl(address: ProgramAddress, film: PlayFilm) {
  return buildArtifactFileUrl({ ...address, packageId: encodeURIComponent(film.package_id) }, film.artifact_id);
}

function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
      <span>{playbookError(error)}</span>
      <button type="button" className={buttonClass} onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

function PlayCardSkeletons({ draft = false }: { draft?: boolean }) {
  return (
    <div aria-hidden="true" data-play-card-skeleton className="grid gap-2 motion-safe:animate-pulse">
      {[0, 1].map((index) => (
        <div
          key={index}
          className="space-y-2 rounded-md border border-custom-border-200 bg-custom-background-100 px-3 py-2.5"
        >
          <div className="flex justify-between gap-2">
            <Loader.Item width="4.5rem" height="0.75rem" />
            {draft && <Loader.Item width="3.5rem" height="1rem" />}
          </div>
          <Loader.Item width="4rem" height="0.75rem" />
          <Loader.Item width="66%" height="1rem" />
          {!draft && <Loader.Item width="48%" height="0.875rem" />}
          <Loader.Item width="40%" height="0.75rem" />
          <div className="flex gap-2">
            <Loader.Item width="4rem" height="1.25rem" />
            <Loader.Item width="5rem" height="1.25rem" />
          </div>
        </div>
      ))}
    </div>
  );
}

function CompetitionFilmDialog({
  address,
  busy,
  error,
  player,
  onClose,
  onVerify,
}: {
  address: ProgramAddress;
  busy: boolean;
  error?: string;
  player: string;
  onClose: () => void;
  onVerify: (film: PlayFilm) => void;
}) {
  const [selected, setSelected] = useState<PlayFilm[]>([]);
  const film = selected[0];
  return (
    <ModalCore isOpen handleClose={() => !busy && onClose()} width={EModalWidth.LG}>
      <div className="flex max-h-[calc(100dvh-2rem)] min-w-0 flex-col text-custom-text-100">
        <div className="shrink-0 border-b border-custom-border-200 p-4">
          <Dialog.Title as="h2" className="text-base font-semibold">
            Verify on competition film
          </Dialog.Title>
          <p className="mt-1 break-words text-sm text-custom-text-200">{player}</p>
        </div>
        <fieldset disabled={busy} className="min-w-0 flex-1 overflow-y-auto p-4">
          <FilmField address={address} selected={selected} onChange={setSelected} competition />
        </fieldset>
        <div className="grid shrink-0 gap-2 border-t border-custom-border-200 p-4">
          {error && (
            <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {film && (
              <a className={buttonClass} href={filmUrl(address, film)} target="_blank" rel="noreferrer">
                Open film <ExternalLink size={14} />
              </a>
            )}
            <button className={buttonClass} type="button" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button
              className={primaryClass}
              type="button"
              disabled={!film || busy}
              onClick={() => film && onVerify(film)}
            >
              {busy ? "Verifying…" : "Confirm use in competition"}
            </button>
          </div>
        </div>
      </div>
    </ModalCore>
  );
}

function PlayAssignmentCardFrame({
  label,
  cardId,
  cardRef,
  canDrag,
  children,
}: {
  label?: string;
  cardId?: string;
  cardRef?: Ref<HTMLElement>;
  canDrag?: boolean;
  children: ReactNode;
}) {
  return (
    <article
      ref={cardRef}
      aria-label={label}
      data-coaching-card-id={cardId}
      className={`relative rounded-md border border-custom-border-200 bg-custom-background-100 hover:border-custom-border-400${canDrag ? " cursor-grab select-none active:cursor-grabbing" : ""}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-px left-px w-[3px] rounded-l-md"
        style={{ backgroundColor: COACHING_CARD_TYPES.Play.accent }}
      />
      {children}
    </article>
  );
}

function DraftCard({ address, draft }: { address: ProgramAddress; draft: PlayAssignmentDraftRow }) {
  const players = draft.selected_player_count;
  const groups = draft.selected_group_count;
  const selection = players
    ? `${players} ${players === 1 ? "player" : "players"} selected`
    : groups
      ? `${groups} ${groups === 1 ? "group" : "groups"} selected`
      : "No recipients selected";
  const typeClass = COACHING_CARD_TYPES.Play.textClass;
  return (
    <PlayAssignmentCardFrame label={draft.play_name}>
      <Link
        draggable={false}
        href={playbookDetailPath(address, "play", draft.play_id, "assign")}
        className="block rounded-md px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-custom-primary-100"
      >
        <div className="min-w-0 space-y-2 text-xs">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] leading-4">
            <span className={`font-medium ${typeClass}`}>Play</span>
            <span className="ml-auto rounded bg-[#fd9038]/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-[#9a4800] dark:text-[#fd9038]">
              Draft
            </span>
            <ChevronRight size={14} className="shrink-0 text-custom-text-300" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-custom-text-300">
            <Layers3 size={12} className="shrink-0" aria-hidden="true" />
            <span>Playbook</span>
          </div>
          <p className={`break-words text-sm font-semibold leading-5 ${typeClass}`}>{draft.play_name}</p>
          {draft.title !== draft.play_name && (
            <p className="break-words leading-[1.45] text-custom-text-200">Assignment: {draft.title}</p>
          )}
          <p className="flex items-center gap-1.5 text-[11px] text-custom-text-200">
            <UsersRound size={13} className="shrink-0" aria-hidden="true" />
            {selection}
          </p>
          <div className="flex flex-wrap items-center gap-1">
            <span className="rounded border border-custom-border-200 px-2 py-1 text-[10px] text-custom-text-200">
              Edited {formatDate(draft.updated_at)}
            </span>
            {draft.due_date && (
              <span className="inline-flex items-center gap-1.5 rounded border border-custom-border-200 px-2 py-1 text-[10px] text-custom-text-200">
                <CalendarDays size={12} aria-hidden="true" /> Due {formatDate(draft.due_date)}
              </span>
            )}
          </div>
        </div>
      </Link>
    </PlayAssignmentCardFrame>
  );
}

function PlayerCard({
  card,
  address,
  href,
  locked,
  archived,
  onMove,
}: {
  card: PlayBoardCard;
  address: ProgramAddress;
  href: string;
  locked: boolean;
  archived: boolean;
  onMove: (card: PlayBoardCard, stage: CoachStage) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const { getProjectIdentifierById } = useProject();
  const next = archived ? undefined : nextStage(card.stage);
  useEffect(() => {
    if (!ref.current || !next || locked) return;
    return draggable({
      element: ref.current,
      canDrag: ({ input }) => !document.elementFromPoint(input.clientX, input.clientY)?.closest("button"),
      getInitialData: () => ({ playCardId: card.id, destination: next }),
    });
  }, [card.id, locked, next]);

  return (
    <PlayAssignmentCardFrame
      label={card.issue.coaching_card_data?.player?.name || card.issue.name}
      cardId={card.id}
      cardRef={ref}
      canDrag={Boolean(next && !locked)}
    >
      <Link
        draggable={false}
        href={href}
        className={`block rounded-t-md px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-custom-primary-100${next && !locked ? " cursor-[inherit]" : ""}${next === "practiced" ? " pr-11" : ""}`}
      >
        <CoachingCardKanbanDetails
          issue={card.issue}
          projectIdentifier={getProjectIdentifierById(address.projectId)}
          showStageBadge={false}
        />
      </Link>
      {next === "practiced" && (
        <div className="absolute right-2 top-2">
          <Menu as="div" className="relative">
            <Menu.Button
              aria-label={`Actions for ${playPlayer(card)}`}
              title="Play card actions"
              disabled={locked}
              className="grid size-7 place-items-center rounded text-custom-text-200 hover:bg-custom-background-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-custom-primary-100 disabled:opacity-50"
            >
              <MoreHorizontal size={15} aria-hidden="true" />
            </Menu.Button>
            <Menu.Items className="absolute right-0 top-full z-20 mt-1 w-40 rounded-md border border-custom-border-200 bg-custom-background-100 p-1 shadow-custom-shadow-rg focus:outline-none">
              <Menu.Item>
                {({ active }) => (
                  <button
                    type="button"
                    onClick={() => onMove(card, "practiced")}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs ${active ? "bg-custom-background-80" : ""}`}
                  >
                    <Check size={14} aria-hidden="true" />
                    Mark practiced
                  </button>
                )}
              </Menu.Item>
            </Menu.Items>
          </Menu>
        </div>
      )}
      {(card.due_date || next === "competition" || card.competition_film) && (
        <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5 text-xs text-custom-text-200">
          {card.due_date && (
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays size={13} /> Due {formatDate(card.due_date)}
            </span>
          )}
          {next === "competition" && (
            <button
              type="button"
              className={`${buttonClass} ml-auto min-h-7 px-2 py-1 text-xs`}
              disabled={locked}
              onClick={() => onMove(card, next)}
            >
              Verify on film
            </button>
          )}
          {card.competition_film && (
            <a
              className={`${buttonClass} min-h-7 min-w-0 px-2 py-1 text-xs`}
              href={filmUrl(address, card.competition_film)}
              target="_blank"
              rel="noreferrer"
            >
              <Film size={13} className="shrink-0" />
              <span className="break-words">{card.competition_film.title}</span>
            </a>
          )}
        </div>
      )}
    </PlayAssignmentCardFrame>
  );
}

function StageColumn({
  address,
  filters,
  stage,
  label,
  cards,
  count,
  collapsed,
  onCollapse,
  locked,
  archived,
  onDrop,
  onMove,
}: {
  address: ProgramAddress;
  filters: PlayAssignmentFilters;
  stage: PlayAssignmentStage;
  label: string;
  cards: PlayBoardCard[];
  count?: number;
  collapsed: string[];
  onCollapse: (_kind: "group_by" | "sub_group_by", id: string) => void;
  locked: boolean;
  archived: boolean;
  onDrop: (id: string, target: PlayAssignmentStage) => void;
  onMove: (card: PlayBoardCard, stage: CoachStage) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const hidden = collapsed.includes(stage);
  const loading = count === undefined;
  useEffect(() => {
    if (!ref.current || archived || hidden || locked || loading || (stage !== "practiced" && stage !== "competition"))
      return;
    return dropTargetForElements({
      element: ref.current,
      canDrop: ({ source }) => typeof source.data.playCardId === "string" && source.data.destination === stage,
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: ({ source }) => {
        setOver(false);
        if (typeof source.data.playCardId === "string") onDrop(source.data.playCardId, stage);
      },
    });
  }, [archived, hidden, loading, locked, onDrop, stage]);

  return (
    <KanbanColumn
      columnRef={ref}
      id={`play-stage-${stage}`}
      label={label}
      collapsed={hidden}
      className="max-w-[calc(100dvw-3rem)]"
      header={
        <HeaderGroupByCard
          column_id={stage}
          title={label}
          count={count ?? 0}
          loadingCount={loading}
          group_by="state"
          sub_group_by={null}
          issuePayload={{}}
          collapsedGroups={{ group_by: collapsed, sub_group_by: [] }}
          handleCollapsedGroups={onCollapse}
          disableIssueCreation
        />
      }
    >
      <div
        data-play-stage-drop={stage}
        className={`grid min-h-36 flex-1 content-start gap-2 rounded-md ${over ? "bg-custom-primary-100/10 ring-1 ring-inset ring-custom-primary-100/30" : ""}`}
      >
        {loading ? (
          <PlayCardSkeletons />
        ) : cards.length ? (
          cards.map((card) => (
            <PlayerCard
              key={card.id}
              card={card}
              address={address}
              href={publishedPlayPath(address, card.id, filters)}
              locked={locked}
              archived={archived}
              onMove={onMove}
            />
          ))
        ) : (
          <p className="px-2 py-3 text-xs text-custom-text-300">
            {count ? "More cards below" : "No Play cards in this stage."}
          </p>
        )}
      </div>
    </KanbanColumn>
  );
}

function playPlayer(card: PlayBoardCard) {
  return card.issue.coaching_card_data?.player?.name || card.issue.name;
}

function PlayBoard({
  address,
  sport,
  enabled,
  status,
  play,
  assignment,
}: {
  address: ProgramAddress;
  sport?: string | null;
  enabled: boolean;
  status: "active" | "archived";
  play?: string;
  assignment?: string;
}) {
  const rows = useSWRInfinite<PlayBoardPage>(
    (index, previous) =>
      !enabled || (previous && !previous.next)
        ? null
        : [...playAssignmentsKey(address), "board", status, play, assignment, index + 1],
    (key: readonly unknown[]) => playbookService.assignmentBoard(address, status, Number(key.at(-1)), play, assignment),
    { shouldRetryOnError: false, revalidateOnFocus: true }
  );
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [draftPage, setDraftPage] = useState(1);
  const showDrafts = status === "active" && !assignment;
  const drafts = useSWR(
    showDrafts && enabled ? [...playAssignmentsKey(address), "drafts", play, draftPage] : null,
    () => playbookService.assignments(address, "drafts", draftPage, play),
    { shouldRetryOnError: false }
  );
  const draftCount = drafts.data?.count ?? drafts.data?.results.length;
  const draftsLoading = !drafts.data && !drafts.error;
  const toggleColumn = (_kind: "group_by" | "sub_group_by", id: string) => {
    setCollapsed((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };
  const [saving, setSaving] = useState(false);
  const [verify, setVerify] = useState<PlayBoardCard>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const labels = stageLabels(sport ?? "");
  const first = rows.data?.[0];
  const boardDisplay = useRef<ReturnType<typeof beginWorkflow>>(null);
  const { workspaceSlug, projectId } = address;
  useEffect(() => {
    if (!enabled || !assignment) return;
    const operation = beginWorkflow(workspaceSlug, projectId, "coaching-card", "playbook-board-display");
    boardDisplay.current = operation;
    return () => {
      operation?.abandon();
      if (boardDisplay.current === operation) boardDisplay.current = null;
    };
  }, [enabled, workspaceSlug, projectId, assignment, status]);
  useEffect(() => {
    const operation = boardDisplay.current;
    if (!operation || (!first && !rows.error)) return;
    if (!rows.error && first?.results.some((card) => card.publication_id === assignment)) operation.complete();
    else operation.unverified();
    boardDisplay.current = null;
  }, [first, rows.error, assignment, status, enabled]);
  const all = [...new Map(rows.data?.flatMap((page) => page.results.map((card) => [card.id, card] as const))).values()];
  const archived = status === "archived";
  const update = async (card: PlayBoardCard, stage: CoachStage, film?: PlayFilm) => {
    if (saving || archived) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await playbookService.advanceAssignment(address, card.publication_id, card.id, stage, film);
      const confirmation = beginWorkflow(
        address.workspaceSlug,
        address.projectId,
        "coaching-card",
        "playbook-board-sync"
      );
      const updated = await rows
        .mutate(
          (pages) =>
            pages?.map((page) => ({
              ...page,
              counts: {
                ...page.counts,
                [card.stage]: Math.max(0, page.counts[card.stage] - 1),
                [saved.stage]: page.counts[saved.stage] + 1,
              },
              results: page.results.map((item) => (item.id === card.id ? { ...item, ...saved } : item)),
            })),
          { revalidate: false }
        )
        .catch((failure) => {
          confirmation?.unverified();
          throw failure;
        });
      if (updated?.some((page) => page.results.some((item) => item.id === card.id && item.stage === saved.stage)))
        confirmation?.complete();
      else confirmation?.unverified();
      setCollapsed((current) => current.filter((item) => item !== saved.stage));
      setVerify(undefined);
      setNotice(`${playPlayer(card)} moved to ${labels[saved.stage]}.`);
      void rows.mutate();
    } catch (failure) {
      setError(playbookError(failure));
    } finally {
      setSaving(false);
    }
  };
  const onMove = (card: PlayBoardCard, stage: CoachStage) => {
    if (archived || saving || nextStage(card.stage) !== stage) return;
    if (stage === "competition") {
      setError("");
      setVerify(card);
    } else void update(card, stage);
  };
  const onDrop = (id: string, stage: PlayAssignmentStage) => {
    const card = all.find((item) => item.id === id);
    if (card && (stage === "practiced" || stage === "competition")) onMove(card, stage);
  };

  if (!first && rows.error)
    return (
      <div className="px-4 py-5">
        <LoadError error={rows.error} onRetry={() => void rows.mutate()} />
      </div>
    );
  const visibleStages = [...stages, ...secondaryStages.filter((stage) => (first?.counts[stage] ?? 0) > 0)];
  const hasMore = Boolean(rows.data?.at(-1)?.next);
  const showPagesLink = first && !archived && !assignment && !play && !all.length;
  return (
    <section aria-label="Play assignments board" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {first?.assignment && (
        <div className="border-b border-custom-border-200 px-4 py-3 sm:px-6">
          <h1 className="break-words text-base font-semibold">{first.assignment.title}</h1>
          <p className="text-xs text-custom-text-200">
            Sent {formatDate(first.assignment.sent_at)} · {first.assignment.recipient_count}{" "}
            {first.assignment.recipient_count === 1 ? "player" : "players"}
          </p>
        </div>
      )}
      {!first && assignment && (
        <div aria-hidden="true" className="flex h-[62px] items-center border-b border-custom-border-200 px-4 sm:px-6">
          <div className="grid gap-1.5 motion-safe:animate-pulse">
            <Loader.Item width="10rem" height="1rem" />
            <Loader.Item width="7rem" height="0.75rem" />
          </div>
        </div>
      )}
      {error && !verify && (
        <p role="alert" className="px-4 py-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <p role="status" className="sr-only">
        {!first ? "Loading assignments" : notice}
      </p>
      <div className="border-b border-custom-border-200 px-4 py-2 sm:hidden">
        <select
          aria-label="Jump to stage"
          className="w-full rounded-md border border-custom-border-200 bg-custom-background-100 px-2 py-1.5 text-sm text-custom-text-100"
          value=""
          onChange={(event) => {
            const stage = event.target.value;
            const scroller = scroll.current;
            const column = scroller?.querySelector(`#play-stage-${stage}`);
            if (!scroller || !column) return;
            setCollapsed((current) => current.filter((item) => item !== stage));
            scroller.scrollLeft += column.getBoundingClientRect().left - scroller.getBoundingClientRect().left - 16;
          }}
        >
          <option value="" disabled>
            Jump to stage
          </option>
          {showDrafts && <option value="drafted">Drafted{draftCount === undefined ? "" : ` (${draftCount})`}</option>}
          {visibleStages.map((stage) => (
            <option key={stage} value={stage}>
              {labels[stage]}
              {first ? ` (${first.counts[stage]})` : ""}
            </option>
          ))}
        </select>
      </div>
      <div
        ref={scroll}
        className="horizontal-scrollbar vertical-scrollbar min-h-0 min-w-0 flex-1 overflow-auto bg-custom-background-90"
        aria-label="Play stages"
        aria-busy={!first}
        tabIndex={0}
      >
        <div className="flex min-h-full w-max min-w-full items-stretch gap-4 px-4 pb-4 pt-2 sm:px-6">
          {showDrafts && (
            <KanbanColumn
              id="play-stage-drafted"
              label="Drafted"
              collapsed={collapsed.includes("drafted")}
              className="max-w-[calc(100dvw-3rem)]"
              header={
                <HeaderGroupByCard
                  column_id="drafted"
                  title="Drafted"
                  count={draftCount ?? 0}
                  loadingCount={draftsLoading}
                  group_by="state"
                  sub_group_by={null}
                  issuePayload={{}}
                  collapsedGroups={{ group_by: collapsed, sub_group_by: [] }}
                  handleCollapsedGroups={toggleColumn}
                  disableIssueCreation
                />
              }
            >
              <div className="grid min-h-36 content-start gap-2" aria-busy={draftsLoading}>
                {drafts.error ? (
                  <LoadError error={drafts.error} onRetry={() => void drafts.mutate()} />
                ) : !drafts.data ? (
                  <PlayCardSkeletons draft />
                ) : drafts.data.results.length ? (
                  <ul aria-label="Assignment drafts" className="grid gap-2">
                    {drafts.data.results.map(
                      (row) =>
                        "play_id" in row && (
                          <li key={row.id}>
                            <DraftCard address={address} draft={row} />
                          </li>
                        )
                    )}
                  </ul>
                ) : (
                  <p className="px-2 py-3 text-xs text-custom-text-300">No saved assignment drafts.</p>
                )}
                {(drafts.data?.previous || drafts.data?.next) && (
                  <nav className="flex gap-2" aria-label="Assignment draft pages">
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={!drafts.data.previous}
                      aria-label="Previous draft page"
                      onClick={() => setDraftPage((page) => page - 1)}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={!drafts.data.next}
                      aria-label="Next draft page"
                      onClick={() => setDraftPage((page) => page + 1)}
                    >
                      <ChevronRight size={15} />
                    </button>
                  </nav>
                )}
              </div>
            </KanbanColumn>
          )}
          {visibleStages.map((stage) => (
            <StageColumn
              key={stage}
              address={address}
              filters={{ status, assignment, play }}
              stage={stage}
              label={labels[stage]}
              cards={all.filter((card) => card.stage === stage)}
              count={first?.counts[stage]}
              collapsed={collapsed}
              onCollapse={toggleColumn}
              locked={saving || Boolean(verify)}
              archived={archived}
              onDrop={onDrop}
              onMove={onMove}
            />
          ))}
        </div>
      </div>
      {(rows.error || hasMore || showPagesLink) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-custom-border-200 px-4 py-2 sm:px-6">
          {rows.error && <LoadError error={rows.error} onRetry={() => void rows.mutate()} />}
          {hasMore && (
            <button
              type="button"
              className={buttonClass}
              disabled={rows.isValidating}
              onClick={() => void rows.setSize(rows.size + 1)}
            >
              {rows.isValidating ? "Loading cards…" : "Load more cards"}
            </button>
          )}
          {showPagesLink && (
            <Link href={programPagesPath(address)} className={buttonClass}>
              Open Pages
            </Link>
          )}
        </div>
      )}
      {verify && (
        <CompetitionFilmDialog
          address={address}
          player={playPlayer(verify)}
          busy={saving}
          error={error}
          onClose={() => {
            setVerify(undefined);
            setError("");
          }}
          onVerify={(film) => void update(verify, "competition", film)}
        />
      )}
    </section>
  );
}

function usePlayAssignmentView() {
  const params = useSearchParams();
  return {
    status: params.get("status") === "archived" ? "archived" : "active",
    assignment: params.get("assignment") || undefined,
    play: params.get("play") || undefined,
  } as const;
}

export function PlayAssignmentViewActions({ address }: { address: ProgramAddress }) {
  const router = useRouter();
  const { status, assignment, play } = usePlayAssignmentView();
  return (
    <div className="ml-auto flex shrink-0 items-center gap-1.5 py-1">
      {(play || assignment) && (
        <Link className={`${buttonClass} min-h-7 px-2 py-1 text-xs`} href={playAssignmentsPath(address, { status })}>
          Show all cards
        </Link>
      )}
      {status === "archived" ? (
        <div className="flex items-center gap-1.5 sm:gap-2">
          <span className="text-xs font-medium text-custom-text-200">Archived</span>
          <Tooltip tooltipContent="Back to active assignments">
            <Link
              aria-label="Back to active assignments"
              className={`${buttonClass} min-h-7 px-2 py-1 text-xs`}
              href={playAssignmentsPath(address, { play, assignment })}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span className="hidden sm:inline">Back to active</span>
            </Link>
          </Tooltip>
        </div>
      ) : (
        <Tooltip tooltipContent="Play assignment options">
          <div>
            <CustomMenu
              ariaLabel="Play assignment options"
              ellipsis
              placement="bottom-end"
              closeOnSelect
              buttonClassName="size-7 justify-center p-0"
            >
              <CustomMenu.MenuItem
                className="flex items-center gap-2"
                onClick={() => router.push(playAssignmentsPath(address, { status: "archived", play, assignment }))}
              >
                <Archive size={14} aria-hidden="true" />
                View archived assignments
              </CustomMenu.MenuItem>
            </CustomMenu>
          </div>
        </Tooltip>
      )}
    </div>
  );
}

export function PlayAssignmentTracking({
  address,
  sport,
  enabled,
  loading,
}: {
  address: ProgramAddress;
  sport?: string | null;
  enabled: boolean;
  loading?: boolean;
}) {
  const { status, assignment, play } = usePlayAssignmentView();
  if (!enabled && !loading)
    return (
      <div className="grid justify-items-start gap-3 p-4">
        <p role="status" className="text-sm">
          Play assignments are unavailable in this program.
        </p>
        <Link className={buttonClass} href={programWorkItemsPath(address)}>
          Back to Work items
        </Link>
      </div>
    );
  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
      <PlayBoard
        key={`${status}:${play}:${assignment}`}
        address={address}
        sport={sport}
        enabled={enabled}
        status={status}
        play={play}
        assignment={assignment}
      />
    </div>
  );
}
