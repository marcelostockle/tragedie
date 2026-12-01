import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  canonicalLink,
  checkContent,
  type Content,
  extractVideoId,
  isVideoId,
  loadContent,
  LOCALES,
  localized,
  serializeProse,
  serializeTrack,
  TagFile,
  TagProse,
  Track,
  trackIdFromVideoId,
  videoIdFromTrackId,
} from "@tragedie/schema";
import { lookup, LookupError } from "./lookup.js";

const TagPayload = z.object({ file: TagFile, prose: localized(TagProse) });

/**
 * Local admin API. Reads and writes per-entity files under `contentRoot`.
 * Every write is validated with the shared schema, including cross-references.
 */
export function createApp(contentRoot: string, fetchImpl: typeof fetch = fetch) {
  const app = new Hono();

  /** Tags that use a track as an example: they stop it being deleted or archived. */
  const exampleOf = (content: Content, trackId: string) =>
    content.tags.filter((t) => t.file.examples.some((e) => e.trackId === trackId)).map((t) => t.file.id);

  // Reading ~1.3k files takes about a second, so keep the last load in memory. A page load
  // (GET /api/content) always re-reads from disk, picking up edits made outside the admin;
  // our own writes update the cache.
  let cache: Content | null = null;
  const current = (): Content => (cache ??= loadContent(contentRoot).content);

  app.get("/api/content", (c) => {
    const { content, issues } = loadContent(contentRoot);
    cache = content;
    return c.json({ ...content, issues });
  });

  app.post("/api/lookup", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { url?: unknown } | null;
    if (typeof body?.url !== "string") return c.json({ errors: ["url is required"] }, 400);
    try {
      return c.json(await lookup(body.url, fetchImpl));
    } catch (e) {
      const status = e instanceof LookupError ? 422 : 502;
      return c.json({ errors: [e instanceof Error ? e.message : String(e)] }, status);
    }
  });

  app.post("/api/tracks", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const videoId = typeof body?.link === "string" ? extractVideoId(body.link) : null;
    if (!videoId) return c.json({ errors: ["link: not a YouTube video link"] }, 400);
    const parsed = Track.safeParse({
      title: body?.title,
      artists: body?.artists,
      ...(body?.album ? { album: body.album } : {}),
      id: trackIdFromVideoId(videoId),
      link: canonicalLink(videoId),
      tags: [],
      ratings: {},
      pinned: false,
      lastUpdated: new Date().toISOString(),
    });
    if (!parsed.success) {
      return c.json({ errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
    }
    const track = parsed.data;

    const content = current();
    if (content.tracks.some((t) => t.id === track.id)) {
      return c.json({ errors: [`track already exists: ${track.id}`], id: track.id }, 409);
    }
    const next = { ...content, tracks: [...content.tracks, track] };
    const file = `tracks/${videoId}.json`;
    const errors = checkContent(next)
      .filter((i) => i.file === file)
      .map((i) => i.message);
    if (errors.length) return c.json({ errors }, 422);

    writeAtomic(join(contentRoot, file), serializeTrack(track));
    cache = next;
    return c.json(track, 201);
  });

  app.put("/api/tracks/:videoId", async (c) => {
    const videoId = c.req.param("videoId");
    const body = (await c.req.json().catch(() => null)) as unknown;
    const parsed = Track.safeParse(body);
    if (!parsed.success) {
      return c.json({ errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
    }
    const track = { ...parsed.data, lastUpdated: new Date().toISOString() };
    if (videoIdFromTrackId(track.id) !== videoId) {
      return c.json({ errors: ["track id does not match URL"] }, 400);
    }

    const content = current();
    if (!content.tracks.some((t) => t.id === track.id)) {
      return c.json({ errors: ["track does not exist"] }, 404);
    }
    // The tag, not the track, carries this validation issue, so it must be caught here.
    const usedBy = track.archived ? exampleOf(content, track.id) : [];
    if (usedBy.length) {
      return c.json({ errors: [`track is an example of ${usedBy.join(", ")}: remove it there before archiving`] }, 409);
    }
    const next = { ...content, tracks: content.tracks.map((t) => (t.id === track.id ? track : t)) };
    const file = `tracks/${videoId}.json`;
    const errors = checkContent(next)
      .filter((i) => i.file === file)
      .map((i) => i.message);
    if (errors.length) return c.json({ errors }, 422);

    writeAtomic(join(contentRoot, file), serializeTrack(track));
    cache = next;
    return c.json(track);
  });

  app.delete("/api/tracks/:videoId", (c) => {
    const videoId = c.req.param("videoId");
    // The id becomes a file name, so refuse anything that is not a plain video id.
    if (!isVideoId(videoId)) return c.json({ errors: ["not a video id"] }, 400);
    const id = trackIdFromVideoId(videoId);

    const content = current();
    if (!content.tracks.some((t) => t.id === id)) return c.json({ errors: ["track does not exist"] }, 404);

    // A tag example pointing at a deleted track would leave the content invalid.
    const usedBy = exampleOf(content, id);
    if (usedBy.length) {
      return c.json({ errors: [`track is an example of ${usedBy.join(", ")}: remove it there first`] }, 409);
    }

    rmSync(join(contentRoot, "tracks", `${videoId}.json`), { force: true });
    cache = { ...content, tracks: content.tracks.filter((t) => t.id !== id) };
    return c.json({ id });
  });

  const saveTag = async (c: Context, mode: "create" | "update") => {
    const body = (await c.req.json().catch(() => null)) as unknown;
    const parsed = TagPayload.safeParse(body);
    if (!parsed.success) {
      return c.json({ errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
    }
    const { file, prose } = parsed.data;
    const urlId = c.req.param("id");
    if (mode === "update" && file.id !== urlId) {
      return c.json({ errors: ["tag id cannot be changed"] }, 400);
    }

    const content = current();
    const exists = content.tags.some((t) => t.file.id === file.id);
    if (mode === "create" && exists) return c.json({ errors: [`tag already exists: ${file.id}`] }, 409);
    if (mode === "update" && !exists) return c.json({ errors: ["tag does not exist"] }, 404);

    const loaded = { dir: file.id, file, prose };
    const tags = exists ? content.tags.map((t) => (t.file.id === file.id ? loaded : t)) : [...content.tags, loaded];
    const prefix = `tags/${file.id}/`;
    const errors = checkContent({ ...content, tags })
      .filter((i) => i.file.startsWith(prefix))
      .map((i) => `${i.file}: ${i.message}`);
    if (errors.length) return c.json({ errors }, 422);

    const dir = join(contentRoot, "tags", file.id);
    writeAtomic(join(dir, "tag.json"), JSON.stringify(file, null, 2) + "\n");
    for (const loc of LOCALES) {
      const p = prose[loc];
      const path = join(dir, `${loc}.md`);
      if (p) writeAtomic(path, serializeProse(p));
      else if (existsSync(path)) rmSync(path);
    }
    cache = { ...content, tags };
    return c.json(loaded);
  };

  app.post("/api/tags", (c) => saveTag(c, "create"));
  app.put("/api/tags/:id", (c) => saveTag(c, "update"));

  return app;
}

function writeAtomic(path: string, text: string) {
  mkdirSync(join(path, ".."), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}
