import { describe, expect, it } from "vitest";
import { Track, serializeTrack } from "../src/track.js";
import { cleanLink, linkSite, newTrackId, trackIdFromStem, trackStem } from "../src/url.js";

describe("cleanLink", () => {
  it("collapses YouTube links as before", () => {
    expect(cleanLink("https://music.youtube.com/watch?v=1UjLFMg18cY&list=PLx")).toBe(
      "https://www.youtube.com/watch?v=1UjLFMg18cY",
    );
  });

  it("drops tracking parameters and the fragment from other links, and keeps the rest", () => {
    expect(cleanLink("https://tycho.bandcamp.com/track/awake?utm_source=x&from=embed#t=10")).toBe(
      "https://tycho.bandcamp.com/track/awake?from=embed",
    );
    expect(cleanLink("https://soundcloud.com/forss/flickermood?si=abc&in=forss/sets/soulhack")).toBe(
      "https://soundcloud.com/forss/flickermood?in=forss%2Fsets%2Fsoulhack",
    );
  });

  it("is idempotent", () => {
    const once = cleanLink("https://soundcloud.com/forss/flickermood?si=abc&in=forss/sets/soulhack")!;
    expect(cleanLink(once)).toBe(once);
  });

  it("rejects anything that is not a web link", () => {
    expect(cleanLink("not a url")).toBeNull();
    expect(cleanLink("ftp://example.com/x")).toBeNull();
    expect(cleanLink("javascript:alert(1)")).toBeNull();
  });
});

describe("linkSite", () => {
  it("names the places links go", () => {
    expect(linkSite("https://www.youtube.com/watch?v=1UjLFMg18cY")).toBe("YouTube");
    expect(linkSite("https://tycho.bandcamp.com/track/awake")).toBe("Bandcamp");
    expect(linkSite("https://soundcloud.com/forss/flickermood")).toBe("SoundCloud");
    expect(linkSite("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT")).toBe("Spotify");
    expect(linkSite("https://www.example.org/a")).toBe("example.org");
  });
});

describe("track ids", () => {
  it("mints distinct ids the schema accepts", () => {
    const ids = new Set(Array.from({ length: 200 }, newTrackId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^x:[a-z0-9]{10}$/);
  });

  it("maps ids to file stems and back", () => {
    expect(trackStem("yt:1UjLFMg18cY")).toBe("1UjLFMg18cY");
    expect(trackStem("x:abcde12345")).toBe("x-abcde12345");
    expect(trackIdFromStem("1UjLFMg18cY")).toBe("yt:1UjLFMg18cY");
    expect(trackIdFromStem("x-abcde12345")).toBe("x:abcde12345");
    expect(trackIdFromStem("..%2Ffacets")).toBeNull();
    expect(trackIdFromStem("x-SHORT")).toBeNull();
  });
});

describe("tracks without a YouTube video", () => {
  const base = { id: "x:abcde12345", title: "T", artists: ["A"], tags: [], ratings: {}, pinned: false };

  it("accepts a minted id with a link from another site, or with no link at all", () => {
    expect(Track.safeParse({ ...base, link: "https://tycho.bandcamp.com/track/awake" }).success).toBe(true);
    const bare = Track.parse(base);
    expect(bare.link).toBeUndefined();
    expect(serializeTrack(bare)).not.toContain("link");
  });

  it("still requires a link to be in cleaned form", () => {
    expect(Track.safeParse({ ...base, link: "https://tycho.bandcamp.com/track/awake?utm_source=x" }).success).toBe(false);
    expect(Track.safeParse({ ...base, link: "not a url" }).success).toBe(false);
  });

  it("rejects ids that are neither form", () => {
    expect(Track.safeParse({ ...base, id: "x:SHORT" }).success).toBe(false);
    expect(Track.safeParse({ ...base, id: "sc:whatever" }).success).toBe(false);
  });
});
