#!/usr/bin/env bash
# Instala o APK no emulador, abre o afinador e tira capturas de tela.
# Com "chrome" no lugar do APK, faz as mesmas verificações no site (dist/) aberto no Chrome do emulador.
# Uso: bash ci/android_capture.sh <apk|chrome> <pasta de saída>
set -euo pipefail
APK="$1"; OUT="$2"; APP=app.sonata.poc
URL=http://localhost:4173/
[ "$APK" = chrome ] && APP=com.android.chrome
mkdir -p "$OUT"

# O emulador do Actions às vezes para de responder: nenhum comando adb espera mais de 60 s.
ADB_BIN=$(command -v adb)
adb() { timeout 60 "$ADB_BIN" "$@"; }

shot() {
  # O emulador às vezes demora a devolver a tela; tenta de novo e não derruba o roteiro.
  local n
  for n in 1 2 3; do
    if timeout 40 adb exec-out screencap -p > "$OUT/$1.png" && [ -s "$OUT/$1.png" ]; then echo "captura: $1.png"; break; fi
    echo "captura $1 falhou (tentativa $n)"; rm -f "$OUT/$1.png"; sleep 5
  done
  labels; logs "$1"
}

# Lista o que está na tela (texto, rótulos e ids) para saber em que tela o app está.
labels() {
  timeout 40 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && timeout 20 adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1 \
    && python3 -I -c 'import sys,xml.etree.ElementTree as E; print("na tela: " + " | ".join(filter(None,((n.get("text") or n.get("content-desc") or "").strip()+(" #"+n.get("resource-id") if n.get("resource-id") else "") for n in E.parse(sys.argv[1]).iter("node"))))[:1200])' "$OUT/ui.xml" || true
}

# Mostra no log do job o que o app disse desde a última vez (o artefato não baixa de todo lugar).
logs() {
  echo "::group::logcat até $1"
  timeout 30 adb logcat -d -v time 2>/dev/null | grep -E "AndroidRuntime|FATAL|SonataAudio|Capacitor|chromium|Console|ActivityManager.*sonata|ActivityTaskManager.*sonata|AudioRecord|beginning of crash" | tail -80 || true
  echo "::endgroup::"
  adb logcat -c || true
}

# Toca no elemento cujo texto ou rótulo de acessibilidade é $1 (lido do uiautomator).
# A árvore de acessibilidade da WebView chega atrasada, então tenta algumas vezes.
tap() {
  local xy="" try
  for try in 1 2 3 4 5; do
    sleep 2
    timeout 40 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || continue
    timeout 20 adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1 || continue
    # O lançador do emulador pode travar no meio do teste: fecha o aviso dele e lê de novo.
    if grep -q "Pixel Launcher isn" "$OUT/ui.xml" && xy=$(find_xy "Close app") && [ -n "$xy" ]; then
      # shellcheck disable=SC2086
      echo "aviso: lançador travado, fechando"; adb shell input tap $xy; xy=""; continue
    fi
    xy=$(find_xy "$1" 2>/dev/null) && [ -n "$xy" ] && break
  done
  if [ -z "$xy" ]; then find_xy "$1" || true; echo "não achei '$1' na tela (tentativa $try)"; logs "falha em $1"; return 1; fi
  echo "toque em '$1' ($xy)"
  # shellcheck disable=SC2086
  adb shell input tap $xy
}

