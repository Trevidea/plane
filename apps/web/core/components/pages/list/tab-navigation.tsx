import type { FC } from "react";
import Link from "next/link";
// types
import type { TPageNavigationTabs } from "@plane/types";
// helpers
import { cn } from "@plane/utils";

type TPageTabNavigation = {
  workspaceSlug: string;
  projectId: string;
  pageType: TPageNavigationTabs | "play-drafts";
  canUsePlaybook: boolean;
  playsOnly: boolean;
};

// pages tab options
const pageTabs: { key: TPageTabNavigation["pageType"]; label: string }[] = [
  {
    key: "public",
    label: "Public",
  },
  {
    key: "private",
    label: "Private",
  },
  {
    key: "archived",
    label: "Archived",
  },
];

export const PageTabNavigation: FC<TPageTabNavigation> = (props) => {
  const { workspaceSlug, projectId, pageType, canUsePlaybook, playsOnly } = props;
  const tabs = playsOnly
    ? [{ key: "public", label: "Plays" }]
    : pageTabs.map((tab) => (canUsePlaybook && tab.key === "public" ? { ...tab, label: "Library" } : tab));
  if (canUsePlaybook) tabs.push({ key: "play-drafts", label: "My drafts" });

  return (
    <nav aria-label="Pages views" className="relative flex items-center">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={`/${workspaceSlug}/projects/${projectId}/pages?type=${tab.key}`}
          aria-current={tab.key === pageType ? "page" : undefined}
        >
          <span
            className={cn(`block p-3 py-4 text-sm font-medium transition-all`, {
              "text-custom-primary-100": tab.key === pageType,
            })}
          >
            {tab.label}
          </span>
          <div
            className={cn(`rounded-t border-t-2 transition-all border-transparent`, {
              "border-custom-primary-100": tab.key === pageType,
            })}
          />
        </Link>
      ))}
    </nav>
  );
};
