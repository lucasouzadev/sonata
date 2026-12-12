"""
Teste de fumaça da tela web no Chrome sem janela, com um microfone falso.

Gera um Lá 3 desafinado (+8 cents), serve o build (dist/) com o Vite, abre a
Gravação rápida, confere a nota detectada, grava 4 s, confere a gravação
na biblioteca (inclusive depois de recarregar). Salva capturas de tela e
escreve um resumo para o GitHub Actions.

Uso: python3 ci/web_smoke.py <pasta de saída>
Variáveis: CHROME_PATH (padrão /usr/bin/google-chrome), PORT (padrão 4173).
"""

import json
import math
import os
import socket
import struct
import subprocess
import sys
import time
import wave

from playwright.sync_api import sync_playwright
from smoke_metrics import judge_pitch

OUT = sys.argv[1] if len(sys.argv) > 1 else "web-smoke"
CHROME = os.environ.get("CHROME_PATH", "/usr/bin/google-chrome")
PORT = int(os.environ.get("PORT", "4173"))
EXPECT_NOTE = "A3"
EXPECT_CENTS = 8.0
FREQ = 220.0 * 2 ** (EXPECT_CENTS / 1200)

os.makedirs(OUT, exist_ok=True)


def make_wav(path: str, freq: float, seconds: float = 10.0, sr: int = 48000) -> None:
    """Som com harmônicos, parecido com uma corda, em 16 bits mono."""
    frames = bytearray()
    for i in range(int(seconds * sr)):
        t = i / sr
        v = sum(math.sin(2 * math.pi * freq * k * t) / k for k in (1, 2, 3, 4))
        frames += struct.pack("<h", int(max(-1.0, min(1.0, v * 0.35)) * 32767))
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(bytes(frames))


def wait_port(port: int, timeout: float = 30.0) -> None:
    end = time.time() + timeout
    while time.time() < end:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return
        except OSError:
            time.sleep(0.3)
    raise RuntimeError(f"o servidor não abriu a porta {port}")


def summary(md: str) -> None:
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(md + "\n")
    print(md)


wav = os.path.abspath(os.path.join(OUT, "mic-a3.wav"))
make_wav(wav, FREQ)

