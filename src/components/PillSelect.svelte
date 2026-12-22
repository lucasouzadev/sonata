<script lang="ts">
  /**
   * Célula de escolha do painel do afinador (tom, escala, instrumento): o nome em cima, o
   * valor embaixo. Abre a lista do Sonata, nunca o seletor do sistema.
   */
  import Icon from './Icon.svelte';
  import Menu from './Menu.svelte';

  let {
    label,
    value,
    options,
    onchange,
    grid = 0,
  }: { label: string; value: string; options: { value: string; label: string }[]; onchange: (v: string) => void; grid?: number } = $props();

  const current = $derived(options.find((o) => o.value === value)?.label ?? value);
  let open = $state(false);
  let btn = $state<HTMLButtonElement>();
</script>

<button
  bind:this={btn}
  class="cell pill-select"
  aria-haspopup="menu"
  aria-expanded={open}
  aria-label={`${label}: ${current}`}
  data-value={value}
  onclick={() => (open = true)}
>
  <span class="cell-l">{label}</span>
  <span class="cell-v">{current}<Icon name="down" size={14} /></span>
</button>

{#if open}
  <Menu
    anchor={btn ?? null}
    {label}
    {grid}
    items={options.map((o) => ({ label: o.label, checked: o.value === value, onselect: () => onchange(o.value) }))}
    onclose={() => {
      open = false;
      btn?.focus({ preventScroll: true });
    }}
  />
{/if}
