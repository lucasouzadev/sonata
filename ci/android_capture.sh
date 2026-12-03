#!/usr/bin/env bash
# Instala o APK no emulador, abre o afinador e tira capturas de tela.
# Uso: bash ci/android_capture.sh <apk> <pasta de saída>
set -euo pipefail
APK="$1"; OUT="$2"; APP=app.sonata.poc
mkdir -p "$OUT"

shot() { adb exec-out screencap -p > "$OUT/$1.png"; echo "captura: $1.png"; logs "$1"; }

# Mostra no log do job o que o app disse desde a última vez (o artefato não baixa de todo lugar).
logs() {
  echo "::group::logcat até $1"
  adb logcat -d -v time 2>/dev/null | grep -E "AndroidRuntime|FATAL|SonataAudio|Capacitor|chromium|Console|ActivityManager.*sonata|ActivityTaskManager.*sonata|AudioRecord|beginning of crash" | tail -80 || true
  echo "::endgroup::"
  adb logcat -c || true
}

# Toca no elemento cujo texto ou rótulo de acessibilidade é $1 (lido do uiautomator).
# A árvore de acessibilidade da WebView chega atrasada, então tenta algumas vezes.
tap() {
  local xy="" try
  for try in 1 2 3 4 5; do
    sleep 2
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || continue
    adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1 || continue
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
labels = [l.casefold() for l in sys.argv[2].split("|")]
nodes = [(n, (n.get("text") or n.get("content-desc") or "").strip()) for n in ET.parse(sys.argv[1]).iter("node")]
# Primeiro o nome exato, depois o nome que contém o rótulo.
for match in (lambda name, l: name == l, lambda name, l: l in name):
    for n, name in nodes:
        if name and any(match(name.casefold(), l) for l in labels):
            a, b, c, d = map(int, re.findall(r"\d+", n.get("bounds", "")))
            print((a + c) // 2, (b + d) // 2)
            sys.exit(0)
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

if tap "Quick Record|Gravação rápida"; then sleep 8; fi
shot 2-roda

if tap "Record|Gravar"; then
  sleep 5; shot 3-gravando
  tap "Stop|Parar" || true; sleep 4; shot 4-gravacao-aberta
  tap "Back|Voltar" || true; sleep 3; shot 5-biblioteca
fi
if tap "Quick Record|Gravação rápida"; then sleep 4; tap "Settings|Ajustes" && sleep 2 && shot 6-ajustes; fi

adb logcat -d > "$OUT/logcat.txt" || true
rm -f "$OUT/ui.xml"
{
  echo "## Capturas no emulador Android"
  echo "- Imagens no artefato **sonata-android-capturas**: $(cd "$OUT" && echo ./*.png)"
  echo "- O emulador não tem microfone de verdade, então a roda não acende nenhuma nota e a gravação sai em silêncio."
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
