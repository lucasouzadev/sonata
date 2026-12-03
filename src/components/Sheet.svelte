<script lang="ts">
  /**
   * Sheet do celular que vira painel centralizado em telas largas com mouse.
   * Fecha por Esc, toque fora ou arrastando para baixo.
   */
  import type { Snippet } from 'svelte';

  import { sheetOpened } from '../lib/theme.svelte';

  let {
    open,
    onclose,
    label,
    id,
    children,
  }: { open: boolean; onclose: () => void; label: string; id?: string; children: Snippet } = $props();

  let dlg: HTMLDialogElement;
  let body = $state<HTMLDivElement>();
  let y0 = 0;

  // Conta esta sheet como aberta para as barras do sistema escurecerem junto com o véu.
  let shown = false;
  $effect(() => {
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
    if (open !== shown) {
      shown = open;
      sheetOpened(open);
    }
  });
  $effect(() => () => {
    if (shown) sheetOpened(false);
  });
</script>

<dialog
  bind:this={dlg}
  {id}
  class="sheet"
  aria-label={label}
  oncancel={(e) => {
    e.preventDefault();
    onclose();
  }}
  onclick={(e) => {
    if (e.target === dlg) onclose();
  }}
  ontouchstart={(e) => (y0 = e.touches[0].clientY)}
  ontouchend={(e) => {
    if (e.changedTouches[0].clientY - y0 > 80 && (body?.scrollTop ?? 0) <= 0) onclose();
  }}
>
  {#if open}
    <div class="sheet-body" bind:this={body}>
      <div class="grabber" aria-hidden="true">────</div>
      {@render children()}
    </div>
  {/if}
</dialog>
