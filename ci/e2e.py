"""
Teste E2E do Sonata na web: o app inteiro no Chrome sem janela, com microfone falso.

Cada parte abre o Chrome com um som diferente no "microfone":
  1. afinador: um Lá 3 +8 cents (afinador, gravação rápida, gravação aberta,
     renomear, buscar, ordenar, apagar, recarregar, teclado, inglês);
  2. referência: uma escala Dó–Lá (projeto com "Gravar agora", take igual à
     referência, take pelo + da tela do take, linha de progresso);
  3. take com erro: a mesma escala com Fá# no lugar de Fá (projeto por
     arquivo e por link, take com nota errada, lista de erros, gravação solta
     como referência, trocar referência, renomear e apagar projeto, desktop).

Cada passo vira uma linha do resumo (✅/❌) e o teste continua depois de uma
falha. Capturas e o resumo ficam na pasta de saída.

  4. clareza: primeira visita, exemplo sem microfone, microfone negado, voltar do
     navegador, tela estreita e computador, sem ação escondida nem dado técnico.

  5. tamanhos: as mesmas telas do dobrável de 280 px ao monitor ultralargo, em pé
     e deitado: nada sai da tela e o que importa aparece sem rolar;
  6. guardar: navegador que recusa Blob e áudio guardado no formato antigo;
  7. folhas: teclado do celular (simulado), Enter, voltar e gestos em cada folha;
  8. varredura: toda tela e folha com nome, alvo de toque e sem texto quebrado.

Uso: python3 ci/e2e.py <pasta de saída> [partes]
Partes: afinador, referencia, importar, clareza, guardar, tamanhos, folhas, varredura (separadas por vírgula; padrão: todas).
Variáveis: CHROME_PATH (padrão /usr/bin/google-chrome), PORT (padrão 4174).
"""

import math
import os
import shutil
import socket
import struct
import subprocess
import sys
import time
import traceback
import wave

from playwright.sync_api import Page, sync_playwright

OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "e2e")
CHROME = os.environ.get("CHROME_PATH", "/usr/bin/google-chrome")
PORT = int(os.environ.get("PORT", "4174"))
BASE = f"http://127.0.0.1:{PORT}/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")

os.makedirs(OUT, exist_ok=True)
results: list[tuple[str, str, bool, str]] = []
page_errors: list[str] = []
shot = 0


# ------------------------------------------------------------------ sons


def write_wav(path: str, samples: list[float], sr: int) -> None:
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1.0, min(1.0, v)) * 32767)) for v in samples))


def tone(freq: float, seconds: float, sr: int) -> list[float]:
    n = int(seconds * sr)
    out = []
    for i in range(n):
        env = min(1.0, i / 400, (n - i) / 400)
        t = i / sr
        out.append(0.35 * env * sum(math.sin(2 * math.pi * freq * k * t) / k for k in (1, 2, 3, 4)))
    return out


def melody(midis: list[int], sr: int = 44100, note_s: float = 0.45, gap_s: float = 0.12, lead_s: float = 0.3) -> list[float]:
    out = [0.0] * int(lead_s * sr)
    for m in midis:
        out += tone(440 * 2 ** ((m - 69) / 12), note_s, sr)
        out += [0.0] * int(gap_s * sr)
    return out + [0.0] * int(lead_s * sr)


SCALE = [60, 62, 64, 65, 67, 69, 67, 64]  # Dó Ré Mi Fá Sol Lá Sol Mi
WRONG = [60, 62, 64, 66, 67, 69, 67, 64]  # Fá# no lugar do Fá
A3_WAV = os.path.join(OUT, "mic-a3.wav")
REF_WAV = os.path.join(OUT, "escala.wav")
WRONG_WAV = os.path.join(OUT, "escala-fa-sustenido.wav")
write_wav(A3_WAV, tone(220.0 * 2 ** (8 / 1200), 10.0, 48000), 48000)
SILENCE_WAV = os.path.join(OUT, "silencio.wav")
write_wav(SILENCE_WAV, [0.0] * 48000, 48000)
write_wav(REF_WAV, melody(SCALE), 44100)
write_wav(WRONG_WAV, melody(WRONG), 44100)


# ------------------------------------------------------------------ ajuda


def step(part: str, name: str):
    """Decorador: roda o passo, guarda ✅/❌ e segue em frente."""

    def run(fn):
        global shot
        try:
            detail = fn() or ""
            results.append((part, name, True, str(detail)))
        except Exception as e:  # noqa: BLE001
            msg = f"{type(e).__name__}: {e}".splitlines()[0][:300]
            results.append((part, name, False, msg))
            traceback.print_exc()
            if current_page is not None:
                shot += 1
                try:
                    current_page.screenshot(path=f"{OUT}/falha-{shot:02d}.png")
                except Exception:  # noqa: BLE001
                    pass
        return fn

    return run


def check(cond: bool, msg: str) -> None:
    if not cond:
        raise AssertionError(msg)


def snap(page: Page, name: str) -> None:
    page.screenshot(path=f"{OUT}/{name}.png")


def text(page: Page, sel: str) -> str:
    return page.locator(sel).first.inner_text().strip()


def raw(page: Page, sel: str) -> str:
    """Texto sem o text-transform do CSS (botões em caixa alta)."""
    return " ".join((page.locator(sel).first.text_content() or "").split())


def title(page: Page) -> str:
    return text(page, ".hd h1")


def back(page: Page) -> None:
    page.locator(".bar > .round").first.click()
    page.wait_for_timeout(400)


def act(page: Page, label: str) -> None:
    """Toca numa ação escrita no fim da tela (renomear, exportar, apagar…)."""
    page.locator("[data-testid=actions] button", has_text=label).click()
    page.wait_for_timeout(400)


def menu_pick(page: Page, label_part: str) -> None:
    page.locator("[role^=menuitem]", has_text=label_part).first.click()
    page.wait_for_timeout(400)


def sheet_close(page: Page) -> None:
    page.locator("dialog[open] .pill.ghost").last.click()
    page.wait_for_timeout(400)


def record(page: Page, seconds: float) -> None:
    """Na tela de gravação: espera o afinador ligar, grava e para."""
    page.wait_for_selector("#btn-record:not([disabled])", timeout=20000)
    deadline = time.time() + 20
    while time.time() < deadline:
        if page.locator("#quick[data-live=true]").count():
            break
        page.wait_for_timeout(400)
    page.wait_for_timeout(600)
    page.click("#btn-record")
    page.wait_for_timeout(int(seconds * 1000))
    page.click("#btn-record")


def wait_port(port: int, timeout: float = 30.0) -> None:
    end = time.time() + timeout
    while time.time() < end:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return
        except OSError:
            time.sleep(0.3)
    raise RuntimeError(f"o servidor não abriu a porta {port}")


current_page: Page | None = None


def open_browser(p, mic: str | None, locale: str = "pt-BR", viewport=(390, 844)):
    """`mic=None` abre o Chrome com o microfone negado."""
    browser = p.chromium.launch(
        executable_path=CHROME,
        args=["--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"]
        + (["--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={mic}"] if mic else []),
    )
    ctx = browser.new_context(locale=locale, viewport={"width": viewport[0], "height": viewport[1]}, device_scale_factor=2)
    page = ctx.new_page()
    page.on("pageerror", lambda e: page_errors.append(f"{locale}: {e}"))
    page.goto(BASE)
    page.wait_for_selector("#btn-quick")
    page.wait_for_timeout(500)
    return browser, page


# ------------------------------------------------------------------ partes


