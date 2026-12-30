import { useRef, useState } from "react";
import useSWR from "swr";
import { Check, Film, FolderOpen, Plus, ShieldOff, X } from "lucide-react";
import { Tooltip } from "@plane/propel/tooltip";
import { CustomMenu } from "@plane/ui";
import { ConfirmationDialog } from "@/components/common/confirmation-dialog";
import { buildArtifactFileUrl } from "@/plane-web/features/media-library/utils/media-artifact-url";
import type { PlayFilm, ProgramAddress, SavedPlayFilm } from "@/services/playbook.service";
import { playbookError, playbookService } from "@/services/playbook.service";
import { assignmentFilmLimit, filmKey } from "./assignment-film-selection";
import { FilmApprovalDialog, FilmThumbnail } from "./film-approval-dialog";
import type { FilmIdentity } from "./film-approval-dialog";
import { FilmField } from "./media-fields";

const filmStatusKey = (address: ProgramAddress, items: PlayFilm[]) => [
  "playbook-film-status",
  address.workspaceSlug,
  address.projectId,
  items.map(filmKey),
];

const iconButton =
  "grid size-8 shrink-0 place-items-center rounded-md text-custom-text-200 hover:bg-custom-background-80 hover:text-custom-text-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-custom-primary-100 disabled:cursor-not-allowed disabled:opacity-50";

