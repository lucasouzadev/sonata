<script lang="ts">
  /** Ícones de traço simples, provisórios até os @hairline/icons entrarem. */
  type Name =
    | 'user' | 'search' | 'more' | 'back' | 'alert' | 'sliders' | 'mic' | 'speaker' | 'plus'
    | 'play' | 'pause' | 'stop' | 'folder' | 'file' | 'updown' | 'close' | 'piano' | 'wave';
  let { name, size = 20 }: { name: Name; size?: number } = $props();
</script>

<svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  {#if name === 'user'}
    <circle cx="12" cy="12" r="9.5" fill="currentColor" stroke="none" />
    <circle cx="12" cy="10" r="3.2" stroke="#fff" />
    <path d="M6.5 18.2c1.3-2.3 3.2-3.4 5.5-3.4s4.2 1.1 5.5 3.4" stroke="#fff" />
  {:else if name === 'search'}
    <circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" />
  {:else if name === 'more'}
    <circle cx="12" cy="5.5" r="1.2" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="12" cy="18.5" r="1.2" fill="currentColor" stroke="none" />
  {:else if name === 'back'}
    <path d="M19 12H5m6-6-6 6 6 6" />
  {:else if name === 'alert'}
    <path d="M12 4 21 19.5H3L12 4Z" /><path d="M12 10v4.5" /><circle cx="12" cy="17" r=".6" fill="currentColor" />
  {:else if name === 'sliders'}
    <path d="M4 7h9m4 0h3M4 17h3m4 0h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" />
  {:else if name === 'mic'}
    <rect x="9" y="3.5" width="6" height="11" rx="3" fill="currentColor" stroke="none" /><path d="M6 11.5a6 6 0 0 0 12 0M12 17.5V21" />
  {:else if name === 'speaker'}
    <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor" /><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
  {:else if name === 'plus'}
    <path d="M12 5v14M5 12h14" />
  {:else if name === 'play'}
    <path d="M8 5.5v13l10-6.5z" fill="currentColor" />
  {:else if name === 'pause'}
    <path d="M8 5.5v13M16 5.5v13" stroke-width="3" />
  {:else if name === 'stop'}
    <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" />
  {:else if name === 'folder'}
    <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
  {:else if name === 'file'}
    <rect x="5" y="4" width="14" height="16" rx="3" /><path d="M9 9h6M9 13h6" />
  {:else if name === 'updown'}
    <path d="m8 10 4-4 4 4M8 14l4 4 4-4" />
  {:else if name === 'close'}
    <path d="M6 6l12 12M18 6 6 18" />
  {:else if name === 'piano'}
    <rect x="4" y="5" width="16" height="14" rx="2.5" /><path d="M9 5v14M15 5v14" /><path d="M9 5v8m6-8v8" stroke-width="3.2" />
  {:else if name === 'wave'}
    <path d="M4 12h1M7 9v6M10 6v12M13 8v8M16 10v4M19 11.5v1" />
  {/if}
</svg>
