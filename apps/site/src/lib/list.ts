import type { PublicTrack } from "@tragedie/schema/browser";

/** Backslashes and brackets in a title would end the link text early or escape it. */
const escapeText = (s: string) => s.replace(/([\\[\]])/g, "\\$1");

/** One `- [title](url)` line per track, in the order given, with no trailing newline. */
export function markdownList(tracks: Pick<PublicTrack, "title" | "link">[]): string {
  return tracks.map((t) => `- [${escapeText(t.title)}](${t.link})`).join("\n");
}
