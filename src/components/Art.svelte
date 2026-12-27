<script lang="ts">
  /**
   * Desenho em caracteres das telas vazias: a onda (chegou o som), o anel (falta a
   * referência) e a linha sem sinal (a busca não achou nada).
   */
  import { prep, ring, wave } from '../lib/ascii';
  import { palette } from '../lib/theme.svelte';

  let { kind }: { kind: 'wave' | 'ring' | 'flat' } = $props();
  let cv: HTMLCanvasElement;
  let width = $state(0);

  $effect(() => {
    // Redesenha quando muda o tema, a fonte ou a largura.
    void [palette.v, width];
    const p = prep(cv);
    if (!p) return;
    const { c, W, H } = p;
    if (kind === 'wave') {
      wave(c, W, H, 11, palette.mono, 0, W, H / 2, 2.4, 2, palette.mut);
    } else if (kind === 'ring') {
      const r = H / 2 - 2;
      ring(c, W, H, 9, palette.mono, W / 2, H / 2, r * 0.55, r, { gap: true, fg: palette.mut });
      c.fillStyle = palette.ink;
      c.font = `600 18px ${palette.mono}`;
      c.fillText('?', W / 2, H / 2);
    } else {
      c.font = `500 12px ${palette.mono}`;
      c.fillStyle = palette.mut;
      const n = Math.floor(W / 7.2);
      const mid = Math.floor(n / 2);
      c.fillText([...Array(n)].map((_, i) => (Math.abs(i - mid) < 2 ? ' ' : '-')).join(''), W / 2, H / 2);
      c.fillStyle = palette.ink;
      c.fillText('x', W / 2, H / 2);
    }
  });
</script>

<canvas bind:this={cv} bind:clientWidth={width} class="art {kind}" data-testid="art" aria-hidden="true"></canvas>

<style>
  .art {
    display: block;
    width: 100%;
    max-width: 460px;
    height: 56px;
  }
  .ring {
    height: 112px;
    margin-inline: auto;
  }
  .flat {
    height: 24px;
  }
  /* Tela baixa: os passos e o botão valem mais que o desenho. */
  @media (max-height: 600px), (max-width: 320px) {
    .wave {
      display: none;
    }
  }
</style>
