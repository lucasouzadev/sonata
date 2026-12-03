# Sonata

Afinador que grava. App Capacitor: a tela é web (Svelte 5 + TypeScript), a captura de áudio é um plugin nativo.

## Telas (seguem a UI de referência)

1. **Biblioteca (tela inicial):** avatar, título, busca e menu de ordem no topo; abas Gravações/Pastas em pílula; grade com capa de pasta colorida e disco; **Gravação rápida** em pílula preta e botão + embaixo. Os projetos aparecem primeiro, com o melhor take e uma mini linha de progresso na capa; o **+** cria um projeto. A aba Pastas ainda avisa que vem depois.
2. **Gravação:** voltar, título com o Lá de referência, alerta de erros de afinação e ajustes; pílulas de tom, escala e instrumento (o instrumento escolhe a janela de análise: baixo usa 4096); a roda cromática com as 12 notas em volta do centro com a onda do microfone; **o afinador mora na roda**: a nota tocada acende verde (até 15 cents), amarela (até 35) ou vermelha, e o desvio aparece embaixo da onda. FX (ainda sem efeitos), aba Áudio (MIDI e Acordes escondidos até a v2), microfone, nota de referência no alto-falante e **Gravar**. Espaço grava/para, Esc volta.
3. **Gravação aberta:** voltar, título, alerta com os trechos fora do tom (toque para pular até eles), menu (renomear, usar como referência, apagar); card com as notas no tempo coloridas pela afinação e as estatísticas; barra com detalhes, Tocar, Parar e + (gravar outra).
4. **Novo projeto / referência (sheet alto no celular, painel no desktop):** nome e quatro caminhos para a referência: gravar agora, uma gravação solta da biblioteca, um arquivo de áudio do aparelho ou um link direto para um arquivo (.mp3, .m4a, .wav…). Links de YouTube, Instagram, Spotify e parecidos são recusados com explicação (são páginas, não arquivos).
5. **Projeto:** a referência (de onde veio, duração, quantas notas e uma prévia das notas, com Ouvir), a **linha de progresso** (um ponto por take, nota de 0 a 100%, último e melhor) e os takes, do mais novo para o mais velho. Embaixo, ouvir a referência e **Gravar take**. No desktop, painéis à esquerda e takes à direita.
6. **Take aberto:** a mesma tela da gravação aberta, comparada com a referência: **linha guia** (faixas cinza são as notas da referência; a linha do take, levada para o tempo da referência, fica verde no tom, amarela perto, vermelha fora do tom ou nota errada; faixa vermelha é nota que faltou), acertos, afinação média e ritmo; o alerta lista os erros nota a nota (nota errada, faltou, fora do tom, fora do tempo) e leva até o ponto. O + grava outro take no mesmo projeto.

## Como o take é comparado (`src/lib/analysis.ts`)

1. A trilha de notas (cerca de 30 por segundo) passa por um filtro de mediana e vira notas: um trecho estável em ±½ semitom com pelo menos 60 ms; um ataque forte (+6 dB) separa notas repetidas.
2. A afinação da referência é medida e descontada (uma referência gravada em Lá 438 não deixa o take inteiro "desafinado").
3. Se o take inteiro estiver uma oitava acima ou abaixo, ele é transposto.
4. As duas sequências são alinhadas (Needleman-Wunsch): cada nota da referência fica com uma nota do take ou como **faltou**; notas a mais no take não tiram ponto.
5. Cada nota alinhada vira **verde** (até 15 cents), **amarela** (até 35), **vermelha** (mais de 35) ou **errada** (outra nota). Oitava trocada numa nota só conta como acerto.
6. **Nota do take = acertos ÷ notas da referência** (verde e amarelo contam). Afinação = média do desvio nos acertos. Ritmo = desvio mediano depois de descontar o andamento (tocar mais devagar não é erro); entra só como informação, não na nota.

O áudio importado é decodificado pela própria WebView e as notas são detectadas num Web Worker com o mesmo detector do afinador (`src/lib/importAudio.ts`). Os casos de teste estão em `test/analysis.test.ts` (`npm test`).

## Onde as gravações ficam

