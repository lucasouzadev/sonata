# Spec: aprender uma música no Sonata

Decidido com o dono em 22/12/2026. Implementado: a aula do YouTube (24/12/2026). O resto ainda não.

## Objetivo

Quem quer tocar uma música traz uma referência, treina aos poucos e vê que melhorou.

1. **Referência:** arquivo de áudio, link direto de áudio ou gravação na hora.
   Link do YouTube entra como aula: o vídeo toca dentro do projeto, e a comparação
   usa um arquivo ou uma gravação do trecho.
2. **Trechos em sequência:** o app divide a referência em trechos curtos. O trecho
   dominado passa o foco para o próximo; no fim, a música inteira. Nada fica trancado.
3. **Evolução:** antes e agora de cada música, com o que passou a acertar, o que
   ainda erra e as duas gravações para ouvir.
4. **Dias de prática:** um calendário marca os dias praticados. Faltar não zera nada.

## Fora de escopo

- Avaliar acordes ou várias notas juntas: o detector ouve uma nota por vez, e o app
  avisa isso. É a etapa seguinte.
- Extrair o som de vídeos do YouTube.
- Conta, ranking, moedas e sequência que zera.
- Mudar tema, fontes ou identidade.

## Pronto quando

- Dá para ir de uma referência nova ao primeiro trecho treinado sem sair do fluxo.
- Um link do YouTube abre como aula, sem prometer comparação automática.
- Com gravações de dias diferentes, a tela mostra o antes e o agora com dados reais.
- As telas novas passam na parte `tamanhos` do `ci/e2e.py` e no WebKit.
