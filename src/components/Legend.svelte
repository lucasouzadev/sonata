<script lang="ts">
  /** O que cada traço do gráfico quer dizer, com o próprio traço ao lado da palavra. */
  import { t } from '../lib/i18n';

  /** Só entra na legenda o que aparece no gráfico (`kinds`). */
  let { take = false, kinds }: { take?: boolean; kinds: Set<string> } = $props();
  const items = $derived(
    (take
      ? ([['ref', t('legendRef')], ['good', t('legendRight')], ['near', t('legendNear')], ['off', t('legendWrong')], ['missed', t('legendMissed')], ['extra', t('legendExtra')]] as const)
      : ([['good', t('legendGood')], ['near', t('legendNear')], ['off', t('legendOff')]] as const)
    ).filter(([k]) => kinds.has(k)),
  );
</script>

<ul class="legend">
  {#each items as [kind, label] (kind)}
    <li><span class="sw {kind}" aria-hidden="true"></span>{label}</li>
  {/each}
</ul>
