/**
 * YouTube URL cleaning. Run once at import/edit time, never at render time.
 * Policy: keep only `v`; every other param is dropped.
 */

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

export function isVideoId(s: string): boolean {
  return VIDEO_ID.test(s);
}

/** Extract the video id from any YouTube URL form, or null if none. */
export function extractVideoId(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (!HOSTS.has(url.hostname.toLowerCase())) return null;

  const segments = url.pathname.split("/").filter(Boolean);
  let candidate: string | null | undefined;
  if (url.hostname.toLowerCase().endsWith("youtu.be")) {
    candidate = segments[0];
  } else if (segments[0] === "watch") {
    candidate = url.searchParams.get("v");
  } else if (["shorts", "embed", "live", "v"].includes(segments[0] ?? "")) {
    candidate = segments[1];
  }
  return candidate && isVideoId(candidate) ? candidate : null;
}

export const canonicalLink = (videoId: string) =>
  `https://www.youtube.com/watch?v=${videoId}`;

/** Canonicalize to `https://www.youtube.com/watch?v=<id>`, or null if not a video URL. */
export function cleanYoutubeUrl(input: string): string | null {
  const id = extractVideoId(input);
  return id ? canonicalLink(id) : null;
}

export const trackIdFromVideoId = (videoId: string) => `yt:${videoId}`;

export function videoIdFromTrackId(trackId: string): string | null {
  const m = /^yt:([A-Za-z0-9_-]{11})$/.exec(trackId);
  return m ? m[1]! : null;
}

// --- Links from any source ---------------------------------------------------------------

/** Parameters that only say where a click came from. Everything else may matter, so it stays. */
const TRACKING = /^(utm_.*|si|fbclid|gclid|igshid|mc_cid|mc_eid)$/i;

/**
 * Clean a link from any source, once, at import/edit time. YouTube links collapse to the
 * canonical form; other http(s) links lose tracking parameters and the fragment. Returns null
 * for anything that is not a web link. Idempotent.
 */
export function cleanLink(input: string): string | null {
  const youtube = cleanYoutubeUrl(input);
  if (youtube) return youtube;
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.hash = "";
  return url.toString();
}

export const isYoutubeLink = (link: string) => extractVideoId(link) !== null;

/** A short name for where a link goes, for "Open on …" text. */
export function linkSite(link: string): string {
  if (isYoutubeLink(link)) return "YouTube";
  let host: string;
  try {
    host = new URL(link).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return link;
  }
  const known: [RegExp, string][] = [
    [/(^|\.)bandcamp\.com$/, "Bandcamp"],
    [/(^|\.)soundcloud\.com$/, "SoundCloud"],
    [/(^|\.)spotify\.com$/, "Spotify"],
  ];
  return known.find(([re]) => re.test(host))?.[1] ?? host;
}

// --- Track ids and file names ------------------------------------------------------------
// `yt:<videoId>` for tracks that came from YouTube, `x:<10 chars>` for everything else. A
// minted id carries no meaning and never changes, so a link can come, go or move freely.

const MINTED_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** A fresh id for a track with no YouTube video. */
export function newTrackId(): string {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  return `x:${[...bytes].map((b) => MINTED_ALPHABET[b % MINTED_ALPHABET.length]).join("")}`;
}

/**
 * The file name (without `.json`) for a track id. YouTube tracks keep the bare video id, so
 * existing files stay put; minted ids get an `x-` prefix. The two cannot collide: a video id
 * is exactly 11 characters and `x-` plus a minted key is 12.
 */
export function trackStem(id: string): string {
  return id.startsWith("x:") ? `x-${id.slice(2)}` : id.slice(3);
}

/** The reverse of `trackStem`, or null if the stem is neither form. */
export function trackIdFromStem(stem: string): string | null {
  if (/^x-[a-z0-9]{10}$/.test(stem)) return `x:${stem.slice(2)}`;
  return isVideoId(stem) ? `yt:${stem}` : null;
}