find_xy() {
  python3 -I - "$OUT/ui.xml" "$1" <<'PY'
import re, sys, xml.etree.ElementTree as ET
specs = sys.argv[2].split("|")
ids = [x[1:] for x in specs if x.startswith("#")]
fields = [int(x[1:]) for x in specs if x.startswith("@")]
labels = [x.casefold() for x in specs if x[:1] not in "#@"]
nodes = [(n, (n.get("text") or n.get("content-desc") or "").strip()) for n in ET.parse(sys.argv[1]).iter("node")]
# A barra de endereço e os botões do Chrome não fazem parte do site.
chrome_ui = lambda n: (n.get("resource-id") or "").startswith("com.android.chrome:id/")
def center(n):
    a, b, c, d = map(int, re.findall(r"\d+", n.get("bounds", "")))
    print((a + c) // 2, (b + d) // 2)
    sys.exit(0)
# 0) "@2" = o segundo campo de texto da tela (a dica do campo não chega à árvore)
edits = [n for n, _ in nodes if n.get("class") == "android.widget.EditText" and not chrome_ui(n)]
for i in fields:
    if i <= len(edits):
        center(edits[i - 1])
# 1) pelo id do HTML (a WebView o expõe como resource-id)
for n, _ in nodes:
    rid = n.get("resource-id") or ""
    if rid and any(rid == i or rid.endswith("/" + i) for i in ids):
        center(n)
# 2) pelo rótulo: exato, depois começando com ele, depois contendo; botões antes de texto solto
tests = (lambda name, l: name == l, lambda name, l: name.startswith(l), lambda name, l: l in name)
for match in tests:
    for want_click in (True, False):
        for n, name in nodes:
            if want_click and n.get("clickable") != "true":
                continue
            if name and any(match(name.casefold(), l) for l in labels):
                center(n)
print("rótulos na tela: " + " | ".join(name for _, name in nodes if name)[:1500], file=sys.stderr)
sys.exit(1)
PY
}

# O lançador do emulador às vezes trava na máquina do CI e o aviso "isn't responding" cobre o app.
adb shell settings put global hide_error_dialogs 1 || true
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
open_app() {
  if [ "$APK" = chrome ]; then adb shell am start -W -a android.intent.action.VIEW -d "$URL" -p "$APP"
  else adb shell am start -W -n "$APP/.MainActivity"; fi
}
# Toca em $1 se estiver na tela agora (avisos do Chrome, que nem sempre aparecem).
tap_if_shown() {
  local xy
  timeout 40 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && timeout 20 adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1 || return 0
  xy=$(find_xy "$1" 2>/dev/null) || return 0
  echo "aviso: toque em '$1' ($xy)"
  # shellcheck disable=SC2086
  adb shell input tap $xy; sleep 3
}
allow_mic() {
  [ "$APK" = chrome ] || return 0
  tap_if_shown "While visiting|Allow while|Allow this time|Allow|Permitir"; sleep 3
}

if [ "$APK" = chrome ]; then
  npx vite preview --port 4173 --strictPort --host 127.0.0.1 > "$OUT/preview.log" 2>&1 &
  SERVER=$!; trap 'kill "$SERVER" 2>/dev/null || true' EXIT
  for _ in $(seq 30); do curl -fs "$URL" >/dev/null && break; sleep 1; done
  adb reverse tcp:4173 tcp:4173
  # Pula as telas de boas-vindas do Chrome.
  adb shell 'echo "_ --disable-fre --no-first-run --no-default-browser-check --disable-notifications" > /data/local/tmp/chrome-command-line'
  adb shell am set-debug-app --persistent "$APP" || true
  adb shell dumpsys package "$APP" | grep -m1 versionName || true
else
  adb install -r "$APK"
fi
adb shell pm grant "$APP" android.permission.RECORD_AUDIO || true
adb logcat -c || true
open_app
sleep 15
[ "$APK" = chrome ] && tap_if_shown "No thanks|Não, obrigado|Use without an account|Got it"
shot 1-biblioteca

if tap "#btn-quick|Tune and record|Afinar e gravar"; then sleep 5; allow_mic; sleep 3; fi
shot 2-roda

if tap "#btn-record|Record|Gravar"; then
  sleep 3; allow_mic; sleep 2; shot 3-gravando
  tap "#btn-record|Stop|Parar" || true; sleep 4; shot 4-gravacao-aberta
  tap "Back|Voltar" || true; sleep 3; shot 5-biblioteca
fi

# ------------------------------------------------ teclado de verdade e botão voltar
# Cada verificação vira PASS/FAIL; o roteiro segue e reprova no fim.
FAILS=0
ok() { echo "PASS: $1"; }
bad() { echo "FAIL: $1"; FAILS=$((FAILS + 1)); }

dump() {
  timeout 40 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && timeout 20 adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1
}
keyboard_open() { adb shell dumpsys input_method | grep -q "mInputShown=true"; }
# Onde o teclado começa, em pixels da tela.
keyboard_top() { adb shell dumpsys window | grep -E "type=ime .*frame=" | grep "visible=true" | head -1 | sed -E 's/.*frame=\[[0-9]+,([0-9]+)\].*/\1/'; }
in_app() { adb shell dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | grep -q "$APP"; }
on_screen() { dump && find_xy "$1" >/dev/null 2>&1; }

above_keyboard() { # $1 = o que procurar, $2 = nome para o relatório
  local top y
  top=$(keyboard_top); dump || { bad "$2: sem leitura da tela"; return; }
  y=$(find_xy "$1" 2>/dev/null | cut -d' ' -f2) || true
  if [ -z "$top" ] || [ -z "$y" ]; then bad "$2: não achei (teclado=$top y=$y)"
  elif [ "$y" -lt "$top" ]; then ok "$2 acima do teclado (y=$y, teclado em $top)"
  else bad "$2 atrás do teclado (y=$y, teclado em $top)"; fi
}

# O título da folha precisa aparecer inteiro: folha mais alta que a área visível fica cortada no topo.
title_visible() { # $1 = título da folha (nos dois idiomas)
  local out
  dump || { bad "título da folha: sem leitura da tela"; return; }
  if out=$(python3 -I - "$OUT/ui.xml" "$1" <<'PY'
import re, sys, xml.etree.ElementTree as ET
want = [x.casefold() for x in sys.argv[2].split("|")]
box = lambda n: list(map(int, re.findall(r"\d+", n.get("bounds", ""))))
nodes = list(ET.parse(sys.argv[1]).iter("node"))
web = [box(n)[1] for n in nodes if n.get("class") == "android.webkit.WebView"]
titles = [box(n) for n in nodes if (n.get("text") or n.get("content-desc") or "").strip().casefold() in want]
if not web or not titles:
    print(f"não achei (web={web} títulos={titles})"); sys.exit(1)
top, bottom = min(titles, key=lambda b: b[3] - b[1])[1::2]
print(f"topo do título={top} altura={bottom - top} topo da página={min(web)}")
# 100 px: folga do puxador; título encostado no topo da folha está atrás dele.
sys.exit(0 if top > min(web) + 100 else 1)
PY
  ); then ok "título da folha inteiro ($out)"; else bad "título da folha cortado no topo ($out)"; fi
}

fresh() { adb shell am force-stop "$APP"; open_app >/dev/null; sleep 8; }

fresh
if tap "New project|Novo projeto"; then
  sleep 3
  if tap "@1"; then
    sleep 3
    if keyboard_open; then ok "o teclado abriu no nome do projeto"; else bad "o teclado não abriu no nome do projeto"; fi
    shot 6-teclado-projeto
    above_keyboard "@1" "campo do nome"
    above_keyboard "@2" "campo do link"
    title_visible "New project|Novo projeto"
    adb shell input keyevent 4; sleep 2
    if keyboard_open; then bad "voltar não fechou o teclado"; else ok "voltar fechou o teclado"; fi
  else bad "sem o campo do nome do projeto"; fi
  adb shell input keyevent 4; sleep 3
  if ! in_app; then bad "voltar na folha saiu do app"
  elif on_screen "Audio file|Arquivo de áudio"; then bad "voltar não fechou a folha"
  else ok "voltar fechou a folha e ficou no app"; fi
  shot 7-folha-fechada
else bad "sem o botão Novo projeto"; fi

fresh
if tap "#btn-quick|Tune and record|Afinar e gravar"; then
  sleep 4; allow_mic; sleep 2; adb shell input keyevent 4; sleep 3
  if in_app && on_screen "Tune and record|Afinar e gravar"; then ok "voltar no afinador volta à biblioteca"; else bad "voltar no afinador saiu do app"; fi
fi

fresh
if tap "0:"; then
  sleep 3
  if tap "rename|renomear"; then
    sleep 4
    if keyboard_open; then ok "renomear abre o teclado"; else bad "renomear não abriu o teclado"; fi
    shot 8-teclado-renomear
    above_keyboard "Save|Salvar" "botão Salvar"
  else bad "sem o botão renomear"; fi
else bad "nenhuma gravação na lista"; fi

echo "teclado e voltar: $FAILS falha(s)" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
adb logcat -d > "$OUT/logcat.txt" || true
rm -f "$OUT/ui.xml"
{
  echo "## Capturas no emulador Android ($([ "$APK" = chrome ] && echo "site no Chrome" || echo "app instalado"))"
  echo "- Imagens: $(cd "$OUT" && echo ./*.png)"
  echo "- O emulador não tem microfone de verdade, então a roda não acende nenhuma nota e a gravação sai em silêncio."
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
[ "$FAILS" -eq 0 ]
