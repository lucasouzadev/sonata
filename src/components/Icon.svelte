<script lang="ts" module>
  /**
   * Ícones de traço fino (Lucide, traço 1,5) num só lugar: as telas pedem pelo nome,
   * e trocar de biblioteca depois é mexer só aqui.
   */
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import AudioLines from '@lucide/svelte/icons/audio-lines';
  import Check from '@lucide/svelte/icons/check';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import CircleDot from '@lucide/svelte/icons/circle-dot';
  import FileAudio from '@lucide/svelte/icons/file-audio';
  import Folder from '@lucide/svelte/icons/folder';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Link from '@lucide/svelte/icons/link';
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import Search from '@lucide/svelte/icons/search';
  import X from '@lucide/svelte/icons/x';

  const ICONS = {
    back: ArrowLeft,
    wave: AudioLines,
    check: Check,
    down: ChevronDown,
    record: CircleDot,
    file: FileAudio,
    folder: Folder,
    folderPlus: FolderPlus,
    link: Link,
    pause: Pause,
    play: Play,
    search: Search,
    close: X,
  } as const;

  export type IconName = keyof typeof ICONS;
</script>

<script lang="ts">
  let { name, size = 20, stroke = 1.5 }: { name: IconName; size?: number; stroke?: number } = $props();
  const C = $derived(ICONS[name]);
</script>

<C {size} strokeWidth={stroke} aria-hidden="true" class="icon" />