def part_tuner(p) -> None:
    global current_page
    P = "Afinador e gravações"
    browser, page = open_browser(p, A3_WAV)
    current_page = page

    @step(P, "Biblioteca vazia mostra o convite para gravar")
    def _():
        check(page.locator("[data-testid=welcome] h2").count() == 1, "sem estado vazio")
        snap(page, "01-biblioteca-vazia")
        return text(page, "[data-testid=welcome] h2")

    @step(P, "Gravação rápida liga o afinador e acha o Lá 3 +8 cents")
    def _():
        page.click("#btn-quick")
        page.wait_for_selector("#btn-record")
        deadline = time.time() + 25
        readout = ""
        while time.time() < deadline:
            readout = " ".join(page.locator(".wheel .wc").inner_text().split())
            if "A3" in readout:
                break
            page.wait_for_timeout(500)
        snap(page, "02-afinador")
        check("A3" in readout, f"leitura: {readout!r}")
        return readout

    @step(P, "Painel de latência só aparece com ?diagnostico")
    def _():
        check(page.locator("#btn-settings").count() == 0, "painel técnico à vista")
        d = page.context.new_page()
        d.goto(BASE + "?diagnostico")
        d.click("#btn-quick")
        d.click("#btn-settings")
        d.wait_for_selector("#sheet-settings[open] #lat-table")
        d.close()

    @step(P, "A linha embaixo da roda diz o que fazer; afinação muda no painel")
    def _():
        check(text(page, "#quick") == "No tom", text(page, "#quick"))
        page.click(".cell.pill-select ~ .cell [aria-label=Aumentar]")
        page.wait_for_timeout(300)
        hz = text(page, ".cell output")
        page.click(".cell.pill-select ~ .cell [aria-label=Diminuir]")
        check(hz == "441 Hz" and text(page, ".cell output") == "440 Hz", hz)

    @step(P, "Pílula de tom muda o tom (Sol)")
    def _():
        pill = page.locator(".pill-select").first
        pill.click()
        page.wait_for_selector("dialog[open] [role=menuitemradio]")
        page.wait_for_timeout(300)
        snap(page, "02b-menu-tom")
        check(page.locator("select").count() == 0, "ainda há seletor nativo")
        page.locator("dialog[open] [role=menuitemradio]", has_text="G").first.click()
        page.wait_for_timeout(300)
        check(pill.get_attribute("data-value") == "7", f"tom: {pill.get_attribute('data-value')}")

    @step(P, "Gravar 4 s abre a gravação com a nota A3")
    def _():
        record(page, 4)
        page.wait_for_selector("[data-testid=take]", timeout=15000)
        page.wait_for_timeout(1000)
        top = text(page, "[data-testid=top-note]")
        snap(page, "03-gravacao-aberta")
        check(top == "A3", f"nota mais tocada: {top}")
        return top

    @step(P, "Tocar e Parar funcionam na gravação")
    def _():
        page.click("#btn-play")
        page.wait_for_timeout(1200)
        playing = "Pausar" in raw(page, "#btn-play") or "Pause" in raw(page, "#btn-play")
        page.click("#btn-play")
        check(playing, "não começou a tocar")

    @step(P, "Resultado, notas fora do tom e ações na própria tela")
    def _():
        check(page.locator("[data-testid=take] .cap").count() == 1, "sem a lista do que saiu do tom")
        check(text(page, "[data-testid=score]") == "100%", text(page, "[data-testid=score]"))
        check(page.locator("[data-testid=actions] button").count() == 4, "ações")

    @step(P, "Exportar preserva o WAV original fora da biblioteca")
    def _():
        with page.expect_download() as downloaded:
            act(page, "exportar")
        download = downloaded.value
        check(download.suggested_filename.endswith(".wav"), "não exportou WAV")
        path = download.path()
        with wave.open(str(path), "rb") as audio:
            check(audio.getnframes() > 0, "exportou áudio vazio")
            check(audio.getnchannels() == 1, "formato inesperado")
        return download.suggested_filename

    @step(P, "Gravação curta demais é descartada")
    def _():
        page.click("#btn-new-take")  # + grava outra
        page.wait_for_selector("#btn-record:not([disabled])", timeout=20000)
        page.wait_for_timeout(1500)
        page.click("#btn-record")
        page.wait_for_timeout(200)
        page.click("#btn-record")
        page.wait_for_selector(".toast", timeout=8000)
        msg = text(page, ".toast")
        check("curta" in msg, f"aviso: {msg}")
        return msg

    @step(P, "Biblioteca mostra a gravação; renomear na tela dela")
    def _():
        while page.locator("#btn-quick").count() == 0:
            back(page)
        page.wait_for_selector("[data-testid=library-grid] .card")
        page.locator(".card .lrow-main").first.click()
        act(page, "renomear")
        page.fill("dialog[open] input.field", "Lá de teste")
        page.locator("dialog[open] button[type=submit]").click()
        page.wait_for_timeout(500)
        back(page)
        name = text(page, ".card .lrow-main .k")
        check(name == "Lá de teste", f"título: {name}")

    @step(P, "Gravações por data e mini player na biblioteca")
    def _():
        groups = [g.strip() for g in page.locator("[data-testid=library-grid] .grp").all_inner_texts()]
        check(groups[:1] == ["Hoje"], f"grupos: {groups}")
        page.wait_for_selector("[data-testid=mini-player]", timeout=3000)
        name = text(page, "[data-testid=mini-player] .mini-t")
        check(name == "Lá de teste", f"mini player: {name}")
        page.click("#btn-mini-play")
        page.wait_for_timeout(800)
        label = page.get_attribute("#btn-mini-play", "aria-label") or ""
        snap(page, "04b-mini-player")
        page.click("#btn-mini-play")
        check(label == "Pausar", f"mini player não tocou: {label}")
        page.click("#btn-mini-close")
        page.wait_for_timeout(300)
        check(page.locator("[data-testid=mini-player]").count() == 0, "mini player não fechou")
        return f"grupos {groups}"

    @step(P, "Busca acha e não acha")
    def _():
        page.fill("#lib-q", "teste")
        page.wait_for_timeout(300)
        found = page.locator("[data-testid=library-grid] .card").count()
        page.fill("#lib-q", "zzz")
        page.wait_for_timeout(300)
        empty = page.locator(".empty").count()
        page.fill("#lib-q", "")
        check(found == 1 and empty == 1, f"achou {found}, vazio {empty}")

    @step(P, "Ordenar por nome marca a opção")
    def _():
        page.click("#btn-sort")
        menu_pick(page, "Por nome")
        page.click("#btn-sort")
        page.wait_for_timeout(300)
        snap(page, "03b-menu-ordem")
        checked = page.locator("[role^=menuitem][aria-checked=true]", has_text="Por nome").count()
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        check(checked == 1, "opção não marcada")

    @step(P, "Gravação continua lá depois de recarregar")
    def _():
        page.reload()
        page.wait_for_selector("[data-testid=library-grid] .card", timeout=10000)
        return f"{page.locator('.card').count()} card"

    @step(P, "Espaço abre a gravação e Esc volta")
    def _():
        page.locator("main").click(position={"x": 5, "y": 5})
        page.keyboard.press("Space")
        page.wait_for_selector("#btn-record", timeout=5000)
        page.wait_for_timeout(800)
        page.keyboard.press("Escape")
        page.wait_for_selector("#btn-quick", timeout=5000)

    @step(P, "Apagar a gravação na tela dela")
    def _():
        page.locator(".card .lrow-main").first.click()
        act(page, "apagar")
        page.locator("dialog[open] .pill.danger").click()
        page.wait_for_timeout(600)
        check(page.locator(".card").count() == 0, "card ainda lá")
        snap(page, "04-biblioteca-depois-de-apagar")

    browser.close()

    @step(P, "Em inglês, os textos mudam")
    def _():
        b2, pg = open_browser(p, A3_WAV, locale="en-US")
        label = raw(pg, "#btn-quick")
        b2.close()
        check(label == "Tune and record", f"botão: {label}")
        return label


def part_reference(p) -> None:
    global current_page
    P = "Projeto com referência gravada"
    browser, page = open_browser(p, REF_WAV)
    current_page = page

    @step(P, "Novo projeto mostra os caminhos numa folha só")
    def _():
        page.click("#btn-new-project")
        page.wait_for_selector("dialog[open] .ref-row")
        rows = page.locator("dialog[open] .ref-row strong").all_inner_texts()
        snap(page, "10-novo-projeto")
        check(rows == ["Gravar agora", "Arquivo de áudio"], f"opções: {rows}")
        check(page.locator("dialog[open] input[type=url]").is_visible(), "o link não está na mesma folha")

    @step(P, "Gravar agora grava a referência e volta para o projeto")
    def _():
        page.fill("dialog[open] input.field", "Escala gravada")
        page.locator("dialog[open] .ref-row").nth(0).click()
        page.wait_for_selector("#btn-record")
        heading = title(page)
        check("Gravar a referência" in heading, f"título do gravador: {heading}")
        record(page, 7)
        page.wait_for_selector("[data-testid=reference]", timeout=15000)
        page.wait_for_timeout(800)
        info = text(page, "[data-testid=reference] .ln .v")
        snap(page, "11-projeto-referencia-gravada")
        check("notas" in info, f"referência: {info}")
        return info

    @step(P, "Take igual à referência acerta a maioria das notas")
    def _():
        page.click("#btn-take")
        page.wait_for_selector("#btn-record")
        check("Take 1" in title(page), "título sem Take 1")
        record(page, 7)
        page.wait_for_selector("[data-testid=hits]", timeout=15000)
        page.wait_for_timeout(800)
        heading = text(page, "[data-testid=score]")
        hits = text(page, "[data-testid=hits]")
        snap(page, "12-take-igual")
        n = int(heading.split("%")[0])
        check(n >= 60, f"{heading} ({hits})")
        return f"{heading}, acertos {hits}"

    @step(P, "+ na tela do take grava o Take 2 no mesmo projeto")
    def _():
        page.click("#btn-new-take")
        page.wait_for_selector("#btn-record")
        check("Take 2" in title(page), f"título: {title(page)}")
        record(page, 7)
        page.wait_for_selector("[data-testid=hits]", timeout=15000)
        page.wait_for_timeout(600)
        return text(page, "[data-testid=score]")

    @step(P, "Projeto mostra a linha de progresso com os 2 takes")
    def _():
        back(page)
        page.wait_for_selector("[data-testid=progress] .progress-chart", timeout=8000)
        dots = page.locator(".progress-chart .dot").count()
        rows = page.locator(".take-row").count()
        snap(page, "13-projeto-progresso")
        check(dots == 2 and rows == 2, f"{dots} pontos, {rows} takes")

    @step(P, "Ponto da linha de progresso abre o take")
    def _():
        page.locator(".progress-chart .hit").first.dispatch_event("click")
        page.wait_for_selector("[data-testid=hits]", timeout=8000)
        heading = title(page)
        back(page)
        check(heading == "Take 1", f"abriu {heading}")

    @step(P, "Biblioteca mostra o card do projeto com o melhor take")
    def _():
        back(page)
        page.wait_for_selector("[data-testid=project-grid] .card")
        sub = text(page, ".project-card .meta")
        best = text(page, ".project-card .ln .v").replace("melhor ", "")
        snap(page, "14-biblioteca-com-projeto")
        check("2 takes" in sub and best.endswith("%"), f"card: {sub} | {best}")
        return f"{sub} | melhor {best}"

    @step(P, "Projeto continua lá depois de recarregar")
    def _():
        page.reload()
        page.wait_for_selector("[data-testid=project-grid] .card", timeout=10000)
        page.locator(".project-card .lrow-main").click()
        page.wait_for_selector("[data-testid=progress] .progress-chart", timeout=8000)
        back(page)

    browser.close()


