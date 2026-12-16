import useSWR from "swr";
import { RosterService } from "@/services/roster.service";

const service = new RosterService();

export const useRosterGroups = (workspaceSlug: string, projectId: string, enabled: boolean) =>
  useSWR(enabled && workspaceSlug && projectId ? ["ROSTER_GROUPS", workspaceSlug, projectId] : null, () =>
    service.getRosterGroups(workspaceSlug, projectId)
  );
