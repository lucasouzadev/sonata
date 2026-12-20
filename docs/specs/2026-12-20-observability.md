# Sonata — Observabilidade padrão (Sentry + PostHog)

Status: APROVADA pelo dono em 2026-12-20. Entrega: web (sonata.ponto.club) + mesmo bundle no Capacitor no próximo sync.

## Partes
| Parte | SDK | Projeto Sentry |
|---|---|---|
| `src/` (Svelte 5 + Vite, web e Capacitor) | `@sentry/svelte` 11.28 + `posthog-js` | `sonata-web` (novo) |

Não há API.

## Decisões específicas
- Áudio, nomes de projeto/take e notas tocadas nunca saem. `take_recorded` leva só a duração arredondada em segundos.
- "Sem servidor, sem conta, sem chave de API" no README passa a dizer que há telemetria anônima opcional por variável de build; forks e CI sem variável não enviam nada.
- Camada nativa (plugin `sonata-audio` em Swift/Kotlin): fora (exige build).

## Eventos
`app_opened`, `$pageview`, `tuner_started`, `take_recorded` (`seconds`), `project_created` (`source`).

## Variáveis
Hospedagem do sonata.ponto.club (Production e Preview): `VITE_SENTRY_DSN`, `VITE_POSTHOG_KEY`, `SENTRY_AUTH_TOKEN` (secreto).

### Ajuste na implementação
Todo projeto do Sonata nasce em torno de uma referência, então `has_reference` seria sempre `true`. `project_created` leva `source` (`loose_recording` | `reference_sheet` | `record_now`), que diz de onde o projeto veio.

Build do Capacitor feito à mão: `APP_ENV=production npm run sync` marca o bundle como production (sem isso fica `preview`).

## Contrato comum (igual nos 5 projetos: Dialetto, Monologue, Cmovee, Octa, Sonata)

### Perguntas que a telemetria responde
1. O app quebrou para alguém? Em qual release, ambiente e linha do código?
2. O que ficou lento (abertura, troca de tela, chamada à API)?
3. As pessoas abrem o app, navegam e fazem as 2–3 ações principais?

Tudo abaixo serve a uma dessas perguntas. O resto não é coletado.

### Sentry (org `lucasouza`, time `lucasouza-team`)
- Um projeto por parte, nome `<app>-<plataforma>`; os que já existem são reaproveitados (`monologue-mobile`, `dialetto-web`).
- Ligado: erros, tracing (amostra 20% em production, 100% em preview) e logs (`enableLogs`, só chamadas explícitas do logger com mensagem fixa; nada de `console` capturado).
- Todo evento leva `release` e `environment` (`production` | `preview`). Web: `VERCEL_ENV` no build (`production` → production, resto → preview) e release `<app>-<plataforma>@<versão>+<sha curto>`. Expo: canal do EAS. Servidor: variável `SENTRY_ENVIRONMENT`, padrão `production`.
- Source maps (web) sobem no build com `@sentry/vite-plugin` e são apagados do bundle publicado depois do upload. Sem `SENTRY_AUTH_TOKEN` o build passa e só não sobe. Expo: plugin `@sentry/react-native/expo` + Metro; EAS sobe source maps e dSYMs.
- Desligado: Session Replay, screenshots, view hierarchy, `sendDefaultPii`, IP do usuário, breadcrumbs de console e de digitação, cabeçalhos/corpo de requisição. `beforeSend`/`beforeSendTransaction`/`beforeSendLog` apagam `user`, `request`, query string e hash de URLs, e trocam ids/slugs da rota por marcadores.
- Sem DSN (dev, testes, forks, CI) o SDK nem inicia.

### PostHog
- Um projeto do PostHog por app, fuso `America/Sao_Paulo`, host US (`https://us.i.posthog.com`).
- `autocapture` desligado, gravação de sessão desligada, surveys/toolbar/heatmaps desligados, sem `identify`: a pessoa é só o id anônimo que o SDK gera no aparelho (`person_profiles: 'identified_only'`, nunca identificado). Nada de nome, e-mail, username ou conteúdo.
- Eventos só por um módulo `analytics` tipado: nome de evento fechado e propriedades por allow-list (números, enums, booleanos). URL/rota normalizada (sem query, hash, ids ou usernames) antes de sair.
- No painel (manual, pelo dono): ligar "Discard client IP data" em cada projeto.
- Sem chave o SDK nem inicia.

### Eventos mínimos
`app_opened` e `screen_viewed` (web: `$pageview`, rota normalizada) em todos, mais 2–3 ações do app. Lista viva em `docs/analytics.md`.

### Chaves (nunca no código nem no git)
| Onde | Variável | O que é |
|---|---|---|
| Build web (Vercel) / EAS | `*_SENTRY_DSN` (prefixo do bundler) | DSN do projeto Sentry |
| Build web (Vercel) / EAS | `*_POSTHOG_KEY` | chave pública do projeto PostHog |
| Build (Vercel/EAS), secreto | `SENTRY_AUTH_TOKEN` | token de org com `project:releases`, só para subir source maps/dSYMs |
| Servidor (Render/Fly/Cloudflare/Vercel Functions) | `SENTRY_DSN` | DSN do projeto da API |

### Teste
Em ambiente `preview`, abrir o app com `?obs-test=1` (Expo: link `monologue://obs-test` só em build não-production) dispara um erro `ObservabilityTestError` e um evento `observability_test`. Confirmar nos dois painéis por consulta (Sentry MCP / PostHog). Em production o gatilho não existe.
