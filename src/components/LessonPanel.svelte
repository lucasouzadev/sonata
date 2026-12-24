<script lang="ts">
  /**
   * Aula: o vídeo do YouTube como guia e uma anotação do trecho em treino. O app não
   * ouve o vídeo; a comparação usa uma gravação ou um arquivo do trecho.
   */
  import { untrack } from 'svelte';

  import { setNote } from '../lib/app.svelte';
  import { t } from '../lib/i18n';
  import type { Project } from '../lib/library';
  import { embedUrl } from '../lib/youtube';

  let { project }: { project: Project } = $props();

  // Cópia local: a gravação é assíncrona e não pode devolver texto antigo ao campo.
  let note = $state(untrack(() => project.note ?? ''));
</script>

<section class="lesson" data-testid="lesson">
  <h2 class="cap">{t('lessonTitle')}</h2>
  <div class="lesson-video">
    <iframe
      src={embedUrl(project.videoId!)}
      title={t('lessonTitle')}
      allow="encrypted-media; picture-in-picture; fullscreen"
      referrerpolicy="strict-origin-when-cross-origin"
    ></iframe>
  </div>
  <p class="hint">{t('lessonHint')}</p>
  <textarea
    class="field lesson-note"
    rows="2"
    maxlength="500"
    bind:value={note}
    oninput={() => void setNote(project.id, note)}
    placeholder={t('lessonNote')}
    aria-label={t('lessonNote')}
  ></textarea>
</section>
