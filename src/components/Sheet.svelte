<script lang="ts">
  /**
   * Folha no celular; janela central em tablet e telas grandes.
   * Fecha por Esc, toque fora, voltar ou arrastando para baixo (celular).
   */
  import type { Snippet } from 'svelte';

  import { isWide } from '../lib/layout';
  import { sheetOpened } from '../lib/theme.svelte';
  import BottomDrawer from './BottomDrawer.svelte';

  let {
    open,
    onclose,
    label,
    id,
    children,
  }: { open: boolean; onclose: () => void; label: string; id?: string; children: Snippet } = $props();

  const wide = isWide();
  let dlg = $state<HTMLDialogElement>();

  // Conta esta sheet como aberta para as barras do sistema escurecerem junto com o véu.
  let shown = false;
  $effect(() => {
    if (dlg && open && !dlg.open) dlg.showModal();
    else if (dlg && !open && dlg.open) dlg.close();
    if (open !== shown) {
      shown = open;
      sheetOpened(open);
    }
  });
  $effect(() => () => {
    if (shown) sheetOpened(false);
  });
</script>

{#if wide}
  <dialog
    bind:this={dlg}
    {id}
    class="sheet modal"
    aria-label={label}
    oncancel={(e) => {
      e.preventDefault();
      onclose();
    }}
    onclick={(e) => {
      if (e.target === dlg) onclose();
    }}
  >
    {#if open}
      <div class="sheet-body">
        {@render children()}
      </div>
    {/if}
  </dialog>
{:else}
  <BottomDrawer {open} {onclose} {label} {id} {children} />
{/if}
