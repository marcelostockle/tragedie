<script lang="ts">
  import { artistNames, normalizeName, type Artist } from "@tragedie/schema/browser";
  import { createArtist, deleteArtist, updateArtist, type Loaded } from "./api";
  import ArtistEditor from "./ArtistEditor.svelte";

  let { data }: { data: Loaded } = $props();

  let query = $state("");
  /** An existing artist id, "new", or null. */
  let selected = $state<string | null>(null);
  let seedName = $state("");
  let notice = $state("");
  const select = (id: string | null, seed = "") => {
    selected = id;
    seedName = seed;
    notice = "";
  };

  const rows = $derived.by(() => {
    const q = normalizeName(query);
    return data.artists
      .filter((a) => !q || artistNames(a).some((n) => normalizeName(n).includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  const roles = $derived([...new Set(data.artists.flatMap((a) => a.tracks.flatMap((t) => (t.role ? [t.role] : []))))].sort());

  /** Credited names that no hub answers to yet, most tracks first: where to start next. */
  const uncovered = $derived.by(() => {
    const covered = new Set(data.artists.flatMap((a) => artistNames(a).map(normalizeName)));
    const counts = new Map<string, { name: string; n: number }>();
    for (const t of data.tracks) {
      if (t.archived) continue;
      for (const name of t.artists) {
        const key = normalizeName(name);
        if (!key || covered.has(key)) continue;
        const c = counts.get(key) ?? { name, n: 0 };
        c.n++;
        counts.set(key, c);
      }
    }
    return [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  });

  const current = $derived(data.artists.find((a) => a.id === selected) ?? null);

  async function onSave(a: Artist, isNew: boolean) {
    const saved = await (isNew ? createArtist(a) : updateArtist(a));
    data.artists = isNew ? [...data.artists, saved] : data.artists.map((x) => (x.id === saved.id ? saved : x));
    selected = saved.id;
    notice = isNew ? `Created ${saved.id}.` : "";
  }

  async function onDelete(a: Artist) {
    await deleteArtist(a.id);
    data.artists = data.artists.filter((x) => x.id !== a.id);
    select(null);
  }
</script>

<div class="layout">
  <aside>
    <div class="controls">
      <button type="button" onclick={() => select("new")}>+ New artist hub</button>
      <input type="search" placeholder="Search names" bind:value={query} />
      <small>{data.artists.length} hub{data.artists.length === 1 ? "" : "s"}</small>
    </div>
    <div class="list">
      <ul>
        {#each rows as a (a.id)}
          <li>
            <button class:active={a.id === selected} onclick={() => select(a.id)}>
              <strong>{a.name}</strong> <small>{a.tracks.length} track{a.tracks.length === 1 ? "" : "s"}</small>
              {#if a.aka.length}<span class="aka">{a.aka.map((x) => x.name).join(" · ")}</span>{/if}
            </button>
          </li>
        {/each}
      </ul>
      {#if data.artists.length === 0}<p class="hint">No hubs yet.</p>{/if}
      <details>
        <summary>Credited, no hub yet ({uncovered.length})</summary>
        <ul>
          {#each uncovered.slice(0, 40) as u (u.name)}
            <li><button onclick={() => select("new", u.name)}>{u.name} <small>{u.n}</small></button></li>
          {/each}
        </ul>
      </details>
    </div>
  </aside>
  <main>
    {#if notice}<p>{notice}</p>{/if}
    {#if selected === "new"}
      {#key seedName}
        <ArtistEditor artist={null} {seedName} tracks={data.tracks} {roles} {onSave} {onDelete} />
      {/key}
    {:else if current}
      {#key current.id}
        <ArtistEditor artist={current} tracks={data.tracks} {roles} {onSave} {onDelete} />
      {/key}
    {:else}
      <p class="hint">Select an artist hub, or create one.</p>
    {/if}
  </main>
</div>

<style>
  .layout { display: grid; grid-template-columns: 24rem 1fr; flex: 1; min-height: 0; }
  aside { display: flex; flex-direction: column; border-right: 1px solid color-mix(in srgb, currentColor 20%, transparent); min-height: 0; }
  .controls { display: grid; gap: 0.4rem; padding: 0.6rem; }
  .list { overflow-y: auto; flex: 1; }
  ul { list-style: none; margin: 0; padding: 0; }
  li button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 0.4rem 0.7rem; cursor: pointer; }
  li button:hover { background: color-mix(in srgb, currentColor 8%, transparent); }
  li button.active { background: color-mix(in srgb, currentColor 16%, transparent); }
  .aka { display: block; opacity: 0.65; font-size: 0.9em; }
  details { padding: 0.4rem 0; }
  summary { padding: 0.2rem 0.7rem; cursor: pointer; opacity: 0.8; }
  main { padding: 1rem 1.5rem; overflow-y: auto; }
  .hint { opacity: 0.6; padding: 0 0.7rem; }
</style>
