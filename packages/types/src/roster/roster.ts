export type TRosterPlayerStatus = "active" | "injured" | "inactive" | "pending" | "removed";

export type TRosterInvitationDelivery = {
  status: "queued" | "sending" | "accepted" | "failed" | "unconfirmed" | "untracked";
  retry_after: string | null;
};

export interface IRosterPlayer {
  id: string;
  member_id?: string;
  program_id: string;
  email?: string;
  account_email?: string | null;
  account_avatar_url?: string | null;
  user?: string | null;
  account_link_held?: boolean;
  account_status?: "email_missing" | "not_linked" | "invitation_pending" | "linked";
  invitation_delivery?: TRosterInvitationDelivery | null;
  registration_status?: "pending" | null;
  registration_email?: string | null;
  registration_name?: string | null;
  player_name: string;
  jersey_number: string | null;
  position: string | null;
  height: string | null;
  weight: string | null;
  class_year: string | null;
  status: TRosterPlayerStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface IRosterFilters {
  search?: string;
  position?: string;
  status?: TRosterPlayerStatus | "";
  class_year?: string;
}

export interface IRosterPlayerPayload {
  player_name: string;
  email?: string | null;
  jersey_number?: string | null;
  position?: string | null;
  height?: string | null;
  weight?: string | null;
  class_year?: string | null;
  status?: TRosterPlayerStatus;
  notes?: string | null;
}

export type TRosterImportRow = IRosterPlayerPayload & { existing_account_id?: string };

export interface IRosterImportPayload {
  players: TRosterImportRow[];
  import_id?: string;
}

export interface IRosterImportResponse {
  success: boolean;
  data: IRosterPlayer[];
  imported_count: number;
  message: string;
}

export interface IRosterLifecycleEvent {
  id: string;
  roster_identity: string;
  player_name: string;
  jersey_number: string | null;
  action: string;
  previous_status: TRosterPlayerStatus | null;
  status: TRosterPlayerStatus;
  created_at: string;
  actor_name: string | null;
  has_account: boolean;
  can_restore?: boolean;
}

export interface IRosterGroupDetails {
  name: string;
  description: string;
  color: string;
  manager_id?: string | null;
}

export interface IRosterPlayerGroup extends IRosterGroupDetails {
  id: string;
  manager_id: string | null;
  manager_name: string | null;
  created_by: string | null;
  created_by_name: string | null;
  player_ids: string[];
  created_at: string;
  updated_at: string;
}

export interface IRosterGroupsResponse {
  groups: IRosterPlayerGroup[];
  managers: { id: string; name: string }[];
}

type TRosterGroupMembership = { group_id: string; player_ids: string[]; expected_updated_at?: string };

export type TRosterGroupMembershipChanges = { add?: TRosterGroupMembership; remove?: TRosterGroupMembership };

export interface IRosterGroupMembershipResult {
  added: number;
  removed: number;
  undo: TRosterGroupMembershipChanges;
  groups: IRosterPlayerGroup[];
}