def part_import(p) -> None:
    global current_page
    P = "Projeto por arquivo e link, take com erro"
    shutil.copy(REF_WAV, os.path.join(DIST, "e2e-escala.wav"))
    browser, page = open_browser(p, WRONG_WAV)
    current_page = page

    @step(P, "Arquivo de áudio vira referência com 8 notas")
    def _():
        page.click("#btn-new-project")
        page.wait_for_selector("dialog[open] .ref-row")
        page.fill("dialog[open] input.field", "Escala por arquivo")
        with page.expect_file_chooser() as fc:
            page.locator("dialog[open] .ref-row").nth(1).click()
        fc.value.set_files(REF_WAV)
        page.wait_for_selector("[data-testid=reference]", timeout=30000)
        page.wait_for_timeout(600)
        info = text(page, "[data-testid=reference] .ln .v")
        name = title(page)
        snap(page, "20-projeto-arquivo")
        check(name == "Escala por arquivo" and "8 notas" in info, f"{name} | {info}")
        return info

    @step(P, "Sem takes, o projeto diz o próximo passo")
    def _():
        hint = text(page, "[data-testid=progress] .next")
        check("grave um take" in hint, hint)

    @step(P, "Take com Fá# no lugar de Fá: nota menor e o erro listado")
    def _():
        page.click("#btn-take")
        record(page, 7)
        page.wait_for_selector("[data-testid=hits]", timeout=15000)
        page.wait_for_timeout(800)
        heading = text(page, "[data-testid=score]")
        snap(page, "21-take-com-erro")
        page.locator(".err-row").first.scroll_into_view_if_needed()
        errs = page.locator(".err-row").all_inner_texts()
        snap(page, "22-erros-do-take")
        n = int(heading.split("%")[0])
        joined = " | ".join(e.replace("\n", " ") for e in errs)
        check(n < 100 and any("F#4 no lugar de F4" in e for e in errs), f"{heading}; erros: {joined}")
        late = sum("atrasada" in e or "adiantada" in e for e in errs)
        hits = raw(page, "[data-testid=hits]")
        check(late == 0 or f"{late} fora do tempo" in hits, f"{late} erros de tempo sem explicação: {hits}")
        return f"{heading}; erros: {joined}"

    @step(P, "Tocar o take e tocar no gráfico muda a posição")
    def _():
        box = page.locator("[data-testid=take] canvas").bounding_box()
        page.mouse.click(box["x"] + box["width"] * 0.6, box["y"] + box["height"] / 2)
        page.click("#btn-play")
        page.wait_for_timeout(800)
        page.click("#btn-play")

    @step(P, "Link de página (Instagram) é recusado com explicação")
    def _():
        back(page)
        back(page)
        page.click("#btn-new-project")
        page.wait_for_selector("dialog[open] .ref-row")
        page.fill("dialog[open] input[type=url]", "https://www.instagram.com/reel/abc")
        page.locator("dialog[open] button[type=submit]").click()
        page.wait_for_selector("dialog[open] .error-text")
        msg = text(page, "dialog[open] .error-text")
        check("página" in msg, msg)

    @step(P, "Texto que não é link é recusado")
    def _():
        page.fill("dialog[open] input[type=url]", "minha musica")
        page.locator("dialog[open] button[type=submit]").click()
        page.wait_for_timeout(500)
        msg = text(page, "dialog[open] .error-text")
        check("não parece um link" in msg, msg)

    @step(P, "Link direto para um .wav vira referência")
    def _():
        page.fill("dialog[open] input[type=url]", f"{BASE}e2e-escala.wav")
        page.locator("dialog[open] button[type=submit]").click()
        page.wait_for_selector("[data-testid=reference]", timeout=30000)
        page.wait_for_timeout(500)
        info = text(page, "[data-testid=reference] .ln .v")
        check("8 notas" in info, info)
        return f"{title(page)} | {info}"

    @step(P, "Ouvir a referência no projeto")
    def _():
        page.click("#btn-listen")
        page.wait_for_timeout(800)
        label = raw(page, "#btn-listen")
        page.click("#btn-listen")
        check("parar" in label.lower(), f"botão: {label}")

    @step(P, "Gravação solta vira referência de um projeto novo")
    def _():
        back(page)
        page.click("#btn-quick")
        record(page, 4)
        page.wait_for_selector("[data-testid=take]", timeout=15000)
        recorded = title(page)
        act(page, "comparar takes com esta")
        page.wait_for_selector("[data-testid=reference]", timeout=10000)
        check(title(page) == recorded and text(page, "[data-testid=reference] .k") == recorded, title(page))
        return title(page)

    @step(P, "Renomear projeto")
    def _():
        act(page, "renomear")
        page.fill("dialog[open] input.field", "Projeto renomeado")
        page.locator("dialog[open] button[type=submit]").click()
        page.wait_for_timeout(500)
        check(title(page) == "Projeto renomeado", title(page))

    @step(P, "Trocar referência por outra: a antiga volta para a biblioteca")
    def _():
        # Primeiro grava uma solta para ter o que escolher.
        back(page)
        page.click("#btn-quick")
        record(page, 4)
        page.wait_for_selector("[data-testid=take]", timeout=15000)
        back(page)
        loose_before = page.locator("[data-testid=library-grid] .card").count()
        page.locator(".project-card", has_text="Projeto renomeado").locator(".lrow-main").click()
        page.wait_for_selector("[data-testid=reference]")
        page.click("#btn-change-ref")
        page.locator("dialog[open] .ref-pick").first.click()
        page.wait_for_selector("[data-testid=reference]", timeout=10000)
        page.wait_for_timeout(500)
        back(page)
        loose_after = page.locator("[data-testid=library-grid] .card").count()
        check(loose_before == 1 and loose_after == 1, f"soltas antes {loose_before}, depois {loose_after}")

    @step(P, "Projeto em tela larga: painéis e takes lado a lado")
    def _():
        page.set_viewport_size({"width": 1280, "height": 800})
        page.locator(".project-card", has_text="Escala por arquivo").locator(".lrow-main").click()
        page.wait_for_selector("[data-testid=reference]")
        page.wait_for_timeout(500)
        cols = page.evaluate("getComputedStyle(document.querySelector('.project-cols')).gridTemplateColumns.split(' ').length")
        snap(page, "23-projeto-desktop")
        back(page)
        snap(page, "24-biblioteca-desktop")
        page.click("#btn-sort")
        page.wait_for_timeout(300)
        snap(page, "25-popover-desktop")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        page.set_viewport_size({"width": 390, "height": 844})
        check(cols == 2, f"{cols} colunas")

    lesson = {"name": "Aula de violão", "note": "do 0:30 ao 0:45, devagar"}

    def open_lesson() -> None:
        page.locator(".project-card", has_text=lesson["name"]).locator(".lrow-main").click()
        page.wait_for_selector("[data-testid=lesson]")

    @step(P, "Link do YouTube abre como aula, sem prometer comparação automática")
    def _():
        # O teste não sai para a internet: o player vira uma página em branco.
        page.route("https://www.youtube-nocookie.com/**", lambda route: route.fulfill(content_type="text/html", body="<p>player</p>"))
        page.click("#btn-new-project")
        page.wait_for_selector("dialog[open] .ref-row")
        page.fill("dialog[open] input.field", lesson["name"])
        page.fill("dialog[open] input[type=url]", "https://youtu.be/SBNei5zu0gY?si=abc")
        over = page.eval_on_selector("dialog[open] button[type=submit]", "(b) => b.scrollWidth - b.clientWidth")
        page.locator("dialog[open] button[type=submit]").click()
        check(over <= 0, f"o texto do botão passa {over} px do espaço dele")
        page.wait_for_selector("[data-testid=lesson] iframe")
        src = page.locator("[data-testid=lesson] iframe").get_attribute("src")
        box = page.locator("[data-testid=lesson] iframe").bounding_box()
        body = text(page, "[data-testid=lesson]")
        snap(page, "26-aula")
        check(src.startswith("https://www.youtube-nocookie.com/embed/SBNei5zu0gY"), src)
        check("não compara" in body and page.locator("[data-testid=reference]").count() == 0, body)
        check(box["width"] > 200 and box["x"] + box["width"] <= page.viewport_size["width"] + 1, f"vídeo: {box}")

    @step(P, "A anotação do trecho fica guardada, mesmo saindo na hora")
    def _():
        field = page.locator("[data-testid=lesson] textarea")
        field.click()
        page.keyboard.type(lesson["note"])
        back(page)
        page.reload()
        page.wait_for_selector("#btn-new-project")
        open_lesson()
        check(page.locator("[data-testid=lesson] textarea").input_value() == lesson["note"], page.locator("[data-testid=lesson] textarea").input_value())

    @step(P, "Gravação ou arquivo do trecho entra na aula sem tirar o vídeo")
    def _():
        page.click("#btn-take")
        with page.expect_file_chooser() as fc:
            page.locator("dialog[open] .ref-row").nth(1).click()
        fc.value.set_files(REF_WAV)
        page.wait_for_selector("[data-testid=reference]", timeout=30000)
        check(page.locator("[data-testid=lesson] iframe").count() == 1, "o vídeo sumiu")
        back(page)

    @step(P, "Apagar projeto apaga a referência e os takes")
    def _():
        before = page.locator(".project-card").count()
        page.locator(".project-card", has_text="Escala por arquivo").locator(".lrow-main").click()
        act(page, "apagar")
        page.locator("dialog[open] .pill.danger").click()
        page.wait_for_timeout(600)
        after = page.locator(".project-card").count()
        check(after == before - 1, f"projetos {before} → {after}")

    browser.close()
    os.remove(os.path.join(DIST, "e2e-escala.wav"))


