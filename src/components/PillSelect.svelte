<script lang="ts">
  /**
   * Pílula de escolha (tom, escala, instrumento). Por baixo é um <select> nativo:
   * no iPhone abre a roleta do sistema, no desktop um dropdown.
   */
  import Icon from './Icon.svelte';

  let {
    label,
    value,
    options,
    onchange,
    disabled = false,
    icon,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onchange: (v: string) => void;
    disabled?: boolean;
    icon?: 'piano';
  } = $props();

  const current = $derived(options.find((o) => o.value === value)?.label ?? value);
</script>

<label class="pill-select" class:disabled>
  {#if icon}<Icon name={icon} size={16} />{/if}
  <span class="ps-text">{current}</span>
  <Icon name="updown" size={14} />
  <select aria-label={label} {value} {disabled} onchange={(e) => onchange((e.currentTarget as HTMLSelectElement).value)}>
    {#each options as o (o.value)}
      <option value={o.value}>{o.label}</option>
    {/each}
  </select>
</label>
