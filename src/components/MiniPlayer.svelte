<script lang="ts">
  /** Gravação tocando enquanto se navega pela biblioteca: tocar ou pausar, abrir e fechar. */
  import { app, toast } from '../lib/app.svelte';
  import { duration } from '../lib/format';
  import { t } from '../lib/i18n';
  import { close, player, toggle } from '../lib/player.svelte';
  import Icon from './Icon.svelte';

  let { onopen }: { onopen: (id: string) => void } = $props();

  const rec = $derived(player.id ? app.recordings.find((r) => r.id === player.id) : undefined);
  /** Na tela larga, a gravação aberta ao lado já tem os controles: não repete. */
  const open = $derived(app.screen === 'recording' && app.openId === player.id);
  const show = $derived(!!rec && player.started && !open);
  const pct = $derived(player.durationMs ? Math.min(100, (player.posMs / player.durationMs) * 100) : 0);
</script>

{#if show && rec}
  <div class="mini" role="region" aria-label={t('nowPlaying')} data-testid="mini-player">
    <span class="mini-bar" style:width="{pct}%" aria-hidden="true"></span>
    <button id="btn-mini-play" class="ib" aria-label={player.playing ? t('pause') : t('play')} onclick={() => toggle().catch((e) => toast(String(e)))}>
      <Icon name={player.playing ? 'pause' : 'play'} size={20} />
    </button>
    <button class="mini-main" aria-label={t('openRecording', { title: rec.title })} onclick={() => onopen(rec.id)}>
      <span class="mini-t">{rec.title}</span>
      <span class="mini-s">{duration(player.posMs)} / {duration(player.durationMs)}</span>
    </button>
    <button id="btn-mini-close" class="ib sm" aria-label={t('close')} onclick={() => close()}><Icon name="close" size={18} /></button>
  </div>
{/if}
