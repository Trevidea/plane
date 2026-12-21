import { useMemo } from "react";
import type { AxiosError } from "axios";
import useSWR from "swr";
import type { OverviewData, Period } from "../model";
import { buildOverview } from "../model";
import { teamOverviewService } from "../services/team-overview.service";

type Options = {
  workspaceSlug: string;
  projectId: string;
  userId: string | undefined;
  allowed: boolean;
  period: Period;
  position: string | null;
};

export function useTeamOverview({ workspaceSlug, projectId, userId, allowed, period, position }: Options) {
  const { data, error, isValidating, mutate } = useSWR<OverviewData, AxiosError>(
    allowed && userId ? ["team-overview", workspaceSlug, projectId, userId] : null,
    () => teamOverviewService.load(workspaceSlug, projectId),
    {
      refreshInterval: 60000,
      errorRetryCount: 3,
      shouldRetryOnError: (error) => {
        const status = error.response?.status;
        return status === undefined || status >= 500;
      },
      keepPreviousData: false,
    }
  );
  const overview = useMemo(() => data && buildOverview(data, period, position), [data, period, position]);

  return { data, overview, error, isValidating, refresh: mutate };
}
