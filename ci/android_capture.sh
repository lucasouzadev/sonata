#!/usr/bin/env bash
# Instala o APK no emulador, abre o afinador e tira capturas de tela.
# Uso: bash ci/android_capture.sh <apk> <pasta de saída>
set -euo pipefail
APK="$1"; OUT="$2"; APP=app.sonata.poc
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
labels = [x.casefold() for x in specs if not x.startswith("#")]
nodes = [(n, (n.get("text") or n.get("content-desc") or "").strip()) for n in ET.parse(sys.argv[1]).iter("node")]
def center(n):
    a, b, c, d = map(int, re.findall(r"\d+", n.get("bounds", "")))
    print((a + c) // 2, (b + d) // 2)
    sys.exit(0)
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

adb install -r "$APK"
adb shell pm grant "$APP" android.permission.RECORD_AUDIO || true
adb logcat -c || true
adb shell am start -W -n "$APP/.MainActivity"
sleep 15
shot 1-biblioteca

if tap "#btn-quick|Quick Record|Gravação rápida"; then sleep 8; fi
shot 2-roda

if tap "#btn-record|Record|Gravar"; then
  sleep 5; shot 3-gravando
  tap "#btn-record|Stop|Parar" || true; sleep 4; shot 4-gravacao-aberta
  tap "Back|Voltar" || true; sleep 3; shot 5-biblioteca
fi
if tap "#btn-quick|Quick Record|Gravação rápida"; then sleep 4; tap "#btn-settings|Settings|Ajustes" && sleep 2 && shot 6-ajustes; fi

adb logcat -d > "$OUT/logcat.txt" || true
rm -f "$OUT/ui.xml"
{
  echo "## Capturas no emulador Android"
  echo "- Imagens no artefato **sonata-android-capturas**: $(cd "$OUT" && echo ./*.png)"
  echo "- O emulador não tem microfone de verdade, então a roda não acende nenhuma nota e a gravação sai em silêncio."
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
