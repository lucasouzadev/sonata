# Sonata

**Um afinador que grava.** Toque, veja a nota e o quanto ela está fora, grave o que tocou e guarde no aparelho. Se quiser estudar uma melodia, crie um projeto com uma gravação de referência: cada take é comparado nota a nota e a linha de progresso mostra a evolução.

**Experimente no navegador:** https://sonata-snowy.vercel.app

App multiplataforma feito com [Capacitor](https://capacitorjs.com): a interface é web (Svelte 5) e a captura de áudio é um plugin nativo em Swift (iOS) e Kotlin (Android). A mesma base roda no celular, no tablet e no desktop.

> Status: em desenvolvimento (v1). Funciona no navegador, no iPhone (Safari) e no Android; ainda não está nas lojas.

## O que dá para fazer

- **Afinar:** a roda cromática com as 12 notas acende a nota tocada em amarelo quando está afinada (até 15 cents) e em coral quando está fora. Escolha tom, escala, instrumento e o Lá de referência.
- **Gravar:** um toque grava; a gravação abre com as notas no tempo, coloridas pela afinação, e os trechos fora do tom listados para pular até eles.
- **Guardar:** biblioteca com busca, ordem e projetos, com as gravações separadas por data (hoje, ontem, esta semana…). Tudo fica no aparelho; nada vai para servidor.
- **Ouvir:** a gravação continua tocando ao voltar para a biblioteca, num mini player acima do botão de gravar.
- **Estudar uma melodia (opcional):** um projeto tem uma referência (gravada na hora, uma gravação da biblioteca, um arquivo de áudio ou um link direto para um arquivo). Cada take ganha nota de 0 a 100%, a lista de erros (nota errada, faltou, fora do tom, fora do tempo) e entra na linha de progresso.
- Português e inglês, conforme o idioma do sistema. Tema claro e escuro.

Em breve: efeitos na faixa (FX), pastas e mais. MIDI e acordes ficam para a v2.

## Interface

Visual de terminal retrô: tela de CRT, tipografia mono (IBM Plex Mono) com títulos em serifada (Newsreader) e ícones de traço fino ([Lucide](https://lucide.dev), traço 1,5). Amarelo marca ação e nota afinada; coral marca erro.

- **Celular:** menus e opções sobem em sheets do rodapé. As barras do sistema acompanham a cor da tela e escurecem junto quando uma sheet abre.
- **Desktop e tablet:** menus em popover ancorado no botão, painéis lado a lado e modais.
- Nenhum seletor nativo do sistema: tom, escala, instrumento e ordem abrem menus do próprio Sonata.
- Rolagem sem barra visível. Teclado: Espaço grava e para, Esc volta, setas andam nos menus.

As telas de cada commit na `main` ficam no branch [`telas`](https://github.com/lucasouzadev/sonata/tree/telas) (Chrome e WebKit, celular e desktop).

## Rodar

Precisa de Node 22 ou mais novo.

```bash
git clone https://github.com/lucasouzadev/sonata.git
cd sonata
npm install
npm run dev
```

Abra o endereço que aparecer. O navegador pede o microfone no primeiro toque.

### iPhone

Precisa de um Mac com Xcode e um iPhone com iOS 15 ou mais novo.

```bash
npm run ios
```

Isso compila a web, sincroniza com `ios/` e abre o Xcode. Em **App › Signing & Capabilities**, escolha seu **Team** (uma conta Apple gratuita basta para instalar no seu aparelho). Se o Xcode reclamar do identificador, troque `app.sonata.poc` por um seu. Escolha o iPhone conectado e aperte **Run**. Na primeira vez, o iPhone pede para confiar no desenvolvedor em **Ajustes › Geral › VPN e Gerenciamento de Dispositivos**.

### Android

Precisa do Android Studio e de um celular com Android 7 (API 24) ou mais novo, com depuração USB ligada.

```bash
npm run android
```

Isso compila, sincroniza com `android/` e abre o Android Studio. Espere o Gradle terminar, escolha o celular e aperte **Run**. Sem Android Studio, o APK de teste sai pelo workflow `android-apk` (veja abaixo).

Sempre que mudar o código web ou o plugin, rode `npm run sync`.

### Testes

```bash
npm test        # detector de nota e comparação take × referência
npm run build   # plugin, checagem de tipos e build da web
```

O E2E (`ci/e2e.py`) abre o app inteiro no Chrome com um microfone falso; roda no GitHub Actions.

## Stack

| Parte | O que usa |
| --- | --- |
| App | Capacitor 8.3.7 (iOS, Android e web) |
| Interface | Svelte 5, TypeScript 5.9, Vite 8 |
| Ícones | @lucide/svelte |
| Áudio | Plugin local `sonata-audio`: Swift (`AVAudioEngine`), Kotlin (`AudioRecord`) e web (`AudioWorklet`) |
| Detecção de nota | Método McLeod (MPM), igual nas três linguagens; pela ponte só passam resultados, nunca áudio |
| Arquivos | `@capacitor/filesystem` no app, IndexedDB no navegador |

O projeto está no Capacitor 8.3.7. O Capacitor 9 pede Node 24; dá para migrar depois sem mudar o plugin.

## Como funciona

### Onde as gravações ficam

- **App (iOS/Android):** WAV (PCM 16 bits, mono) em `recordings/{id}.wav` no diretório de dados do app, com `recordings/index.json` (a lista, os projetos e o resumo de cada take) e `recordings/{id}.pitch.json` (a trilha de notas). Nada sai do aparelho.
- **Navegador:** tudo no IndexedDB, com pedido de armazenamento persistente. O Safari pode apagar dados de sites sem uso por 7 dias; no app instalado isso não acontece.
- Trocar a referência de um projeto não apaga a antiga: ela volta para a biblioteca. Apagar o projeto apaga a referência e os takes.
- No navegador, baixar uma referência por link depende do site permitir (CORS); no app o download passa pelo nativo.

### Como o take é comparado (`src/lib/analysis.ts`)

1. A trilha de notas (cerca de 30 por segundo) vira notas: trechos estáveis de pelo menos 60 ms; um ataque forte separa notas repetidas.
2. A afinação da referência é descontada (uma referência em Lá 438 não deixa o take inteiro "desafinado"), e um take inteiro uma oitava acima ou abaixo é transposto.
3. As duas sequências são alinhadas (Needleman-Wunsch). Cada nota da referência fica com uma nota do take ou como **faltou**; notas a mais no take não tiram ponto.
4. Cada nota alinhada fica afinada (até 15 cents), perto (até 35), fora do tom ou errada.
5. **Nota do take = acertos ÷ notas da referência.** Afinação é a média do desvio nos acertos. Ritmo é informativo: tocar mais devagar não é erro.

### Plugin de áudio

A interface (`plugins/sonata-audio/src/definitions.ts`):

```ts
startTuner({ a4Hz, windowSize: 2048 | 4096, emitIntervalMs, minConfidence, ioBufferMs }): Promise<TunerInfo>
stopTuner(): Promise<void>
addListener('pitch', (e: PitchEvent) => void)       // hz, nota, oitava, cents, confiança, nível + carimbos de tempo
addListener('state', (e: TunerStateEvent) => void)  // ligou, parou, segundo plano, interrupção, erro
startRecording({ id }) / stopRecording() / cancelRecording()
addListener('recording', (e: RecordingStateEvent) => void)
checkPermissions() / requestPermissions()
```

O afinador para sozinho quando o app vai para segundo plano ou o sistema interrompe o áudio (ligação, alarme). Para medir o atraso num celular de verdade, veja [docs/latencia.md](docs/latencia.md).

As permissões de microfone já estão em `ios/App/App/Info.plist` (`NSMicrophoneUsageDescription`) e `android/app/src/main/AndroidManifest.xml` (`RECORD_AUDIO`). Se recriar `ios/` ou `android/` com `npx cap add`, coloque-as de novo.

## Estrutura

```text
sonata/
├── src/                        interface web
│   ├── App.svelte
│   ├── components/             telas (Library, Recorder, RecordingView, ProjectView) e peças (Menu, Sheet, Icon, NoteWheel…)
│   ├── lib/                    afinador, biblioteca, análise, tema, textos pt/en
│   └── style.css               tokens de cor e tipografia em :root
├── plugins/sonata-audio/       plugin nativo: src/ (TS e web), ios/ (Swift), android/ (Kotlin)
├── test/                       testes do detector e da análise
├── ci/                         E2E, capturas no WebKit e scripts do Actions
├── docs/latencia.md            como medir a latência no celular
├── ios/, android/              projetos nativos do Capacitor
└── capacitor.config.ts
```

## GitHub Actions

| Workflow | Quando roda | O que faz |
| --- | --- | --- |
| `check` | A cada push na `main` e em pull requests | Compila, roda os testes, o afinador no Chrome com microfone falso, o E2E do app inteiro e as telas no WebKit (iPhone e desktop). As capturas vão para os artefatos e, na `main`, para o branch `telas`. |
| `android-apk` | Manual (**Run workflow**) | Testes do plugin em Kotlin e **sonata-debug.apk** no artefato `sonata-android`, com capturas num emulador. |
| `ios-simulator` | Manual (**Run workflow**) | Compila o app com o plugin em Swift para o simulador e salva uma captura. Não instala num iPhone. |

Nenhum workflow usa segredos. Para instalar o APK: baixe o artefato `sonata-android`, descompacte, passe o `.apk` para o celular e abra.

## Testado e por testar

- Detector em TypeScript e Kotlin com sinais sintéticos: erro abaixo de 0,1 cent, mesmos resultados nas duas linguagens.
- App inteiro no Chrome com microfone falso (afinador, gravações, projetos, takes, erros, desktop), a cada push.
- Afinador e gravação no iPhone (Safari) com instrumento de verdade.
- Plugin em Swift compilado e aberto no simulador do iOS; APK Android gerado e aberto no emulador.
- Falta: medir a latência em aparelhos e testar os projetos com instrumento de verdade no celular.
