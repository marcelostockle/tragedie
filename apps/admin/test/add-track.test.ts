import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";
import { fromOembed, fromSpotify, fromYoutubeMusic, lookup, parseMeta, spotifyTrackId } from "../server/lookup.js";

const YTM = `<meta property="og:title" content="Don&#39;t Stop Me Now"><meta property="og:description" content="Queen">`;
const SPOTIFY = `<meta property="og:title" content="Never Gonna Give You Up">
<meta property="og:description" content="Rick Astley · Whenever You Need Somebody · Song · 1987">
<meta name="music:release_date" content="1987-11-12">
<meta name="music:musician_description" content="Rick Astley">`;

/** A fetch that answers from a URL-prefix table and 404s everything else. */
const fakeFetch = (table: Record<string, string>) =>
  (async (input: RequestInfo | URL) => {
    const url = String(input);
    const hit = Object.entries(table).find(([prefix]) => url.startsWith(prefix));
    return hit ? new Response(hit[1]) : new Response("", { status: 404 });
  }) as typeof fetch;

describe("metadata parsing", () => {
  it("reads meta tags and decodes entities", () => {
    expect(parseMeta(YTM).get("og:title")).toEqual(["Don't Stop Me Now"]);
  });

  it("takes title and artist from a YouTube Music page", () => {
    expect(fromYoutubeMusic(YTM)).toEqual({ title: "Don't Stop Me Now", artists: ["Queen"] });
  });

  it("ignores a video description in place of an artist", () => {
    const html = `<meta property="og:title" content="A cover"><meta property="og:description" content="${"long ".repeat(30)}">`;
    expect(fromYoutubeMusic(html)).toEqual({ title: "A cover", artists: [] });
  });

  it("drops the ' - Topic' suffix from oEmbed channels", () => {
    expect(fromOembed({ title: "T", author_name: "Queen - Topic" })).toEqual({ title: "T", artists: ["Queen"] });
  });

  it("reads Spotify's title, artists, album and year", () => {
    expect(fromSpotify(SPOTIFY)).toEqual({
      title: "Never Gonna Give You Up",
      artists: ["Rick Astley"],
      album: "Whenever You Need Somebody",
      year: "1987",
    });
  });

  it("finds Spotify track ids", () => {
    expect(spotifyTrackId("https://open.spotify.com/intl-es/track/4cOdK2wGLETKBW3PvgPWqT?si=x")).toBe("4cOdK2wGLETKBW3PvgPWqT");
    expect(spotifyTrackId("https://open.spotify.com/album/5Z9iiGl2FcIfa3BMiv6OIw")).toBeNull();
  });
});

describe("lookup", () => {
  const f = fakeFetch({
    "https://music.youtube.com/watch": YTM,
    "https://www.youtube.com/oembed": JSON.stringify({ title: "Raw title", author_name: "Queen - Topic" }),
    "https://open.spotify.com/track/": SPOTIFY,
  });

  it("prefers YouTube Music and returns the video id", async () => {
    expect(await lookup("https://youtu.be/1UjLFMg18cY", f)).toEqual({
      source: "youtube",
      videoId: "1UjLFMg18cY",
      link: "https://www.youtube.com/watch?v=1UjLFMg18cY",
      title: "Don't Stop Me Now",
      artists: ["Queen"],
    });
  });

  it("falls back to oEmbed when the music page has nothing", async () => {
    const only = fakeFetch({ "https://www.youtube.com/oembed": JSON.stringify({ title: "Raw", author_name: "Queen - Topic" }) });
    expect(await lookup("https://www.youtube.com/watch?v=1UjLFMg18cY", only)).toMatchObject({ title: "Raw", artists: ["Queen"] });
  });

  it("has no video id for Spotify links", async () => {
    const r = await lookup("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT", f);
    expect(r).toMatchObject({ source: "spotify", album: "Whenever You Need Somebody" });
    expect(r.videoId).toBeUndefined();
  });

  it("reads SoundCloud's oEmbed and keeps the cleaned link", async () => {
    const sc = fakeFetch({
      "https://soundcloud.com/oembed": JSON.stringify({ title: "Flickermood by Forss", author_name: "Forss" }),
    });
    expect(await lookup("https://soundcloud.com/forss/flickermood?si=abc", sc)).toEqual({
      source: "soundcloud",
      link: "https://soundcloud.com/forss/flickermood",
      title: "Flickermood",
      artists: ["Forss"],
    });
  });

  it("keeps the link and says so when a site cannot be read", async () => {
    const bc = await lookup("https://tycho.bandcamp.com/track/awake?utm_source=x", fakeFetch({}));
    expect(bc).toMatchObject({ source: "bandcamp", link: "https://tycho.bandcamp.com/track/awake", artists: [] });
    expect(bc.note).toMatch(/by hand/);
    expect(await lookup("https://example.org/x", fakeFetch({}))).toMatchObject({ source: "other", link: "https://example.org/x" });
  });

  it("rejects non-links and unknown videos", async () => {
    await expect(lookup("not a link", f)).rejects.toThrow(/Not a web link/);
    await expect(lookup("https://youtu.be/1UjLFMg18cY", fakeFetch({}))).rejects.toThrow(/did not return/);
  });
});

