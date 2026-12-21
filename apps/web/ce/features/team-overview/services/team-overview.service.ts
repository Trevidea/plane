import { API_BASE_URL } from "@plane/constants";
import { privateMessage, privateReply } from "@/components/issues/peek-overview/coaching-card/private-thread-model";
import { APIService } from "@/services/api.service";
import type { OverviewData } from "../model";

type FilmReminder = {
  workspaceSlug: string;
  projectId: string;
  cardId: string;
  coachId: string;
  recipientId: string;
  message: string;
};

class TeamOverviewService extends APIService {
  async load(workspaceSlug: string, projectId: string): Promise<OverviewData> {
    const response = await this.get(
      `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${encodeURIComponent(projectId)}/team-overview/`
    );
    return response.data;
  }

  async sendFilmReminder({ workspaceSlug, projectId, cardId, coachId, recipientId, message }: FilmReminder) {
    const { data } = await this.post(
      `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${projectId}/coaching-cards/${cardId}/private-threads/${recipientId}/`,
      {
        ...privateReply(message),
        client_id: `film-reminder-${new Date().toISOString().slice(0, 10)}`,
      }
    );
    privateMessage(data, cardId, coachId, recipientId);
  }
}

export const teamOverviewService = new TeamOverviewService(API_BASE_URL);
