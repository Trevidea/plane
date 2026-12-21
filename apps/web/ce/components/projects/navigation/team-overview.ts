import { LayoutGrid } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import type { TNavigationItem } from "@/components/workspace/sidebar/project-navigation";
import { useUserPermissions } from "@/hooks/store/user";

export const TEAM_OVERVIEW = "team-overview";
const staff = [EUserPermissions.ADMIN, EUserPermissions.MEMBER];

export const useTeamOverviewAccess = (workspaceSlug: string, projectId: string) => {
  const { allowPermissions } = useUserPermissions();
  return (
    allowPermissions(staff, EUserPermissionsLevel.WORKSPACE, workspaceSlug) &&
    allowPermissions(staff, EUserPermissionsLevel.PROJECT, workspaceSlug, projectId)
  );
};

export const teamOverviewNavigation = (workspaceSlug: string, projectId: string): TNavigationItem => ({
  i18n_key: "Team Overview",
  key: TEAM_OVERVIEW,
  name: "Team Overview",
  href: `/${workspaceSlug}/projects/${projectId}/${TEAM_OVERVIEW}`,
  icon: LayoutGrid,
  access: staff,
  shouldRender: true,
  sortOrder: 1.5,
});
