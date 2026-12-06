import { describe, expect, it } from "vitest";
import { findLink, videoIdsFromResults } from "../server/findlink.js";

const ids = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"];
const results = (list: string[]) => list.map((id) => `{"videoRenderer":{"videoId":"${id}","x":1}}`).join(",");

/** Search answers with `list`; each video's YouTube Music page says what `pages` says. */
const fakeYoutube = (list: string[], pages: Record<string, [title: string, artist: string]>) =>
  (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://www.youtube.com/results")) return new Response(results(list));
    const id = /watch\?v=([\w-]{11})/.exec(url)?.[1];
    const page = id && url.startsWith("https://music.youtube.com/") ? pages[id] : undefined;
    return page
      ? new Response(`<meta property="og:title" content="${page[0]}"><meta property="og:description" content="${page[1]}">`)
      : new Response("", { status: 404 });
  }) as typeof fetch;

const track = { title: "Don't Stop Me Now", artists: ["Queen"] };

describe("videoIdsFromResults", () => {
  it("lists video ids in order, once each", () => {
    expect(videoIdsFromResults(results([ids[0]!, ids[1]!, ids[0]!]))).toEqual([ids[0], ids[1]]);
    expect(videoIdsFromResults("no results here")).toEqual([]);
  });
});

describe("findLink", () => {
  it("accepts an upload whose title and artists are the track's", async () => {
    const f = fakeYoutube(ids, { [ids[1]!]: ["Dont stop me now", "Queen"] });
    expect(await findLink(track, new Set(), f)).toEqual({
      link: `https://www.youtube.com/watch?v=${ids[1]}`,
      title: "Dont stop me now",
      artists: ["Queen"],
    });
  });

  it("says nothing when the results are only close", async () => {
    const f = fakeYoutube(ids, {
      [ids[0]!]: ["Don't Stop Me Now (Live)", "Queen"],
      [ids[1]!]: ["Don't Stop Me Now", "Some Cover Band"],
      [ids[2]!]: ["Don't Stop Me Now - Remastered", "Queen"],
    });
    expect(await findLink(track, new Set(), f)).toBeNull();
  });

  it("skips videos the library already has", async () => {
    const f = fakeYoutube(ids, { [ids[0]!]: ["Don't Stop Me Now", "Queen"] });
    expect(await findLink(track, new Set([ids[0]!]), f)).toBeNull();
  });

  it("does not guess without an artist", async () => {
    const f = fakeYoutube(ids, { [ids[0]!]: ["Don't Stop Me Now", "Queen"] });
    expect(await findLink({ title: track.title, artists: [] }, new Set(), f)).toBeNull();
  });

  it("reports a search that did not answer, rather than calling it not found", async () => {
    const down = (async () => new Response("", { status: 429 })) as typeof fetch;
    await expect(findLink(track, new Set(), down)).rejects.toThrow("did not answer");
  });
});