def part_clarity(p) -> None:
    global current_page
    P = "Clareza da interface"

    def inside(pg: Page, sel: str) -> bool:
        """O elemento está inteiro dentro da janela, sem rolar (rolagem escondida não vale)."""
        return pg.evaluate(
            "s => { const r = document.querySelector(s)?.getBoundingClientRect(); return !!r && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth }",
            sel,
        )

    def primaries(pg: Page) -> int:
        """Botões de ação principal (amarelo ou coral cheio) à vista."""
        return pg.locator(".cta:not(.quiet):visible").count()

    browser, page = open_browser(p, None)
    current_page = page

    @step(P, "Primeira visita explica o app em 3 passos, sem busca nem ordenação vazias")
    def _():
        snap(page, "30-primeira-visita")
        check(page.locator("[data-testid=welcome] li").count() == 3, "sem os 3 passos")
        check(page.locator("#lib-q, #btn-sort").count() == 0, "busca ou ordem sem nada para buscar")
        check(raw(page, "#btn-quick") == "Afinar e gravar", raw(page, "#btn-quick"))

    @step(P, "Microfone negado: a explicação fica na tela, com tentar de novo")
    def _():
        page.click("#btn-quick")
        page.wait_for_selector("#btn-record:not([disabled])")
        page.wait_for_timeout(4200)  # mais que a duração de um aviso passageiro
        snap(page, "31-microfone-negado")
        check(page.locator("[data-testid=mic-problem]").is_visible(), "a explicação sumiu")
        check("bloqueou" in text(page, "[data-testid=mic-problem]"), text(page, "[data-testid=mic-problem]"))
        check(page.locator("#btn-mic").is_visible(), "sem botão para tentar de novo")

    @step(P, "Voltar do navegador volta uma tela, sem sair do app")
    def _():
        page.go_back()
        page.wait_for_timeout(500)
        check(page.url == BASE, f"saiu para {page.url}")
        check(page.locator("#btn-quick").is_visible(), "não voltou para o início")

    @step(P, "Exemplo abre sem microfone, com dois takes e progresso")
    def _():
        page.click("#btn-example")
        page.wait_for_selector("[data-testid=progress] .progress-chart", timeout=20000)
        scores = [int(x.strip("%")) for x in page.locator(".take-row .v").all_inner_texts()]
        page.wait_for_timeout(4000)
        snap(page, "32-exemplo")
        check(len(scores) == 2 and scores[0] > scores[1] > 0, f"notas: {scores}")
        return f"{scores[1]}% → {scores[0]}%"

    @step(P, "Take: um resultado, erros em palavras, ações à vista e sem menu")
    def _():
        page.locator(".take-row").last.click()
        page.wait_for_selector("[data-testid=hits]")
        page.wait_for_timeout(500)
        snap(page, "33-take")
        body = page.locator(".take-main").inner_text()
        check(page.locator("[data-testid=score]").count() == 1 and body.lower().count("acertos") == 0, "resultado repetido")
        check(" ms" not in body and "¢" not in body, "medida técnica na tela")
        check(page.locator("#btn-more").count() == 0, "ações escondidas em menu")
        legend = page.locator(".legend li").all_inner_texts()
        check(legend == ["referência", "certa", "errada", "faltou"], f"legenda com cor que não está no gráfico: {legend}")
        check([a.strip().lower() for a in page.locator("[data-testid=actions] button").all_inner_texts()] == ["renomear", "exportar", "apagar"], "ações")

    @step(P, "Voltar do navegador: take, projeto, início")
    def _():
        page.go_back()
        page.wait_for_selector("[data-testid=progress]")
        page.go_back()
        page.wait_for_selector("#btn-quick")
        check(page.url == BASE, page.url)

    @step(P, "A biblioteca só conta o que mostra")
    def _():
        snap(page, "34-biblioteca")
        body = page.locator("main.library").inner_text()
        over = page.evaluate("[...document.querySelectorAll('.library .ln')].some(l => l.lastElementChild.getBoundingClientRect().right > l.getBoundingClientRect().right + 0.5)")
        check(not over, "valor da linha vaza da coluna")
        check("gravações" not in body.lower().split("tudo fica")[0], body)

    for w, h in ((1440, 900), (1280, 600)):

        @step(P, f"Computador {w}x{h}: take com erros mantém Tocar à vista")
        def _():
            page.set_viewport_size({"width": w, "height": h})
            page.locator(".project-card .lrow-main").click()
            page.wait_for_selector(".take-row")
            page.locator(".take-row").last.click()
            page.wait_for_selector("[data-testid=hits]")
            page.wait_for_timeout(500)
            snap(page, f"35-computador-{h}")
            check(inside(page, "#btn-play"), "Tocar fora da janela")
            check(primaries(page) == 1, f"{primaries(page)} ações principais")
            over = page.evaluate("[...document.querySelectorAll('.library .ln')].some(l => l.lastElementChild.getBoundingClientRect().right > l.getBoundingClientRect().right + 0.5)")
            check(not over, "valor da linha vaza da coluna")
            page.locator(".screen .back").click()
            page.wait_for_timeout(300)

    browser.close()

    browser, page = open_browser(p, A3_WAV, locale="en-US", viewport=(320, 568))
    current_page = page

    @step(P, "320 px em inglês: gravando, nada cortado e nenhum dado técnico")
    def _():
        check(page.evaluate("document.documentElement.lang") == "en", "idioma da página")
        page.click("#btn-quick")
        page.wait_for_selector("#btn-record:not([disabled])", timeout=20000)
        page.wait_for_timeout(3000)
        page.click("#btn-record")
        page.wait_for_timeout(2500)
        snap(page, "36-estreita-gravando")
        fit = page.evaluate("[...document.querySelectorAll('.dock button')].every(b => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= innerWidth)")
        body = page.locator(".recorder").inner_text()
        page.click("#btn-record")
        check(fit, "botão cortado")
        check(" dB" not in body and "ev/s" not in body, body)

    browser.close()

    browser, page = open_browser(p, SILENCE_WAV)
    current_page = page

    @step(P, "Gravar silêncio explica o que fazer, sem número nem elogio")
    def _():
        page.click("#btn-quick")
        record(page, 3)
        page.wait_for_selector("[data-testid=take]")
        page.wait_for_timeout(500)
        snap(page, "37-silencio")
        check("mais perto do microfone" in text(page, "[data-testid=no-result]"), "sem orientação")
        body = page.locator(".take-main").inner_text()
        labels = page.locator("[data-testid=actions] button").all_inner_texts()
        check(not any("comparar" in a for a in labels), "oferece comparar com uma gravação sem notas")
        check(page.locator(".pt").count() == 0, "contador solto sem gráfico")
        check(page.locator("[data-testid=score]").count() == 0 and "—" not in body and "Nenhuma nota fora" not in body, body)

    @step(P, "Aviso não segue para a tela seguinte nem cobre botão")
    def _():
        page.set_viewport_size({"width": 1440, "height": 900})
        page.click("#btn-new-take")
        record(page, 3)
        page.wait_for_selector("[data-testid=take]")
        page.wait_for_selector(".toast")
        page.wait_for_timeout(400)
        clear = page.evaluate("() => { const t = document.querySelector('.toast').getBoundingClientRect(); return [...document.querySelectorAll('.dock button')].every(b => { const r = b.getBoundingClientRect(); return r.top >= t.bottom || r.bottom <= t.top || r.left >= t.right || r.right <= t.left }) }")
        snap(page, "38-aviso-computador")
        check(clear, "o aviso cobre um botão")
        page.wait_for_timeout(1000)
        page.locator(".screen .back").click()
        page.wait_for_timeout(300)
        check(page.locator(".toast").count() == 0, "aviso da tela anterior continua")

    @step(P, "Referência sem notas pede outra, em vez de mandar gravar take")
    def _():
        page.click("#btn-new-project")
        page.locator("dialog[open] .ref-row").first.click()
        record(page, 3)
        page.wait_for_selector("[data-testid=progress] .next")
        page.wait_for_timeout(600)
        snap(page, "39-referencia-sem-notas")
        body = page.locator(".screen").inner_text()
        check(body.count("Nenhuma nota reconhecida") == 1 and "grave um take" not in body, body)
        check(raw(page, "#btn-take") == "Trocar referência", raw(page, "#btn-take"))
        check(page.locator(".toast", has_text="grave um take").count() == 0, "aviso contradiz a tela")

    browser.close()


