<script lang="ts" module>
  /**
   * Ícones de traço fino (Lucide, traço 1,5) num só lugar: as telas pedem pelo nome,
   * e trocar de biblioteca depois é mexer só aqui.
   */
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
  import AudioLines from '@lucide/svelte/icons/audio-lines';
  import Check from '@lucide/svelte/icons/check';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import CircleDot from '@lucide/svelte/icons/circle-dot';
  import Copy from '@lucide/svelte/icons/copy';
  import Crosshair from '@lucide/svelte/icons/crosshair';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import FileAudio from '@lucide/svelte/icons/file-audio';
  import Folder from '@lucide/svelte/icons/folder';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Guitar from '@lucide/svelte/icons/guitar';
  import HardDrive from '@lucide/svelte/icons/hard-drive';
  import Info from '@lucide/svelte/icons/info';
  import Link from '@lucide/svelte/icons/link';
  import ListMusic from '@lucide/svelte/icons/list-music';
  import Mic from '@lucide/svelte/icons/mic';
  import MicOff from '@lucide/svelte/icons/mic-off';
  import Music2 from '@lucide/svelte/icons/music-2';
  import Pause from '@lucide/svelte/icons/pause';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Play from '@lucide/svelte/icons/play';
  import Plus from '@lucide/svelte/icons/plus';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Search from '@lucide/svelte/icons/search';
  import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import Square from '@lucide/svelte/icons/square';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import Volume2 from '@lucide/svelte/icons/volume-2';
  import X from '@lucide/svelte/icons/x';

  const ICONS = {
    back: ArrowLeft,
    sort: ArrowUpDown,
    wave: AudioLines,
    check: Check,
    down: ChevronDown,
    next: ChevronRight,
    record: CircleDot,
    copy: Copy,
    target: Crosshair,
    more: Ellipsis,
    file: FileAudio,
    folder: Folder,
    folderPlus: FolderPlus,
    guitar: Guitar,
    device: HardDrive,
    info: Info,
    link: Link,
    scale: ListMusic,
    mic: Mic,
    micOff: MicOff,
    note: Music2,
    pause: Pause,
    pencil: Pencil,
    play: Play,
    plus: Plus,
    reset: RotateCcw,
    search: Search,
    sliders: SlidersHorizontal,
    fx: Sparkles,
    stop: Square,
    trash: Trash2,
    alert: TriangleAlert,
    speaker: Volume2,
    close: X,
  } as const;

  export type IconName = keyof typeof ICONS;
</script>

<script lang="ts">
  let { name, size = 20, stroke = 1.5 }: { name: IconName; size?: number; stroke?: number } = $props();
  const C = $derived(ICONS[name]);
</script>

<C {size} strokeWidth={stroke} aria-hidden="true" class="icon" />
