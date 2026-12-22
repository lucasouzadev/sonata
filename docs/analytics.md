# Analytics do Sonata

Fonte única dos eventos enviados ao PostHog. Código: `src/lib/observability/events.ts` (lista fechada e tipada). Regras: `docs/specs/2026-12-20-observability.md`.

Nunca sai do aparelho: áudio, nome de take ou projeto, notas tocadas, link ou arquivo importado, nada digitado. A pessoa é só o id anônimo gerado pelo SDK (sem `identify`). Sem `VITE_POSTHOG_KEY` nada é enviado.

| Evento | Quando | Propriedades |
|---|---|---|
| `app_opened` | o app inicia | `standalone` (bool, PWA instalado), `native` (bool, Capacitor) |
| `$pageview` | troca de tela | `$current_url` / `$pathname` = `/library`, `/recorder`, `/recording` ou `/project` |
| `tuner_started` | abre o afinador para gravar | `target`: `quick` \| `take` \| `reference` |
| `take_recorded` | uma gravação foi guardada | `seconds` (inteiro, máx. 3600), `role`: `loose` \| `take` \| `reference` |
| `project_created` | um projeto foi criado | `source`: `loose_recording` \| `reference_sheet` \| `record_now` \| `example` |
| `observability_test` | só fora de production, com `?obs-test=1` | — |

Todo evento leva `app` (`sonata`), `app_env` (`production` \| `preview`) e `release` (`sonata-web@<versão>+<sha>`). O PostHog é um projeto único para os 5 apps (o plano permite 1 projeto): filtre sempre por `app`.

## Sentry (`sonata-web`)
Erros não tratados, mais falhas tratadas com código fixo: `library_load_failed`, `recording_save_failed`, `tuner_start_failed` (permissão negada e microfone ausente não contam). Mensagens passam por `redactText`; sem usuário, request, breadcrumbs de console ou contexto do app.