# ------------------------------------------------------------------ tamanhos

SIZES = [
    (280, 653), (320, 568), (360, 640), (390, 844), (430, 932),  # celular em pé e dobrável
    (568, 320), (667, 375), (844, 390), (932, 430),  # celular deitado
    (600, 960), (768, 1024), (820, 1180),  # tablet
    (1024, 600), (1024, 768), (1366, 768), (1920, 1080), (2560, 1440), (3440, 1440),  # computador
]  # fmt: skip

LAYOUT = """(must) => {
  const W = innerWidth, H = innerHeight, bad = [];
  const box = (e) => e.getBoundingClientRect();
  const seen = (e) => { const r = box(e); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const name = (e) => (e.id || e.innerText || e.className || '').toString().trim().slice(0, 24);
  if (document.documentElement.scrollWidth > W) bad.push('rolagem lateral');
  for (const e of document.querySelectorAll('button, input, h1, h2, .nd, .status, .pitch-chart')) {
    if (!seen(e)) continue;
    const r = box(e);
    if (r.left < -1 || r.right > W + 1) bad.push('sai da tela: ' + name(e));
    if (e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 2) bad.push('texto maior que o botão: ' + name(e));
  }
  for (const e of document.querySelectorAll('.pane.screen .back .t, .err-row .k'))
    if (seen(e) && e.scrollWidth > e.clientWidth + 1 && !(e.matches('.back .t') && box(e).width > 90)) bad.push('texto cortado: ' + name(e));
  for (const e of document.querySelectorAll('.cta')) if (seen(e) && box(e).width > 760) bad.push('botão largo demais: ' + Math.round(box(e).width));
  const docks = [...document.querySelectorAll('.dock')].filter(seen);
  for (const d of docks) if (box(d).bottom > H + 1) bad.push('rodapé fora da janela');
  for (const sel of must) {
    const e = document.querySelector(sel);
    if (!e || !seen(e)) { bad.push('não apareceu: ' + sel); continue; }
    const main = e.closest('main');
    const end = main ? box(main).bottom : H;
    if (box(e).bottom > end + 1 || box(e).top < -1) bad.push('só aparece rolando: ' + sel);
  }
  return bad;
}"""


NO_BLOB = """() => {
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (v, ...k) {
    if (v instanceof Blob) throw new DOMException('Blob recusado', 'DataCloneError');
    return put.call(this, v, ...k);
  };
}"""

# Troca os áudios guardados pelo formato antigo (Blob), como em quem já usava o app.
OLD_AUDIO = """() => new Promise((ok, no) => {
  const open = indexedDB.open('sonata');
  open.onsuccess = () => {
    const tx = open.result.transaction('audio', 'readwrite');
    let n = 0;
    tx.objectStore('audio').openCursor().onsuccess = (e) => {
      const c = e.target.result;
      if (!c) return;
      if (!(c.value instanceof Blob)) c.update(new Blob([c.value.data], { type: c.value.mime }));
      n++;
      c.continue();
    };
    tx.oncomplete = () => { open.result.close(); ok(n); };
    tx.onerror = () => no(tx.error);
  };
})"""


def part_storage(p) -> None:
    """O WebKit recusa Blob no IndexedDB em sessão temporária: o áudio é guardado em bytes."""
    global current_page
    P = "Guardar áudio"
    browser, page = open_browser(p, A3_WAV)
    current_page = page

    def plays() -> None:
        page.locator(".take-row").last.click()
        page.wait_for_selector("#btn-play:not([disabled])")
        page.click("#btn-play")
        page.wait_for_selector(".pt.on", timeout=5000)

    @step(P, "Navegador que recusa Blob: o exemplo abre e toca")
    def _():
        page.evaluate(f"({NO_BLOB})()")
        page.click("#btn-example")
        page.wait_for_selector(".take-row", timeout=20000)
        plays()

    @step(P, "Áudio guardado no formato antigo continua tocando")
    def _():
        n = page.evaluate(OLD_AUDIO)
        check(n == 3, f"{n} áudios guardados, eram 3")
        page.goto(BASE)
        page.locator("[data-testid=project-grid] .lrow-main").first.click()
        page.wait_for_selector(".take-row")
        plays()

    browser.close()


def part_sizes(p) -> None:
    part = "tamanhos"
    browser, page = open_browser(p, A3_WAV)

    def every_size(screen: str, must: list[str]) -> str:
        bad = []
        for w, h in SIZES:
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_timeout(200)
            page.evaluate("document.querySelectorAll('main').forEach((m) => (m.scrollTop = 0))")
            found = page.evaluate(LAYOUT, must)
            snap(page, f"tamanho-{screen}-{w}x{h}")
            bad += [f"{w}x{h} {b}" for b in found]
        page.set_viewport_size({"width": 390, "height": 844})
        check(not bad, "; ".join(bad))
        return f"{len(SIZES)} tamanhos"

    @step(part, "início: os passos e o exemplo aparecem sem rolar")
    def _():
        page.goto(BASE)
        page.wait_for_selector("#btn-example")
        return every_size("inicio", ["#btn-quick", "#btn-example"])

    @step(part, "projeto: título e botão de gravar no lugar")
    def _():
        page.click("#btn-example")
        page.wait_for_selector(".take-row", timeout=25000)
        return every_size("projeto", ["main.project-main h1", "#btn-take"])

    @step(part, "take: resultado e gráfico inteiros sem rolar")
    def _():
        page.locator(".take-row").last.click()
        page.wait_for_selector("[data-testid=score]")
        return every_size("take", ["[data-testid=score]", "main.take-main .pitch-chart", "#btn-play"])

    @step(part, "afinador: a roda e a frase da nota sem rolar")
    def _():
        page.goto(BASE)
        page.wait_for_selector("#btn-quick")
        page.click("#btn-quick")
        page.wait_for_selector("#quick[data-live=true]", timeout=20000)
        return every_size("afinador", [".wheel", "#quick", "#btn-record"])

    @step(part, "gravando: a roda, a frase e o Parar sem rolar")
    def _():
        page.click("#btn-record")
        page.wait_for_selector("#btn-record.stop")
        return every_size("gravando", [".wheel", "#quick", "#btn-record"])

    browser.close()


# Teclado do celular: o navegador encolhe só a área visível (visualViewport); finge isso.
KEYBOARD = """(h) => {
  const vv = window.visualViewport;
  if (h) Object.defineProperty(vv, 'height', { get: () => h, configurable: true });
  else delete vv.height;
  vv.dispatchEvent(new Event('resize'));
}"""

# Puxadores que aparecem: o nosso (na página) e o da biblioteca (no shadow DOM).
GRABBERS = """() => {
  const d = document.querySelector('dialog[open]');
  const all = [...d.querySelectorAll('.grabber')];
  const sheet = d.querySelector('bottom-sheet');
  if (sheet) all.push(...sheet.shadowRoot.querySelectorAll('.handle'));
  const seen = all.filter((e) => e.getClientRects().length);
  return [seen.length, seen.filter((e) => e.scrollHeight > e.clientHeight + 1).length];
}"""


