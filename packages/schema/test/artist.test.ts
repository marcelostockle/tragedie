import { describe, expect, it } from "vitest";
import { Artist, normalizeName, serializeArtist, suggestTracks } from "../src/artist.js";
import { checkContent } from "../src/validate.js";
import { buildPublicData } from "../src/public.js";
import type { Content } from "../src/content.js";
import type { Track } from "../src/track.js";

const A = "yt:aaaaaaaaaaa";
const B = "yt:bbbbbbbbbbb";
const C = "yt:ccccccccccc";
const track = (id: string, title: string, artists: string[], archived = false): Track => ({
  id,
  title,
  artists,
  tags: [],
  ratings: {},
  pinned: false,
  archived,
});

describe("normalizeName", () => {
  it("ignores case, accents and punctuation, and keeps other scripts", () => {
    expect(normalizeName("Beyoncé")).toBe("beyonce");
    expect(normalizeName("  Guns N' Roses ")).toBe("guns n roses");
    expect(normalizeName("目黒 将司")).toBe("目黒 将司");
  });
});

describe("Artist", () => {
  const base = { id: "shoji-meguro", name: "Shoji Meguro" };
  it("fills defaults", () => {
    expect(Artist.parse(base)).toMatchObject({ aka: [], tracks: [] });
  });
  it("rejects an alias equal to the name, repeated aliases and repeated tracks", () => {
    const r = Artist.safeParse({
      ...base,
      aka: [
        { name: "SHOJI meguro", kind: "name" },
        { name: "Meguro", kind: "pseudonym" },
        { name: "meguro", kind: "pseudonym" },
      ],
      tracks: [{ trackId: A }, { trackId: A, role: "composer" }],
    });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.path.join("."))).toEqual(["aka.0.name", "aka.2.name", "tracks.1.trackId"]);
  });
  it("serializes in a fixed key order", () => {
    const text = serializeArtist(Artist.parse({ ...base, tracks: [{ role: "composer", trackId: A }] }));
    expect(text.indexOf('"trackId"')).toBeLessThan(text.indexOf('"role"'));
    expect(text.endsWith("}\n")).toBe(true);
  });
});

describe("suggestTracks", () => {
  const hub = {
    name: "Shoji Meguro",
    aka: [{ name: "目黒将司", kind: "name" as const }],
    tracks: [{ trackId: C }],
  };
  const tracks = [
    track(A, "Sunset Bridge", ["shoji MEGURO"]),
    track(B, "Remix of Something", ["Other", "Meguro, Shoji"]),
    track(C, "Already listed", ["Shoji Meguro"]),
    track("yt:ddddddddddd", "Hidden", ["Shoji Meguro"], true),
    track("yt:eeeeeeeeeee", "Shoji Meguro Tribute", ["Someone"]),
    track("yt:fffffffffff", "Unrelated", ["Nobody"]),
  ];
  const got = suggestTracks(hub, tracks);

  it("suggests credits first, then mentions, skipping listed and archived tracks", () => {
    expect(got.map((s) => [s.track.id, s.match])).toEqual([
      [A, "credit"],
      ["yt:eeeeeeeeeee", "mention"],
    ]);
  });
  it("matches on aliases too", () => {
    const more = suggestTracks(hub, [track("yt:ggggggggggg", "X", ["目黒将司"])]);
    expect(more[0]).toMatchObject({ match: "credit", via: "目黒将司" });
  });
  it("never lets a short name match inside a longer word", () => {
    expect(suggestTracks({ name: "Ann", aka: [], tracks: [] }, [track(A, "Joanna", ["Hannah"])])).toEqual([]);
  });
});

describe("content checks", () => {
  const content = (artists: Artist[], tracks = [track(A, "A", ["X"]), track(B, "B", ["X"], true)]): Content => ({
    facets: [],
    dimensions: [],
    tags: [],
    tracks,
    artists,
  });
  const hub = (id: string, name: string, tracks: Artist["tracks"] = []): Artist => ({ id, name, aka: [], tracks });

  it("accepts a good hub", () => {
    expect(checkContent(content([hub("x", "X", [{ trackId: A }])]))).toEqual([]);
  });
  it("flags unknown and archived tracks, duplicate ids and clashing names", () => {
    const issues = checkContent(
      content([hub("x", "X", [{ trackId: C }, { trackId: B }]), hub("x", "x"), hub("y", "X")]),
    ).map((i) => `${i.file}: ${i.message}`);
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining("listed track not found"),
        expect.stringContaining("listed track is archived"),
        expect.stringContaining("duplicate artist id: x"),
        expect.stringContaining('name "X" is already the name of artist x'),
      ]),
    );
  });
});

describe("public data", () => {
  it("lists only tracks that are still public", () => {
    const data = buildPublicData({
      facets: [],
      dimensions: [],
      tags: [],
      tracks: [track(A, "A", ["X"]), track(B, "B", ["X"], true)],
      artists: [{ id: "x", name: "X", aka: [], tracks: [{ trackId: A }, { trackId: B }] }],
    });
    expect(data.artists).toEqual([{ id: "x", name: "X", aka: [], tracks: [{ trackId: A }] }]);
  });
});
