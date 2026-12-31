# Guided Playbook authoring

New play collects the basics, diagram, and player jobs, with optional sequence,
coaching notes, and Media Library references. Review and **Create page** turn
the draft into a private Plane Page in the same Program's Playbook. Creating a
page does not assign it to players, add a board card, or change mobile access.

## Access

Playbook access requires active Admin or Member roles in both the workspace and
the Program. A Team Season link and a Coach assignment are not required.
Workspace Admins without Program membership, Guests, and players do not qualify.
Authors alone can list, open, save, or discard their drafts. Eligible staff in
the same Program can read saved plays in the Pages library. Only the author
or an eligible Program Admin can edit them. Membership is checked on each
request. Plays are still excluded from the ordinary Pages API unless the
staff-only mixed list is requested. They do not appear in generic search or
use the live collaborative editor.

## Endpoints

All paths are relative to `/api/workspaces/{slug}/projects/{project_id}/playbook/`.
Use the existing web session and send a CSRF token for writes.

| Method | Path | Result |
| --- | --- | --- |
| GET | `config/` | The Program's sport and preset choices. Basketball has a preset; other sports use editable neutral fields. |
| GET | `drafts/` | Paginated summaries of the author's drafts. |
| POST | `drafts/` | Create a draft with optional `content`; return its ID, content, and revision. |
| GET | `drafts/{id}/` | Resume the author's draft. |
| PATCH | `drafts/{id}/` | Replace the entire draft content when `expected_revision` matches. |
| DELETE | `drafts/{id}/` | Discard the draft. |
| GET / PUT / DELETE | `drafts/{id}/diagram/` | Read, upload, or remove the draft diagram. Writes require `expected_revision`. Upload uses multipart field `image`. |
| POST | `drafts/{id}/create-page/` | Validate and create one private Page from the draft. Requires `expected_revision`; retrying a successful request returns the existing play. |
| GET | `plays/` | Paginated summaries of saved plays for the Program. |
| GET / PATCH | `plays/{page_id}/` | Read a saved play, or replace its `name` and `description_html` with `expected_revision`. |
| GET | `plays/{page_id}/diagram/` | Read the saved play diagram with the same Program access check. |

Example autosave:

```json
{
  "expected_revision": 1,
  "content": {
    "basics": {"name": "Horns Flare", "unit": "offense", "category": "Sets"},
    "assignments": [{"position": "5", "job": "Catch at the elbow"}]
  }
}
```

In the client, serialize saves per draft and use the revision returned by the
last successful save. A stale save returns `409 draft_conflict` without
overwriting the stored version. Preserve the local changes before offering to
reload. The server accepts incomplete drafts and rejects unknown fields. On
creation it requires a play name, unit, any category required by the preset,
a diagram, and at least one player job. Optional sequence diagrams use the
same diagram routes with `?step={step_id}`. The step must already be in the
saved draft. Reordering steps retains their images; removing a step removes
its draft image. At most eight steps can have images.
Images are normalized to bounded WebP and are not publicly cached. Film
references must resolve to files in the same Program's Media Library; they do
not grant anyone new media access.

## Scope

Basketball's choices live in `plane/utils/playbook-sports.json`. Other sports
use the same workflow with editable fields. **Create and assign** first saves
the page, then opens Create Card with the play and current Film links attached.
Cancel does not delete the Page, create cards, or notify players.

## Play publication (US-02)

`POST plays/{page_id}/recipient-preview/` accepts
`expected_revision` and either `player_ids` or `recipient_groups`. It checks
current eligibility, expands groups and deduplicates recipients. It returns
the actual recipients, prospective card count, and `recipient_version` without
writing any cards.

`GET/PUT/DELETE plays/{page_id}/assignment-draft/` manages the signed-in
coach's draft. Put saves the title, note, due date, and players or groups;
it creates no cards. An empty draft returns `id: null` and `revision: 0`.
Send `expected_draft_id` and `expected_revision` on writes. Reopening Create
Card for the same play restores the draft. Another coach has a separate draft.

`POST plays/{page_id}/publish/` also requires `request_id`, `title`,
`preview_player_ids`, and `recipient_version`. `note` and `due_date` are
optional. With `assignment_draft_id` and `assignment_draft_revision`, a
successful publish consumes that exact draft. Changes to the Page or eligible
accounts require a new preview. A
successful publish freezes the Page's HTML, metadata, and diagram bytes and
creates one card per recipient in a single transaction. Retrying an identical
request returns the existing card IDs; a new request can publish a new copy.

Coaches read `playbook/cards/{issue_id}/copy/` in the Program API. The assignee
reads `activities/{issue_id}/play-copy/` in the Player API. In both cases the
copy serves its images through the same card-specific scope. The player does
not gain access to the coach Page or other recipients' cards.

The board shows a Play badge and a **Plays** lane under **By Card Type**. Publish
uses the Program's assigned stage, the existing explicit player acknowledgment
advances only that player's card, and a coach can then move it through the
practice and verified roles. These use the Program's existing stage labels.

