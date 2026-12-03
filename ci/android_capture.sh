#!/usr/bin/env bash
# Instala o APK no emulador, abre o afinador e tira capturas de tela.
# Uso: bash ci/android_capture.sh <apk> <pasta de saída>
set -euo pipefail
APK="$1"; OUT="$2"; APP=app.sonata.poc
mkdir -p "$OUT"

shot() { adb exec-out screencap -p > "$OUT/$1.png"; echo "captura: $1.png"; }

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
  if [ -z "$xy" ]; then find_xy "$1" || true; echo "não achei '$1' na tela (tentativa $try)"; return 1; fi
  # shellcheck disable=SC2086
  adb shell input tap $xy
}

find_xy() {
  python3 -I - "$OUT/ui.xml" "$1" <<'PY'
import re, sys, xml.etree.ElementTree as ET
label = sys.argv[2].casefold()
seen = []
for n in ET.parse(sys.argv[1]).iter("node"):
    name = (n.get("text") or n.get("content-desc") or "").strip()
    if name:
        seen.append(name)
    if label in name.casefold():
        a, b, c, d = map(int, re.findall(r"\d+", n.get("bounds", "")))
        print((a + c) // 2, (b + d) // 2)
        break
else:
    print("rótulos na tela: " + " | ".join(seen[:40]), file=sys.stderr)
    sys.exit(1)
PY
}

adb install -r "$APK"
adb shell pm grant "$APP" android.permission.RECORD_AUDIO || true
adb logcat -c || true
adb shell am start -W -n "$APP/.MainActivity"
sleep 15
shot 1-inicio

if tap "Iniciar"; then sleep 8; fi
shot 2-afinando

if tap "Latência"; then sleep 2; shot 3-latencia; tap "Fechar" || true; sleep 1; fi
if tap "Ajustes"; then sleep 2; shot 4-ajustes; fi

adb logcat -d > "$OUT/logcat.txt" || true
rm -f "$OUT/ui.xml"
{
  echo "## Capturas no emulador Android"
  echo "- Imagens no artefato **sonata-android-capturas**: $(cd "$OUT" && echo ./*.png)"
  echo "- O emulador não tem microfone de verdade, então o afinador não mostra nota."
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
