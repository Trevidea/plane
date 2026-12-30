import type { PlayFilm, PlayFilmStatus } from "@/services/playbook.service";

export const assignmentFilmLimit = 8;
export const filmKey = (film: PlayFilm) => `${film.package_id}/${film.artifact_id}`;

export function prefillAssignmentFilm(linked: PlayFilm[], statuses: PlayFilmStatus[]): string[] {
  const approved = new Map(
    statuses.flatMap((film) => (film.state === "approved" && film.id ? [[filmKey(film), film.id] as const] : []))
  );
  const selected = new Set(linked.flatMap((film) => approved.get(filmKey(film)) ?? []));
  return Array.from(selected).slice(0, assignmentFilmLimit);
}
