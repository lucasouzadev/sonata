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

Uso: python3 ci/e2e.py <pasta de saída>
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
        q = page.inner_text("#quick")
        if "ev/s" in q and not q.split("·")[-1].strip().startswith("0 "):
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


def open_browser(p, mic: str, locale: str = "pt-BR", viewport=(390, 844)):
    browser = p.chromium.launch(
        executable_path=CHROME,
        args=[
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            f"--use-file-for-fake-audio-capture={mic}",
            "--autoplay-policy=no-user-gesture-required",
        ],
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
        check(page.locator(".empty h2").count() == 1, "sem estado vazio")
        snap(page, "01-biblioteca-vazia")
        return text(page, ".empty h2")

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

    @step(P, "Ajustes abrem com o painel de latência")
    def _():
        page.click("#btn-settings")
        page.wait_for_selector("#sheet-settings[open] #lat-table")
        page.click("#sheet-settings [data-close]")
        page.wait_for_timeout(400)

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

    @step(P, "Erros na própria tela e detalhes pelo menu")
    def _():
        check(page.locator("[data-testid=take] .cap").count() >= 1, "sem a lista de erros")
        page.click("#btn-more")
        menu_pick(page, "Detalhes")
        page.wait_for_selector("dialog[open] .info-list")
        sheet_close(page)

    @step(P, "Exportar preserva o WAV original fora da biblioteca")
    def _():
        page.click("#btn-more")
        with page.expect_download() as downloaded:
            menu_pick(page, "Exportar áudio")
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

    @step(P, "Biblioteca mostra a gravação; renomear pelo menu do card")
    def _():
        if page.locator("#btn-quick").count() == 0:
            back(page)
        page.wait_for_selector("[data-testid=library-grid] .card")
        page.locator(".card .lrow-more").first.click()
        menu_pick(page, "Renomear")
        page.fill("dialog[open] input.field", "Lá de teste")
        page.locator("dialog[open] button[type=submit]").click()
        page.wait_for_timeout(500)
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

    @step(P, "Apagar a gravação pelo menu do card")
    def _():
        page.locator(".card .lrow-more").first.click()
        menu_pick(page, "Apagar")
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
        check(label == "Quick Record", f"botão: {label}")
        return label


def part_reference(p) -> None:
    global current_page
    P = "Projeto com referência gravada"
    browser, page = open_browser(p, REF_WAV)
    current_page = page

    @step(P, "+ abre o novo projeto com os quatro caminhos")
    def _():
        page.click("#btn-new-project")
        page.wait_for_selector("dialog[open] .ref-row")
        rows = page.locator("dialog[open] .ref-row strong").all_inner_texts()
        snap(page, "10-novo-projeto")
        check(rows == ["Gravar agora", "Uma gravação sua", "Arquivo de áudio", "Link direto"], f"opções: {rows}")

    @step(P, "Gravar agora grava a referência e volta para o projeto")
    def _():
        page.fill("dialog[open] input.field", "Escala gravada")
        page.locator("dialog[open] .ref-row").nth(0).click()
        page.wait_for_selector("#btn-record")
        heading = title(page)
        check("Gravando a referência" in heading, f"título do gravador: {heading}")
        record(page, 7)
        page.wait_for_selector("[data-testid=reference]", timeout=15000)
        page.wait_for_timeout(800)
        info = text(page, "[data-testid=reference] .meta")
        snap(page, "11-projeto-referencia-gravada")
        check("gravada no app" in info.lower() and "notas" in info, f"referência: {info}")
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
        page.locator(".progress-chart .dot").first.dispatch_event("click")
        page.wait_for_selector("[data-testid=hits]", timeout=8000)
        heading = title(page)
        back(page)
        check(heading == "Take 1", f"abriu {heading}")

    @step(P, "Biblioteca mostra o card do projeto com o melhor take")
    def _():
        back(page)
        page.wait_for_selector("[data-testid=project-grid] .card")
        sub = text(page, ".project-card .meta")
        best = text(page, ".project-card .ln .v")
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
            page.locator("dialog[open] .ref-row").nth(2).click()
        fc.value.set_files(REF_WAV)
        page.wait_for_selector("[data-testid=reference]", timeout=30000)
        page.wait_for_timeout(600)
        info = text(page, "[data-testid=reference] .meta")
        name = title(page)
        snap(page, "20-projeto-arquivo")
        check(name == "Escala por arquivo" and "arquivo" in info.lower() and "8 notas" in info, f"{name} | {info}")
        return info

    @step(P, "Sem takes, o projeto explica a linha de progresso")
    def _():
        hint = text(page, "[data-testid=progress] .sum")
        check("Grave um take" in hint, hint)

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
        return f"{heading}; erros: {joined}"

    @step(P, "Tocar o take e tocar no gráfico muda a posição")
    def _():
        box = page.locator("[data-testid=take] canvas").bounding_box()
        page.mouse.click(box["x"] + box["width"] * 0.6, box["y"] + box["height"] / 2)
        page.click("#btn-play")
        page.wait_for_timeout(800)
        page.click("#btn-play")

    @step(P, "Link de YouTube é recusado com explicação")
    def _():
        back(page)
        back(page)
        page.click("#btn-new-project")
        page.wait_for_selector("dialog[open] .ref-row")
        page.locator("dialog[open] .ref-row").nth(3).click()
        page.fill("dialog[open] input[type=url]", "https://www.youtube.com/watch?v=abc")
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
        info = text(page, "[data-testid=reference] .meta")
        check("link" in info.lower() and "8 notas" in info, info)
        return f"{title(page)} | {info}"

    @step(P, "Ouvir a referência no projeto")
    def _():
        page.locator("[data-testid=reference] .br").click()
        page.wait_for_timeout(800)
        label = raw(page, "[data-testid=reference] .br")
        page.locator("[data-testid=reference] .br").click()
        check("parar" in label.lower(), f"botão: {label}")

    @step(P, "Gravação solta vira projeto com Usar como referência")
    def _():
        back(page)
        page.click("#btn-quick")
        record(page, 4)
        page.wait_for_selector("[data-testid=take]", timeout=15000)
        page.click("#btn-more")
        menu_pick(page, "Usar como referência")
        page.wait_for_selector("[data-testid=reference]", timeout=10000)
        info = text(page, "[data-testid=reference] .meta")
        check("gravada no app" in info.lower(), info)
        return title(page)

    @step(P, "Renomear projeto pelo menu")
    def _():
        page.click("#btn-more")
        menu_pick(page, "Renomear projeto")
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
        page.click("#btn-more")
        menu_pick(page, "Trocar referência")
        page.locator("dialog[open] .ref-row").nth(1).click()
        page.wait_for_selector("dialog[open] .ref-row")
        page.locator("dialog[open] .ref-row").first.click()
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

    @step(P, "Apagar projeto apaga a referência e os takes")
    def _():
        before = page.locator(".project-card").count()
        page.locator(".project-card", has_text="Escala por arquivo").locator(".lrow-more").click()
        menu_pick(page, "Apagar projeto")
        page.locator("dialog[open] .pill.danger").click()
        page.wait_for_timeout(600)
        after = page.locator(".project-card").count()
        check(after == before - 1, f"projetos {before} → {after}")

    browser.close()
    os.remove(os.path.join(DIST, "e2e-escala.wav"))


# ------------------------------------------------------------------ roda

server = subprocess.Popen(
    ["npx", "vite", "preview", "--port", str(PORT), "--strictPort", "--host", "127.0.0.1"],
    cwd=ROOT,
    stdout=subprocess.DEVNULL,
    stderr=subprocess.STDOUT,
)
try:
    wait_port(PORT)
    with sync_playwright() as p:
        for part in (part_tuner, part_reference, part_import):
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
