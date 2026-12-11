import { z } from "zod";
import { ArtistId, TrackId } from "./ids.js";
import type { Track } from "./track.js";

/**
 * An artist hub: a hand-made page for one artist. Hubs are never derived from the library.
 * The owner decides who gets one, what names it answers to, and which tracks it lists. The
 * profile on the public page (tags, ratings, co-featured artists) is computed from those
 * listed tracks.
 */

/** What an "also known as" entry is, so the page can say it. */
export const ALIAS_KINDS = ["name", "pseudonym", "transliteration"] as const;
export type AliasKind = (typeof ALIAS_KINDS)[number];

export const ArtistAlias = z.object({ name: z.string().min(1), kind: z.enum(ALIAS_KINDS) }).strict();
export type ArtistAlias = z.infer<typeof ArtistAlias>;

export const ArtistTrack = z
  .object({
    trackId: TrackId,
    /**
     * How the artist took part: free text ("composer", "vocals", "remix"...). There is no
     * credits data to derive it from, so it is only ever what the owner typed.
     */
    role: z.string().min(1).optional(),
  })
  .strict();
export type ArtistTrack = z.infer<typeof ArtistTrack>;

export const Artist = z
  .object({
    id: ArtistId,
    /** The name the hub goes by. */
    name: z.string().min(1),
    /** "Also known as": other names, pseudonyms and transliterations. */
    aka: z.array(ArtistAlias).default([]),
    tracks: z.array(ArtistTrack).default([]),
  })
  .strict()
  .superRefine((a, ctx) => {
    const seen = new Set<string>();
    a.aka.forEach((x, i) => {
      const key = normalizeName(x.name);
      if (key === normalizeName(a.name) || seen.has(key)) {
        ctx.addIssue({ code: "custom", path: ["aka", i, "name"], message: `duplicate name: ${x.name}` });
      }
      seen.add(key);
    });
    const listed = new Set<string>();
    a.tracks.forEach((x, i) => {
      if (listed.has(x.trackId)) {
        ctx.addIssue({ code: "custom", path: ["tracks", i, "trackId"], message: `track listed twice: ${x.trackId}` });
      }
      listed.add(x.trackId);
    });
  });
export type Artist = z.infer<typeof Artist>;

/** Every name a hub answers to. */
export const artistNames = (a: Pick<Artist, "name" | "aka">): string[] => [a.name, ...a.aka.map((x) => x.name)];

/**
 * Names compare without case, accents or punctuation: "Beyoncé", "BEYONCE" and "Be.yonce"
 * are one name. Scripts without Latin letters (kana, hanzi...) are kept as they are.
 */
export function normalizeName(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** `needle` occurs in `haystack` as whole words. Both are already normalized. */
function hasWords(haystack: string, needle: string): boolean {
  return needle !== "" && ` ${haystack} `.includes(` ${needle} `);
}

export interface TrackSuggestion {
  track: Track;
  /**
   * `credit`: a credited artist is one of the hub's names. Almost always right.
   * `mention`: a name appears inside a credit or the title ("Foo feat. Bar", a remix of...).
   *   Needs a human look.
   */
  match: "credit" | "mention";
  /** The hub name that matched. */
  via: string;
}

/**
 * The name search that helps the owner fill a hub. It only suggests: nothing is listed until
 * the owner accepts it. Tracks already listed (and archived ones) are left out; credits come
 * before mentions, then by title.
 */
export function suggestTracks(
  hub: Pick<Artist, "name" | "aka" | "tracks">,
  tracks: Track[],
): TrackSuggestion[] {
  const names = artistNames(hub)
    .map((n) => ({ raw: n, key: normalizeName(n) }))
    .filter((n) => n.key !== "");
  const listed = new Set(hub.tracks.map((t) => t.trackId));
  const out: TrackSuggestion[] = [];
  for (const track of tracks) {
    if (track.archived || listed.has(track.id)) continue;
    const credits = track.artists.map(normalizeName);
    const title = normalizeName(track.title);
    const exact = names.find((n) => credits.includes(n.key));
    if (exact) {
      out.push({ track, match: "credit", via: exact.raw });
      continue;
    }
    const mention = names.find((n) => credits.some((c) => hasWords(c, n.key)) || hasWords(title, n.key));
    if (mention) out.push({ track, match: "mention", via: mention.raw });
  }
  return out.sort(
    (a, b) =>
      (a.match === b.match ? 0 : a.match === "credit" ? -1 : 1) || a.track.title.localeCompare(b.track.title),
  );
}

/** The exact text of an artist file, with a fixed key order so diffs stay small. */
export function serializeArtist(a: Artist): string {
  const ordered = {
    id: a.id,
    name: a.name,
    aka: a.aka.map((x) => ({ name: x.name, kind: x.kind })),
    tracks: a.tracks.map((t) => ({ trackId: t.trackId, ...(t.role ? { role: t.role } : {}) })),
  };
  return JSON.stringify(ordered, null, 2) + "\n";
}
