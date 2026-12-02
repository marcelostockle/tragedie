import { describe, expect, it } from "vitest";
import type { Track } from "@tragedie/schema";
import { findDuplicates } from "../server/duplicates.js";

const t = (id: string, title: string, artists: string[], link?: string): Track => ({
  id,
  title,
  artists,
  ...(link ? { link } : {}),
  tags: [],
  ratings: {},
  pinned: false,
  archived: false,
});

const library = [
  t("yt:aaaaaaaaaaa", "Don't Stop Me Now", ["Queen"], "https://www.youtube.com/watch?v=aaaaaaaaaaa"),
  t("x:bbbbbbbbbb", "Awake", ["Tycho"], "https://tycho.bandcamp.com/track/awake"),
];

describe("findDuplicates", () => {
  it("matches the same title and artists, ignoring case, accents and punctuation", () => {
    expect(findDuplicates(library, { title: "dont stop me now!", artists: ["QUEEN"] })).toHaveLength(1);
    expect(findDuplicates(library, { title: "Awáke", artists: ["tycho"] })).toHaveLength(1);
  });

  it("matches the same link under another title", () => {
    const hit = findDuplicates(library, {
      title: "Something else",
      artists: ["Else"],
      link: "https://tycho.bandcamp.com/track/awake",
    });
    expect(hit.map((x) => x.id)).toEqual(["x:bbbbbbbbbb"]);
  });

  it("does not match different artists, or an empty title", () => {
    expect(findDuplicates(library, { title: "Awake", artists: ["Someone Else"] })).toEqual([]);
    expect(findDuplicates([t("x:cccccccccc", "", [])], { title: "", artists: [] })).toEqual([]);
  });
});
