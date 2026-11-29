import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";

const FREE = "aaaaaaaaaaa";
const EXAMPLE = "bbbbbbbbbbb";
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tragedie-delete-"));
  const w = (p: string, v: unknown) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), JSON.stringify(v));
  };
  const track = (id: string) => ({
    id: `yt:${id}`,
    title: id,
    artists: ["A"],
    link: `https://www.youtube.com/watch?v=${id}`,
    tags: [],
    ratings: {},
    pinned: false,
  });
  w("facets.json", [{ id: "mood", name: { en: "Mood" }, definition: { en: "x." } }]);
  w("dimensions.json", [{ id: "bass", name: { en: "Bass" }, definition: { en: "x." } }]);
  w(`tracks/${FREE}.json`, track(FREE));
  w(`tracks/${EXAMPLE}.json`, track(EXAMPLE));
  w("tags/warm.mood/tag.json", {
    id: "warm.mood",
    facet: "mood",
    examples: [{ trackId: `yt:${EXAMPLE}` }],
    related: [],
  });
  writeFileSync(join(root, "tags/warm.mood/en.md"), '---\nname: "Warm"\ndefinition: "Cosy."\n---\n');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const del = (app: ReturnType<typeof createApp>, id: string) => app.request(`/api/tracks/${id}`, { method: "DELETE" });

describe("DELETE /api/tracks/:videoId", () => {
  it("removes the file and the track from later loads", async () => {
    const app = createApp(root);
    expect((await del(app, FREE)).status).toBe(200);
    expect(existsSync(join(root, `tracks/${FREE}.json`))).toBe(false);
    const content = await (await app.request("/api/content")).json();
    expect(content.tracks.map((t: { id: string }) => t.id)).toEqual([`yt:${EXAMPLE}`]);
    expect(content.issues).toEqual([]);
  });

  it("reports a track that is already gone", async () => {
    const app = createApp(root);
    await del(app, FREE);
    expect((await del(app, FREE)).status).toBe(404);
  });

  it("refuses while a tag uses the track as an example, and keeps the file", async () => {
    const app = createApp(root);
    const res = await del(app, EXAMPLE);
    expect(res.status).toBe(409);
    expect((await res.json()).errors[0]).toContain("warm.mood");
    expect(existsSync(join(root, `tracks/${EXAMPLE}.json`))).toBe(true);
  });

  it("only accepts plain video ids, so it cannot reach other files", async () => {
    const app = createApp(root);
    expect((await del(app, "..%2Ffacets")).status).toBe(400);
    expect((await del(app, "short")).status).toBe(400);
    expect(existsSync(join(root, "facets.json"))).toBe(true);
  });
});
