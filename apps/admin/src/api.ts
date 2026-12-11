import type { Content, Issue, LoadedTag } from "@tragedie/schema";
import { trackStem, type Artist, type Track } from "@tragedie/schema/browser";

export type Loaded = Content & { issues: Issue[] };
export type { LoadedTag };

/** A failed request, with the status and the server's JSON so callers can react to specifics. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: { duplicates?: string[] },
  ) {
    super(message);
  }
}

async function send<T>(method: string, url: string, body: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await r.json();
  if (!r.ok) throw new ApiError((json.errors as string[]).join("\n"), r.status, json);
  return json;
}

export async function loadAll(): Promise<Loaded> {
  const r = await fetch("/api/content");
  if (!r.ok) throw new Error(`load failed: ${r.status}`);
  return r.json();
}

/** Resolves to the saved track; rejects with an Error listing the problems. */
export const saveTrack = (track: Track) =>
  send<Track>("PUT", `/api/tracks/${trackStem(track.id)}`, track);

/** Rejects with the server's reason, for example when a tag still uses the track as an example. */
export const deleteTrack = (id: string) => send<{ id: string }>("DELETE", `/api/tracks/${trackStem(id)}`, undefined);

export interface Lookup {
  source: "youtube" | "spotify" | "soundcloud" | "bandcamp" | "other";
  videoId?: string;
  link?: string;
  note?: string;
  title?: string;
  artists: string[];
  album?: string;
  year?: string;
}

export const lookupLink = (url: string) => send<Lookup>("POST", "/api/lookup", { url });

export interface FoundLink {
  link: string;
  title: string;
  artists: string[];
}

/** Resolves to `null` when nothing was a certain match; rejects when the search itself failed. */
export const findLink = (t: { title: string; artists: string[] }) =>
  send<{ found: FoundLink | null }>("POST", "/api/find-link", t).then((r) => r.found);

export interface NewTrack {
  /** Optional. A YouTube link gives the track its id; any other link, or none, mints one. */
  link?: string;
  /** Add even though it looks like a track already in the library. */
  allowDuplicate?: boolean;
  title: string;
  artists: string[];
  album?: string;
}

export const createTrack = (t: NewTrack) => send<Track>("POST", "/api/tracks", t);

export interface TagPayload {
  file: LoadedTag["file"];
  prose: LoadedTag["prose"];
}

export const createTag = (p: TagPayload) => send<LoadedTag>("POST", "/api/tags", p);
export const updateTag = (p: TagPayload) =>
  send<LoadedTag>("PUT", `/api/tags/${p.file.id}`, p);

export const createArtist = (a: Artist) => send<Artist>("POST", "/api/artists", a);
export const updateArtist = (a: Artist) => send<Artist>("PUT", `/api/artists/${a.id}`, a);
export const deleteArtist = (id: string) => send<{ id: string }>("DELETE", `/api/artists/${id}`, undefined);
