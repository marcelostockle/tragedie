import { trackStem } from "@tragedie/schema/url";
import { RATING_MAX, type PublicTrack, type Track } from "@tragedie/schema/browser";

/** What the tagger lets you change on a track. Everything else stays as published. */
export interface Draft {
  tags: string[];
  ratings: Record<string, number>;
  pinned: boolean;
  /** When this draft was last edited here (ISO). Absent on a track's published state. */
  editedAt?: string;
}

export const baseline = (t: PublicTrack): Draft => ({ tags: t.tags, ratings: t.ratings, pinned: t.pinned });

/** Tags compare as a set (order is not a change); ratings compare key by key. `editedAt` is not content. */
export function sameDraft(a: Draft, b: Draft): boolean {
  if (a.pinned !== b.pinned) return false;
  if (a.tags.length !== b.tags.length || !a.tags.every((t) => b.tags.includes(t))) return false;
  const keys = Object.keys(a.ratings);
  return keys.length === Object.keys(b.ratings).length && keys.every((k) => a.ratings[k] === b.ratings[k]);
}

/** The full track as it should be written back to `content/tracks/`. */
export function toTrack(t: PublicTrack, d: Draft, now: Date): Track {
  return {
    id: t.id,
    title: t.title,
    artists: t.artists,
    ...(t.album ? { album: t.album } : {}),
    ...(t.link ? { link: t.link } : {}),
    tags: d.tags,
    ratings: d.ratings,
    pinned: d.pinned,
    // Archived tracks are not in the public data, so nothing here is ever archived.
    archived: false,
    // The moment of the edit, not of the download, so the order of edits survives a batch.
    lastUpdated: d.editedAt ?? now.toISOString(),
  };
}

/** A track id -> the path of its file under content/. */
export const trackFile = (id: string) => `tracks/${trackStem(id)}.json`;

/**
 * Read a draft back from storage. Anything unrecognised is dropped rather than trusted, so a
 * stale draft can never produce a file the validator would reject.
 */
export function sanitize(
  raw: unknown,
  knownTags: Set<string>,
  knownDimensions: Set<string>,
  /** Drafts saved before `pinned` was editable have none: keep the track's own. */
  pinnedFallback = false,
): Draft | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { tags, ratings, pinned, editedAt } = raw as {
    tags?: unknown;
    ratings?: unknown;
    pinned?: unknown;
    editedAt?: unknown;
  };
  if (!Array.isArray(tags) || typeof ratings !== "object" || ratings === null) return null;
  const cleanTags = [...new Set(tags.filter((x): x is string => typeof x === "string" && knownTags.has(x)))];
  const cleanRatings: Record<string, number> = {};
  for (const [dim, v] of Object.entries(ratings)) {
    if (knownDimensions.has(dim) && Number.isInteger(v) && (v as number) >= 1 && (v as number) <= RATING_MAX) {
      cleanRatings[dim] = v as number;
    }
  }
  // Re-serialised, so only a real date survives and the file always gets a valid timestamp.
  const when = typeof editedAt === "string" && !Number.isNaN(Date.parse(editedAt)) ? new Date(editedAt).toISOString() : null;
  return {
    tags: cleanTags,
    ratings: cleanRatings,
    pinned: typeof pinned === "boolean" ? pinned : pinnedFallback,
    ...(when ? { editedAt: when } : {}),
  };
}
