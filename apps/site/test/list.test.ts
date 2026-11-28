import { describe, expect, it } from "vitest";
import { markdownList } from "../src/lib/list";

describe("markdownList", () => {
  it("writes one markdown link per line, in order", () => {
    expect(
      markdownList([
        { title: "One", link: "https://www.youtube.com/watch?v=aaaaaaaaaaa" },
        { title: "Two (Remix)", link: "https://www.youtube.com/watch?v=bbbbbbbbbbb" },
      ]),
    ).toBe("- [One](https://www.youtube.com/watch?v=aaaaaaaaaaa)\n- [Two (Remix)](https://www.youtube.com/watch?v=bbbbbbbbbbb)");
  });

  it("escapes brackets so the link text cannot end early", () => {
    expect(markdownList([{ title: "A [live] \\ cut", link: "u" }])).toBe("- [A \\[live\\] \\\\ cut](u)");
  });

  it("is empty for no tracks", () => {
    expect(markdownList([])).toBe("");
  });
});
