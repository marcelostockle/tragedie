import { describe, expect, it } from "vitest";
import type { PublicArtist, PublicDictionary, PublicTrack } from "@tragedie/schema/browser";
import { buildProfile } from "../src/lib/artist";

const dict = {
  locale: "en",
  facets: [
    { id: "mood", name: "Mood", definition: "" },
    { id: "genre", name: "Genre", definition: "" },
  ],
  dimensions: [],
  tags: [
    { id: "warm.mood", facet: "mood", name: "Warm", definition: "Cosy." },
    { id: "calm.mood", facet: "mood", name: "Calm", definition: "Still." },
    { id: "jazz.genre", facet: "genre", name: "Jazz", definition: "Jazz." },
  ],
} as unknown as PublicDictionary;

const track = (id: string, artists: string[], tags: string[] = [], ratings: Record<string, number> = {}): PublicTrack => ({
  id: `yt:${id.padEnd(11, "x")}`,
  title: id,
  artists,
  ratings,
  tags,
  pinned: false,
});

const t1 = track("a", ["Shoji Meguro", "Lotus Juice"], ["warm.mood", "jazz.genre"], { bass: 4, mix: 2 });
const t2 = track("b", ["目黒将司", "Someone", "someone"], ["warm.mood", "calm.mood"], { bass: 3 });
const t3 = track("c", ["Shoji Meguro"]);
const tracks = [t1, t2, t3];

const hub: PublicArtist = {
  id: "shoji-meguro",
  name: "Shoji Meguro",
  aka: [{ name: "目黒将司", kind: "name" }],
  tracks: [{ trackId: t1.id, role: "composer" }, { trackId: t2.id, role: "composer" }, { trackId: t3.id }],
};
const lotus: PublicArtist = {
  id: "lotus-juice",
  name: "Lotus Juice",
  aka: [{ name: "Lotus  JUICE!", kind: "pseudonym" }],
  tracks: [],
};

describe("buildProfile", () => {
  const p = buildProfile(hub, [hub, lotus], tracks, dict, "en");

  it("keeps the owner's order and counts tagged tracks", () => {
    expect(p.tracks.map((x) => x.track.title)).toEqual(["a", "b", "c"]);
    expect(p.taggedCount).toBe(2);
  });

  it("averages ratings only over rated tracks, and omits dimensions nobody rated", () => {
    expect(p.ratings).toEqual({ bass: 3.5, mix: 2 });
    expect(p.ratedCounts).toEqual({ bass: 2, mix: 1 });
    expect(p.ratings).not.toHaveProperty("cadence");
  });

  it("groups tags by facet in file order, commonest first", () => {
    expect(p.facets.map((f) => [f.name, f.tags.map((t) => [t.name, t.count])])).toEqual([
      ["Mood", [["Warm", 2], ["Calm", 1]]],
      ["Genre", [["Jazz", 1]]],
    ]);
  });

  it("lists co-featured artists once per track, links hubs, and leaves out the artist's own names", () => {
    expect(p.coFeatured).toEqual([
      { name: "Lotus Juice", count: 1, hub: { id: "lotus-juice", name: "Lotus Juice" } },
      { name: "Someone", count: 1 },
    ]);
  });

  it("summarises roles", () => {
    expect(p.roles).toEqual([{ role: "composer", count: 2 }]);
  });

  it("skips listed tracks that are no longer public, and copes with an empty hub", () => {
    const empty = buildProfile({ ...hub, tracks: [{ trackId: "yt:zzzzzzzzzzz" }] }, [hub], tracks, dict, "en");
    expect(empty).toMatchObject({ tracks: [], taggedCount: 0, ratings: {}, facets: [], coFeatured: [], roles: [] });
  });
});
