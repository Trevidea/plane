import { isAxiosError } from "axios";
import { API_BASE_URL } from "@plane/constants";
import type { TCoachingCardGroupAssignment, TIssue } from "@plane/types";
import { APIService } from "@/services/api.service";
import { AuthService } from "@/services/auth.service";

type Choice = { id: string; label: string };
export type PlaybookConfig = {
  sport: string | null;
  preset: "basketball" | "neutral";
  units: (Choice & { categories: string[] })[];
  positions: Choice[];
  labels: string[];
};
export type PlayBasics = {
  name?: string;
  unit?: string;
  category?: string;
  call?: string;
  hand_signal?: string;
  entry?: string;
  labels?: string[];
};
export type PlayAssignment = { position?: string; job?: string; key_point?: string; not_in_play?: boolean };
export type PlayCounter = { if_they?: string; we?: string };
export type PlayFilm = { package_id: string; artifact_id: string };
export type PlayFilmStatus = PlayFilm & {
  title?: string;
  id: string | null;
  state: "approved" | "unapproved" | "unavailable";
};
type PlayFilmApprovalReceipt = PlayFilm & { title: string; id: string };
export type PlayFilmApproval = PlayFilmApprovalReceipt & { available: boolean };
export type PlaySequenceStep = { id: string; text: string };
export type PlayDraftContent = {
  basics?: PlayBasics;
  assignments?: PlayAssignment[];
  diagram_caption?: string;
  sequence?: (string | PlaySequenceStep)[];
  counters?: PlayCounter[];
  coaching_points?: string[];
  use_when?: string[];
  film?: PlayFilm[];
};
type Summary = { id: string; name: string; revision: number; updated_at: string };
export type PlayDraft = Summary & { content: PlayDraftContent; has_diagram: boolean; illustrated_steps: string[] };
export type PlaySummary = Summary & { unit: string; category: string; labels: string[] };
export type SavedPlayFilm = PlayFilm & { title: string } & (
    | { available: false }
    | {
        available: true;
        thumbnail_id: string | null;
        description: string;
        duration: number | string | null;
        format: string;
        playback_source: string | null;
      }
  );
export type SavedPlay = PlaySummary & {
  editor_html: string;
  can_edit: boolean;
  film: (PlayFilm & { title: string })[];
  film_cards: SavedPlayFilm[];
};
export type PublishedPlay = Pick<PlaySummary, "id" | "name" | "revision" | "unit" | "category" | "labels"> & {
  rendered_html: string;
  film: { index: number; title: string; playback_url: string | null; content_type?: "hls" }[];
};
type List<T> = { results: T[]; next: string | null; previous: string | null; count?: number };
export type ProgramAddress = { workspaceSlug: string; projectId: string };
export type PlayAssignmentValues = {
  title: string;
  note: string;
  due_date: string | null;
  player_ids: string[];
  recipient_groups: TCoachingCardGroupAssignment[];
  film_approval_ids: string[];
};
export type PlayAssignmentDraft = { id: string | null; revision: number; content: PlayAssignmentValues | null };
export type PlayAssignmentStatus = "active" | "drafts" | "archived";
export type PlayAssignmentStage =
  | "shared"
  | "studied"
  | "practiced"
  | "competition"
  | "legacy_verified"
  | "unavailable";
export type PlayAssignmentSummary = {
  id: string;
  play_name: string;
  title: string;
  revision: number;
  sent_at: string;
  due_date: string | null;
  recipient_count: number;
  archived_count: number;
  counts: Record<PlayAssignmentStage, number>;
};
export type PlayAssignmentDraftRow = {
  id: string;
  play_id: string;
  play_name: string;
  title: string;
  due_date: string | null;
  selected_player_count: number;
  selected_group_count: number;
  updated_at: string;
};
export type PlayAssignmentRecipient = {
  id: string;
  name: string;
  stage: PlayAssignmentStage;
  archived: boolean;
  competition_film: (PlayFilm & { title: string }) | null;
};
export type PlayAssignmentDetail = PlayAssignmentSummary & {
  play_id: string | null;
  recipients: PlayAssignmentRecipient[];
};
export type PlayBoardCard = Pick<PlayAssignmentRecipient, "id" | "stage" | "competition_film"> & {
  publication_id: string;
  due_date: string | null;
  issue: Pick<TIssue, "project_id" | "state_id" | "sequence_id" | "created_at" | "name" | "coaching_card_data">;
};
export type PlayBoardPage = List<PlayBoardCard> & {
  counts: Record<PlayAssignmentStage, number>;
  assignment: PlayAssignmentSummary | null;
};
export type PlayPublishPayload = PlayAssignmentValues & {
  preview_player_ids: string[];
  recipient_version: string;
  assignment_draft_revision: number;
  assignment_draft_id: string | null;
};
export const playbookConfigKey = ({ workspaceSlug, projectId }: ProgramAddress) => [
  "playbook-config",
  workspaceSlug,
  projectId,
];
export const playbookDraftKey = ({ workspaceSlug, projectId }: ProgramAddress, draftId: string) => [
  "playbook-draft",
  workspaceSlug,
  projectId,
  draftId,
];
export const playAssignmentsKey = ({ workspaceSlug, projectId }: ProgramAddress) => [
  "play-assignments",
  workspaceSlug,
  projectId,
];

