import { useCallback } from "react";
import { observer } from "mobx-react";
import { ListFilter } from "lucide-react";
// plane imports
import { useTranslation } from "@plane/i18n";
import type { TPageFilterProps, TPageNavigationTabs } from "@plane/types";
import { Header, EHeaderVariant } from "@plane/ui";
import { calculateTotalFilters } from "@plane/utils";
// components
import { FiltersDropdown } from "@/components/issues/issue-layouts/filters";
// hooks
import { useMember } from "@/hooks/store/use-member";
// plane web hooks
import type { EPageStoreType } from "@/plane-web/hooks/store";
import { usePageStore } from "@/plane-web/hooks/store";
// local imports
import { PageAppliedFiltersList } from "../list/applied-filters";
import { PageFiltersSelection } from "../list/filters";
import { PageOrderByDropdown } from "../list/order-by";
import { PageSearchInput } from "../list/search-input";
import { PageTabNavigation } from "../list/tab-navigation";

type Props = {
  pageType: TPageNavigationTabs | "play-drafts";
  projectId: string;
  storeType: EPageStoreType;
  workspaceSlug: string;
  canUsePlaybook: boolean;
  playsOnly: boolean;
};

export const PagesListHeaderRoot: React.FC<Props> = observer((props) => {
  const { pageType, projectId, storeType, workspaceSlug, canUsePlaybook, playsOnly } = props;
  const { t } = useTranslation();
  // store hooks
  const { filters, updateFilters, clearAllFilters } = usePageStore(storeType);
  const {
    workspace: { workspaceMemberIds },
  } = useMember();

  const handleRemoveFilter = useCallback(
    (key: keyof TPageFilterProps, value: string | null) => {
      let newValues = filters.filters?.[key];

      if (key === "favorites") newValues = !!value;
      if (Array.isArray(newValues)) {
        if (!value) newValues = [];
        else newValues = newValues.filter((val) => val !== value);
      }

      updateFilters("filters", { [key]: newValues });
    },
    [filters.filters, updateFilters]
  );

  const isFiltersApplied = calculateTotalFilters(filters?.filters ?? {}) !== 0;
  const showTools = pageType !== "play-drafts";

  return (
    <>
      <Header variant={EHeaderVariant.SECONDARY} className="shrink-0 flex-wrap items-center gap-x-3">
        <Header.LeftItem>
          <PageTabNavigation
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            pageType={pageType}
            canUsePlaybook={canUsePlaybook}
            playsOnly={playsOnly}
          />
        </Header.LeftItem>
        {showTools && (
          <Header.RightItem className="ml-auto max-w-full flex-wrap items-center py-2">
            <PageSearchInput
              searchQuery={filters.searchQuery}
              updateSearchQuery={(val) => updateFilters("searchQuery", val)}
            />
            <PageOrderByDropdown
              sortBy={filters.sortBy}
              sortKey={filters.sortKey}
              onChange={(val) => {
                if (val.key) updateFilters("sortKey", val.key);
                if (val.order) updateFilters("sortBy", val.order);
              }}
            />
            <FiltersDropdown
              icon={<ListFilter className="h-3 w-3" />}
              title={t("common.filters")}
              placement="bottom-end"
              isFiltersApplied={isFiltersApplied}
            >
              <PageFiltersSelection
                filters={filters}
                handleFiltersUpdate={updateFilters}
                memberIds={workspaceMemberIds ?? undefined}
              />
            </FiltersDropdown>
          </Header.RightItem>
        )}
      </Header>
      {showTools && isFiltersApplied && (
        <Header variant={EHeaderVariant.TERNARY}>
          <PageAppliedFiltersList
            appliedFilters={filters.filters ?? {}}
            handleClearAllFilters={clearAllFilters}
            handleRemoveFilter={handleRemoveFilter}
            alwaysAllowEditing
          />
        </Header>
      )}
    </>
  );
});
