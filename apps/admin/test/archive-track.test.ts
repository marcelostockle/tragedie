import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";

const ID = "aaaaaaaaaaa";
const EXAMPLE = "bbbbbbbbbbb";
let root: string;

const track = (id: string) => ({
  id: `yt:${id}`,
  title: id,
  artists: ["A"],
  link: `https://www.youtube.com/watch?v=${id}`,
  tags: [],
  ratings: {},
  pinned: false,
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tragedie-archive-"));
  const w = (p: string, v: unknown) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), JSON.stringify(v));
  };
  w("facets.json", [{ id: "mood", name: { en: "Mood" }, definition: { en: "x." } }]);
  w("dimensions.json", [{ id: "bass", name: { en: "Bass" }, definition: { en: "x." } }]);
  w(`tracks/${ID}.json`, track(ID));
  w(`tracks/${EXAMPLE}.json`, track(EXAMPLE));
  w("tags/warm.mood/tag.json", { id: "warm.mood", facet: "mood", examples: [{ trackId: `yt:${EXAMPLE}` }], related: [] });
  writeFileSync(join(root, "tags/warm.mood/en.md"), '---\nname: "Warm"\ndefinition: "Cosy."\n---\n');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const put = (app: ReturnType<typeof createApp>, id: string, body: unknown) =>
  app.request(`/api/tracks/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const onDisk = (id: string) => JSON.parse(readFileSync(join(root, `tracks/${id}.json`), "utf8"));

describe("archiving a track", () => {
  it("writes the flag only while archived, and removes it again on unarchive", async () => {
    const app = createApp(root);
    expect((await put(app, ID, { ...track(ID), archived: true })).status).toBe(200);
    expect(onDisk(ID).archived).toBe(true);

    expect((await put(app, ID, { ...track(ID), archived: false })).status).toBe(200);
    expect(onDisk(ID)).not.toHaveProperty("archived");
  });

  it("shows archived tracks in the admin's own content", async () => {
    const app = createApp(root);
    await put(app, ID, { ...track(ID), archived: true });
    const content = await (await app.request("/api/content")).json();
    expect(content.tracks.find((t: { id: string }) => t.id === `yt:${ID}`).archived).toBe(true);
  });

  it("refuses to archive a track a tag uses as an example", async () => {
    const app = createApp(root);
    const res = await put(app, EXAMPLE, { ...track(EXAMPLE), archived: true });
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toContain("before archiving");
    expect(onDisk(EXAMPLE)).not.toHaveProperty("archived");
  });
});
