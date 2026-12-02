import { describe, expect, it } from "vitest";
import { markdownList } from "../src/lib/list";

const track = (title: string, artists: string[], link = "u") => ({ title, artists, link });

describe("markdownList", () => {
  it("writes one markdown link per line, in order, as 'artists - title'", () => {
    expect(
      markdownList([
        track("One", ["Queen"], "https://www.youtube.com/watch?v=aaaaaaaaaaa"),
        track("Two (Remix)", ["Moe Shop", "Puniden"], "https://www.youtube.com/watch?v=bbbbbbbbbbb"),
      ]),
    ).toBe(
      "- [Queen - One](https://www.youtube.com/watch?v=aaaaaaaaaaa)\n" +
        "- [Moe Shop & Puniden - Two (Remix)](https://www.youtube.com/watch?v=bbbbbbbbbbb)",
    );
  });

  it("uses just the title when no artist is listed", () => {
    expect(markdownList([track("Solo", [])])).toBe("- [Solo](u)");
  });

  it("escapes brackets so the link text cannot end early", () => {
    expect(markdownList([track("A [live] \\ cut", ["X [Y]"])])).toBe("- [X \\[Y\\] - A \\[live\\] \\\\ cut](u)");
  });

  it("keeps the same line, minus the address, for a track with no link", () => {
    expect(markdownList([{ title: "Unlisted", artists: ["Nobody"] }])).toBe("- [Nobody - Unlisted]");
  });

  it("is empty for no tracks", () => {
    expect(markdownList([])).toBe("");
  });
});
