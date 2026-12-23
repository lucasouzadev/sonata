# Medir a latência do afinador

Guia para medir o atraso entre tocar uma nota e o Sonata mostrar, num celular de verdade.
O caminho é microfone → plugin nativo (Swift/Kotlin) → ponte do Capacitor → tela web.

## O que a tela mostra

O painel é de teste e não aparece para quem só usa o app. Para ligar:

- **No navegador:** abra o endereço com `?diagnostico` no fim.
- **No app instalado:** faça o build com `VITE_DIAGNOSTICO=1 npm run build` e sincronize como sempre (`npx cap sync`).

Na tela do afinador, toque em **diagnóstico** e vá até Latência. O painel mostra mediana (p50) e pior caso típico (p95) dos últimos 300 eventos:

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

## Roteiro de teste

1. Feche outros apps que usem áudio e deixe o aparelho fora do modo de economia de bateria.
2. Abra **Afinar e gravar** e toque notas sustentadas no instrumento por uns 30 segundos (corda solta, uma por vez).
3. Abra o painel de latência, anote o p50 e o p95 do total e toque em **Copiar resultado**.
4. No mesmo painel, repita com:
   - janela 4096 (para baixo e notas graves);
   - 60 eventos por segundo;
   - no iPhone, buffer de I/O de 10 e 20 ms.
5. Teste também com fone com fio e com fone Bluetooth. Bluetooth costuma somar muito atraso.

## A conferência que não depende do app

O painel é uma estimativa feita por dentro. Para o número real, de ponta a ponta:

1. Filme em câmera lenta (240 quadros por segundo) a mão tocando a corda e a tela do celular no mesmo enquadramento.
2. Conte os quadros entre o ataque da corda e o dial mudar de nota. Cada quadro vale cerca de 4,2 ms.
3. Repita umas 10 vezes e compare com o total do painel.

Como referência de uso: abaixo de uns 50 ms o afinador parece instantâneo; entre 50 e 100 ms ainda é bom para afinar, mas começa a ser perceptível para acompanhar uma melodia.
