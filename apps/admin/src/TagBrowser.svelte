<script lang="ts">
  import { onMount } from "svelte";
  import type { Facet } from "@tragedie/schema/browser";
  import type { LoadedTag } from "./api";
  import { tagName, tagTitle } from "./tags";

  let {
    tags,
    facets,
    selected,
    onToggle,
    onClose,
  }: {
    tags: LoadedTag[];
    facets: Facet[];
    /** Tag ids currently on the track. */
    selected: string[];
    onToggle: (id: string) => void;
    onClose: () => void;
  } = $props();

  let dialog: HTMLDialogElement;
  /** Facets whose tags are hidden. Kept only while the dialog is open. */
  let collapsed = $state<Record<string, boolean>>({});
  onMount(() => dialog.showModal());

  const groups = $derived(
    [...facets]
      .sort((a, b) => a.name.en.localeCompare(b.name.en))
      .map((f) => ({
        facet: f,
        tags: tags
          .filter((t) => t.file.facet === f.id)
          .sort((a, b) => tagName(a).localeCompare(tagName(b))),
      }))
      .filter((g) => g.tags.length),
  );
</script>

<!-- Escape fires `close` too, so every way of leaving ends up in onClose. -->
<dialog bind:this={dialog} onclose={onClose}>
  <header>
    <strong>All tags</strong>
    <small>{selected.length} selected · click a tag to add or remove it</small>
    <button type="button" onclick={() => dialog.close()}>Done</button>
  </header>

  <!-- Each facet is its own wrapping row group: label first, then its tags. -->
  <div class="flow">
    {#each groups as g (g.facet.id)}
      <div class="group" class:untagged={!g.tags.some((t) => selected.includes(t.file.id))}>
      <button
        type="button"
        class="facet"
        title={g.facet.definition.en}
        aria-expanded={!collapsed[g.facet.id]}
        onclick={() => (collapsed[g.facet.id] = !collapsed[g.facet.id])}
      >
        <span class="arrow" aria-hidden="true">{collapsed[g.facet.id] ? "▸" : "▾"}</span>
        {g.facet.name.en}
        {#if collapsed[g.facet.id]}
          <small>{g.tags.filter((t) => selected.includes(t.file.id)).length}/{g.tags.length}</small>
        {/if}
      </button>
      {#if !collapsed[g.facet.id]}
      {#each g.tags as t (t.file.id)}
        <button
          type="button"
          class="pill"
          class:on={selected.includes(t.file.id)}
          aria-pressed={selected.includes(t.file.id)}
          title={tagTitle(t)}
          onclick={() => onToggle(t.file.id)}
        >{tagName(t)}</button>
      {/each}
      {/if}
      </div>
    {/each}
  </div>
</dialog>

<style>
  dialog {
    width: 100vw;
    height: 100vh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    flex-direction: column;
  }
  dialog[open] { display: flex; }
  header {
    display: flex;
    align-items: baseline;
    gap: 0.8rem;
    padding: 0.6rem 1rem;
    border-bottom: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  }
  header small { flex: 1; opacity: 0.65; }
  .flow {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    flex: 1;
  }
  .group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.4rem;
    padding: 0.6rem 1rem;
  }
  .group:nth-child(even) { background: color-mix(in srgb, currentColor 7%, transparent); }
  .facet {
    all: unset;
    cursor: pointer;
    font-size: 0.8em;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    opacity: 0.7;
    padding-right: 0.4rem;
  }
  .facet:hover { opacity: 1; }
  /* A facet with nothing chosen yet: an accent bar on the left, so it is hard to skip. */
  .group.untagged { box-shadow: inset 0.3rem 0 0 AccentColor; }
  .group.untagged .facet { opacity: 1; }
  .facet:focus-visible { outline: 2px solid AccentColor; border-radius: 0.3rem; }
  .facet .arrow { display: inline-block; width: 1em; }
  .facet small { font-weight: 400; text-transform: none; letter-spacing: 0; margin-left: 0.3rem; }
</style>