- **App (iOS/Android):** o plugin escreve o WAV (PCM 16 bits, mono) em `recordings/{id}.wav` no diretório de dados do app (`Directory.Data` do plugin Filesystem: Documents no iOS, `filesDir` no Android). Ao lado ficam `recordings/index.json` (a lista) e `recordings/{id}.pitch.json` (a trilha de notas, montada a partir dos eventos `pitch` durante a gravação). Nada sai do aparelho.
- **Navegador:** tudo no IndexedDB, com pedido de armazenamento persistente. O Safari pode apagar dados de sites sem uso por 7 dias; no app instalado isso não acontece.
- Projetos ficam no mesmo `recordings/index.json` (versão 2) e, no navegador, numa segunda tabela do IndexedDB. Referência importada guarda o arquivo como veio (`{id}.mp3`, `{id}.m4a`…). O resumo da análise de cada take fica junto do take e é refeito quando a referência muda. O SQLite do doc de arquitetura fica para quando houver consultas que precisem dele.
- Trocar a referência não apaga a antiga: ela volta para a biblioteca como gravação solta. Apagar o projeto apaga a referência e os takes.
- No navegador, baixar de um link depende do site permitir (CORS); no app instalado o download passa pelo nativo e não tem essa trava.
- Se o app sai da tela ou o sistema interrompe o áudio no meio de uma gravação, o arquivo é fechado e guardado até ali.

## Prova de conceito do afinador (histórico)

A primeira versão respondia uma pergunta: **o caminho microfone → plugin nativo → tela web é rápido e estável o bastante para um afinador?** O painel de latência continua em Ajustes, na tela de gravação.

- A captura e a detecção de nota ficam num plugin local, `sonata-audio`, com a mesma interface em três versões:
  - **iOS (Swift):** `AVAudioEngine` com `AVAudioSinkNode`, sessão em modo `.measurement`, buffer de I/O pedido de 5 ms.
  - **Android (Kotlin):** `AudioRecord` em float, fonte `UNPROCESSED` quando o aparelho tem (senão `VOICE_RECOGNITION`), thread com prioridade de áudio.
  - **Web:** `getUserMedia` + `AudioWorklet` (cai para `ScriptProcessor` se o worklet não carregar). Serve para testar no navegador.
- A detecção é o método McLeod (MPM), igual nas três linguagens. Pela ponte só passam resultados (nota, cents, Hz, carimbos de tempo), nunca áudio.

## O que precisa

- Node 22 ou mais novo.
- iPhone: um Mac com Xcode e um iPhone com iOS 15 ou mais novo. O simulador não serve para medir latência.
- Android: Android Studio e um celular com Android 7 (API 24) ou mais novo, com depuração USB ligada.

O projeto usa o **Capacitor 8.3.7**. O Capacitor 9 saiu em 30/11/2026 e pede Node 24; dá para migrar depois sem mudar o plugin.

## Rodar

```bash
cd sonata-poc
npm install
```

**No navegador** (para ver a tela; a latência da web não vale para o celular):

```bash
npm run dev
```

Abra o endereço que aparecer e toque em **Iniciar**. O navegador pede o microfone.

**No iPhone:**

```bash
npm run ios
```

Isso compila a web, sincroniza com `ios/` e abre o Xcode. No Xcode:

1. Selecione o alvo **App** › **Signing & Capabilities** › escolha seu **Team** (uma conta Apple gratuita basta para instalar no seu aparelho).
2. Se o Xcode reclamar do identificador, troque `app.sonata.poc` por algo seu, por exemplo `app.sonata.poc.juice`.
3. Escolha o iPhone conectado como destino e aperte **Run** (⌘R). Na primeira vez, o iPhone pede para confiar no desenvolvedor em **Ajustes › Geral › VPN e Gerenciamento de Dispositivos**.

**No Android:**

```bash
npm run android
```

Isso compila, sincroniza com `android/` e abre o Android Studio. Espere o Gradle terminar, escolha o celular conectado e aperte **Run** (▶).

Pelo terminal também funciona, com o celular conectado:

```bash
npm run sync
npx cap run android
npx cap run ios
```

Sempre que mudar o código web ou o plugin, rode `npm run sync` (ou de novo `npm run ios` / `npm run android`).

