<script lang="ts">
  /** Primeira visita: o que o Sonata faz, em três passos, e um exemplo que não pede microfone. */
  import { app } from '../lib/app.svelte';
  import Art from './Art.svelte';
  import { t } from '../lib/i18n';

  let { onexample }: { onexample: () => void } = $props();
  const steps = [
    [t('step1'), t('step1Body')],
    [t('step2'), t('step2Body')],
    [t('step3'), t('step3Body')],
  ];
</script>

<section class="welcome" data-testid="welcome">
  <Art kind="wave" />
  <h2>{t('welcomeTitle')}</h2>
  <ol>
    {#each steps as [name, body], i (name)}
      <li>
        <span class="n" aria-hidden="true">{i + 1}</span>
        <div><strong>{name}</strong><p>{body}</p></div>
      </li>
    {/each}
  </ol>
  <button id="btn-example" class="br" disabled={app.buildingExample} onclick={onexample}>
    <span class="t">{app.buildingExample ? t('buildingExample') : t('seeExample')}</span>
  </button>
</section>
