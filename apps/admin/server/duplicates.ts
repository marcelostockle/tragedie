import type { Track } from "@tragedie/schema";

const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "") // "Don't" and "Dont" are the same title
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const sameWork = (a: Pick<Track, "title" | "artists">, b: Pick<Track, "title" | "artists">) =>
  norm(a.title) !== "" && norm(a.title) === norm(b.title) && norm(a.artists.join(" ")) === norm(b.artists.join(" "));

/**
 * Tracks that look like the one about to be added: same link, or same title and artists once
 * accents, case and punctuation are ignored. A YouTube id catches an exact re-add by itself;
 * this is for the ones with no such key, and for re-uploads under a new id.
 */
export function findDuplicates(
  existing: Track[],
  candidate: Pick<Track, "title" | "artists"> & { link?: string | undefined },
): Track[] {
  return existing.filter((t) => (candidate.link !== undefined && t.link === candidate.link) || sameWork(t, candidate));
}