def drag(page, dy: int, hold=None) -> None:
    """Arrasta o título da folha com um toque de verdade (o navegador rola, não o teste)."""
    box = page.locator("dialog[open] :is(h2, .menu-cap)").first.bounding_box()
    x, y = box["x"] + 20, box["y"] + box["height"] / 2
    cdp = page.context.new_cdp_session(page)

    def touch(kind, ty):
        points = [] if kind == "touchEnd" else [{"x": x, "y": ty}]
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

    touch("touchStart", y)
    for i in range(1, 13):
        touch("touchMove", y + dy * i / 12)
        page.wait_for_timeout(16)
    if hold:
        page.wait_for_timeout(200)
        hold()
    touch("touchEnd", y + dy)
    cdp.detach()
    page.wait_for_timeout(900)


# Cada controle da folha aberta precisa caber na tela depois de rolar até ele.
SHEET_FITS = """() => {
  const bad = [];
  const d = document.querySelector('dialog[open]');
  for (const e of d.querySelectorAll('button, input:not([hidden])')) {
    e.scrollIntoView({ block: 'nearest' });
    const r = e.getBoundingClientRect();
    if (r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1)
      bad.push((e.id || e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 20));
  }
  return bad;
}"""


# Desenho em caracteres: existe, aparece e tem tinta.
ART = """() => [...document.querySelectorAll('canvas[data-testid=art]')].filter((c) => c.getClientRects().length)
  .map((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0))"""


def mobile_page(p, size=(360, 640), mic=None, locale="pt-BR", scheme="light"):
    browser = p.chromium.launch(
        executable_path=CHROME,
        args=["--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"]
        + (["--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={mic}"] if mic else []),
    )
    ctx = browser.new_context(locale=locale, color_scheme=scheme, viewport={"width": size[0], "height": size[1]}, has_touch=True, is_mobile=True)
    page = ctx.new_page()
    page.on("pageerror", lambda e: page_errors.append(f"folhas: {e}"))
    page.set_default_timeout(8000)
    page.goto(BASE)
    page.wait_for_selector("#btn-quick")
    return browser, page


def with_data(page) -> None:
    """Um projeto de exemplo e uma gravação solta."""
    page.click("#btn-quick")
    record(page, 3)
    page.wait_for_selector("[data-testid=actions]")
    page.goto(BASE)
    page.wait_for_selector("#btn-new-project")


def open_count(page) -> int:
    page.wait_for_timeout(400)
    return page.locator("dialog[open]").count()


