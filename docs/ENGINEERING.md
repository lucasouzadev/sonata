# Engenharia do Sonata

O Sonata reúne afinador, gravação e prática com referência. O áudio é capturado e processado no dispositivo. A interface Svelte usa o mesmo contrato Capacitor em web, iOS e Android.

```mermaid
flowchart LR
  Input["Microfone"] --> Audio["Web Audio / plugin nativo"]
  Audio --> Pitch["Detecção de frequência"]
  Audio --> Recording["Gravação local"]
  Pitch --> Study["Afinador e comparação"]
  Study --> Project["Projetos de estudo"]
```

| Decisão | Onde conferir |
|---|---|
| O contrato de áudio expõe eventos compactos de afinação e gravação. O pipeline nativo opera sem enviar amostras brutas pela ponte. | [Contrato](../plugins/sonata-audio/src/definitions.ts) |
| O detector McLeod usa implementações por plataforma. Os testes sintéticos verificam notas, desvio em cents e silêncio. | [TypeScript](../plugins/sonata-audio/src/mpm.ts), [testes](../test/detector.test.ts) |
| A comparação segmenta a trilha de frequência e alinha notas do take com a referência. Acerto de nota e ritmo são medidas separadas. | [Análise](../src/lib/analysis.ts), [testes](../test/analysis.test.ts) |
| O índice nativo usa validação dos dados, gravação em etapas e recuperação. O armazenamento no navegador usa IndexedDB. | [Biblioteca](../src/lib/library.ts), [índice](../src/lib/native-index.ts), [testes de recuperação](../test/native-index.test.ts) |

O [smoke web](../ci/web_smoke.py) avalia uma janela de eventos gerados por um tom sintético. A validação física de atraso, interrupção e permissão exige aparelho e instrumento. O [guia de latência](latencia.md) descreve como coletar essa evidência.
