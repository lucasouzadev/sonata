# Sonata · prova de conceito do afinador

Um app Capacitor mínimo para responder uma pergunta: **o caminho microfone → plugin nativo → tela web é rápido e estável o bastante para um afinador?**

- A tela (dial do afinador e painel de latência) é web: TypeScript + Canvas 2D, sem framework.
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

Toque no relógio no canto superior direito. O painel mostra mediana (p50) e pior caso típico (p95) dos últimos 300 eventos:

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
- Android: Chrome no computador › `chrome://inspect`.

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
| `android-apk` | Só manual (**Run workflow**) | Roda os testes do plugin em Kotlin e gera **sonata-debug.apk** no artefato **sonata-android**, para instalar no celular. |
| `ios-simulator` | Só manual (**Run workflow**) | Compila o app com o plugin em Swift para o simulador (sem conta Apple), abre no simulador e salva uma captura no artefato **sonata-ios**. Não instala num iPhone de verdade. |

Para rodar um manual: aba **Actions** › escolha o workflow › **Run workflow**. O resultado aparece no resumo da execução, e os arquivos ficam em **Artifacts** por 7 dias.

Nenhum workflow usa segredos. Como o repositório é privado, os minutos do Actions contam na sua cota, e os de macOS contam bem mais que os de Linux; por isso o build iOS é manual.

Instalar o APK: baixe o artefato **sonata-android**, descompacte, passe o `.apk` para o celular e abra. O Android pede para permitir a instalação desse app.

## O que já foi testado e o que falta

Testado aqui, sem celular:

- O detector MPM em TypeScript e em Kotlin com sinais sintéticos (Mi grave do baixo, cordas do violão, fundamental fraca, ruído, silêncio): erro abaixo de 0,1 cent e os mesmos resultados nas duas linguagens. Rode com `npm test`.
- A versão web inteira no Chrome com um microfone falso tocando um Lá 3 desafinado: o dial mostrou **A3 +8 cents, 221 Hz**, a ~29 eventos por segundo.
- O plugin Kotlin compila contra a API do Android 16 e as assinaturas do Capacitor 8.3.7.
- `npx cap add ios` e `npx cap add android` geram os projetos com o plugin registrado.

Não testado:

- **O código Swift não foi compilado.** Não há Xcode neste ambiente. A primeira compilação no Mac pode apontar algum ajuste pequeno.
- **O app Android não foi montado (APK).** O Android SDK não estava disponível aqui; o Android Studio baixa o que falta na primeira abertura.
- **Nada rodou num celular de verdade**, então os números de latência ainda estão por medir. É para isso que serve este projeto.

## Estrutura

```text
sonata-poc/
├── index.html, src/            tela web: main.ts, dial.ts (Canvas), stats.ts, style.css
├── plugins/sonata-audio/       o plugin local
│   ├── src/                    interface TS (definitions.ts), MPM de referência (mpm.ts), versão web (web.ts)
│   ├── ios/Sources/            Swift: SonataAudioPlugin, TunerEngine, PitchDetector
│   └── android/src/            Kotlin: SonataAudioPlugin, TunerEngine, PitchDetector (+ teste)
├── test/detector.test.ts       testes do detector com sinais sintéticos
├── ios/, android/              projetos nativos gerados pelo Capacitor
└── capacitor.config.ts
```

A interface do plugin (`plugins/sonata-audio/src/definitions.ts`):

```ts
startTuner({ a4Hz, windowSize: 2048 | 4096, emitIntervalMs, minConfidence, ioBufferMs }): Promise<TunerInfo>
stopTuner(): Promise<void>
addListener('pitch', (e: PitchEvent) => void)   // hz, note, octave, cents, confidence, rms + carimbos de tempo
addListener('state', (e: TunerStateEvent) => void) // ligou, parou, foi para segundo plano, interrupção, erro
checkPermissions() / requestPermissions()
```

O afinador para sozinho quando o app vai para segundo plano ou quando o sistema interrompe o áudio (ligação, alarme). Toque em **Iniciar** de novo.
