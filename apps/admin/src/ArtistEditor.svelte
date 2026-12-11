<script lang="ts">
  import {
    ALIAS_KINDS,
    suggestTracks,
    type Artist,
    type ArtistAlias,
    type Track,
  } from "@tragedie/schema/browser";
  import { slug } from "./tags";
  import TrackPicker from "./TrackPicker.svelte";

  let {
    artist,
    seedName = "",
    tracks,
    roles,
    onSave,
    onDelete,
  }: {
    /** null = creating a new hub. */
    artist: Artist | null;
    /** Name to start a new hub with (from the "credited, no hub yet" list). */
    seedName?: string;
    tracks: Track[];
    /** Roles already used by any hub, offered as completions. */
    roles: string[];
    onSave: (a: Artist, isNew: boolean) => Promise<void>;
    onDelete: (a: Artist) => Promise<void>;
  } = $props();

  type Row = { trackId: string; role: string };

  // svelte-ignore state_referenced_locally
  const isNew = artist === null;
  // Seeded once; the parent re-keys this component when another hub is selected.
  /* svelte-ignore state_referenced_locally */
  let name = $state(artist?.name ?? seedName);
  /* svelte-ignore state_referenced_locally */
  let id = $state(artist?.id ?? slug(seedName));
  let idTouched = $state(false);
  /* svelte-ignore state_referenced_locally */
  let aka = $state<ArtistAlias[]>((artist?.aka ?? []).map((a) => ({ ...a })));
  /* svelte-ignore state_referenced_locally */
  let listed = $state<Row[]>((artist?.tracks ?? []).map((t) => ({ trackId: t.trackId, role: t.role ?? "" })));
  let message = $state("");
  let saving = $state(false);

  $effect(() => {
    if (!isNew || idTouched) return;
    id = slug(name);
  });

  const trackById = $derived(new Map(tracks.map((t) => [t.id, t])));
  const label = (t: Track | undefined, fallback: string) => (t ? `${t.title}` : fallback);

  // Live: suggestions follow the name and aliases as they are typed, before anything is saved.
  const suggestions = $derived(
    suggestTracks(
      {
        name: name.trim(),
        aka: aka.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), kind: a.kind })),
        tracks: listed.map((r) => ({ trackId: r.trackId })),
      },
      tracks,
    ),
  );
  const credits = $derived(suggestions.filter((s) => s.match === "credit"));
  const SHOWN = 60;

  const add = (t: Track) => {
    if (!listed.some((r) => r.trackId === t.id)) listed.push({ trackId: t.id, role: "" });
  };
  const addAllCredits = () => credits.forEach((s) => add(s.track));

  function draft(): Artist {
    return {
      id: id.trim(),
      name: name.trim(),
      aka: aka.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), kind: a.kind })),
      tracks: listed.map((r) => ({ trackId: r.trackId, ...(r.role.trim() ? { role: r.role.trim() } : {}) })),
    };
  }

  async function save() {
    saving = true;
    message = "";
    try {
      await onSave(draft(), isNew);
      message = "Saved.";
    } catch (e) {
      message = (e as Error).message;
    } finally {
      saving = false;
    }
  }

  async function remove() {
    if (!artist || !confirm(`Delete the hub for ${artist.name}? Tracks are not touched.`)) return;
    try {
      await onDelete(artist);
    } catch (e) {
      message = (e as Error).message;
    }
  }
</script>

<form onsubmit={(e) => { e.preventDefault(); save(); }}>
  <h2>{isNew ? "New artist hub" : artist!.name}</h2>

  <div class="grid">
    <label>Name <input bind:value={name} required /></label>
    <label>
      Id {#if !isNew}<small>(fixed once created)</small>{/if}
      <input bind:value={id} oninput={() => (idTouched = true)} readonly={!isNew} required placeholder="e.g. shoji-meguro" />
    </label>
  </div>

  <fieldset>
    <legend>Also known as</legend>
    {#each aka as a, i (i)}
      <div class="item">
        <input placeholder="name" bind:value={a.name} />
        <select bind:value={a.kind}>{#each ALIAS_KINDS as k}<option value={k}>{k}</option>{/each}</select>
        <button type="button" onclick={() => aka.splice(i, 1)}>Remove</button>
      </div>
    {/each}
    <button type="button" onclick={() => aka.push({ name: "", kind: "name" })}>Add a name</button>
  </fieldset>

  <fieldset>
    <legend>Listed tracks ({listed.length})</legend>
    {#each listed as r, i (r.trackId)}
      {@const t = trackById.get(r.trackId)}
      <div class="item">
        <span class="title"><strong>{label(t, r.trackId)}</strong> <small>{t?.artists.join(", ") ?? "track not found"}</small></span>
        <input class="role" list="roles" placeholder="role (optional)" bind:value={r.role} />
        <button type="button" onclick={() => listed.splice(i, 1)}>Remove</button>
      </div>
    {/each}
    <datalist id="roles">{#each roles as r}<option value={r}></option>{/each}</datalist>
    {#if listed.length === 0}<small>Nothing listed yet.</small>{/if}
    <TrackPicker {tracks} onPick={add} />
  </fieldset>

  <fieldset>
    <legend>Suggested by name ({suggestions.length})</legend>
    {#if !name.trim()}
      <small>Type a name to search the library.</small>
    {:else if suggestions.length === 0}
      <small>No unlisted track is credited to, or mentions, any of this artist's names.</small>
    {:else}
      <div class="row">
        <small>
          <strong>credit</strong>: a credited artist is one of these names.
          <strong>mention</strong>: a name appears inside a credit or the title, so check it.
        </small>
        {#if credits.length}<button type="button" onclick={addAllCredits}>Add all {credits.length} credits</button>{/if}
      </div>
      <ul>
        {#each suggestions.slice(0, SHOWN) as s (s.track.id)}
          <li>
            <span class="tag" class:mention={s.match === "mention"}>{s.match}</span>
            <span class="title">{s.track.title} <small>{s.track.artists.join(", ")}</small></span>
            <button type="button" onclick={() => add(s.track)}>Add</button>
          </li>
        {/each}
      </ul>
      {#if suggestions.length > SHOWN}<small>…and {suggestions.length - SHOWN} more. Add some to see the rest.</small>{/if}
    {/if}
  </fieldset>

  <div class="row">
    <button type="submit" disabled={saving}>{saving ? "Saving…" : isNew ? "Create hub" : "Save"}</button>
    {#if !isNew}<button type="button" onclick={remove}>Delete hub</button>{/if}
    {#if message}<span class="message">{message}</span>{/if}
  </div>
</form>

<style>
  form { display: grid; gap: 0.8rem; max-width: 46rem; }
  h2 { margin: 0; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); gap: 0.6rem; }
  label { display: grid; gap: 0.2rem; }
  fieldset { display: grid; gap: 0.5rem; }
  .item { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; }
  .item input:not(.role) { flex: 1; min-width: 8rem; }
  .title { flex: 1; min-width: 10rem; }
  .role { width: 11rem; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.2rem; max-height: 22rem; overflow-y: auto; }
  li { display: flex; gap: 0.5rem; align-items: center; }
  .tag { font-size: 0.75em; padding: 0 0.4rem; border: 1px solid currentColor; border-radius: 0.6rem; }
  .tag.mention { opacity: 0.6; border-style: dashed; }
  .row { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
  .message { white-space: pre-wrap; }
</style>