function path({ workspaceSlug, projectId }: ProgramAddress, route: string) {
  return `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${projectId}/playbook/${route}/`;
}

export const playbookCopyPath = (address: ProgramAddress, issueId: string) => path(address, `cards/${issueId}/copy`);

function fieldError(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (key === "code") continue;
      const message = fieldError(child);
      if (message) return message;
    }
  }
}

export const playbookStatus = (error: unknown) => (isAxiosError(error) ? error.response?.status : undefined);
export const playbookError = (error: unknown) =>
  (isAxiosError(error) && fieldError(error.response?.data)) || "The Playbook request failed. Try again.";
function diagramPath(address: ProgramAddress, id: string, kind: "drafts" | "plays", step?: string, revision?: number) {
  const query = new URLSearchParams();
  if (step) query.set("step", step);
  if (revision) query.set("v", String(revision));
  return `${path(address, `${kind}/${id}/diagram`)}${query.size ? `?${query}` : ""}`;
}

export const diagramUrl = (
  address: ProgramAddress,
  id: string,
  kind: "drafts" | "plays",
  revision?: number,
  step?: string
) => `${API_BASE_URL.replace(/\/$/, "")}${diagramPath(address, id, kind, step, revision)}`;

class PlaybookService extends APIService {
  private auth = new AuthService();

  constructor() {
    super(API_BASE_URL);
  }

  private async write<T>(method: string, url: string, data?: object): Promise<T> {
    const { csrf_token } = await this.auth.requestCSRFToken();
    return (await this.request({ method, url, data, headers: { "X-CSRFToken": csrf_token } })).data;
  }

  async config(address: ProgramAddress): Promise<PlaybookConfig> {
    return (await this.get(path(address, "config"))).data;
  }

  async drafts(address: ProgramAddress, page: number): Promise<List<Summary>> {
    return (await this.get(path(address, "drafts"), { params: { page } })).data;
  }

  async plays(address: ProgramAddress, page: number, q: string): Promise<List<PlaySummary>> {
    return (await this.get(path(address, "plays"), { params: { page, q } })).data;
  }

  async draft(address: ProgramAddress, id: string): Promise<PlayDraft> {
    return (await this.get(path(address, `drafts/${id}`))).data;
  }

  createDraft(address: ProgramAddress) {
    return this.write<PlayDraft>("post", path(address, "drafts"), {});
  }

  saveDraft(address: ProgramAddress, id: string, revision: number, content: PlayDraftContent) {
    return this.write<PlayDraft>("patch", path(address, `drafts/${id}`), { expected_revision: revision, content });
  }

  discardDraft(address: ProgramAddress, id: string) {
    return this.write<void>("delete", path(address, `drafts/${id}`));
  }

  uploadDiagram(address: ProgramAddress, id: string, revision: number, image: Blob, step?: string) {
    const data = new FormData();
    data.set("image", image, "diagram.webp");
    data.set("expected_revision", String(revision));
    return this.write<PlayDraft>("put", diagramPath(address, id, "drafts", step), data);
  }

  removeDiagram(address: ProgramAddress, id: string, revision: number, step?: string) {
    return this.write<PlayDraft>("delete", diagramPath(address, id, "drafts", step), { expected_revision: revision });
  }

  createPage(address: ProgramAddress, id: string, revision: number) {
    return this.write<SavedPlay>("post", path(address, `drafts/${id}/create-page`), { expected_revision: revision });
  }

  async play(address: ProgramAddress, id: string): Promise<SavedPlay> {
    return (await this.get(path(address, `plays/${id}`))).data;
  }

