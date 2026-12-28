<script lang="ts">
  /**
   * Renomear. No celular é um painel de tela cheia com voltar, salvar e campo no topo:
   * o teclado sobe por baixo sem alcançar nada, então não há altura para calcular.
   * Em tablet e desktop é a mesma janela das outras ações.
   */
  import { isWide } from '../lib/layout';
  import { t } from '../lib/i18n';
  import Sheet from './Sheet.svelte';

  let {
    open,
    label,
    value,
    onclose,
    onsave,
  }: { open: boolean; label: string; value: string; onclose: () => void; onsave: (name: string) => void } = $props();

  const wide = isWide();
  let dlg = $state<HTMLDialogElement>();
  let draft = $state('');

  // Cada abertura começa do nome atual.
  $effect.pre(() => {
    if (open) draft = value;
  });

  $effect(() => {
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
      dlg.querySelector('input')?.focus({ preventScroll: true });
    } else if (!open && dlg.open) dlg.close();
  });

  function submit(e: SubmitEvent) {
    e.preventDefault();
    onsave(draft);
  }
</script>

{#snippet field()}
  <!-- svelte-ignore a11y_autofocus -->
  <input class="field" bind:value={draft} maxlength="80" autofocus enterkeyhint="done" aria-label={label} />
{/snippet}

{#if wide}
  <Sheet {open} {onclose} {label}>
    <h2>{label}</h2>
    <form class="stack" onsubmit={submit}>
      {@render field()}
      <div class="buttons">
        <button type="button" class="pill cancel" onclick={onclose}>{t('cancel')}</button>
        <button type="submit" class="pill primary">{t('save')}</button>
      </div>
    </form>
  </Sheet>
{:else}
  <dialog
    bind:this={dlg}
    class="rename-panel"
    aria-label={label}
    oncancel={(e) => {
      e.preventDefault();
      onclose();
    }}
  >
    {#if open}
      <form onsubmit={submit}>
        <div class="rename-bar">
          <button type="button" class="br" data-testid="panel-back" onclick={onclose}><span class="t">{t('back').toLowerCase()}</span></button>
          <button type="submit" class="br"><span class="t">{t('save').toLowerCase()}</span></button>
        </div>
        <h2>{label}</h2>
        {@render field()}
      </form>
    {/if}
  </dialog>
{/if}

<style>
  .rename-panel {
    position: fixed;
    inset: 0;
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    margin: 0;
    border: 0;
    padding: var(--safe-top) max(20px, var(--safe-right)) 0 max(20px, var(--safe-left));
    background: var(--scr);
    color: var(--ink);
  }
  form {
    display: grid;
    gap: 14px;
    max-width: 560px;
    margin-inline: auto;
  }
  .rename-bar {
    display: flex;
    justify-content: space-between;
    padding-top: 6px;
  }
  h2 {
    font: 600 30px/1.05 var(--serif);
    letter-spacing: -0.02em;
    margin: 0;
  }
</style>
