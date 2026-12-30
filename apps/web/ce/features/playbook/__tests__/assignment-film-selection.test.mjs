import assert from "node:assert/strict";
import test from "node:test";
import { assignmentFilmLimit, prefillAssignmentFilm } from "../assignment-film-selection.ts";

const link = (artifact_id) => ({ package_id: "practice", artifact_id });
const status = (artifact, id, state = "approved") => ({ ...link(artifact), id, state });

test("only currently approved linked clips are prefilled, in play order", () => {
  const linked = ["intro", "missing", "unknown", "second", "unverified"].map(link);
  const statuses = [
    status("unknown", null, "unapproved"),
    status("missing", null, "unavailable"),
    status("unlinked", "unlinked-id"),
    status("second", "second-id"),
    status("intro", "intro-id"),
  ];
  assert.deepEqual(prefillAssignmentFilm(linked, statuses), ["intro-id", "second-id"]);
  assert.deepEqual(prefillAssignmentFilm(linked, []), []);
});

test("prefill deduplicates approvals and respects the publish limit", () => {
  const clips = Array.from({ length: assignmentFilmLimit + 1 }, (_, index) => link(String(index)));
  const statuses = clips.map((clip) => status(clip.artifact_id, `id-${clip.artifact_id}`));
  assert.deepEqual(
    prefillAssignmentFilm([clips[0], ...clips], statuses),
    statuses.slice(0, assignmentFilmLimit).map(({ id }) => id)
  );
});
