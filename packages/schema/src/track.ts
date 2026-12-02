import { z } from "zod";
import { DimensionId, TagId, TrackId } from "./ids.js";
import { cleanLink } from "./url.js";

/** Ratings are a discrete 1–5 scale. */
export const RATING_MAX = 5;
export const Rating = z.number().int().min(1).max(RATING_MAX);

export const Track = z
  .object({
    id: TrackId,
    title: z.string().min(1),
    artists: z.array(z.string().min(1)),
    album: z.string().optional(),
    /** Where to find the track, from any source. Absent for tracks that are not listed anywhere. */
    link: z.string().optional(),
    tags: z.array(TagId).default([]),
    ratings: z.record(DimensionId, Rating).default({}),
    pinned: z.boolean().default(false),
    /** Kept in content but hidden from the public site. Only written to the file when true. */
    archived: z.boolean().default(false),
    /** Absent on a few migrated tracks that never had one. */
    lastUpdated: z.iso.datetime().optional(),
  })
  .strict()
  .superRefine((t, ctx) => {
    // The id is the stable identity. The link may point somewhere else than the id suggests,
    // because uploads get taken down and re-uploaded. It only has to be in cleaned form.
    if (t.link !== undefined && t.link !== cleanLink(t.link)) {
      ctx.addIssue({
        code: "custom",
        path: ["link"],
        message: "link must be a cleaned web link (YouTube: https://www.youtube.com/watch?v=<id>)",
      });
    }
    if (new Set(t.tags).size !== t.tags.length) {
      ctx.addIssue({ code: "custom", path: ["tags"], message: "duplicate tags" });
    }
  });
export type Track = z.infer<typeof Track>;

/**
 * The exact text of a track file. Key order is the schema's, so every writer (the admin and
 * the public tagger) produces the same bytes and git diffs stay limited to real changes.
 */
export function serializeTrack(track: Track): string {
  const ordered: Record<string, unknown> = {
    id: track.id,
    title: track.title,
    artists: track.artists,
    ...(track.album !== undefined ? { album: track.album } : {}),
    ...(track.link !== undefined ? { link: track.link } : {}),
    tags: track.tags,
    ratings: track.ratings,
    pinned: track.pinned,
    ...(track.archived ? { archived: true } : {}),
    ...(track.lastUpdated !== undefined ? { lastUpdated: track.lastUpdated } : {}),
  };
  return JSON.stringify(ordered, null, 2) + "\n";
}
