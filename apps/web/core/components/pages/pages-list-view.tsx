import { observer } from "mobx-react";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import type { TPageNavigationTabs } from "@plane/types";
import { getPageName, shouldFilterPage } from "@plane/utils";
import { PlayDraftList } from "@/plane-web/features/playbook/page-library";
// plane web hooks
import type { EPageStoreType } from "@/plane-web/hooks/store";
import { usePageStore } from "@/plane-web/hooks/store";
// local imports
import { PagesListHeaderRoot } from "./header";
import { PagesListRoot } from "./list/root";
import { PagesListMainContent } from "./pages-list-main-content";

type TPageView = {
  pageType: TPageNavigationTabs;
  projectId: string;
  storeType: EPageStoreType;
  workspaceSlug: string;
  canUsePlaybook: boolean;
  playsOnly: boolean;
  showPlayDrafts: boolean;
};

export const PagesListView: React.FC<TPageView> = observer((props) => {
  const { pageType, projectId, storeType, workspaceSlug, canUsePlaybook, playsOnly, showPlayDrafts } = props;
  // store hooks
  const { isAnyPageAvailable, fetchPagesList, filters } = usePageStore(storeType);
  const address = { workspaceSlug, projectId };
  const includePlays = canUsePlaybook && pageType === "public";
  // fetching pages list
  const { data, error, mutate } = useSWR(
    !showPlayDrafts
      ? includePlays
        ? ["PROJECT_PAGES_WITH_PLAYS", workspaceSlug, projectId]
        : `PROJECT_PAGES_${projectId}`
      : null,
    () => fetchPagesList(workspaceSlug, projectId, pageType, includePlays)
  );
  const plays = includePlays && !error ? (data?.filter((page) => page.is_play) ?? []) : [];
  const search = filters.searchQuery.toLowerCase();
  const filteredPlays = plays.filter(
    (play) => getPageName(play.name).toLowerCase().includes(search) && shouldFilterPage(play, filters.filters)
  );

  // pages loader
  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden text-custom-text-100">
      {/* tab header */}
      {(isAnyPageAvailable || canUsePlaybook) && (
        <PagesListHeaderRoot
          pageType={showPlayDrafts ? "play-drafts" : pageType}
          projectId={projectId}
          storeType={storeType}
          workspaceSlug={workspaceSlug}
          canUsePlaybook={canUsePlaybook}
          playsOnly={playsOnly}
        />
      )}
      {showPlayDrafts ? (
        <PlayDraftList key={projectId} address={address} />
      ) : includePlays && error ? (
        <div className="flex items-center gap-3 px-page-x py-4 text-sm">
          <p role="alert">The Pages list could not be loaded.</p>
          <Button variant="neutral-primary" size="sm" onClick={() => void mutate()}>
            Retry
          </Button>
        </div>
      ) : (
        <PagesListMainContent
          pageType={pageType}
          storeType={storeType}
          playsOnly={playsOnly}
          hasPlays={plays.length > 0}
          hasMatchingPlays={filteredPlays.length > 0}
        >
          <PagesListRoot
            address={address}
            pageType={pageType}
            storeType={storeType}
            plays={filteredPlays}
            playsOnly={playsOnly}
          />
        </PagesListMainContent>
      )}
    </div>
  );
});
