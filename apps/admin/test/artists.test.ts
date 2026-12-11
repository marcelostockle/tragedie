import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";

const A = "aaaaaaaaaaa";
const B = "bbbbbbbbbbb";
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tragedie-artists-"));
  const w = (p: string, v: unknown) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), JSON.stringify(v));
  };
  const track = (id: string) => ({
    id: `yt:${id}`,
    title: id,
    artists: ["Shoji Meguro"],
    link: `https://www.youtube.com/watch?v=${id}`,
    tags: [],
    ratings: {},
    pinned: false,
  });
  w("facets.json", []);
  w("dimensions.json", []);
  w(`tracks/${A}.json`, track(A));
  w(`tracks/${B}.json`, track(B));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const send = (app: ReturnType<typeof createApp>, method: string, url: string, body?: unknown) =>
  app.request(url, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const hub = {
  id: "shoji-meguro",
  name: "Shoji Meguro",
  aka: [{ name: "目黒将司", kind: "name" }],
  tracks: [{ trackId: `yt:${A}`, role: "composer" }],
};

describe("artist hubs", () => {
  it("creates, updates and deletes a hub as its own file", async () => {
    const app = createApp(root);
    const file = join(root, "artists/shoji-meguro.json");

    expect((await send(app, "POST", "/api/artists", hub)).status).toBe(201);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(hub);
    expect((await (await app.request("/api/content")).json()).artists).toHaveLength(1);

    const edited = { ...hub, tracks: [...hub.tracks, { trackId: `yt:${B}` }] };
    expect((await send(app, "PUT", "/api/artists/shoji-meguro", edited)).status).toBe(200);
    expect(JSON.parse(readFileSync(file, "utf8")).tracks).toHaveLength(2);

    expect((await send(app, "DELETE", "/api/artists/shoji-meguro")).status).toBe(200);
    expect(existsSync(file)).toBe(false);
  });

  it("rejects a duplicate id, an unknown track, a clashing name and an id change, writing nothing", async () => {
    const app = createApp(root);
    await send(app, "POST", "/api/artists", hub);

    expect((await send(app, "POST", "/api/artists", hub)).status).toBe(409);

    const ghost = await send(app, "POST", "/api/artists", { id: "x", name: "X", tracks: [{ trackId: "yt:zzzzzzzzzzz" }] });
    expect(ghost.status).toBe(422);
    expect(existsSync(join(root, "artists/x.json"))).toBe(false);

    const clash = await send(app, "POST", "/api/artists", { id: "meguro", name: "shoji meguro" });
    expect(clash.status).toBe(422);

    expect((await send(app, "PUT", "/api/artists/shoji-meguro", { ...hub, id: "other" })).status).toBe(400);
    expect((await send(app, "DELETE", "/api/artists/nobody")).status).toBe(404);
  });

  it("stops a listed track from being deleted or archived", async () => {
    const app = createApp(root);
    await send(app, "POST", "/api/artists", hub);

    const del = await send(app, "DELETE", `/api/tracks/${A}`);
    expect(del.status).toBe(409);
    expect((await del.json()).errors[0]).toContain("artist shoji-meguro");

    const track = (await (await app.request("/api/content")).json()).tracks.find((t: any) => t.id === `yt:${A}`);
    expect((await send(app, "PUT", `/api/tracks/${A}`, { ...track, archived: true })).status).toBe(409);
    // A track that is not listed is still free to go.
    expect((await send(app, "DELETE", `/api/tracks/${B}`)).status).toBe(200);
  });
});
