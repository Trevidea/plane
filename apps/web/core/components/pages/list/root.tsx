import type { FC } from "react";
import { observer } from "mobx-react";
// types
import type { TPageNavigationTabs } from "@plane/types";
import { getPageName, orderPages } from "@plane/utils";
// components
import { ListLayout } from "@/components/core/list";
import { PlayPageListRow } from "@/plane-web/features/playbook/page-library";
// plane web hooks
import type { EPageStoreType } from "@/plane-web/hooks/store";
import { usePageStore } from "@/plane-web/hooks/store";
import type { ProjectPageListItem } from "@/services/page";
import type { ProgramAddress } from "@/services/playbook.service";
// local imports
import { PageListBlock } from "./block";

type TPagesListRoot = {
  pageType: TPageNavigationTabs;
  storeType: EPageStoreType;
  address: ProgramAddress;
  plays: ProjectPageListItem[];
  playsOnly: boolean;
};

export const PagesListRoot: FC<TPagesListRoot> = observer((props) => {
  const { pageType, storeType, address, plays, playsOnly } = props;
  // store hooks
  const { getCurrentProjectFilteredPageIdsByTab, getPageById, filters } = usePageStore(storeType);
  // derived values
  const pageIds = playsOnly ? [] : (getCurrentProjectFilteredPageIdsByTab(pageType) ?? []);
  const playById = new Map(plays.map((play) => [play.id, play]));
  const ids = plays.length
    ? orderPages(
        [...pageIds.map((id) => getPageById(id)).filter((page) => page !== undefined), ...plays],
        filters.sortKey,
        filters.sortBy
      ).flatMap((page) => (page.id ? [page.id] : []))
    : pageIds;

  return (
    <section aria-label="Pages list" className="h-full min-h-0">
      <ListLayout>
        {ids.map((id) => {
          const play = playById.get(id);
          return play ? (
            <PlayPageListRow
              key={id}
              name={getPageName(play.name)}
              address={address}
              id={id}
              canEdit={!!play.can_edit_play}
            />
          ) : (
            <PageListBlock key={id} pageId={id} storeType={storeType} />
          );
        })}
      </ListLayout>
    </section>
  );
});
