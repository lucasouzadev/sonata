<script lang="ts">
  /**
   * Lista de ações: popover ancorado no botão em telas largas com mouse,
   * sheet que sobe do rodapé no celular.
   */
  export interface MenuItem {
    label: string;
    onselect: () => void;
    danger?: boolean;
    checked?: boolean;
  }

  let { anchor, items, onclose, label }: { anchor: HTMLElement | null; items: MenuItem[]; onclose: () => void; label: string } =
    $props();

  let dlg: HTMLDialogElement;
  let style = $state('');
  const wide = typeof matchMedia !== 'undefined' && matchMedia('(min-width: 1024px) and (hover: hover)').matches;

  $effect(() => {
    if (wide && anchor) {
      const r = anchor.getBoundingClientRect();
      const left = Math.min(window.innerWidth - 248, Math.max(8, r.right - 240));
      style = `top:${Math.round(r.bottom + 8)}px;left:${Math.round(left)}px`;
    }
    dlg.showModal();
    return () => {
      if (dlg.open) dlg.close();
    };
  });
</script>

<dialog
  bind:this={dlg}
  class={wide ? 'popover' : 'sheet'}
  {style}
  aria-label={label}
  oncancel={(e) => {
    e.preventDefault();
    onclose();
  }}
  onclick={(e) => {
    if (e.target === dlg) onclose();
  }}
>
  <div class={wide ? 'popover-body' : 'sheet-body'}>
    {#if !wide}<div class="grabber" aria-hidden="true">────</div>{/if}
    <p class="cap">{label.toLowerCase()}</p>
    <ul class="menu" role="menu">
      {#each items as item (item.label)}
        <li role="none">
          <button
            role="menuitem"
            class="ln"
            class:danger={item.danger}
            class:mk={item.checked}
            onclick={() => {
              onclose();
              item.onselect();
            }}
          >
            <span class="k">{item.label.toLowerCase()}</span><span class="d"></span>
            <span class="v" aria-hidden="true">{item.checked ? '*' : item.danger ? '!' : ''}</span>
          </button>
        </li>
      {/each}
    </ul>
  </div>
</dialog>
