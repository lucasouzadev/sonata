import { locale } from './i18n';

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** Cronômetro com décimos, para a gravação em andamento. */
export function stopwatch(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 100));
  const m = Math.floor(total / 600);
  const s = Math.floor(total / 10) % 60;
  return `${m}:${String(s).padStart(2, '0')}${locale === 'pt-BR' ? ',' : '.'}${total % 10}`;
}

export function shortDate(iso: string): string {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function bytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const mb = n / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1).replace('.', locale === 'pt-BR' ? ',' : '.') : Math.round(mb)} MB`;
}
