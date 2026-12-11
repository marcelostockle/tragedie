import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  Artist,
  checkContent,
  cleanLink,
  type Content,
  extractVideoId,
  loadContent,
  LOCALES,
  localized,
  serializeArtist,
  serializeProse,
  serializeTrack,
  TagFile,
  TagProse,
  newTrackId,
  Track,
  trackIdFromStem,
  trackIdFromVideoId,
  trackStem,
} from "@tragedie/schema";
import { findDuplicates } from "./duplicates.js";
import { findLink } from "./findlink.js";
import { lookup, LookupError } from "./lookup.js";

const TagPayload = z.object({ file: TagFile, prose: localized(TagProse) });

/**
 * Local admin API. Reads and writes per-entity files under `contentRoot`.
 * Every write is validated with the shared schema, including cross-references.
 */
export function createApp(contentRoot: string, fetchImpl: typeof fetch = fetch) {
  const app = new Hono();

  /**
   * Tags that use a track as an example and artist hubs that list it: they stop it being
   * deleted or archived, since the entry would be left pointing at nothing.
   */
  const exampleOf = (content: Content, trackId: string) => [
    ...content.tags.filter((t) => t.file.examples.some((e) => e.trackId === trackId)).map((t) => t.file.id),
    ...content.artists.filter((a) => a.tracks.some((x) => x.trackId === trackId)).map((a) => `artist ${a.id}`),
  ];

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

  /** Looks for a link for a track that has none. `found: null` means nothing was certain. */
  app.post("/api/find-link", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { title?: unknown; artists?: unknown } | null;
    if (typeof body?.title !== "string" || !Array.isArray(body.artists) || !body.artists.every((a) => typeof a === "string")) {
      return c.json({ errors: ["title and artists are required"] }, 400);
    }
    const taken = new Set(current().tracks.flatMap((t) => (t.id.startsWith("yt:") ? [t.id.slice(3)] : [])));
    try {
      return c.json({ found: await findLink({ title: body.title, artists: body.artists as string[] }, taken, fetchImpl) });
    } catch (e) {
      return c.json({ errors: [e instanceof Error ? e.message : String(e)] }, 502);
    }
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
    const raw = typeof body?.link === "string" ? body.link.trim() : "";
    const link = raw ? cleanLink(raw) : null;
    if (raw && !link) return c.json({ errors: ["link: not a web link"] }, 400);

    const content = current();
    // A YouTube link gives the track its `yt:` id. Anything else (or no link) gets a minted one.
    const videoId = link ? extractVideoId(link) : null;
    let id = videoId ? trackIdFromVideoId(videoId) : newTrackId();
    while (!videoId && content.tracks.some((t) => t.id === id)) id = newTrackId();

    const parsed = Track.safeParse({
      id,
      title: body?.title,
      artists: body?.artists,
      ...(body?.album ? { album: body.album } : {}),
      ...(link ? { link } : {}),
      tags: [],
      ratings: {},
      pinned: false,
      lastUpdated: new Date().toISOString(),
    });
    if (!parsed.success) {
      return c.json({ errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
    }
    const track = parsed.data;

    if (content.tracks.some((t) => t.id === track.id)) {
      return c.json({ errors: [`track already exists: ${track.id}`], id: track.id }, 409);
    }
    // Looks like something already in the library: say so once, and let the person insist.
    const similar = body?.allowDuplicate === true ? [] : findDuplicates(content.tracks, track);
    if (similar.length) {
      const names = similar.map((t) => `${t.artists.join(", ")} - ${t.title} (${t.id})`);
      return c.json({ errors: [`looks like a track you already have: ${names.join("; ")}`], duplicates: similar.map((t) => t.id) }, 409);
    }

    const next = { ...content, tracks: [...content.tracks, track] };
    const file = `tracks/${trackStem(track.id)}.json`;
    const errors = checkContent(next)
      .filter((i) => i.file === file)
      .map((i) => i.message);
    if (errors.length) return c.json({ errors }, 422);

    writeAtomic(join(contentRoot, file), serializeTrack(track));
    cache = next;
    return c.json(track, 201);
  });

  // The `:stem` is the track's file name without `.json`: the bare video id, or `x-<key>`.
  app.put("/api/tracks/:stem", async (c) => {
    const stem = c.req.param("stem");
    const body = (await c.req.json().catch(() => null)) as unknown;
    const parsed = Track.safeParse(body);
    if (!parsed.success) {
      return c.json({ errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
    }
    const track = { ...parsed.data, lastUpdated: new Date().toISOString() };
    if (trackStem(track.id) !== stem) {
      return c.json({ errors: ["track id does not match URL"] }, 400);
    }

    const content = current();
    if (!content.tracks.some((t) => t.id === track.id)) {
      return c.json({ errors: ["track does not exist"] }, 404);
    }
    // The tag, not the track, carries this validation issue, so it must be caught here.
    const usedBy = track.archived ? exampleOf(content, track.id) : [];
    if (usedBy.length) {
      return c.json({ errors: [`track is used by ${usedBy.join(", ")}: remove it there before archiving`] }, 409);
    }
    const next = { ...content, tracks: content.tracks.map((t) => (t.id === track.id ? track : t)) };
    const file = `tracks/${stem}.json`;
    const errors = checkContent(next)
      .filter((i) => i.file === file)
      .map((i) => i.message);
    if (errors.length) return c.json({ errors }, 422);

    writeAtomic(join(contentRoot, file), serializeTrack(track));
    cache = next;
    return c.json(track);
  });

  app.delete("/api/tracks/:stem", (c) => {
    const stem = c.req.param("stem");
    // The stem becomes a file name, so refuse anything that is not exactly one of the two forms.
    const id = trackIdFromStem(stem);
    if (!id) return c.json({ errors: ["not a track id"] }, 400);

    const content = current();
    if (!content.tracks.some((t) => t.id === id)) return c.json({ errors: ["track does not exist"] }, 404);

    // A tag example pointing at a deleted track would leave the content invalid.
    const usedBy = exampleOf(content, id);
    if (usedBy.length) {
      return c.json({ errors: [`track is used by ${usedBy.join(", ")}: remove it there first`] }, 409);
    }

    rmSync(join(contentRoot, "tracks", `${stem}.json`), { force: true });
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

  const saveArtist = async (c: Context, mode: "create" | "update") => {
    const body = (await c.req.json().catch(() => null)) as unknown;
    const parsed = Artist.safeParse(body);
    if (!parsed.success) {
      return c.json({ errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
    }
    const artist = parsed.data;
    if (mode === "update" && artist.id !== c.req.param("id")) {
      return c.json({ errors: ["artist id cannot be changed"] }, 400);
    }

    const content = current();
    const exists = content.artists.some((a) => a.id === artist.id);
    if (mode === "create" && exists) return c.json({ errors: [`artist already exists: ${artist.id}`] }, 409);
    if (mode === "update" && !exists) return c.json({ errors: ["artist does not exist"] }, 404);

    const artists = exists
      ? content.artists.map((a) => (a.id === artist.id ? artist : a))
      : [...content.artists, artist];
    const file = `artists/${artist.id}.json`;
    const errors = checkContent({ ...content, artists })
      .filter((i) => i.file === file)
      .map((i) => i.message);
    if (errors.length) return c.json({ errors }, 422);

    writeAtomic(join(contentRoot, file), serializeArtist(artist));
    cache = { ...content, artists };
    return c.json(artist, mode === "create" ? 201 : 200);
  };

  app.post("/api/artists", (c) => saveArtist(c, "create"));
  app.put("/api/artists/:id", (c) => saveArtist(c, "update"));

  app.delete("/api/artists/:id", (c) => {
    const id = c.req.param("id");
    const content = current();
    // The id becomes a file name, so only ids that exist are accepted.
    if (!content.artists.some((a) => a.id === id)) return c.json({ errors: ["artist does not exist"] }, 404);
    rmSync(join(contentRoot, "artists", `${id}.json`), { force: true });
    cache = { ...content, artists: content.artists.filter((a) => a.id !== id) };
    return c.json({ id });
  });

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
