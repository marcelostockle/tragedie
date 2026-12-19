<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    RATING_MAX,
    serializeTrack,
    type PublicDictionary,
    type PublicTag,
    type PublicTrack,
  } from "@tragedie/schema/browser";
  import { linkSite } from "@tragedie/schema/url";
  import { baseline, sameDraft, sanitize, toTrack, trackFile, type Draft } from "../lib/drafts";
  import { zip } from "../lib/zip";

  /** English only: this is a working tool, not part of the public site's copy. */
  const STORE = "tragedie.tagger.v1";

  let tracks = $state<PublicTrack[]>([]);
  let dict = $state<PublicDictionary | null>(null);
  let failed = $state(false);
  let drafts = $state<Record<string, Draft>>({});
  let ready = $state(false);

  let query = $state("");
  let show = $state<"all" | "untagged" | "unrated" | "changed">("all");
  let sortBy = $state<"title" | "artist" | "updated">("title");
  let reverse = $state(false);
  let groupByArtist = $state(false);
  let selectedId = $state<string | null>(null);
  let tagQuery = $state("");
  let browsing = $state(false);
  /** The facet showing in the browse panel. Null means "the first one with nothing chosen yet". */
  let browseFacet = $state<string | null>(null);

  onMount(async () => {
    try {
      const [tr, di] = await Promise.all([
        fetch("/data/tracks.json").then((r) => (r.ok ? r.json() : Promise.reject(r.status))),
        fetch("/data/en.json").then((r) => (r.ok ? r.json() : Promise.reject(r.status))),
      ]);
      tracks = tr;
      dict = di;
    } catch {
      failed = true;
      return;
    }
    drafts = restore();
    ready = true;
  });

  /** Saved drafts, minus anything unknown or already published (a redeploy catches them up). */
  function restore(): Record<string, Draft> {
    let raw: unknown = null;
    try {
      raw = JSON.parse(localStorage.getItem(STORE) ?? "null");
    } catch {
      /* storage blocked or corrupt: start clean */
    }
    const tagIds = new Set(dict!.tags.map((t) => t.id));
    const dimIds = new Set(dict!.dimensions.map((d) => d.id));
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const out: Record<string, Draft> = {};
    if (typeof raw === "object" && raw !== null) {
      for (const [id, value] of Object.entries(raw)) {
        const track = byId.get(id);
        const draft = track && sanitize(value, tagIds, dimIds, track?.pinned);
        if (track && draft && !sameDraft(draft, baseline(track))) out[id] = draft;
      }
    }
    return out;
  }

  $effect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORE, JSON.stringify($state.snapshot(drafts)));
    } catch {
      /* private window or full storage: the draft just won't survive a reload */
    }
  });

  const facets = $derived([...(dict?.facets ?? [])].sort((a, b) => a.name.localeCompare(b.name)));
  const dims = $derived(dict?.dimensions ?? []);
  const tagById = $derived(new Map((dict?.tags ?? []).map((t) => [t.id, t])));
  const tagsByFacet = $derived(
    facets.map((f) => ({
      facet: f,
      tags: (dict?.tags ?? []).filter((t) => t.facet === f.id).sort((a, b) => a.name.localeCompare(b.name)),
    })),
  );

  const activeFacet = $derived.by(() => {
    const picked = tagsByFacet.find((g) => g.facet.id === browseFacet);
    if (picked) return picked;
    // Default to the first facet this track has nothing in, so the next gap is one tap away.
    const open = current ? tagsByFacet.find((g) => !g.tags.some((t) => current.tags.includes(t.id))) : undefined;
    return open ?? tagsByFacet[0];
  });
  // A new track starts from its own first gap, not from the facet the last one ended on.
  $effect(() => {
    void selectedId;
    browseFacet = null;
  });

  const effective = (t: PublicTrack): Draft => drafts[t.id] ?? baseline(t);
  /** Edits made here count at once: the published time is only the fallback. */
  const updatedAt = (t: PublicTrack) => drafts[t.id]?.editedAt ?? t.lastUpdated ?? "";
  const changedCount = $derived(Object.keys(drafts).length);

  const NO_ARTIST = "(no artist)";
  /** Tracks group and sort under their first-listed artist. */
  const primaryArtist = (t: PublicTrack) => t.artists[0] ?? NO_ARTIST;

  const rows = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const list = tracks.filter((t) => {
      if (q && !`${t.title} ${t.artists.join(" ")} ${t.album ?? ""}`.toLowerCase().includes(q)) return false;
      const d = effective(t);
      if (show === "untagged") return d.tags.length === 0;
      if (show === "unrated") return dims.some((x) => d.ratings[x.id] === undefined);
      if (show === "changed") return t.id in drafts;
      return true;
    });
    list.sort((a, b) =>
      sortBy === "artist"
        ? primaryArtist(a).localeCompare(primaryArtist(b)) || a.title.localeCompare(b.title)
        : sortBy === "updated"
          ? // Newest first; timestamps are ISO text, and tracks without one go last.
            updatedAt(b).localeCompare(updatedAt(a)) || a.title.localeCompare(b.title)
          : a.title.localeCompare(b.title),
    );
    return reverse ? list.reverse() : list;
  });

  /** The list as shown: tracks, with a header before each artist when grouping. */
  type Item = { kind: "group"; artist: string; count: number } | { kind: "track"; track: PublicTrack };
  const items = $derived.by((): Item[] => {
    if (!groupByArtist) return rows.map((track) => ({ kind: "track", track }));
    const groups = new Map<string, PublicTrack[]>();
    for (const t of rows) groups.set(primaryArtist(t), [...(groups.get(primaryArtist(t)) ?? []), t]);
    return [...groups]
      .sort(([a], [b]) => (a === NO_ARTIST ? 1 : b === NO_ARTIST ? -1 : a.localeCompare(b)) * (reverse && sortBy === "artist" ? -1 : 1))
      .flatMap(([artist, list]): Item[] => [
        { kind: "group", artist, count: list.length },
        ...list.map((track): Item => ({ kind: "track", track })),
      ]);
  });
  /** Tracks in the order they appear, so Previous and Next follow what is on screen. */
  const visible = $derived(items.flatMap((i) => (i.kind === "track" ? [i.track] : [])));

  const selected = $derived(tracks.find((t) => t.id === selectedId) ?? null);
  const current = $derived(selected ? effective(selected) : null);

  function update(t: PublicTrack, next: Draft) {
    if (sameDraft(next, baseline(t))) delete drafts[t.id];
    else drafts[t.id] = { ...next, editedAt: new Date().toISOString() };
  }

  function setRating(dim: string, value: number) {
    if (!selected || !current) return;
    const ratings = { ...current.ratings };
    // Clicking the current value clears it: a missing rating is "unrated", never 0.
    if (ratings[dim] === value) delete ratings[dim];
    else ratings[dim] = value;
    update(selected, { ...current, ratings });
  }

  function toggleTag(id: string) {
    if (!selected || !current) return;
    const tags = current.tags.includes(id) ? current.tags.filter((x) => x !== id) : [...current.tags, id];
    update(selected, { ...current, tags });
    tagQuery = "";
  }

  const matches = $derived.by(() => {
    const q = tagQuery.trim().toLowerCase();
    if (!q || !current) return [];
    return (dict?.tags ?? [])
      .filter((t) => !current.tags.includes(t.id) && `${t.name} ${t.id}`.toLowerCase().includes(q))
      .slice(0, 12);
  });

  const chosenByFacet = $derived(
    facets
      .map((f) => ({
        facet: f,
        tags: (current?.tags ?? [])
          .map((id) => tagById.get(id))
          .filter((t): t is PublicTag => !!t && t.facet === f.id),
      }))
      .filter((g) => g.tags.length),
  );

  function next(step: 1 | -1) {
    const i = visible.findIndex((t) => t.id === selectedId);
    const target = visible[i < 0 ? 0 : i + step];
    if (target) selectedId = target.id;
  }

  function setPinned(pinned: boolean) {
    if (selected && current) update(selected, { ...current, pinned });
  }

  /** On a phone the list and the editor take turns, so remember where the list was. */
  let listScroll = 0;
  function open(id: string) {
    listScroll = window.scrollY;
    selectedId = id;
    window.scrollTo(0, 0);
  }
  async function back() {
    selectedId = null;
    await tick();
    window.scrollTo(0, listScroll);
  }

  function revert() {
    if (selected) delete drafts[selected.id];
  }

  function discardAll() {
    if (confirm(`Discard changes to ${changedCount} track(s)?`)) drafts = {};
  }

  function download() {
    const now = new Date();
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const entries = Object.entries(drafts)
      .flatMap(([id, d]) => {
        const t = byId.get(id);
        return t ? [{ name: trackFile(id), text: serializeTrack(toTrack(t, d, now)) }] : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!entries.length) return;
    const stamp = now.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
    const url = URL.createObjectURL(new Blob([zip(entries, now) as BlobPart], { type: "application/zip" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `tragedie-tracks-${stamp}.zip` });
    a.click();
    URL.revokeObjectURL(url);
  }
</script>

{#if failed}
  <p class="error">Could not load the library data.</p>
{:else if !ready}
  <p class="muted">Loading…</p>
{:else}
  <div class="bar">
    <strong>{changedCount} changed</strong>
    <button class="primary" onclick={download} disabled={!changedCount}>Download changed tracks (.zip)</button>
    <button onclick={discardAll} disabled={!changedCount}>Discard all</button>
    <span class="muted">Unzip into <code>content/</code>, commit, push. Nothing is saved on the server.</span>
  </div>

  <div class="layout" class:has-selection={selected}>
    <aside>
      <div class="controls">
        <input type="search" placeholder="Search title, artist, album" bind:value={query} />
        <select bind:value={show} aria-label="Show">
          <option value="all">All</option>
          <option value="untagged">Untagged</option>
          <option value="unrated">Unrated</option>
          <option value="changed">Changed here</option>
        </select>
        <select bind:value={sortBy} aria-label="Sort by">
          <option value="title">Sort: title</option>
          <option value="artist">Sort: artist</option>
          <option value="updated">Sort: last updated</option>
        </select>
        <label class="inline"><input type="checkbox" bind:checked={reverse} /> Reverse order</label>
        <label class="inline"><input type="checkbox" bind:checked={groupByArtist} /> Group by artist</label>
        <small class="muted">{rows.length} of {tracks.length}</small>
      </div>
      <ul>
        {#each items as item (item.kind === "group" ? `g:${item.artist}` : item.track.id)}
          {#if item.kind === "group"}
            <li class="group">{item.artist} <small>{item.count}</small></li>
          {:else}
            {@const t = item.track}
            <li>
              <button class:active={t.id === selectedId} onclick={() => open(t.id)}>
                {#if effective(t).pinned}<span class="star" title="pinned">★</span>{/if}
                <strong>{t.title}</strong>
                {#if t.id in drafts}<span class="dot" title="changed here">●</span>{/if}
                <span class="artist">{t.artists.join(", ")}</span>
              </button>
            </li>
          {/if}
        {/each}
      </ul>
    </aside>

    <section>
      {#if selected && current}
        {#key selected.id}
          <h2>{selected.title}</h2>
          <p class="muted">
            {selected.artists.join(", ")}{selected.album ? ` · ${selected.album}` : ""} ·
            {#if selected.link}
              <a href={selected.link} target="_blank" rel="noreferrer noopener">open on {linkSite(selected.link)}</a>
            {:else}
              no link
            {/if}
          </p>

          <label class="pin">
            <input type="checkbox" checked={current.pinned} onchange={(e) => setPinned(e.currentTarget.checked)} />
            Pinned
          </label>

          <h3>Ratings</h3>
          {#each dims as d (d.id)}
            <div class="rating">
              <span class="dim" title={d.definition}>{d.name}</span>
              {#each Array.from({ length: RATING_MAX }, (_, i) => i + 1) as v (v)}
                <button
                  class="chip"
                  class:on={current.ratings[d.id] === v}
                  aria-pressed={current.ratings[d.id] === v}
                  onclick={() => setRating(d.id, v)}>{v}</button>
              {/each}
              {#if current.ratings[d.id] === undefined}<small class="muted">unrated</small>{/if}
            </div>
          {/each}

          <h3>Tags</h3>
          {#each chosenByFacet as g (g.facet.id)}
            <div class="chips">
              <span class="facet" title={g.facet.definition}>{g.facet.name}</span>
              {#each g.tags as t (t.id)}
                <button class="chip on" title={t.definition} onclick={() => toggleTag(t.id)}>{t.name} ×</button>
              {/each}
            </div>
          {/each}
          {#if current.tags.length === 0}<p class="muted">No tags.</p>{/if}

          <div class="add">
            <input type="search" placeholder="Add a tag…" bind:value={tagQuery} />
            <button onclick={() => (browsing = !browsing)}>{browsing ? "Hide all tags" : "Browse all tags"}</button>
          </div>
          {#if matches.length}
            <ul class="matches">
              {#each matches as t (t.id)}
                <li><button title={t.definition} onclick={() => toggleTag(t.id)}>{t.name} <small class="muted">{facets.find((f) => f.id === t.facet)?.name}</small></button></li>
              {/each}
            </ul>
          {/if}
          {#if browsing && activeFacet}
            <!-- One facet at a time: a narrow facet list beside the tags of the one chosen. -->
            <div class="browse">
              <div class="facet-list" role="group" aria-label="Facets">
                {#each tagsByFacet as g (g.facet.id)}
                  {@const chosen = g.tags.filter((t) => current.tags.includes(t.id)).length}
                  <button
                    class="facet-pick"
                    class:current={g.facet.id === activeFacet.facet.id}
                    class:untagged={chosen === 0}
                    aria-current={g.facet.id === activeFacet.facet.id ? "true" : undefined}
                    title={g.facet.definition}
                    onclick={() => (browseFacet = g.facet.id)}
                  >
                    <span>{g.facet.name}</span>
                    {#if chosen}<small class="count">{chosen}</small>{/if}
                  </button>
                {/each}
              </div>
              <div class="facet-tags">
                <p class="muted facet-definition">{activeFacet.facet.definition}</p>
                <div class="chips">
                  {#each activeFacet.tags as t (t.id)}
                    <!-- Pinning the facet first: the default is "first gap", which this tap would close. -->
                    <button
                      class="chip"
                      class:on={current.tags.includes(t.id)}
                      title={t.definition}
                      onclick={() => {
                        browseFacet = activeFacet.facet.id;
                        toggleTag(t.id);
                      }}>{t.name}</button>
                  {/each}
                </div>
              </div>
            </div>
          {/if}
          <div class="nav">
            <button class="back" onclick={back}>☰ List</button>
            <button onclick={() => next(-1)}>← Prev</button>
            <button onclick={() => next(1)}>Next →</button>
            <button class="revert" onclick={revert} disabled={!(selected.id in drafts)}>Revert</button>
          </div>
        {/key}
      {:else}
        <p class="muted">Select a track.</p>
      {/if}
    </section>
  </div>
{/if}

<style>
  .bar { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; margin-bottom: 1rem; }
  button { cursor: pointer; }
  .bar button, .nav button, .add button { padding: 0.25rem 0.8rem; }
  .primary { background: var(--accent); color: var(--accent-fg); border: 0; border-radius: 0.3rem; }
  .primary:disabled { opacity: 0.4; cursor: default; }
  .layout { display: grid; grid-template-columns: 22rem 1fr; gap: 1.5rem; align-items: start; }
  aside { position: sticky; top: 0; display: flex; flex-direction: column; max-height: 85vh; border: 1px solid var(--line); }
  .controls { display: grid; gap: 0.4rem; padding: 0.6rem; }
  aside ul { list-style: none; margin: 0; padding: 0; overflow-y: auto; }
  aside li button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 0.35rem 0.7rem; cursor: pointer; }
  aside li button:hover { background: var(--band); }
  aside li button.active { background: color-mix(in srgb, var(--accent) 18%, transparent); }
  .group { position: sticky; top: 0; display: flex; justify-content: end; gap: 0.4rem; padding: 0.3rem 0.7rem; font-weight: 600; background: var(--bg); border-bottom: 1px solid var(--line); }
  .inline { display: flex; gap: 0.4rem; align-items: center; }
  .artist { display: block; color: var(--muted); font-size: 0.9em; }
  .dot, .star { color: var(--accent); }
  section { display: flex; flex-direction: column; }
  h2 { margin-top: 0; overflow-wrap: anywhere; }
  .pin { display: flex; align-items: center; gap: 0.5rem; margin: 0.3rem 0; }
  .nav { display: flex; gap: 0.5rem; margin-top: 1.2rem; }
  .back { display: none; }
  .rating { display: flex; align-items: center; gap: 0.35rem; margin: 0.25rem 0; flex-wrap: wrap; }
  .rating .chip { min-width: 2rem; text-align: center; padding: 0.15rem 0.5rem; }
  .dim { width: 6.5rem; }
  .chips { display: flex; flex-wrap: wrap; gap: 0.35rem; align-items: center; margin: 0.3rem 0; }
  .facet { min-width: 8rem; color: var(--muted); font-size: 0.85rem; }
  .add { display: flex; gap: 0.5rem; margin-top: 0.8rem; }
  .add input { flex: 1; min-width: 0; }
  .matches { list-style: none; margin: 0.3rem 0; padding: 0; border: 1px solid var(--line); }
  .matches button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 0.3rem 0.6rem; cursor: pointer; }
  .matches button:hover { background: var(--band); }
  /* Browse: a narrow facet list beside the tags of the chosen facet. */
  .browse { display: grid; grid-template-columns: minmax(6.5rem, 9rem) 1fr; margin-top: 0.8rem; border: 1px solid var(--line); }
  .facet-list { display: flex; flex-direction: column; border-right: 1px solid var(--line); background: var(--band); }
  .facet-pick {
    all: unset; box-sizing: border-box; cursor: pointer;
    display: flex; justify-content: space-between; align-items: center; gap: 0.3rem;
    padding: 0.55rem 0.6rem 0.55rem 0.7rem; font-size: 0.9rem; line-height: 1.2;
    border-bottom: 1px solid var(--line);
  }
  .facet-pick:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .facet-pick.current { background: var(--bg); font-weight: 600; margin-right: -1px; }
  /* Nothing chosen yet in this facet: an accent bar, so a gap is hard to skip. */
  .facet-pick.untagged { box-shadow: inset 0.3rem 0 0 var(--accent); }
  .facet-pick .count { background: var(--accent); color: var(--accent-fg); border-radius: 1rem; padding: 0 0.45rem; font-size: 0.8rem; }
  .facet-tags { padding: 0.6rem; min-width: 0; }
  .facet-definition { margin: 0 0 0.5rem; font-size: 0.85rem; }

  .error { color: crimson; }

  /* Phone: the list and the editor take turns, and everything tappable gets room. */
  @media (max-width: 52rem) {
    .layout { grid-template-columns: 1fr; }
    .layout.has-selection aside { display: none; }
    .layout:not(.has-selection) section { display: none; }
    aside { position: static; max-height: none; border-width: 1px 0; }
    aside ul { overflow: visible; }
    aside li button { padding: 0.7rem 0.8rem; border-bottom: 1px solid var(--line); }
    .controls input, .controls select, .add input { min-height: 2.75rem; }

    .bar { gap: 0.5rem; }
    .bar .primary { flex: 1 1 100%; min-height: 2.75rem; }
    .bar .muted { flex: 1 1 100%; font-size: 0.85rem; }

    .rating { gap: 0.4rem; }
    .dim { width: 100%; }
    .rating .chip { min-width: 2.75rem; min-height: 2.75rem; padding: 0; font-size: 1.05rem; }
    .chips { gap: 0.5rem; }
    .chips .chip { min-height: 2.5rem; padding: 0 0.9rem; display: inline-flex; align-items: center; }
    .facet { width: 100%; }
    .facet-pick { min-height: 2.75rem; }
    .add button { min-height: 2.75rem; }
    .matches button { padding: 0.8rem 0.7rem; }
    .pin { min-height: 2.75rem; font-size: 1.05rem; }
    .pin input { width: 1.4rem; height: 1.4rem; }

    /* Previous / next stay under the thumb while the editor scrolls. */
    .nav {
      position: sticky;
      bottom: 0;
      margin: 1.2rem -1rem 0;
      padding: 0.6rem 1rem calc(0.6rem + env(safe-area-inset-bottom));
      background: var(--band);
      border-top: 1px solid var(--line);
    }
    .nav button { flex: 1; min-height: 2.75rem; }
    .back { display: block; }
  }
</style>
