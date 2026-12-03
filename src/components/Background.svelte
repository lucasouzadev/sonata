<script lang="ts">
  /**
   * Fundo vivo em caracteres: anéis que giram devagar e uma onda de som que corre.
   * A rolagem dá paralaxe e acelera o movimento. Parado com "reduzir movimento".
   * Na tela do afinador roda mais devagar para não pesar no desenho da roda.
   */
  import { light, prep, ring, wave } from '../lib/ascii';
  import { palette, reducedMotion } from '../lib/theme.svelte';

  let { screen, wide }: { screen: string; wide: boolean } = $props();

  let cv: HTMLCanvasElement;
  const st = { sy: 0, v: 0, ph: 0, t: 0, acc: 0 };

  function scrollSum(): number {
    let s = 0;
    document.querySelectorAll<HTMLElement>('.scroll').forEach((el) => {
      if (el.offsetParent) s += el.scrollTop;
    });
    return s;
  }

  function draw() {
    const p = prep(cv, 1.5);
    if (!p) return;
    const { c, W, H } = p;
    const sy = reducedMotion() ? 0 : st.sy;
    const fg = palette.asc;
    const font = palette.mono;
    const L = light(st.ph);
    const L2 = light(-st.ph * 1.4);
    if (wide) {
      const lw = (document.querySelector('.pane-lib') as HTMLElement | null)?.offsetWidth ?? W * 0.35;
      const R = Math.max(300, Math.min(lw * 1.1, H * 0.62));
      c.globalAlpha = 0.32;
      ring(c, W, H, 11, font, lw * 0.08, H * 0.86 - sy * 0.25, R * 0.55, R, { fg, L });
      ring(c, W, H, 11, font, W * 0.985, H * 0.05 - sy * 0.5, R * 0.18, R * 0.4, { fg, L: L2 });
      c.globalAlpha = 0.45;
      wave(c, W, H, 11, font, 0, lw - 14, H * 0.5 - sy * 0.15, st.t, 3.4, fg);
      c.globalAlpha = 1;
      return;
    }
    const R = Math.max(W, 360) * 0.62;
    const a = ({ library: 0.55, recorder: 0.3, recording: 0.35, project: 0.5 } as Record<string, number>)[screen] ?? 0.5;
    c.globalAlpha = a;
    if (screen !== 'recorder') ring(c, W, H, 11, font, W * 1.02, H * 0.8 - sy * 0.25, R * 0.5, R, { fg, L });
    ring(c, W, H, 11, font, W * 0.98, H * 0.08 - sy * 0.5, R * 0.16, R * 0.36, { fg, L: L2 });
    if (screen === 'library') wave(c, W, H, 11, font, 0, W, H * 0.56 - sy * 0.15, st.t, 4.2, fg);
    if (screen === 'project') wave(c, W, H, 11, font, 0, W, H * 0.8 - sy * 0.15, st.t, 3, fg);
    c.globalAlpha = 1;
  }

  $effect(() => {
    // Redesenha quando muda a tela, o layout ou o tema.
    void screen;
    void wide;
    void palette.v;
    draw();
  });

  $effect(() => {
    let raf = 0;
    let last = performance.now();
    const ro = new ResizeObserver(() => draw());
    ro.observe(cv);
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!reducedMotion() && !document.hidden) {
        const s = scrollSum();
        const vel = (s - st.sy) / Math.max(dt, 0.001);
        st.sy = s;
        st.v = st.v * 0.85 + vel * 0.15;
        const boost = Math.min(4, Math.abs(st.v) / 350);
        const slow = screen === 'recorder' && !wide ? 0.5 : 1;
        st.ph += dt * (0.22 + boost * 0.9) * slow;
        st.t += dt * (1 + boost * 1.5);
        st.acc += dt;
        const fps = screen === 'recorder' ? 12 : 24;
        if (st.acc > 1 / fps) {
          st.acc = 0;
          draw();
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  });
</script>

<canvas bind:this={cv} class="bgc" aria-hidden="true"></canvas>