## Permissão de microfone

Já está configurada nos projetos gerados:

- **iOS**, em `ios/App/App/Info.plist`:

  ```xml
  <key>NSMicrophoneUsageDescription</key>
  <string>O Sonata usa o microfone para reconhecer a nota que você toca.</string>
  ```

- **Android**, em `android/app/src/main/AndroidManifest.xml` (e também no manifesto do plugin):

  ```xml
  <uses-permission android:name="android.permission.RECORD_AUDIO" />
  ```

O app pede a permissão na primeira vez que você toca em **Iniciar**. Se negar, libere depois nos ajustes do sistema.

Se você apagar e recriar as pastas `ios/` ou `android/` (`npx cap add`), essas duas linhas precisam ser colocadas de novo.

## Medir a latência

### O que a tela mostra

Na tela de gravação, toque em Ajustes (canto superior direito) e role até Latência. O painel mostra mediana (p50) e pior caso típico (p95) dos últimos 300 eventos:

| Linha | O que é |
| --- | --- |
| Metade da janela de análise | Atraso próprio da detecção: a nota reconhecida é, em média, a do meio da janela (2048 amostras ≈ 21 ms a 48 kHz). |
| Áudio → evento (nativo) | Da última amostra da janela até o plugin soltar o evento. No Android vem do carimbo do `AudioRecord` e já inclui o caminho do microfone. No iOS vem do carimbo do buffer; a latência de entrada do hardware aparece à parte, embaixo da tabela. |
| só a detecção | Tempo do algoritmo MPM. |
| Ponte nativo → JS | Do plugin soltar o evento até o JavaScript receber. |
| JS → desenhado | Do JavaScript receber até o quadro com a nota ser desenhado. |
| Até a tela (1 quadro) | Um quadro de tela (16,7 ms a 60 Hz) até a imagem aparecer. |
| Total estimado | Soma das linhas acima. |

Embaixo da tabela aparecem taxa de eventos, fps, taxa de amostragem, tamanho do buffer e a fonte de áudio usada.

**Copiar resultado** copia um JSON com tudo isso (e a identificação do navegador do aparelho). Se a cópia falhar, o mesmo JSON aparece no console com o prefixo `[sonata-latencia]`, e ele também é registrado a cada 5 s enquanto o afinador está ligado:

- iPhone: Safari no Mac › **Desenvolvedor** › seu iPhone › a página do app.
- Android: Chrome no computador › `chrome://inspect`. O Logcat não mostra mais esse JSON: o registro do Capacitor está desligado no Android (`capacitor.config.ts`), porque no APK de teste ele atrasava o afinador.

### Roteiro de teste

1. Feche outros apps que usem áudio e deixe o aparelho fora do modo de economia de bateria.
2. Toque em **Iniciar** e toque notas sustentadas no instrumento por uns 30 segundos (corda solta, uma por vez).
3. Abra o painel de latência, anote o p50 e o p95 do total e toque em **Copiar resultado**.
4. Em **Ajustes**, repita com:
   - janela 4096 (para baixo e notas graves);
   - 60 eventos por segundo;
   - no iPhone, buffer de I/O de 10 e 20 ms.
5. Teste também com fone com fio e com fone Bluetooth. Bluetooth costuma somar muito atraso.

### A conferência que não depende do app

O painel é uma estimativa feita por dentro. Para o número real, de ponta a ponta:

1. Filme em câmera lenta (240 quadros por segundo) a mão tocando a corda e a tela do celular no mesmo enquadramento.
2. Conte os quadros entre o ataque da corda e o dial mudar de nota. Cada quadro vale cerca de 4,2 ms.
3. Repita umas 10 vezes e compare com o total do painel.

Como referência de uso: abaixo de uns 50 ms o afinador parece instantâneo; entre 50 e 100 ms ainda é bom para afinar, mas começa a ser perceptível para acompanhar uma melodia.

## GitHub Actions

Três workflows em `.github/workflows/`, baseados no `ci-device-lab` do agent-kit-skill:

