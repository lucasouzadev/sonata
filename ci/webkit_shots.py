"""
Capturas do Sonata no WebKit (o motor do Safari) num iPhone simulado e no desktop.

Sem microfone: só as telas, os menus e as sheets. Também confere que a cor das barras
do sistema (meta theme-color) acompanha a tela e escurece com uma sheet aberta.

Uso: python3 ci/webkit_shots.py <pasta de saída>
Variável: PORT (padrão 4175).
"""

import os
import subprocess
import sys
import socket
import time

from playwright.sync_api import sync_playwright

OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "webkit")
PORT = int(os.environ.get("PORT", "4175"))
BASE = f"http://127.0.0.1:{PORT}/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(OUT, exist_ok=True)
fails: list[str] = []


def wait_port(port: int, timeout: float = 30.0) -> None:
    end = time.time() + timeout
    while time.time() < end:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return
        except OSError:
            time.sleep(0.3)
    raise RuntimeError(f"o servidor não abriu a porta {port}")


def chrome(page) -> str:
    return page.evaluate("document.querySelector('meta[name=theme-color]').content")


# Quando o exemplo não abre, diz qual peça do navegador falhou, em vez de só "tempo esgotado".
PROBE = """async () => {
  const out = { aviso: document.querySelector('.toast')?.textContent ?? null };
  const wav = new Uint8Array(44 + 88200), v = new DataView(wav.buffer);
  const s = (o, x) => [...x].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + 88200, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  s(36, 'data'); v.setUint32(40, 88200, true);
  const limite = (x) => Promise.race([x, new Promise((ok) => setTimeout(() => ok('sem resposta em 5 s'), 5000))]);
  try { out.decodificar = await limite(new OfflineAudioContext(1, 1, 44100).decodeAudioData(wav.slice().buffer).then((b) => b.duration)); } catch (e) { out.decodificar = String(e); }
  for (const [nome, valor] of [['guardarBlob', new Blob([wav], { type: 'audio/wav' })], ['guardarBuffer', wav.buffer]]) {
    out[nome] = await limite(new Promise((ok) => {
      const r = indexedDB.open('sonda-' + nome, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('x');
      r.onerror = () => ok(String(r.error));
      r.onsuccess = () => {
        try {
          const t = r.result.transaction('x', 'readwrite');
          t.objectStore('x').put(valor, 1);
          t.oncomplete = () => ok('ok');
          t.onabort = t.onerror = () => ok(String(t.error));
        } catch (e) { ok(String(e)); }
      };
    }));
  }
  return JSON.stringify(out);
}"""


def shots(p, name: str, ctx_args: dict, scheme: str) -> None:
    browser = p.webkit.launch()
    ctx = browser.new_context(locale="pt-BR", color_scheme=scheme, **ctx_args)
    page = ctx.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    logs: list[str] = []
    page.on("console", lambda m: logs.append(m.text[:300]))
    page.goto(BASE)
    page.wait_for_selector("#btn-quick")
    page.wait_for_timeout(600)
    page.screenshot(path=f"{OUT}/{name}-1-biblioteca.png")
    base = chrome(page)

    page.click("#btn-new-project")
    page.wait_for_selector("dialog[open] .ref-row")
    page.wait_for_timeout(400)
    dim = chrome(page)
    page.screenshot(path=f"{OUT}/{name}-2-novo-projeto.png")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    after = chrome(page)

    page.click("#btn-example")
    try:
        page.wait_for_selector(".take-row", timeout=20000)
    except Exception:
        page.screenshot(path=f"{OUT}/{name}-3-exemplo-falhou.png")
        fails.append(f"{name}: o exemplo não abriu: {page.evaluate(PROBE)}; erros: {errors[:3]}; console: {logs[-5:]}")
        browser.close()
        return
    page.wait_for_timeout(600)
    page.screenshot(path=f"{OUT}/{name}-3-exemplo.png")
    page.locator(".take-row").last.click()
    page.wait_for_selector("[data-testid=hits]")
    page.wait_for_timeout(600)
    page.screenshot(path=f"{OUT}/{name}-4-take.png")
    page.go_back()
    page.wait_for_selector(".take-row")
    page.go_back()

    page.click("#btn-quick")
    page.wait_for_selector("#btn-record")
    page.wait_for_timeout(600)
    page.screenshot(path=f"{OUT}/{name}-5-afinador.png")
    page.locator(".pill-select").first.click()
    page.wait_for_selector("dialog[open] [role=menuitemradio]")
    page.wait_for_timeout(400)
    page.screenshot(path=f"{OUT}/{name}-6-menu-tom.png")

    native = page.locator("select").count()
    line = f"{name}: barras {base} → com folha {dim} → fechado {after}; seletores nativos {native}"
    print(line)
    with open(f"{OUT}/resumo.txt", "a") as f:
        f.write(line + "\n")
    mobile = ctx_args.get("is_mobile")
    if mobile and dim == base:
        fails.append(f"{name}: a cor das barras não escureceu com a folha aberta")
    if after != base:
        fails.append(f"{name}: a cor das barras não voltou ao fechar ({after} ≠ {base})")
    if native:
        fails.append(f"{name}: {native} seletor(es) nativo(s)")
    if errors:
        fails.append(f"{name}: erros na página: {errors[:3]}")
    browser.close()


server = subprocess.Popen(
    ["npx", "vite", "preview", "--port", str(PORT), "--strictPort", "--host", "127.0.0.1"],
    cwd=ROOT,
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL,
)
try:
    wait_port(PORT)
    with sync_playwright() as p:
        iphone = p.devices["iPhone 15"]
        shots(p, "iphone-claro", iphone, "light")
        shots(p, "iphone-escuro", iphone, "dark")
        shots(p, "desktop", {"viewport": {"width": 1280, "height": 800}, "device_scale_factor": 1}, "light")
finally:
    server.terminate()

for f in fails:
    print("❌", f)
sys.exit(1 if fails else 0)