describe("POST /api/tracks", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "tragedie-add-"));
    const w = (p: string, v: unknown) => {
      mkdirSync(join(root, p, ".."), { recursive: true });
      writeFileSync(join(root, p), JSON.stringify(v));
    };
    w("facets.json", [{ id: "timbre", name: { en: "Timbre" }, definition: { en: "x." } }]);
    w("dimensions.json", [{ id: "bass", name: { en: "Bass" }, definition: { en: "x." } }]);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const post = (app: ReturnType<typeof createApp>, path: string, body: unknown) =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("creates a track from any YouTube link form, with a cleaned link", async () => {
    const app = createApp(root);
    const res = await post(app, "/api/tracks", {
      link: "https://music.youtube.com/watch?v=1UjLFMg18cY&list=PLx",
      title: "Don't Stop Me Now",
      artists: ["Queen"],
      album: "Jazz",
    });
    expect(res.status).toBe(201);
    const saved = JSON.parse(readFileSync(join(root, "tracks/1UjLFMg18cY.json"), "utf8"));
    expect(saved).toMatchObject({
      id: "yt:1UjLFMg18cY",
      link: "https://www.youtube.com/watch?v=1UjLFMg18cY",
      tags: [],
      ratings: {},
      pinned: false,
      album: "Jazz",
    });
    expect(saved.lastUpdated).toBeTruthy();
  });

  it("refuses a repeated video, a bad link and a blank title", async () => {
    const app = createApp(root);
    const body = { link: "https://youtu.be/1UjLFMg18cY", title: "T", artists: [] };
    expect((await post(app, "/api/tracks", body)).status).toBe(201);
    expect((await post(app, "/api/tracks", body)).status).toBe(409);
    expect((await post(app, "/api/tracks", { ...body, title: "Other", link: "not a link" })).status).toBe(400);
    expect((await post(app, "/api/tracks", { ...body, link: "https://youtu.be/AAAAAAAAAAA", title: "" })).status).toBe(400);
    expect(existsSync(join(root, "tracks/AAAAAAAAAAA.json"))).toBe(false);
  });

  it("adds a track from another site, or with no link, under a minted id", async () => {
    const app = createApp(root);
    const bc = await (
      await post(app, "/api/tracks", {
        link: "https://tycho.bandcamp.com/track/awake?utm_source=x",
        title: "Awake",
        artists: ["Tycho"],
      })
    ).json();
    expect(bc.id).toMatch(/^x:[a-z0-9]{10}$/);
    expect(bc.link).toBe("https://tycho.bandcamp.com/track/awake");
    const bare = await (await post(app, "/api/tracks", { title: "Unlisted", artists: ["Nobody"] })).json();
    expect(bare.id).toMatch(/^x:[a-z0-9]{10}$/);
    expect(bare).not.toHaveProperty("link");

    // Files are named after the id, and the content still validates and reloads whole.
    for (const t of [bc, bare]) expect(existsSync(join(root, `tracks/x-${t.id.slice(2)}.json`))).toBe(true);
    const content = await (await app.request("/api/content")).json();
    expect(content.issues).toEqual([]);
    expect(content.tracks).toHaveLength(2);
  });

  it("warns about a track that looks like one it already has, unless told to go ahead", async () => {
    const app = createApp(root);
    const first = { link: "https://tycho.bandcamp.com/track/awake", title: "Awake", artists: ["Tycho"] };
    expect((await post(app, "/api/tracks", first)).status).toBe(201);

    const again = await post(app, "/api/tracks", { ...first, title: "AWAKE!", artists: ["tycho"] });
    expect(again.status).toBe(409);
    expect((await again.json()).duplicates).toHaveLength(1);
    expect((await post(app, "/api/tracks", { ...first, title: "Different", artists: ["Else"] })).status).toBe(409);

    expect((await post(app, "/api/tracks", { ...first, allowDuplicate: true })).status).toBe(201);
  });

  it("edits and deletes a minted-id track through its file name", async () => {
    const app = createApp(root);
    const t = await (await post(app, "/api/tracks", { title: "Unlisted", artists: ["N"] })).json();
    const stem = `x-${t.id.slice(2)}`;
    const put = await app.request(`/api/tracks/${stem}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...t, link: "https://example.org/found-it" }),
    });
    expect(put.status).toBe(200);
    expect((await put.json()).link).toBe("https://example.org/found-it");
    expect((await app.request(`/api/tracks/${stem}`, { method: "DELETE" })).status).toBe(200);
    expect(existsSync(join(root, `tracks/${stem}.json`))).toBe(false);
  });

  it("serves lookups through the injected fetch", async () => {
    const app = createApp(root, fakeFetch({ "https://music.youtube.com/watch": YTM }));
    const res = await post(app, "/api/lookup", { url: "https://youtu.be/1UjLFMg18cY" });
    expect(await res.json()).toMatchObject({ videoId: "1UjLFMg18cY", title: "Don't Stop Me Now" });
    expect((await post(app, "/api/lookup", { url: "nope" })).status).toBe(422);
    expect((await post(app, "/api/lookup", {})).status).toBe(400);
  });
});
