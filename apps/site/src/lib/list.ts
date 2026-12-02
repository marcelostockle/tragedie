import type { PublicTrack } from "@tragedie/schema/browser";

/** Backslashes and brackets in a title would end the link text early or escape it. */
const escapeText = (s: string) => s.replace(/([\\[\]])/g, "\\$1");

/** One `- [artists - title](url)` line per track, in the order given, with no trailing newline. */
export function markdownList(tracks: Pick<PublicTrack, "artists" | "title" | "link">[]): string {
  return tracks
    .map((t) => {
      const artists = t.artists.join(" & ");
      // A track with no artist listed is just its title, not " - Title".
      const text = artists ? `${artists} - ${t.title}` : t.title;
      // A track with no link keeps the same line, minus the address.
      return t.link ? `- [${escapeText(text)}](${t.link})` : `- [${escapeText(text)}]`;
    })
    .join("\n");
}