| Workflow | Quando roda | O que entrega |
| --- | --- | --- |
| `check` | A cada push na `main` e em pull requests | Compila web e plugin, roda os testes do detector e abre o afinador no Chrome com um microfone falso tocando Lá 3 +8 cents. Resumo com a nota detectada e capturas de tela no artefato **web-smoke**. |
| `android-apk` | Só manual (**Run workflow**) | Roda os testes do plugin em Kotlin e gera **sonata-debug.apk** no artefato **sonata-android**, para instalar no celular. Depois abre o APK num emulador Android (API 35) e salva capturas de tela no artefato **sonata-android-capturas**. |
| `ios-simulator` | Só manual (**Run workflow**) | Compila o app com o plugin em Swift para o simulador (sem conta Apple), abre no simulador e salva uma captura no artefato **sonata-ios**. Não instala num iPhone de verdade. |

Para rodar um manual: aba **Actions** › escolha o workflow › **Run workflow**. O resultado aparece no resumo da execução, e os arquivos ficam em **Artifacts** por 7 dias.

Nenhum workflow usa segredos. Como o repositório é privado, os minutos do Actions contam na sua cota, e os de macOS contam bem mais que os de Linux; por isso o build iOS é manual.

Instalar o APK: baixe o artefato **sonata-android**, descompacte, passe o `.apk` para o celular e abra. O Android pede para permitir a instalação desse app.

## O que já foi testado e o que falta

Testado (3/12/2026):

- O detector MPM em TypeScript e em Kotlin com sinais sintéticos (Mi grave do baixo, cordas do violão, fundamental fraca, ruído, silêncio): erro abaixo de 0,1 cent e os mesmos resultados nas duas linguagens. Rode com `npm test`.
- No Actions (`check`): a versão web inteira no Chrome com um microfone falso tocando um Lá 3 +8 cents; o afinador detectou A3 com erro de cerca de 1 cent.
- No Actions (`ios-simulator`): o app e o plugin em Swift compilaram no Xcode 26.6 e o app abriu no simulador do iPhone 17 Pro.
- No Actions (`android-apk`): os testes do plugin em Kotlin passaram e o APK de debug foi gerado.

Não testado:

- **Nada rodou num celular de verdade**, então os números de latência ainda estão por medir. É para isso que serve este projeto.
- O simulador do iOS não tem microfone de verdade, então o afinador só foi visto parado lá.
- Projetos (3/12/2026): testados no Chrome com microfone falso (referência por arquivo, link, gravada no app e a partir de uma gravação; takes comparados, linha guia e de progresso). Falta ver com instrumento de verdade e no iPhone.

## Estrutura

```text
sonata-poc/
├── index.html, src/            tela web: App.svelte, components/ (telas e peças), lib/ (afinador, biblioteca, textos pt/en), style.css
├── plugins/sonata-audio/       o plugin local
│   ├── src/                    interface TS (definitions.ts), MPM de referência (mpm.ts), versão web (web.ts)
│   ├── ios/Sources/            Swift: SonataAudioPlugin, TunerEngine, PitchDetector
│   └── android/src/            Kotlin: SonataAudioPlugin, TunerEngine, PitchDetector (+ teste)
├── test/detector.test.ts       testes do detector com sinais sintéticos
├── test/analysis.test.ts       testes da comparação take × referência
├── ios/, android/              projetos nativos gerados pelo Capacitor
└── capacitor.config.ts
```

A interface do plugin (`plugins/sonata-audio/src/definitions.ts`):

```ts
startTuner({ a4Hz, windowSize: 2048 | 4096, emitIntervalMs, minConfidence, ioBufferMs }): Promise<TunerInfo>
stopTuner(): Promise<void>
addListener('pitch', (e: PitchEvent) => void)   // hz, note, octave, cents, confidence, rms + carimbos de tempo
addListener('state', (e: TunerStateEvent) => void) // ligou, parou, foi para segundo plano, interrupção, erro
startRecording({ id }) / stopRecording() / cancelRecording()   // WAV no aparelho (web: Blob)
addListener('recording', (e: RecordingStateEvent) => void)      // a gravação parou sozinha
checkPermissions() / requestPermissions()
```

O afinador para sozinho quando o app vai para segundo plano ou quando o sistema interrompe o áudio (ligação, alarme). Toque no microfone ou em **Gravar** de novo.
