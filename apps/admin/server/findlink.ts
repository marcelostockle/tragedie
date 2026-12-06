import { canonicalLink, isVideoId } from "@tragedie/schema";
import { sameWork } from "./duplicates.js";
import { lookup } from "./lookup.js";

export interface Found {
  link: string;
  title: string;
  artists: string[];
}

/** Results to read. Anything the right upload is not near the top of is not worth the risk. */
const LOOK_AT = 5;

/** Video ids in the order a YouTube results page lists them (videos only, no ads or shelves). */
export function videoIdsFromResults(html: string): string[] {
  const ids = new Set<string>();
  for (const m of html.matchAll(/"videoRenderer":\{"videoId":"([\w-]{11})"/g)) {
    if (isVideoId(m[1]!)) ids.add(m[1]!);
  }
  return [...ids];
}

/**
 * Looks for a YouTube upload of a track that has no link. This is deliberately stingy: a search
 * result counts only if, once read back through the same lookup the Add dialog uses, its title
 * and artists equal the track's (ignoring case, accents and punctuation). Anything less sure
 * is "not found", because a wrong link costs more to untangle than a missed one.
 *
 * `taken` are video ids the library already has: those are other tracks, not this one's link.
 */
export async function findLink(
  track: { title: string; artists: string[] },
  taken: ReadonlySet<string>,
  f: typeof fetch = fetch,
): Promise<Found | null> {
  if (!track.title.trim() || track.artists.length === 0) return null;
  const query = encodeURIComponent(`${track.artists.join(" ")} ${track.title}`);
  // `sp` narrows the results to videos.
  const page = await f(`https://www.youtube.com/results?search_query=${query}&sp=EgIQAQ%253D%253D`, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; tragedie-admin)", "accept-language": "en" },
  }).catch(() => null);
  if (!page?.ok) throw new Error("YouTube search did not answer");

  const ids = videoIdsFromResults(await page.text())
    .filter((id) => !taken.has(id))
    .slice(0, LOOK_AT);
  const read = await Promise.all(ids.map((id) => lookup(canonicalLink(id), f).catch(() => null)));
  for (const r of read) {
    if (r?.link && r.title && sameWork(track, { title: r.title, artists: r.artists })) {
      return { link: r.link, title: r.title, artists: r.artists };
    }
  }
  return null;
}