server = subprocess.Popen(
    ["npx", "vite", "preview", "--port", str(PORT), "--strictPort", "--host", "127.0.0.1"],
    stdout=subprocess.DEVNULL,
    stderr=subprocess.STDOUT,
)
ok = False
result = None
readout = top_note = ""
cards = cards_after_reload = 0
try:
    wait_port(PORT)
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=CHROME,
            args=[
                "--use-fake-ui-for-media-stream",
                "--use-fake-device-for-media-stream",
                f"--use-file-for-fake-audio-capture={wav}",
                "--autoplay-policy=no-user-gesture-required",
            ],
        )
        page = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        logs: list[str] = []
        page.on("console", lambda m: logs.append(m.text))
        page.on("pageerror", lambda e: logs.append(f"ERRO {e}"))
        page.goto(f"http://127.0.0.1:{PORT}/")
        page.wait_for_selector("#btn-quick")
        page.wait_for_timeout(800)
        page.screenshot(path=f"{OUT}/1-biblioteca-vazia.png")

        # Gravação rápida: abre a roda com o afinador ligado.
        page.click("#btn-quick")
        # Espera os eventos começarem (o plano B do worklet pode levar uns 3 s).
        deadline = time.time() + 30
        while time.time() < deadline:
            q = page.inner_text("#quick")
            if "ev/s" in q and not q.split("·")[-1].strip().startswith("0 "):
                break
            page.wait_for_timeout(500)
        page.wait_for_timeout(4000)
        readout = page.inner_text("[data-testid=readout]")
        page.screenshot(path=f"{OUT}/2-roda-afinando.png")

        page.click("#btn-settings")
        page.wait_for_timeout(800)
        page.screenshot(path=f"{OUT}/3-ajustes-latencia.png")
        samples = page.evaluate(
            """async () => {
                const results = [];
                const orig = console.log;
                try {
                    for (let i = 0; i < 20; i++) {
                        const snapshot = await new Promise((resolve) => {
                            console.log = (...a) => {
                                if (a[0] === '[sonata-latencia]') { console.log = orig; resolve(a[1]); }
                                orig(...a);
                            };
                            document.querySelector('#btn-copy').click();
                        });
                        results.push(JSON.parse(snapshot));
                        await new Promise((resolve) => setTimeout(resolve, 100));
                    }
                    return results;
                } finally { console.log = orig; }
            }"""
        )
        result = json.dumps(samples[-1])
        with open(f"{OUT}/pitch-samples.json", "w", encoding="utf-8") as f:
            json.dump(samples, f, indent=2)
        page.click("#sheet-settings [data-close]")
        page.wait_for_timeout(400)

        # Grava uns 4 segundos e para: deve abrir a gravação com a nota mais tocada.
        page.click("#btn-record")
        page.wait_for_timeout(4200)
        page.screenshot(path=f"{OUT}/4-gravando.png")
        page.click("#btn-record")
        page.wait_for_selector("[data-testid=take]", timeout=15000)
        page.wait_for_timeout(1200)
        top_note = page.inner_text("[data-testid=top-note]").strip()
        page.screenshot(path=f"{OUT}/5-gravacao-aberta.png")

        page.click(".bar .round >> nth=0")
        page.wait_for_selector("[data-testid=library-grid]", timeout=10000)
        page.wait_for_timeout(600)
        cards = page.locator(".card").count()
        page.screenshot(path=f"{OUT}/6-biblioteca.png")

        # A gravação continua lá depois de recarregar (IndexedDB).
        page.reload()
        page.wait_for_selector("[data-testid=library-grid]", timeout=10000)
        cards_after_reload = page.locator(".card").count()

        page.set_viewport_size({"width": 1280, "height": 800})
        page.wait_for_timeout(500)
        page.screenshot(path=f"{OUT}/7-desktop.png")
        browser.close()

    with open(f"{OUT}/resultado.json", "w", encoding="utf-8") as f:
        f.write(result or "{}")
    with open(f"{OUT}/console.log", "w", encoding="utf-8") as f:
        f.write("\n".join(logs))

    data = json.loads(result or "{}")
    lp = data.get("lastPitch") or {}
    note, cents = lp.get("note"), lp.get("cents")
    precision = judge_pitch(samples, EXPECT_NOTE, EXPECT_CENTS)
    tuned = precision["passed"]
    recorded = top_note == EXPECT_NOTE and cards == 1 and cards_after_reload == 1
    ok = tuned and recorded

    def ms(key: str) -> str:
        v = (data.get(key) or {}).get("p50")
        return "–" if v is None else f"{v:.1f}"

    info = data.get("info") or {}
    summary("## Afinador na web (Chrome sem janela, microfone falso)")
    summary(f"- Som tocado: **{EXPECT_NOTE} {EXPECT_CENTS:+.0f} cents** ({FREQ:.1f} Hz)")
    summary(f"- Detectado: **{note or 'nada'} {'' if cents is None else f'{cents:+.1f} cents'}** {'✅' if tuned else '❌'} (roda mostrou: {readout or 'nada'})")
    summary(f"- Janela estável: **{precision['withinTolerance']}/{precision['samples']}** amostras na nota esperada e dentro de ±2 cents; mediana {precision['medianCents']} cents. Exige ao menos 90%; amostras brutas em pitch-samples.json.")
    summary(f"- Gravação de 4 s: nota mais tocada **{top_note or 'nada'}**, {cards} card na biblioteca, {cards_after_reload} depois de recarregar {'✅' if recorded else '❌'}")
    summary(f"- Captura: {info.get('source', '?')}, {info.get('sampleRate', '?')} Hz, janela {info.get('windowSize', '?')}")
    summary(f"- {data.get('eventsPerSecond', 0)} eventos/s, {data.get('fps', 0)} fps")
    summary("")
    summary("| Etapa (p50, ms) | Valor |\n|---|---|")
    summary(f"| Metade da janela | {data.get('halfWindowMs') or 0:.1f} |")
    summary(f"| Áudio → evento | {ms('audioToEventMs')} |")
    summary(f"| Detecção | {ms('detectionMs')} |")
    summary(f"| JS → desenhado | {ms('jsToDrawnMs')} |")
    summary(f"| **Total estimado** | **{ms('totalEstimatedMs')}** |")
    summary("")
    summary("A latência da web aqui é só referência: o número que vale é o do celular. Capturas de tela no artefato **web-smoke**.")
finally:
    server.terminate()

sys.exit(0 if ok else 1)
