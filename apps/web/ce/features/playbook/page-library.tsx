"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { BookOpen, ChevronLeft, ChevronRight, Link, Pencil, UserRoundPlus } from "lucide-react";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Tooltip } from "@plane/propel/tooltip";
import { CustomMenu, Loader } from "@plane/ui";
import { copyUrlToClipboard } from "@plane/utils";
import { ListItem, ListLayout } from "@/components/core/list";
import type { ProgramAddress } from "@/services/playbook.service";
import { playbookError, playbookService } from "@/services/playbook.service";
import { playbookDetailPath } from "./routes";

export function NewPlayButton({ address }: { address: ProgramAddress }) {
  const router = useRouter();
  const [opening, setOpening] = useState(false);

  async function createDraft() {
    if (opening) return;
    setOpening(true);
    try {
      const draft = await playbookService.createDraft(address);
      router.push(playbookDetailPath(address, "draft", draft.id));
    } catch (error) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not open New play", message: playbookError(error) });
      setOpening(false);
    }
  }

  return (
    <Button variant="primary" size="sm" disabled={opening} loading={opening} onClick={createDraft}>
      {opening ? "Opening…" : "New play"}
    </Button>
  );
}

function PlayRowActions({
  address,
  id,
  name,
  canEdit,
}: {
  address: ProgramAddress;
  id: string;
  name: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const href = playbookDetailPath(address, "play", id);

  async function copyLink() {
    try {
      await copyUrlToClipboard(href);
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Link copied", message: "Play link copied to clipboard." });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not copy link", message: "Open the play and copy its URL." });
    }
  }

  const itemClass = "flex items-center gap-2";
  return (
    <Tooltip tooltipContent="Play actions">
      <div>
        <CustomMenu
          placement="bottom-end"
          ellipsis
          closeOnSelect
          ariaLabel={`Actions for ${name}`}
          buttonClassName="focus-visible:ring-1 focus-visible:ring-custom-primary-100"
        >
          <CustomMenu.MenuItem
            className={itemClass}
            onClick={() => router.push(playbookDetailPath(address, "play", id, "assign"))}
          >
            <UserRoundPlus className="size-3" aria-hidden="true" />
            Assign play
          </CustomMenu.MenuItem>
          <CustomMenu.MenuItem className={itemClass} onClick={() => void copyLink()}>
            <Link className="size-3" aria-hidden="true" />
            Copy link
          </CustomMenu.MenuItem>
          {canEdit && (
            <CustomMenu.MenuItem
              className={itemClass}
              onClick={() => router.push(playbookDetailPath(address, "play", id, "edit"))}
            >
              <Pencil className="size-3" aria-hidden="true" />
              Edit
            </CustomMenu.MenuItem>
          )}
        </CustomMenu>
      </div>
    </Tooltip>
  );
}

type PlayPageListRowProps = { name: string; id: string; address: ProgramAddress } & (
  | { draft: true; canEdit?: never }
  | { draft?: false; canEdit: boolean }
);

export function PlayPageListRow({ name, address, id, draft, canEdit }: PlayPageListRowProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  return (
    <ListItem
      parentRef={rowRef}
      title={name}
      itemLink={playbookDetailPath(address, draft ? "draft" : "play", id)}
      className="flex-row py-0"
      leftElementClassName="min-w-0 flex-1"
      actionItemContainerClassName="w-auto flex-nowrap"
      actionableItems={!draft && <PlayRowActions address={address} id={id} name={name} canEdit={canEdit} />}
      prependTitleElement={<BookOpen className="size-4 text-custom-text-300" aria-hidden="true" />}
      appendTitleElement={
        <span
          className="rounded bg-custom-background-90 px-2 py-1 text-xs text-custom-text-200"
          title={draft ? "Private play draft" : "Play · visible to Program staff"}
        >
          {draft ? "Draft" : "Play"}
        </span>
      }
    />
  );
}

export function PlayDraftList({ address }: { address: ProgramAddress }) {
  const { workspaceSlug, projectId } = address;
  const [page, setPage] = useState(1);
  const drafts = useSWR(
    ["playbook-drafts", workspaceSlug, projectId, page],
    () => playbookService.drafts(address, page),
    {
      revalidateOnMount: true,
      shouldRetryOnError: false,
    }
  );

  return (
    <section aria-label="Draft plays list" className="min-h-0 flex-1 overflow-y-auto">
      {drafts.error ? (
        <div className="flex items-center gap-3 px-page-x py-4 text-sm">
          <p role="alert">{playbookError(drafts.error)}</p>
          <Button variant="neutral-primary" size="sm" onClick={() => void drafts.mutate()}>
            Retry
          </Button>
        </div>
      ) : !drafts.data ? (
        <>
          <p role="status" className="sr-only">
            Loading play drafts
          </p>
          <div aria-hidden="true" className="motion-safe:animate-pulse">
            {["42%", "32%", "38%"].map((width) => (
              <div
                key={width}
                className="flex min-h-[52px] items-center gap-4 border-b border-custom-border-200 px-page-x"
              >
                <Loader.Item className="shrink-0" width="1rem" height="1rem" />
                <Loader.Item width={`min(${width}, 16rem)`} height="1rem" />
                <Loader.Item className="ml-auto shrink-0" width="2.75rem" height="1.5rem" />
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          {drafts.data?.results.length ? (
            <ListLayout>
              {drafts.data.results.map((draft) => (
                <PlayPageListRow
                  key={draft.id}
                  name={draft.name || "Untitled play"}
                  address={address}
                  id={draft.id}
                  draft
                />
              ))}
            </ListLayout>
          ) : (
            <p role="status" className="px-page-x py-4 text-sm">
              No play drafts.
            </p>
          )}
          {(page > 1 || drafts.data?.next) && (
            <div className="flex items-center gap-2 px-page-x py-3">
              <Button
                variant="neutral-primary"
                size="sm"
                aria-label="Previous page"
                title="Previous page"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={16} />
              </Button>
              <span className="text-sm text-custom-text-300">Page {page}</span>
              <Button
                variant="neutral-primary"
                size="sm"
                aria-label="Next page"
                title="Next page"
                disabled={!drafts.data?.next}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={16} />
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
