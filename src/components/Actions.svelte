<script lang="ts" module>
  export interface Action {
    label: string;
    onselect: () => void;
    danger?: boolean;
  }
</script>

<script lang="ts">
  /** O que dá para fazer com o item aberto, escrito no fim da tela: nada fica dentro de menu. */
  let { items }: { items: Action[] } = $props();
</script>

<div class="actions" data-testid="actions">
  {#each items as a (a.label)}
    <button class="br" class:danger={a.danger} onclick={a.onselect}><span class="t">{a.label}</span></button>
  {/each}
</div>
