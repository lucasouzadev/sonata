import { Capacitor } from '@capacitor/core';
import { SonataAudio } from 'sonata-audio';
import { library, type Recording } from './library';

/** Export the original audio, without converting or uploading it. */
export async function exportAudio(rec: Recording): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await SonataAudio.shareRecording({ id: rec.id, extension: rec.fileExt || 'wav', mime: rec.mime || 'audio/wav' });
    return;
  }
  const blob = await library.audioBlob(rec.id);
  const title = rec.title.replace(/[^\p{L}\p{N} ._-]/gu, '_').trim().slice(0,80) || 'Sonata';
  const file = new File([blob], `${title}.${rec.fileExt || 'wav'}`, { type: rec.mime || 'audio/wav' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: rec.title }); }
    catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) throw error; }
    return;
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url; link.download = file.name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
