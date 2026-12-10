import type { ReactNode } from "react";
import { Timer } from "lucide-react";
// plane imports
import { CycleIcon, IntakeIcon, ModuleIcon, PageIcon, ViewsIcon } from "@plane/propel/icons";
import type { IProject } from "@plane/types";

export type TProperties = {
  key: string;
  property: string;
  title: string;
  description: string;
  icon: ReactNode;
  isPro: boolean;
  isEnabled: boolean;
  renderChildren?: (currentProjectDetails: IProject, workspaceSlug: string) => ReactNode;
  href?: string;
};

type TProjectBaseFeatureKeys = "cycles" | "modules" | "views" | "pages" | "inbox";
type TProjectOtherFeatureKeys = "is_time_tracking_enabled";

type TBaseFeatureList = {
  [key in TProjectBaseFeatureKeys]: TProperties;
};

export const PROJECT_BASE_FEATURES_LIST: TBaseFeatureList = {
  cycles: {
    key: "cycles",
    property: "cycle_view",
    title: "Seasons & phases",
    description: "Organize your season into phases such as preseason, league play, and playoffs.",
    icon: <CycleIcon className="h-5 w-5 flex-shrink-0 rotate-180 text-custom-text-300" />,
    isPro: false,
    isEnabled: true,
  },
  modules: {
    key: "modules",
    property: "module_view",
    title: "Position groups",
    description: "Organize cards by position group or unit, each with its own coach and players.",
    icon: <ModuleIcon width={20} height={20} className="flex-shrink-0 text-custom-text-300" />,
    isPro: false,
    isEnabled: true,
  },
  views: {
    key: "views",
    property: "issue_views_view",
    title: "Saved views",
    description: "Save sorts, filters, and display options for later or share them.",
    icon: <ViewsIcon className="h-5 w-5 flex-shrink-0 text-custom-text-300" />,
    isPro: false,
    isEnabled: true,
  },
  pages: {
    key: "pages",
    property: "page_view",
    title: "Playbook",
    description: "Keep team plays, notes, and reference material in your playbook.",
    icon: <PageIcon className="h-5 w-5 flex-shrink-0 text-custom-text-300" />,
    isPro: false,
    isEnabled: true,
  },
  inbox: {
    key: "intake",
    property: "inbox_view",
    title: "Submissions",
    description: "Review submissions before adding them as cards to your program.",
    icon: <IntakeIcon className="h-5 w-5 flex-shrink-0 text-custom-text-300" />,
    isPro: false,
    isEnabled: true,
  },
};

type TOtherFeatureList = {
  [key in TProjectOtherFeatureKeys]: TProperties;
};

export const PROJECT_OTHER_FEATURES_LIST: TOtherFeatureList = {
  is_time_tracking_enabled: {
    key: "time_tracking",
    property: "is_time_tracking_enabled",
    title: "Time Tracking",
    description: "Log time, see timesheets, and download full CSVs for your entire workspace.",
    icon: <Timer className="h-5 w-5 flex-shrink-0 text-custom-text-300" />,
    isPro: true,
    isEnabled: false,
  },
};

type TProjectFeatures = {
  project_features: {
    key: string;
    title: string;
    description: string;
    featureList: TBaseFeatureList;
  };
  project_others: {
    key: string;
    title: string;
    description: string;
    featureList: TOtherFeatureList;
  };
};

export const PROJECT_FEATURES_LIST: TProjectFeatures = {
  project_features: {
    key: "projects_and_issues",
    title: "Program features",
    description: "Turn features on or off for this program.",
    featureList: PROJECT_BASE_FEATURES_LIST,
  },
  project_others: {
    key: "work_management",
    title: "Work management",
    description: "Available only on some plans as indicated by the label next to the feature below.",
    featureList: PROJECT_OTHER_FEATURES_LIST,
  },
};
