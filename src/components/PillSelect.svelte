<script lang="ts">
  /**
   * Pílula de escolha (tom, escala, instrumento). Por baixo é um <select> nativo:
   * no iPhone abre a roleta do sistema, no desktop um dropdown.
   */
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

<label class="pill-select br" class:disabled data-icon={icon}>
  <span class="t">{current}</span>&nbsp;▾
  <select aria-label={label} {value} {disabled} onchange={(e) => onchange((e.currentTarget as HTMLSelectElement).value)}>
    {#each options as o (o.value)}
      <option value={o.value}>{o.label}</option>
    {/each}
  </select>
</label>