export function AssignmentFilm({
  address,
  linked,
  selected,
  onChange,
  disabled,
}: {
  address: ProgramAddress;
  linked: SavedPlayFilm[];
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled: boolean;
}) {
  const [extras, setExtras] = useState<PlayFilm[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [reviewing, setReviewing] = useState<(PlayFilm & FilmIdentity) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revoking, setRevoking] = useState<{ id: string; title: string } | null>(null);
  const filmHeading = useRef<HTMLHeadingElement>(null);
  const suggestions = [...new Map([...linked, ...extras].map((item) => [filmKey(item), item])).values()];
  const status = useSWR(
    suggestions.length ? filmStatusKey(address, suggestions) : null,
    () => playbookService.filmStatus(address, suggestions),
    { dedupingInterval: 0, revalidateOnMount: true, shouldRetryOnError: false }
  );
  const picked = useSWR(
    selected.length ? ["playbook-selected-film", address.workspaceSlug, address.projectId, selected] : null,
    () => playbookService.filmApprovals(address, selected),
    { dedupingInterval: 0, revalidateOnMount: true, shouldRetryOnError: false }
  );
  const waiting = disabled || busy;
  const linkedByKey = new Map(linked.map((clip) => [filmKey(clip), clip]));
  const statusByKey = new Map(status.data?.results.map((item) => [filmKey(item), item]));
  const statusById = new Map(status.data?.results.flatMap((item) => (item.id ? [[item.id, item] as const] : [])));
  const pickedById = new Map(picked.data?.results.map((item) => [item.id, item]));
  const selectedKeys = new Set<string>();
  const identity = (clip: PlayFilm, title?: string): FilmIdentity => {
    const saved = linkedByKey.get(filmKey(clip));
    return {
      title: title ?? saved?.title ?? "Media Library clip",
      thumbnail:
        saved?.available && saved.thumbnail_id
          ? buildArtifactFileUrl({ ...address, packageId: clip.package_id }, saved.thumbnail_id)
          : undefined,
    };
  };
  const pendingApproval = suggestions.filter((item) => statusByKey.get(filmKey(item))?.state === "unapproved").length;
  const limitReached = selected.length >= assignmentFilmLimit;
  const included = selected.map((id, index) => {
    const saved = pickedById.get(id);
    const statusItem = statusById.get(id);
    const item = saved ?? statusItem;
    if (item) selectedKeys.add(filmKey(item));
    return {
      id,
      identity: item ? identity(item, saved?.title || statusItem?.title) : { title: `Selected clip ${index + 1}` },
      unavailable: Boolean(picked.data && !saved?.available),
      canRevoke: Boolean(statusItem?.state === "approved" && status.data?.can_approve),
    };
  });
  const filmSources = suggestions.filter((item) => !selectedKeys.has(filmKey(item)));
  const change = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await Promise.all([status.mutate(), picked.mutate()]);
    } catch (failure) {
      setError(playbookError(failure));
    } finally {
      setBusy(false);
    }
  };
  const revokeMenu = (id: string, title: string) => (
    <Tooltip tooltipContent="Film actions">
      <div>
        <CustomMenu
          ellipsis
          closeOnSelect
          placement="bottom-end"
          buttonClassName={iconButton}
          ariaLabel={`Actions for ${title}`}
        >
          <CustomMenu.MenuItem className="flex items-center gap-2" onClick={() => setRevoking({ id, title })}>
            <ShieldOff className="size-3.5" aria-hidden="true" />
            Revoke approval
          </CustomMenu.MenuItem>
        </CustomMenu>
      </div>
    </Tooltip>
  );
  return (
    <>
      <fieldset disabled={waiting} className="min-w-0 space-y-2 border-t border-custom-border-200 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <h3
            ref={filmHeading}
            tabIndex={-1}
            className="flex items-center gap-1.5 text-sm font-semibold focus:outline-none"
          >
            <Film size={15} aria-hidden="true" /> Film
          </h3>
          <span className="text-xs text-custom-text-200" role="status">
            {selected.length} included
            {pendingApproval > 0 && ` · ${pendingApproval} ${pendingApproval === 1 ? "needs" : "need"} approval`}
          </span>
        </div>
        {(included.length > 0 || filmSources.length > 0) && (
          <ul className="divide-y divide-custom-border-200" aria-label="Film clips">
            {included.map(({ id, identity: clip, unavailable, canRevoke }) => (
              <li key={id} className="flex min-h-12 items-center gap-2 py-2">
                <FilmThumbnail src={clip.thumbnail} className="w-10" />
                <div className="min-w-0 flex-1 break-words text-xs">
                  <p className="font-medium">{clip.title}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-custom-text-200">
                    {!unavailable && <Check className="size-3 shrink-0 text-custom-primary-100" aria-hidden="true" />}
                    {unavailable ? "No longer approved for sharing" : "Included"}
                  </p>
                </div>
                <Tooltip tooltipContent="Remove from assignment">
                  <button
                    className={iconButton}
                    type="button"
                    aria-label={`Remove ${clip.title}`}
                    onClick={() => onChange(selected.filter((item) => item !== id))}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </Tooltip>
                {canRevoke && revokeMenu(id, clip.title)}
              </li>
            ))}
            {filmSources.map((item) => {
              const key = filmKey(item);
              const entry = statusByKey.get(key);
              const id = entry?.state === "approved" ? entry.id : null;
              const clip = identity(item, entry?.title);
              const needsApproval = entry?.state === "unapproved";
              return (
                <li key={key} className="flex min-h-12 items-center gap-2 py-2">
                  <FilmThumbnail src={clip.thumbnail} className="w-10" />
                  <div className="min-w-0 flex-1 break-words text-xs">
                    <p className="font-medium">{clip.title}</p>
                    <p
                      className={`mt-0.5 ${needsApproval ? "text-amber-700 [[data-theme^=dark]_&]:text-amber-300" : "text-custom-text-200"}`}
                    >
                      {id
                        ? limitReached
                          ? "Clip limit reached"
                          : "Not included"
                        : needsApproval
                          ? "Needs approval"
                          : entry?.state === "unavailable"
                            ? "Unavailable for sharing"
                            : status.error
                              ? "Approval status unavailable"
                              : "Checking approval…"}
                    </p>
                  </div>
                  {id && (
                    <Tooltip tooltipContent={limitReached ? "Clip limit reached" : "Include in assignment"}>
                      <span>
                        <button
                          type="button"
                          disabled={limitReached}
                          className={iconButton}
                          aria-label={`Include ${clip.title}`}
                          onClick={() => onChange([...selected, id])}
                        >
                          <Plus size={15} aria-hidden="true" />
                        </button>
                      </span>
                    </Tooltip>
                  )}
                  {id && status.data?.can_approve && revokeMenu(id, clip.title)}
                  {needsApproval && status.data?.can_approve && (
                    <button
                      type="button"
                      className="min-h-8 shrink-0 rounded-md border border-custom-border-300 px-2 text-xs font-medium hover:bg-custom-background-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-custom-primary-100"
                      aria-label={`Review sharing for ${clip.title}`}
                      onClick={() => setReviewing({ ...item, ...clip })}
                    >
                      Review
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <button
          type="button"
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-custom-text-200 hover:bg-custom-background-80 hover:text-custom-text-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-custom-primary-100"
          aria-expanded={browsing}
          onClick={() => setBrowsing(!browsing)}
        >
          <FolderOpen size={14} aria-hidden="true" />
          {browsing ? "Hide Media Library" : "Browse Media Library"}
        </button>
        {browsing && <FilmField address={address} selected={extras} onChange={setExtras} />}
        {(error || status.error || picked.error) && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {error || "Could not verify film approvals."}
          </p>
        )}
      </fieldset>
      {reviewing && (
        <FilmApprovalDialog
          clip={reviewing}
          canInclude={!limitReached}
          onClose={() => setReviewing(null)}
          onApprove={async (reference) => {
            const approved = await playbookService.approveFilm(address, reviewing, reference);
            if (!approved.available) throw new Error("This clip is no longer available for player sharing.");
            if (!limitReached && !selected.includes(approved.id)) onChange([...selected, approved.id]);
            void status
              .mutate(
                (current) =>
                  current && {
                    ...current,
                    results: current.results.map((row) =>
                      filmKey(row) === filmKey(approved)
                        ? { ...row, id: approved.id, title: approved.title, state: "approved" }
                        : row
                    ),
                  }
              )
              .catch(() => undefined);
            setReviewing(null);
            requestAnimationFrame(() => filmHeading.current?.focus());
          }}
        />
      )}
      <ConfirmationDialog
        confirmation={
          revoking && {
            title: "Revoke film approval?",
            description: `Players will lose access to "${revoking.title}", including on previously published cards.`,
            confirmLabel: "Revoke approval",
            onConfirm: () =>
              void change(async () => {
                await playbookService.revokeFilm(address, revoking.id);
                onChange(selected.filter((value) => value !== revoking.id));
              }),
          }
        }
        onClose={() => setRevoking(null)}
      />
    </>
  );
}
