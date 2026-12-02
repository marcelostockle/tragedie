import { describe, expect, it } from "vitest";
import { serializeTrack, Track } from "../src/track.js";

const base = {
  id: "yt:aaaaaaaaaaa",
  title: "A",
  artists: ["X"],
  link: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
  tags: [],
  ratings: {},
  pinned: false,
};

describe("archived", () => {
  it("defaults to false, so existing files stay valid", () => {
    expect(Track.parse(base).archived).toBe(false);
  });

  it("is written to the file only when true", () => {
    expect(serializeTrack(Track.parse(base))).not.toContain("archived");
    const text = serializeTrack(Track.parse({ ...base, archived: true, lastUpdated: "2026-12-01T00:00:00.000Z" }));
    expect(Object.keys(JSON.parse(text))).toEqual([
      "id", "title", "artists", "link", "tags", "ratings", "pinned", "archived", "lastUpdated",
    ]);
  });
});