def part_sheets(p) -> None:
    global current_page
    P = "Folhas, teclado e voltar"
    browser, page = mobile_page(p, mic=A3_WAV)
    current_page = page

    def home() -> None:
        page.goto(BASE)
        page.wait_for_selector("#btn-new-project")

    def open_rename() -> None:
        home()
        page.locator("[data-testid=library-grid] .lrow-main").first.click()
        page.get_by_role("button", name="renomear").click()
        page.wait_for_selector("dialog[open] input")

    def art(screen: str) -> None:
        page.wait_for_timeout(300)
        found = page.evaluate(ART)
        snap(page, f"55-desenho-{screen}")
        check(found == [True], f"{screen}: desenhos {found}")

    @step(P, "Primeira visita tem desenho em caracteres")
    def _():
        art("inicio")

    @step(P, "Voltar do celular fecha a folha Novo projeto sem sair do app")
    def _():
        page.click("#btn-new-project")
        page.go_back()
        check(open_count(page) == 0, "a folha continuou aberta")
        check(page.url == BASE and page.locator("#btn-new-project").is_visible(), f"saiu do app: {page.url}")

    @step(P, "Link inválido: o erro aparece e o campo continua com o foco")
    def _():
        home()
        page.click("#btn-new-project")
        page.fill("dialog input[type=url]", "abc")
        page.keyboard.press("Enter")
        page.wait_for_selector("dialog [role=alert]")
        page.wait_for_timeout(300)
        check(page.evaluate("document.activeElement.type") == "url", "o teclado fecharia: campo sem foco")
        check(page.input_value("dialog input[type=url]") == "abc", "o texto sumiu")

    @step(P, "Teclado aberto: nome e link do projeto ficam acima dele")
    def _():
        home()
        page.click("#btn-new-project")
        page.wait_for_timeout(300)
        for sel in ["dialog input[aria-label='Nome do projeto']", "dialog input[type=url]"]:
            page.focus(sel)
            page.evaluate(KEYBOARD, 340)
            page.wait_for_timeout(300)
            b = page.locator(sel).bounding_box()
            check(b["y"] >= 0 and b["y"] + b["height"] <= 340, f"atrás do teclado: {sel} em y={b['y'] + b['height']:.0f}")
        snap(page, "50-teclado-projeto")
        page.evaluate(KEYBOARD, 0)

    @step(P, "Gravação solta: feita para os próximos passos")
    def _():
        home()
        with_data(page)

    @step(P, "Renomear é um painel de tela cheia: voltar e salvar no topo, campo acima do teclado")
    def _():
        bad = []
        def open_project() -> None:
            home()
            page.locator("[data-testid=project-grid] .lrow-main").first.click()
            page.locator("[data-testid=actions] button").first.click()
        for name, opener, new in [("gravacao", open_rename, "Meu Si"), ("projeto", open_project, "Meu Projeto")]:
            if name == "projeto":
                home()
                page.click("#btn-new-project")
                page.fill("dialog[open] input[type=url]", "https://youtu.be/dQw4w9WgXcQ")
                page.keyboard.press("Enter")
                page.wait_for_selector("[data-testid=progress]")
            opener()
            page.wait_for_timeout(500)
            page.evaluate(KEYBOARD, 340)
            page.wait_for_timeout(500)
            snap(page, f"57-painel-{name}")
            if page.locator("dialog[open] bottom-sheet").count():
                bad.append(f"{name}: ainda é folha")
                page.evaluate(KEYBOARD, 0)
                continue
            d = page.locator("dialog[open]").bounding_box()
            if d["y"] > 0 or d["height"] < 640 or d["width"] < 360:
                bad.append(f"{name}: não ocupa a tela ({d})")
            if page.evaluate("document.activeElement.tagName") != "INPUT":
                bad.append(f"{name}: campo sem foco")
            for label, sel, limit in [("campo", "dialog[open] input", 200), ("salvar", "dialog[open] button[type=submit]", 80), ("voltar", "dialog[open] [data-testid=panel-back]", 80)]:
                box = page.locator(sel).bounding_box()
                if box["y"] < 0 or box["y"] + box["height"] > limit:
                    bad.append(f"{name}: {label} até y={box['y'] + box['height']:.0f}")
            page.evaluate(KEYBOARD, 0)
            page.click("dialog[open] [data-testid=panel-back]")
            if open_count(page):
                bad.append(f"{name}: voltar não fechou")
            opener()
            page.fill("dialog[open] input", new)
            page.click("dialog[open] button[type=submit]")
            if open_count(page):
                bad.append(f"{name}: salvar não fechou")
            page.wait_for_selector(f"h1:has-text('{new}')", timeout=5000)
        check(not bad, "; ".join(bad))

    @step(P, "Teclado aberto: a folha fica presa ao rodapé e o campo aparece acima dele")
    def _():
        bad = []
        for name, opener in [("novo", None)]:
            if opener:
                opener()
                sel = "dialog[open] input"
            else:
                home()
                page.click("#btn-new-project")
                sel = "dialog[open] input[type=url]"
            page.wait_for_timeout(700)
            page.focus(sel)
            page.evaluate(KEYBOARD, 340)
            page.wait_for_timeout(700)
            snap(page, f"56-presa-{name}")
            bottom = page.evaluate("document.querySelector('dialog[open] bottom-sheet').getBoundingClientRect().bottom")
            field = page.locator(sel).first.bounding_box()
            if bottom < 639:
                bad.append(f"{name}: vão de {640 - bottom:.0f} px embaixo da folha")
            if field["y"] < 0 or field["y"] + field["height"] > 340:
                bad.append(f"{name}: campo atrás do teclado (até y={field['y'] + field['height']:.0f})")
            page.evaluate(KEYBOARD, 0)
        check(not bad, "; ".join(bad))

    @step(P, "Folha aberta: o rodapé da área segura tem a cor da folha; o topo segue escurecido")
    def _():
        colors = """() => ({
          page: getComputedStyle(document.documentElement).backgroundColor,
          top: getComputedStyle(document.documentElement).backgroundImage,
          meta: document.querySelector('meta[name=theme-color]').content,
          sheet: (() => { const h = document.querySelector('dialog[open] bottom-sheet');
            return h && getComputedStyle(h.shadowRoot.querySelector('[part~=sheet]')).backgroundColor })(),
        })"""
        home()
        closed = page.evaluate(colors)
        page.click("#btn-new-project")
        page.wait_for_timeout(500)
        opened = page.evaluate(colors)
        sheet_close(page)
        page.wait_for_timeout(500)
        after = page.evaluate(colors)
        check(opened["page"] == opened["sheet"], f"rodapé {opened['page']}, folha {opened['sheet']}")
        check(opened["meta"] != closed["meta"] and "gradient" in opened["top"], f"topo: {opened}")
        check(after == closed, f"não voltou: {closed} → {after}")

    @step(P, "Busca sem resultado tem desenho em caracteres")
    def _():
        home()
        page.fill("#lib-q", "zzzz")
        art("busca")
        page.fill("#lib-q", "")

    @step(P, "Projeto ainda sem referência tem desenho em caracteres")
    def _():
        home()
        page.click("#btn-new-project")
        page.fill("dialog[open] input[type=url]", "https://youtu.be/dQw4w9WgXcQ")
        page.keyboard.press("Enter")
        page.wait_for_selector("[data-testid=progress]")
        art("projeto")

    @step(P, "Todo campo diz ao teclado o que o Enter faz, com letra de 16px")
    def _():
        open_rename()
        hints = page.evaluate("[...document.querySelectorAll('dialog[open] input')].map((i) => [i.enterKeyHint, parseFloat(getComputedStyle(i).fontSize)])")
        home()
        page.click("#btn-new-project")
        hints += page.evaluate("[...document.querySelectorAll('dialog[open] input:not([hidden])')].map((i) => [i.enterKeyHint, parseFloat(getComputedStyle(i).fontSize)])")
        check(len(hints) == 3 and all(h and s >= 16 for h, s in hints), f"campos: {hints}")

    @step(P, "Enter salva o novo nome e fecha a folha")
    def _():
        open_rename()
        page.fill("dialog input", "Meu Lá")
        page.keyboard.press("Enter")
        check(open_count(page) == 0, "a folha continuou aberta")
        page.wait_for_selector("h1:has-text('Meu Lá')", timeout=5000)

    @step(P, "Voltar fecha renomear e apagar sem trocar de tela")
    def _():
        for name in ["renomear", "apagar"]:
            home()
            page.locator("[data-testid=library-grid] .lrow-main").first.click()
            page.get_by_role("button", name=name).click()
            page.wait_for_selector("dialog[open]")
            page.go_back()
            check(open_count(page) == 0, f"{name}: folha aberta")
            check(page.locator("[data-testid=actions]").is_visible(), f"{name}: saiu da gravação")

    @step(P, "Folha de ordenar: voltar, arrastar para baixo, Esc e toque fora fecham")
    def _():
        closers = {
            "voltar": lambda: page.go_back(),
            "arrastar": lambda: drag(page, 420),
            "Esc": lambda: page.keyboard.press("Escape"),
            "toque fora": lambda: page.touchscreen.tap(180, 40),
        }
        home()
        bad = []
        for name, close in closers.items():
            page.click("#btn-sort")
            page.wait_for_selector("dialog[open]")
            page.wait_for_timeout(300)
            close()
            if open_count(page) or page.url != BASE:
                bad.append(name)
                home()
        check(not bad, f"não fecharam: {bad}")

    @step(P, "Um só puxador, e a folha acompanha o dedo antes de soltar")
    def _():
        home()
        bad = []
        for label, opener in [("novo", "#btn-new-project"), ("ordenar", "#btn-sort")]:
            page.click(opener)
            page.wait_for_timeout(700)
            count, broken = page.evaluate(GRABBERS)
            if count != 1 or broken:
                bad.append(f"{label}: {count} puxador(es), {broken} com texto sobrando")
            title = page.locator("dialog[open] :is(h2, .menu-cap)").first
            before = title.bounding_box()["y"]
            moved = []
            drag(page, 90, hold=lambda: moved.append(title.bounding_box()["y"] - before))
            if moved[0] < 40:
                bad.append(f"{label}: a folha andou {moved[0]:.0f} px com o dedo 90 px abaixo")
            if not open_count(page):
                bad.append(f"{label}: arrasto curto fechou")
                home()
                continue
            drag(page, 420)
            if open_count(page):
                bad.append(f"{label}: arrasto longo não fechou")
                home()
        check(not bad, "; ".join(bad))

    @step(P, "Renomear já abre com o campo em foco (é o que chama o teclado)")
    def _():
        open_rename()
        page.wait_for_timeout(700)
        tag = page.evaluate("document.activeElement.tagName + ' ' + (document.activeElement.getAttribute('aria-label') || '')")
        check(tag.startswith("INPUT"), f"foco em: {tag}")

    @step(P, "Janela encolhida pelo teclado: o título de Novo projeto continua inteiro")
    def _():
        home()
        page.set_viewport_size({"width": 393, "height": 800})
        page.click("#btn-new-project")
        page.wait_for_timeout(700)
        page.focus("dialog[open] input[aria-label='Nome do projeto']")
        page.set_viewport_size({"width": 393, "height": 505})
        page.wait_for_timeout(700)
        cut = page.evaluate("""() => {
          const d = document.querySelector('dialog[open]');
          const h = d.querySelector('h2').getBoundingClientRect();
          const sheet = d.querySelector('bottom-sheet');
          const top = sheet ? sheet.shadowRoot.querySelector('.handle').getBoundingClientRect().bottom : 0;
          return Math.round(top - h.top);
        }""")
        page.set_viewport_size({"width": 360, "height": 640})
        check(cut <= 0, f"o puxador cobre {cut} px do título")

    @step(P, "Tablet e telas grandes abrem janela central, sem folha; celular abre folha")
    def _():
        bad = []
        sizes = [(768, 1024, False), (820, 1180, False), (1180, 820, False), (390, 844, True), (844, 390, True)]
        for w, h, sheet in sizes:
            page.set_viewport_size({"width": w, "height": h})
            # Mudar a largura fecha o que estiver aberto, e isso volta no histórico: espera assentar.
            page.wait_for_timeout(500)
            for label, opener in [("novo", "#btn-new-project"), ("ordenar", "#btn-sort")]:
                home()
                page.click(opener)
                page.wait_for_timeout(700)
                is_sheet = page.locator("dialog[open] bottom-sheet").count() == 1
                if is_sheet != sheet:
                    bad.append(f"{w}x{h} {label}: {'folha' if is_sheet else 'janela'}")
                elif not sheet and label == "novo":
                    top = page.evaluate("(() => { const d = document.querySelector('dialog[open]'); return d.querySelector('h2').getBoundingClientRect().top - d.getBoundingClientRect().top })()")
                    if top < 18:
                        bad.append(f"{w}x{h}: título a {top:.0f} px do topo da janela")
                    snap(page, f"53-janela-{w}x{h}")
        page.set_viewport_size({"width": 360, "height": 640})
        check(not bad, "; ".join(bad))

    @step(P, "Janela de tablet e desktop tem barra de terminal que fecha; celular não")
    def _():
        bad = []
        for w, h, window in [(1180, 820, True), (820, 1180, True), (390, 844, False)]:
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_timeout(500)
            home()
            page.click("#btn-new-project")
            page.wait_for_timeout(700)
            bar = page.locator("dialog[open] .win-bar")
            if not window:
                if not page.locator("dialog[open] button:visible", has_text="Cancelar").count():
                    bad.append(f"{w}x{h}: folha sem Cancelar")
                if bar.count():
                    bad.append(f"{w}x{h}: folha com barra de janela")
                continue
            if bar.count() != 1 or "sonata" not in bar.inner_text().lower():
                bad.append(f"{w}x{h}: sem barra")
                continue
            focus = page.evaluate("document.activeElement.tagName")
            if focus != "INPUT":
                bad.append(f"{w}x{h}: foco abriu em {focus}, não no campo")
            top = page.evaluate("(() => { const d = document.querySelector('dialog[open]'); return d.querySelector('.win-bar').getBoundingClientRect().bottom <= d.querySelector('h2').getBoundingClientRect().top })()")
            if not top:
                bad.append(f"{w}x{h}: barra não está no topo")
            snap(page, f"54-barra-{w}x{h}")
            if page.locator("dialog[open] button:visible", has_text="Cancelar").count():
                bad.append(f"{w}x{h}: Cancelar repetido com o [x]")
            bar.locator("button").click()
            if open_count(page):
                bad.append(f"{w}x{h}: [x] não fechou")
        page.set_viewport_size({"width": 360, "height": 640})
        check(not bad, "; ".join(bad))

    @step(P, "Espaço e letras digitados numa folha não disparam gravação")
    def _():
        home()
        page.click("#btn-new-project")
        page.fill("dialog input[aria-label='Nome do projeto']", "")
        page.keyboard.type("valsa em do ")
        check(page.input_value("dialog input[aria-label='Nome do projeto']") == "valsa em do ", "texto engolido")
        check(open_count(page) == 1 and page.locator("#btn-record").count() == 0, "o atalho disparou")

    @step(P, "Em 320×568 e deitado (568×320) todo botão de cada folha é alcançável")
    def _():
        bad = []
        for w, h in [(320, 568), (568, 320)]:
            page.set_viewport_size({"width": w, "height": h})
            for label, opener in [("novo", lambda: page.click("#btn-new-project")), ("ordenar", lambda: page.click("#btn-sort"))]:
                home()
                opener()
                page.wait_for_timeout(800)  # a folha sobe e encaixa em 0,5 s
                bad += [f"{w}x{h} {label}: {b}" for b in page.evaluate(SHEET_FITS)]
                snap(page, f"52-{label}-{w}x{h}")
            open_rename()
            page.wait_for_timeout(800)  # a folha sobe e encaixa em 0,5 s
            bad += [f"{w}x{h} renomear: {b}" for b in page.evaluate(SHEET_FITS)]
        page.set_viewport_size({"width": 360, "height": 640})
        check(not bad, "; ".join(bad))

    browser.close()