  async copy(address: ProgramAddress, issueId: string): Promise<PublishedPlay> {
    return (await this.get(playbookCopyPath(address, issueId))).data;
  }

  filmStatus(address: ProgramAddress, items: PlayFilm[]) {
    return this.write<{ results: PlayFilmStatus[]; can_approve: boolean }>(
      "post",
      path(address, "film-approvals/status"),
      {
        items: items.map(({ package_id, artifact_id }) => ({ package_id, artifact_id })),
      }
    );
  }

  async filmApprovals(address: ProgramAddress, ids: string[]): Promise<List<PlayFilmApproval>> {
    const params = new URLSearchParams();
    ids.forEach((id) => params.append("id", id));
    return (await this.get(path(address, "film-approvals"), { params })).data;
  }

  approveFilm(address: ProgramAddress, item: PlayFilm, approval_reference: string) {
    const { package_id, artifact_id } = item;
    return this.write<PlayFilmApprovalReceipt>("post", path(address, "film-approvals"), {
      package_id,
      artifact_id,
      approval_reference,
      confirms_player_sharing: true,
    });
  }

  revokeFilm(address: ProgramAddress, id: string) {
    return this.write<void>("post", path(address, `film-approvals/${id}/revoke`), {});
  }

  async assignmentDraft(address: ProgramAddress, playId: string): Promise<PlayAssignmentDraft> {
    return (await this.get(path(address, `plays/${playId}/assignment-draft`))).data;
  }

  async assignments(
    address: ProgramAddress,
    status: PlayAssignmentStatus,
    page: number,
    playId?: string
  ): Promise<List<PlayAssignmentSummary | PlayAssignmentDraftRow>> {
    return (await this.get(path(address, "assignments"), { params: { status, page, play_id: playId } })).data;
  }

  async assignment(address: ProgramAddress, id: string): Promise<PlayAssignmentDetail> {
    return (await this.get(path(address, `assignments/${id}`))).data;
  }

  async assignmentBoard(
    address: ProgramAddress,
    status: "active" | "archived",
    page: number,
    playId?: string,
    assignmentId?: string
  ): Promise<PlayBoardPage> {
    return (
      await this.get(path(address, "assignments/board"), {
        params: { status, page, play_id: playId, assignment_id: assignmentId },
      })
    ).data;
  }

  advanceAssignment(
    address: ProgramAddress,
    assignmentId: string,
    cardId: string,
    stage: "practiced" | "competition",
    film?: PlayFilm
  ) {
    return this.write<Pick<PlayAssignmentRecipient, "id" | "stage" | "competition_film">>(
      "post",
      path(address, `assignments/${assignmentId}/cards/${cardId}/stage`),
      { stage, film }
    );
  }

  saveAssignmentDraft(
    address: ProgramAddress,
    playId: string,
    draft: PlayAssignmentDraft,
    content: PlayAssignmentValues
  ) {
    return this.write<PlayAssignmentDraft>("put", path(address, `plays/${playId}/assignment-draft`), {
      expected_draft_id: draft.id,
      expected_revision: draft.revision,
      content,
    });
  }

  discardAssignmentDraft(address: ProgramAddress, playId: string, draft: PlayAssignmentDraft) {
    return this.write<void>("delete", path(address, `plays/${playId}/assignment-draft`), {
      expected_draft_id: draft.id,
      expected_revision: draft.revision,
    });
  }

  savePlay(address: ProgramAddress, id: string, revision: number, name: string, description_html: string) {
    return this.write<SavedPlay>("patch", path(address, `plays/${id}`), {
      expected_revision: revision,
      name,
      description_html,
      preserve_film: true,
    });
  }

  previewRecipients(
    address: ProgramAddress,
    play: SavedPlay,
    playerIds: string[],
    groups: TCoachingCardGroupAssignment[]
  ) {
    return this.write<{ recipients: { id: string; name: string }[]; card_count: number; recipient_version: string }>(
      "post",
      path(address, `plays/${play.id}/recipient-preview`),
      {
        expected_revision: play.revision,
        player_ids: playerIds,
        recipient_groups: groups,
      }
    );
  }

  publish(address: ProgramAddress, play: SavedPlay, payload: PlayPublishPayload, requestId: string) {
    return this.write<{
      publication_id: string;
      card_ids: string[];
      created_count: number;
      idempotent_replay: boolean;
    }>("post", path(address, `plays/${play.id}/publish`), {
      ...payload,
      expected_revision: play.revision,
      request_id: requestId,
    });
  }
}

export const playbookService = new PlaybookService();
