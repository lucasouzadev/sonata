<script lang="ts">
  /**
   * Pílula de escolha (tom, escala, instrumento). Abre o menu do Sonata, não o seletor
   * do sistema: sheet no celular, popover no desktop.
   */
  import Icon, { type IconName } from './Icon.svelte';
  import Menu from './Menu.svelte';

  let {
    label,
    value,
    options,
    onchange,
    disabled = false,
    icon,
    grid = 0,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onchange: (v: string) => void;
    disabled?: boolean;
    icon?: IconName;
    grid?: number;
  } = $props();

  const current = $derived(options.find((o) => o.value === value)?.label ?? value);
  let open = $state(false);
  let btn = $state<HTMLButtonElement>();
</script>

<button
  bind:this={btn}
  class="chip pill-select"
  {disabled}
  aria-haspopup="menu"
  aria-expanded={open}
  aria-label={`${label}: ${current}`}
  data-value={value}
  onclick={() => (open = true)}
>
  {#if icon}<Icon name={icon} size={16} />{/if}
  <span class="chip-v">{current}</span>
  <Icon name="down" size={14} />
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