# Regras de toda tela e folha: nome para leitor de tela, alvo de toque e campo sem zoom.
BASICS = """() => {
  const bad = [];
  const root = document.querySelector('dialog[open]') || document;
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const ids = new Set();
  for (const e of root.querySelectorAll('button, input, a[href], [role=button]')) {
    if (!seen(e)) continue;
    const name = (e.getAttribute('aria-label') || e.innerText || e.placeholder || '').trim();
    const r = e.getBoundingClientRect();
    if (!name) bad.push('sem nome: ' + (e.id || e.className));
    if (r.height < 40 || r.width < 32) bad.push(`alvo ${Math.round(r.width)}x${Math.round(r.height)}: ${name.slice(0, 20)}`);
    if (e.tagName === 'INPUT' && parseFloat(getComputedStyle(e).fontSize) < 16) bad.push('campo dá zoom: ' + name);
  }
  for (const e of document.querySelectorAll('[id]')) { if (ids.has(e.id)) bad.push('id repetido: ' + e.id); ids.add(e.id); }
  if (document.documentElement.scrollWidth > innerWidth) bad.push('rolagem lateral');
  // Frase cortada com "…" ou dica que não cabe no campo.
  for (const e of root.querySelectorAll('.meta span, .ref-text small, .lat span, .hint'))
    if (seen(e) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') bad.push('cortado: ' + e.innerText.slice(0, 30));
  for (const e of root.querySelectorAll('.meta'))
    if (seen(e) && e.scrollWidth > e.clientWidth + 1) bad.push('cortado: ' + e.innerText.slice(0, 30));
  const pen = document.createElement('canvas').getContext('2d');
  for (const e of root.querySelectorAll('input[placeholder]')) {
    pen.font = getComputedStyle(e).font;
    if (seen(e) && pen.measureText(e.placeholder).width > e.clientWidth) bad.push('dica cortada: ' + e.placeholder);
  }
  if (document.documentElement.lang.startsWith('en') && /[ãõçê]|\bdesenhado\b|\bPonte\b/.test(root === document ? document.body.innerText : root.innerText)) bad.push('português na tela em inglês');
  if (/\\bundefined\\b|\\bNaN\\b|\\[object /.test(document.body.innerText)) bad.push('texto quebrado');
  return bad;
}"""


def part_sweep(p) -> None:
    sweep(p, "Varredura (português, claro, 360 px)", "pt-BR", "light", (360, 640), "60", ("renomear", "apagar"))
    sweep(p, "Varredura (inglês, escuro, 320 px)", "en-US", "dark", (320, 640), "61", ("rename", "delete"))


def sweep(p, P: str, locale: str, scheme: str, size, prefix: str, words) -> None:
    global current_page
    rename, delete = words
    browser, page = mobile_page(p, size=size, mic=A3_WAV, locale=locale, scheme=scheme)
    current_page = page

    def look(name: str) -> None:
        page.wait_for_timeout(400)
        snap(page, f"{prefix}-{name}")
        bad = page.evaluate(BASICS)
        check(not bad, "; ".join(bad))

    def screen(name: str, go) -> None:
        @step(P, name)
        def _():
            go()
            look(name.replace(" ", "-"))

    def close() -> None:
        # Sem folha aberta o Esc voltaria uma tela.
        if page.locator("dialog[open]").count():
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)

    def home() -> None:
        page.goto(BASE)
        page.wait_for_selector("#btn-quick")

    screen("primeira visita", lambda: None)
    screen("folha novo projeto", lambda: page.click("#btn-new-project"))
    screen("afinador", lambda: (close(), page.click("#btn-quick"), page.wait_for_selector("#quick[data-live=true]", timeout=20000)))
    for i, name in enumerate(["tom", "escala", "instrumento"]):
        screen(f"folha {name}", lambda i=i: (close(), page.locator(".pill-select").nth(i).click()))
    screen("gravando", lambda: (close(), page.click("#btn-record"), page.wait_for_selector("#btn-record.stop")))
    screen("gravação", lambda: (page.wait_for_timeout(2500), page.click("#btn-record"), page.wait_for_selector("[data-testid=actions]")))
    screen("folha renomear", lambda: page.get_by_role("button", name=rename).click())
    screen("folha apagar", lambda: (close(), page.get_by_role("button", name=delete).click()))
    screen("exemplo aberto", lambda: (close(), home(), with_example(page, delete)))
    screen("folha trocar referência", lambda: page.click("#btn-change-ref"))
    screen("folha renomear projeto", lambda: (close(), page.locator("[data-testid=actions] button").nth(0).click()))
    screen("folha apagar projeto", lambda: (close(), page.locator("[data-testid=actions] button.danger").click()))
    screen("take", lambda: (close(), page.locator(".take-row").first.click(), page.wait_for_selector("[data-testid=score]")))
    screen("biblioteca com itens", home)
    screen("folha ordenar", lambda: page.click("#btn-sort"))
    screen("busca sem resultado", lambda: (close(), page.fill("#lib-q", "zzzz")))
    screen("diagnóstico", lambda: (page.goto(BASE + "?diagnostico"), page.click("#btn-quick"), page.click("#btn-settings")))
    browser.close()


def with_example(page, delete: str) -> None:
    """Sem projetos o exemplo está na primeira visita; com uma gravação, apaga-a antes."""
    page.locator("[data-testid=library-grid] .lrow-main").first.click()
    page.get_by_role("button", name=delete).click()
    page.locator("dialog .danger").click()
    page.wait_for_selector("#btn-example")
    page.click("#btn-example")
    page.wait_for_selector(".take-row", timeout=25000)
    # uma gravação solta para a lista e a ordenação
    page.goto(BASE)
    page.click("#btn-quick")
    record(page, 2)
    page.wait_for_selector("[data-testid=actions]")
    page.goto(BASE)
    page.locator("[data-testid=project-grid] .lrow-main").first.click()
    page.wait_for_selector(".take-row")


# ------------------------------------------------------------------ roda

PARTS = {"afinador": part_tuner, "referencia": part_reference, "importar": part_import, "clareza": part_clarity, "guardar": part_storage, "tamanhos": part_sizes, "folhas": part_sheets, "varredura": part_sweep}
chosen = [PARTS[n] for n in (sys.argv[2].split(",") if len(sys.argv) > 2 else PARTS)]

server = subprocess.Popen(
    ["npx", "vite", "preview", "--port", str(PORT), "--strictPort", "--host", "127.0.0.1"],
    cwd=ROOT,
    stdout=subprocess.DEVNULL,
    stderr=subprocess.STDOUT,
)
try:
    wait_port(PORT)
    with sync_playwright() as p:
        for part in chosen:
            try:
                part(p)
            except Exception as e:  # noqa: BLE001
                results.append((part.__name__, "a parte parou no meio", False, str(e).splitlines()[0][:300]))
finally:
    server.terminate()

ok_count = sum(1 for r in results if r[2])
lines = ["## E2E do Sonata na web (Chrome sem janela, microfone falso)", ""]
part_now = None
for part, name, ok, detail in results:
    if part != part_now:
        lines += ["", f"### {part}", ""]
        part_now = part
    lines.append(f"- {'✅' if ok else '❌'} {name}{f' — {detail}' if detail else ''}")
lines += ["", f"**{ok_count} de {len(results)} passos passaram.**"]
if page_errors:
    lines += ["", "Erros de página:", *[f"- {e}" for e in page_errors[:20]]]
md = "\n".join(lines)
print(md)
with open(f"{OUT}/resumo.md", "w", encoding="utf-8") as f:
    f.write(md + "\n")
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
        f.write(md + "\n")
sys.exit(0 if ok_count == len(results) and not page_errors else 1)
