<script lang="ts">
  /**
   * Menu próprio do Sonata (nunca o seletor do sistema): popover ancorado no botão em
   * telas largas com mouse, sheet que sobe do rodapé no celular. Cada item pode ter
   * ícone e marca de escolhido; `grid` mostra as opções em colunas (as 12 notas).
   */
  import { sheetOpened } from '../lib/theme.svelte';
  import Icon, { type IconName } from './Icon.svelte';

  export interface MenuItem {
    label: string;
    onselect: () => void;
    danger?: boolean;
    checked?: boolean;
    icon?: IconName;
  }

  let {
    anchor,
    items,
    onclose,
    label,
    grid = 0,
  }: { anchor: HTMLElement | null; items: MenuItem[]; onclose: () => void; label: string; grid?: number } = $props();

  let dlg: HTMLDialogElement;
  let style = $state('');
  let y0 = 0;
  const wide = typeof matchMedia !== 'undefined' && matchMedia('(min-width: 1024px) and (hover: hover)').matches;

  $effect(() => {
    if (wide && anchor) {
      const r = anchor.getBoundingClientRect();
      const w = grid ? 300 : 280;
      const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.right - w));
      // Abre para cima quando não cabe embaixo.
      const below = window.innerHeight - r.bottom > 340;
      style = below
        ? `top:${Math.round(r.bottom + 6)}px;left:${Math.round(left)}px`
        : `bottom:${Math.round(window.innerHeight - r.top + 6)}px;left:${Math.round(left)}px`;
    }
    dlg.showModal();
    // Foco no item escolhido, para o teclado continuar dali.
    (dlg.querySelector<HTMLElement>('[aria-checked="true"]') ?? dlg.querySelector<HTMLElement>('.mi'))?.focus({ preventScroll: true });
    if (!wide) sheetOpened(true);
    return () => {
      if (dlg.open) dlg.close();
      if (!wide) sheetOpened(false);
    };
  });

  function onkeydown(e: KeyboardEvent) {
    const all = [...dlg.querySelectorAll<HTMLElement>('.mi')];
    const i = all.indexOf(document.activeElement as HTMLElement);
    const step = grid && (e.key === 'ArrowDown' || e.key === 'ArrowUp') ? grid : 1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') all[Math.min(all.length - 1, i + step)]?.focus();
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') all[Math.max(0, i - step)]?.focus();
    else return;
    e.preventDefault();
  }
</script>

<dialog
  bind:this={dlg}
  class={wide ? 'popover' : 'sheet'}
  {style}
  aria-label={label}
  {onkeydown}
  ontouchstart={(e) => (y0 = e.touches[0].clientY)}
  ontouchend={(e) => {
    // Arrastar a folha para baixo fecha, como nas outras; com a lista rolada, só rola.
    if (!wide && e.changedTouches[0].clientY - y0 > 80 && (dlg.firstElementChild?.scrollTop ?? 0) <= 0) onclose();
  }}
  oncancel={(e) => {
    e.preventDefault();
    onclose();
  }}
  onclick={(e) => {
    if (e.target === dlg) onclose();
  }}
>
  <div class={wide ? 'popover-body' : 'sheet-body'}>
    {#if !wide}<div class="grabber" aria-hidden="true"></div>{/if}
    <p class="cap menu-cap">{label}</p>
    <ul class="menu" class:grid={grid > 0} style={grid ? `--cols:${grid}` : undefined} role="menu">
      {#each items as item (item.label)}
        <li role="none">
          <button
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked === undefined ? undefined : item.checked}
            class="mi"
            class:danger={item.danger}
            class:mk={item.checked}
            onclick={() => {
              onclose();
              item.onselect();
            }}
          >
            {#if item.icon}<Icon name={item.icon} size={18} />{/if}
            <span class="mi-l">{item.label}</span>
            {#if item.checked && !grid}<Icon name="check" size={16} stroke={2} />{/if}
          </button>
        </li>
      {/each}
    </ul>
  </div>
</dialog>
