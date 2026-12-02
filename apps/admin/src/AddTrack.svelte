<script lang="ts">
  import type { Track } from "@tragedie/schema/browser";
  import { ApiError, createTrack, lookupLink, type Lookup } from "./api";

  let { onCreated }: { onCreated: (t: Track) => void } = $props();

  let source = $state("");
  let link = $state("");
  let title = $state("");
  let artists = $state("");
  let album = $state("");

  let found = $state<Lookup | null>(null);
  let busy = $state(false);
  let error = $state("");
  /** Set when the server says this looks like a track already in the library. */
  let similar = $state(false);

  const splitArtists = (s: string) => s.split(";").map((a) => a.trim()).filter(Boolean);
  const canCreate = $derived(!busy && title.trim() !== "");

  /** Fill empty fields only, so a second lookup never overwrites what was typed. */
  async function look() {
    if (!source.trim()) return;
    busy = true;
    error = "";
    try {
      const r = await lookupLink(source.trim());
      found = r;
      if (r.link && !link.trim()) link = r.link;
      if (r.title && !title.trim()) title = r.title;
      if (r.artists.length && !artists.trim()) artists = r.artists.join("; ");
      if (r.album && !album.trim()) album = r.album;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  async function create(allowDuplicate = false) {
    busy = true;
    error = "";
    similar = false;
    try {
      const t = await createTrack({
        title: title.trim(),
        artists: splitArtists(artists),
        ...(link.trim() ? { link: link.trim() } : {}),
        ...(album.trim() ? { album: album.trim() } : {}),
        ...(allowDuplicate ? { allowDuplicate: true } : {}),
      });
      onCreated(t);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      similar = e instanceof ApiError && e.status === 409 && !!e.body.duplicates?.length;
    } finally {
      busy = false;
    }
  }

  const SOURCES = { youtube: "YouTube", spotify: "Spotify", soundcloud: "SoundCloud", bandcamp: "Bandcamp", other: "the link" };
</script>

<form onsubmit={(e) => { e.preventDefault(); void create(); }}>
  <h2>Add track</h2>

  <label>
    Look up from a link <small>(YouTube, YouTube Music, Spotify, SoundCloud; any other link is just kept)</small>
    <span class="row">
      <input type="url" bind:value={source} placeholder="https://…" />
      <button type="button" onclick={look} disabled={busy || !source.trim()}>Look up</button>
    </span>
  </label>
  {#if found}
    <p class="hint">
      From {SOURCES[found.source]}:
      {[found.title, found.artists.join("; "), found.album, found.year].filter(Boolean).join(" · ") || "no details"}
      {#if found.source === "spotify"}<br />Spotify gives no link to keep: paste one below if you want it.{/if}
      {#if found.note}<br />{found.note}{/if}
    </p>
  {/if}

  <label>
    Link <small>(optional; a YouTube link also becomes the track's id, anything else gets a generated one)</small>
    <input type="url" bind:value={link} />
  </label>
  <label>Title <input bind:value={title} required /></label>
  <label>Artists <small>(separate with ;)</small> <input bind:value={artists} /></label>
  <label>Album <input bind:value={album} /></label>

  {#if error}<p class="error">{error}</p>{/if}
  <div class="row">
    <button type="submit" disabled={!canCreate}>Create track</button>
    {#if similar}<button type="button" onclick={() => create(true)} disabled={busy}>Add anyway</button>{/if}
  </div>
</form>

<style>
  form { display: grid; gap: 0.8rem; max-width: 40rem; }
  label { display: grid; gap: 0.2rem; }
  .row { display: flex; gap: 0.4rem; }
  .row input { flex: 1; }
  .hint { margin: 0; opacity: 0.75; font-size: 0.9em; }
  .error { color: crimson; white-space: pre-wrap; margin: 0; }
</style>