**Work items > Play assignments** groups each published send by its existing
publication ID and shows per-player progress. `GET playbook/assignments/`
lists active sends, `status=archived` lists fully archived sends, and
`status=drafts` lists only the caller's saved assignment drafts. Use
`GET playbook/assignments/{publication_id}/` for the recipients and current
stages. Published cards show Shared, Studied, Practiced, and a sport-specific
competition label. Old finished cards without evidence show Verified (legacy).

`POST playbook/assignments/{publication_id}/cards/{issue_id}/stage/` records
`stage=practiced` after acknowledgment, or `stage=competition` after practice.
Competition verification requires a `film` object with `package_id` and
`artifact_id` for an available MP4 in this Program. This records a coach-only
reference and does not add it to the player's published film. The board
cannot mark a Play card verified without this evidence.

Once a Play card enters the verified role, its 14-day archive clock starts.
The hourly task at minute 15 archives eligible cards without deleting the
card or frozen copy, including both diagrams and the original instructions.
Editing unrelated fields does not reset the clock. Manually restoring an
automatically archived Play card does not automatically archive it again.
The direct copy remains available to the assignee and authorized coaches.
The regular project automation does not archive or close Play cards.

### Film sharing

Linking film to a Play page does not make it available to players until a coach
publishes an assignment. **Create Card** prefills up to eight linked clips with
current approval in a new assignment. A coach can remove any clip, see why a
linked clip was excluded, or browse the current Program's Media Library for
other clips. Saved drafts restore the exact clip selection, even if empty.
Program-local MP4 exports and Media Library HLS output for the exact Program
artifact are supported. Arbitrary external streams are not sent.
An eligible Program Admin must confirm the file can be
shared with players and record an approval reference. This records their
decision; it does not independently verify distribution rights.

The draft saves the selected approval IDs. Publish checks them again and
binds the copy to those approvals. Coaches and assigned players get
card-specific playback URLs, not links to the source Page or Media Library.
Managed HLS uses a card-scoped playlist on the coach web and a signed player
grant for the playlist and segments. Older Player versions can still open the
Play; they need the updated Player app to play its HLS clips.
Revocation or file replacement prevents new playback requests, including on
old cards. Reapproval creates a new record and does not restore old links.
Revocation cannot recall bytes already delivered to a device. The frozen
instructions and diagrams remain available. Dedicated mobile rendering and
push notifications are separate work.

## Demo examples

The local-only `seed_playbook_demo` command prepares Horns Flare, Baseline Box
Slip, Middle Flash Press Break, and Shell: Help and Recover. Each has original
synthetic instructions and a diagram. Leave off `--apply` for a dry run. The
command never overwrites a same-name saved play in the target Program.

```bash
python manage.py seed_playbook_demo --workspace <slug> --program <uuid> --coach <email> --apply
```

The examples do not contain athlete footage. Attach only the coaching staff's
approved clips for the client demo. For live creation, use `--leave-fourth` and
create Shell: Help and Recover during the demo.

## Staging checks

Apply API migrations through `0162`, then release the updated
`plane-api`, `plane-worker`, `plane-beat-worker`, and `plane-web`. The worker
runs the Play archive task; beat schedules it. Use a standalone test Program
with a Program Admin, a Program Member, and a Guest.
Create a draft, reload it, create a page, edit it, and reopen
it with both the main and any step diagrams. Verify **Create and assign** and
cancel without sending. Check that another member can read but not edit and
that the Guest cannot open the Playbook or its diagram. Repeat with a
Program using the neutral form and verify ordinary Pages still work.

For publishing, use two test players in overlapping groups. Verify one card
per eligible player, retry the same request, then edit the source Page and
confirm the original published copy stays unchanged. Check that each test
player opens only their own copy and its images. Also save, close, and reopen
an assignment draft. Confirm a successful publish clears it. Verify the
archive task against a finished fixture before promotion.

Use a synthetic MP4 for the film check. Confirm a Program Member cannot
approve it, then record approval as an eligible Program Admin.
Select it, save and reopen the assignment, publish, and verify
the approved clip plays for the assigned player. A different player should
not be able to access it. Revoke approval and verify both playback routes
deny new requests while the Play instructions remain visible.

For local smoke tests, `apps/web/ce/features/playbook/__tests__/browser.mjs`
accepts `PLAYBOOK_TEST_PUBLISH=1` with a synthetic `PLAYBOOK_TEST_PLAYER`.
On a loopback preview, also set `PLAYBOOK_TEST_FILM` to the title of a synthetic
MP4 in the Program's Media Library and sign in as an eligible Program Admin.
The test includes that clip and checks playback
in the published copy at phone width. These checks do not approve client
footage or substitute for staging acceptance.

If the web release needs to be rolled back, revert `plane-web` while leaving
the API access checks and migrations in place. Don't reverse the migrations
over existing drafts or saved plays. A pre-Playbook API also lacks the Page
and search exclusions, so a full rollback needs a separate access review.
