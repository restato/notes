#!/usr/bin/env python3
"""링크 미리보기(OG) 이미지 생성기.

사용법:
  python3 scripts/make_og.py --all
  python3 scripts/make_og.py --html 글파일명.html
  python3 scripts/make_og.py --title "글 제목" --chip "모델 뉴스" \
      --subtitle "한 줄 부제" --color violet --out images/og-글파일명.png
  python3 scripts/make_og.py --diagram images/핵심다이어그램.svg \
      --title "글 제목" --chip "모델 뉴스" --out images/og-글파일명.png

OG 이미지는 1200x630입니다. 글에 핵심 다이어그램(본문 첫 그림)이
있으면 그 다이어그램이 주인공인 카드로 만듭니다 — 공유 썸네일만 봐도
글 내용을 알 수 있게, 다이어그램을 크게 넣고 하단 어두운 띠에
로고·시리즈·제목·도메인을 작게 얹습니다. 다이어그램이 없는 글과
정적 페이지는 기존 텍스트 카드(시리즈 칩 · 큰 제목 · 부제 · 하단
브랜드/도메인)로 폴백합니다.

--title/--out 방식도 --out 파일명(og-<글파일명>.png)에 해당하는
글 HTML이 있으면 본문 첫 그림을 자동으로 찾아 다이어그램 카드로
만듭니다. SVG 렌더링에는 cairosvg가 필요합니다
(pip3 install --user --break-system-packages cairosvg).
없으면 경고 후 텍스트 카드로 폴백합니다.
"""
import argparse
import colorsys
import glob
import html as html_lib
import io
import os
import re
import site
import sys
import textwrap

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
ROOT = os.path.join(os.path.dirname(__file__), "..")
FONT_BOLD = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
FONT_REG = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
KR = 1  # Noto Sans CJK KR

# 시리즈/분류 색상: (진한 색, 옅은 배경)
COLORS = {
    "teal": ((0, 113, 96), (224, 242, 238)),
    "violet": ((94, 72, 196), (233, 229, 250)),
    "blue": ((0, 102, 204), (226, 238, 252)),
    "pink": ((190, 45, 110), (250, 228, 238)),
    "green": ((28, 122, 58), (226, 243, 230)),
    "orange": ((196, 90, 10), (251, 235, 221)),
    "slate": ((62, 72, 88), (232, 236, 241)),
}

# 파일명 -> (칩, 제목, 부제, 색상). 다이어그램이 없는 정적 페이지와
# 공용 카드의 텍스트 폴백 표입니다.
PAGES = {
    "og-archive": ("기술 글 아카이브", "AI 기술 노트 전체 글", "모델 · 도구 · 실무 기록을 주제별로.", "blue"),
    "og-watch": ("AI 운영", "나의 운영 워치리스트", "관심 도구 · 공급사 · 모델의 공개 운영 정보.", "teal"),
    "og-incidents": ("AI 운영", "AI 장애 레이더", "공급사 공식 장애 · 복구 상태와 이력.", "blue"),
    "og-security": ("AI 운영", "AI 보안 레이더", "공개 보안 권고 · 영향 버전 · 패치 버전.", "orange"),
    "og-deprecations": ("AI 운영", "모델 지원 종료 캘린더", "공식 모델 종료일 · 공지된 대체 모델.", "violet"),
    "og-default": ("LLM 도구 · 모델 · 실무 기록", "노트", "도구와 모델을 쓰면서 배운 것들을 기록합니다.", "teal"),
    "og-index": ("LLM 도구 · 모델 · 실무 기록", "노트", "도구와 모델을 쓰면서 배운 것들을 기록합니다.", "teal"),
    "og-about": ("소개", "노트 소개", "LLM 도구와 모델을 직접 쓰면서 배운 것을 기록합니다.", "teal"),
    "og-404": ("404", "페이지를 찾을 수 없습니다", "최근 글이나 검색에서 찾아보세요.", "slate"),
    "og-search": ("검색", "글 검색", "제목, 태그, 본문으로 글을 찾습니다.", "slate"),
    "og-models": ("모델", "모델 한눈에", "다운로드 · 좋아요 · 업데이트 · VRAM과 비용까지 비교합니다.", "violet"),
    "og-gpus": ("GPU", "GPU 한눈에", "VRAM · 대역폭 · 클라우드 비용과 모델 탑재 가능 여부.", "orange"),
    "og-stt": ("비교 · 음성 인식", "STT 모델 비교", "Cohere Transcribe 2 · Qwen3-ASR · Whisper, 한국어 기준.", "blue"),
    "og-decision": ("비교 · 판단 모델", "디시전 모델 비교", "Jev · pplx-decider · Solar Decide, 단가와 한국어 근거.", "teal"),
    "og-small-model": ("실험 · 온디바이스", "작은 모델로 어디까지?", "Qwen3 0.6B vs 1.7B, 브라우저에서 한국어 과제 직접 실행.", "violet"),
    "og-games": ("게임", "눌러 보면서 이해하기", "AI력 테스트 · 토큰 아끼기 · 다음 토큰 게임.", "pink"),
    "og-ai-test": ("게임 · 퀴즈", "AI력 테스트", "LLM 실무 감각 12문제, 점수와 등급.", "pink"),
    "og-predict-model": ("게임 · 예측", "작은 모델 결과 맞히기", "0.6B는 어디서 무너질까, 먼저 맞춰 보기.", "violet"),
    "og-token-game": ("게임 · 비용 감각", "토큰 아끼기", "품질을 지키면서 낭비를 줄이는 선택.", "green"),
    "og-next-token": ("게임 · 확률 체험", "다음 토큰 게임", "확률 후보를 골라 문장을 완성하기.", "blue"),
    "og-tools": ("도구 모아보기", "챙겨보는 도구들", "LiteLLM · Langfuse · vLLM · Hermes · LangGraph · Claude Code", "teal"),
    "og-tool-litellm": ("도구 모아보기", "LiteLLM", "여러 LLM API를 하나의 인터페이스로 묶는 게이트웨이.", "teal"),
    "og-tool-langfuse": ("도구 모아보기", "Langfuse", "LLM 앱 트레이싱 · 평가 · 프롬프트 관리 플랫폼.", "teal"),
    "og-tool-vllm": ("도구 모아보기", "vLLM", "고처리량 LLM 추론 엔진.", "teal"),
    "og-tool-hermes-agent": ("도구 모아보기", "Hermes Agent", "Nous Research의 자기개선형 오픈소스 에이전트.", "teal"),
    "og-tool-langgraph": ("도구 모아보기", "LangGraph", "상태 기반 에이전트 워크플로 프레임워크.", "teal"),
    "og-tool-claude-code": ("도구 모아보기", "Claude Code", "Anthropic의 터미널 코딩 에이전트.", "teal"),
    "og-tool-risingwave": ("도구 모아보기", "RisingWave", "SQL로 실시간 스트림을 처리하는 스트리밍 데이터베이스.", "teal"),
    "og-series-model": ("시리즈 · 매일", "모델 뉴스", "볼 만한 새 모델을 매일 골라, 왜 나왔는지까지 정리합니다.", "violet"),
    "og-series-stack": ("시리즈 · 월요일", "스택 노트", "도구 릴리스에서 챙길 변경만 골라 매주 정리합니다.", "blue"),
    "og-series-feature": ("시리즈 · 수요일", "기능 하나씩", "도구 기능 하나를 동작 방식부터 함정까지 파고듭니다.", "pink"),
    "og-series-tip": ("시리즈 · 하루 세 번", "팁", "바로 써먹는 짧은 팁, 읽는 데 2~3분이면 됩니다.", "green"),
    "og-personas": ("글쓴이", "시리즈마다 맡은 얼굴이 다릅니다", "모델 뉴스 · 스택 노트 · 기능 탐구 · 팁 · 논문 읽기 담당 소개.", "teal"),
    "og-links": ("오늘의 링크", "오늘의 링크", "모델 · 도구 · 논문 · 인프라에서 볼 만한 링크 모음.", "orange"),
    "og-recipes": ("실전 레시피", "실전 레시피", "자주 하는 구성을 목표 · 준비물 · 단계 · 주의점으로.", "green"),
    "og-calculator": ("API vs 셀프호스팅", "비용 계산기", "API 월 비용과 GPU 셀프호스팅 비용, 손익분기까지.", "orange"),
    "og-explore": ("탐색", "한눈에 보고 비교해서 고르기", "모델 · GPU · STT · 도구 · 레시피 · 계산기.", "teal"),
    "og-glossary": ("용어집", "LLM 용어집", "토큰 · KV 캐시 · 양자화 · RAG를 짧고 쉽게 풀었습니다.", "slate"),
    "og-hello": ("소개", "노트를 시작합니다", "모델 뉴스 · 스택 노트 · 기능 하나씩 · 팁 · 월간 회고.", "teal"),
    "og-model-news-2026-12-12": ("모델 뉴스", "Qwen4가 허브를 점령했다, 그리고 조용히 올라온 모델들", "2026년 12월 12일 · 허깅페이스 모델 소식", "violet"),
    "og-model-news-2026-12-13": ("모델 뉴스", "초안도 검수도 한 번에: 8B 모델이 스스로를 두 배 빠르게 만든 법", "2026년 12월 13일 · ZAYA1.5-8B-Diffusion 외", "violet"),
    "og-stack-news-2026-12-12": ("스택 노트", "스택 노트: 업그레이드 전에 확인할 것 세 가지", "2026년 12월 12일 · 도구 릴리스에서 챙길 변경", "blue"),
    "og-feature-2026-12-12": ("기능 하나씩 · LiteLLM", "한 프로바이더가 죽어도 앱은 안 죽게: LiteLLM 폴백과 쿨다운", "재시도 · 폴백 · 쿨다운을 구분해서 설정하는 법", "pink"),
    "og-tip-2026-12-13-1452": ("팁 · vLLM", "프롬프트 앞머리에 날짜를 넣으면 캐시가 죽는다", "vLLM 프리픽스 캐싱, 순서만 바꿔도 빨라집니다.", "green"),
    "og-tip-2026-12-13-1929": ("팁 · LiteLLM", "모델을 바꿨더니 temperature 때문에 죽는다", "LiteLLM drop_params 한 줄로 파라미터만 빼고 보내기.", "green"),
    "og-nooa-2026-12-14": ("도구 탐구 · NOOA", "메서드 본문이 ...이면 LLM이 채운다: NVIDIA NOOA", "에이전트를 파이썬 클래스 하나로 — 장점과 샌드박스 경고.", "teal"),
    "og-nemotron-cascade-2026-12-14": ("논문 읽기", "섞지 말고 순서대로 가르쳤더니 14B가 선생을 넘었다", "Nemotron-Cascade · Cascade RL, 점수의 조건까지.", "green"),
    "og-stt-compare-2026-12-14": ("비교 분석 · STT", "한국어 STT, 영어 순위를 버리고 다시 골랐다", "Cohere Transcribe 2 · Qwen3-ASR · Whisper · 한국어 CER 기준.", "blue"),
    "og-jeveval-2026-12-14": ("도구 탐구 · DeepEval", "심판에게 점수를 묻지 말고 질문을 쪼개라: DeepEval JevEval", "질문은 사람이, 확률은 Jev가, 점수는 고정된 가중평균으로.", "teal"),
    "og-auto-ontology-2026-12-14": ("도구 탐구 · auto-ontology", "스키마를 프롬프트에 붓지 말고 지도를 만들어라: NVIDIA Auto Ontology", "개념과 데이터 사이의 지도, 초안은 자동으로 인증은 사람이.", "teal"),
}


def font(path, size):
    return ImageFont.truetype(path, size, index=KR)


def wrap(draw, text, fnt, max_width):
    """단어 단위로 줄바꿈하되, 한 단어가 너무 길면 글자 단위로 자릅니다."""
    lines, cur = [], ""
    for word in text.split():
        trial = f"{cur} {word}".strip()
        if draw.textlength(trial, font=fnt) <= max_width:
            cur = trial
            continue
        if cur:
            lines.append(cur)
        while draw.textlength(word, font=fnt) > max_width and len(word) > 1:
            cut = len(word)
            while cut > 1 and draw.textlength(word[:cut], font=fnt) > max_width:
                cut -= 1
            lines.append(word[:cut])
            word = word[cut:]
        cur = word
    if cur:
        lines.append(cur)
    return lines


def render_text(chip, title, subtitle, color, out):
    """다이어그램이 없을 때의 텍스트 카드 (기존 레이아웃)."""
    dark, light = COLORS[color]
    img = Image.new("RGB", (W, H), (251, 251, 253))
    d = ImageDraw.Draw(img, "RGBA")

    # 오른쪽 위 시리즈 색 원형 장식 (은은하게)
    d.ellipse([W - 420, -300, W + 180, 300], fill=light + (255,))
    d.ellipse([W - 260, -190, W + 90, 160], fill=dark + (26,))
    # 왼쪽 포인트 바
    d.rectangle([0, 0, 14, H], fill=dark)

    x = 84
    # 칩
    chip_font = font(FONT_BOLD, 30)
    chip_w = d.textlength(chip, font=chip_font) + 48
    d.rounded_rectangle([x, 64, x + chip_w, 122], radius=29, fill=dark)
    d.text((x + 24, 76), chip, font=chip_font, fill=(255, 255, 255))

    # 제목: 최대 3줄 안에 들어가도록 크기 조절
    max_w = W - x - 84
    sub_lines = wrap(d, subtitle, font(FONT_REG, 32), max_w)[:2] if subtitle else []
    for size in (88, 80, 74, 68, 62, 56, 50):
        title_font = font(FONT_BOLD, size)
        lines = wrap(d, title, title_font, max_w)
        line_h = int(size * 1.22)
        block_h = line_h * len(lines[:3]) + (18 + 44 * len(sub_lines) if sub_lines else 0)
        if len(lines) <= 3 and block_h <= 330:
            break
    # 칩 아래(150)와 하단 브랜드 위(500) 사이 가운데에 배치
    y = 150 + max(0, (350 - block_h) // 2)
    for line in lines[:3]:
        d.text((x, y), line, font=title_font, fill=(29, 29, 31))
        y += line_h

    # 부제
    if sub_lines:
        sub_font = font(FONT_REG, 32)
        y += 18
        for line in sub_lines:
            d.text((x, y), line, font=sub_font, fill=(110, 110, 115))
            y += 44

    # 하단 브랜드
    base = H - 86
    d.line([x, base - 26, W - 84, base - 26], fill=(210, 210, 215), width=2)
    d.rounded_rectangle([x, base, x + 44, base + 44], radius=11, fill=dark)
    for i, wline in enumerate((24, 24, 15)):
        ly = base + 12 + i * 9
        d.line([x + 10, ly, x + 10 + wline, ly], fill=(255, 255, 255), width=4)
    d.text((x + 58, base + 2), "노트", font=font(FONT_BOLD, 34), fill=(29, 29, 31))
    domain = "notes.restatolabs.com"
    dom_font = font(FONT_REG, 28)
    d.text((W - 84 - d.textlength(domain, font=dom_font), base + 6),
           domain, font=dom_font, fill=(134, 134, 139))

    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    img.save(out, optimize=True)
    return out


render = render_text  # 옛 이름 호환


def _load_cairosvg():
    try:
        import cairosvg
        return cairosvg
    except ImportError:
        # PYTHONNOUSERSITE 환경에서도 --user 설치본을 찾습니다.
        user_site = site.getusersitepackages()
        if user_site not in sys.path:
            sys.path.insert(0, user_site)
        try:
            import cairosvg
            return cairosvg
        except ImportError:
            return None


def _render_svg(path, width=1600):
    """SVG를 흰 배경 PNG 이미지로 렌더링합니다. 한글 폰트 치환 포함.

    다이어그램 SVG의 font-family는 애플 시스템 폰트 기준이라 그대로
    렌더링하면 한글이 두부(□)가 됩니다. 렌더링용 사본에서만
    Noto Sans CJK KR로 바꿉니다(원본 SVG는 건드리지 않음).
    애니메이션은 정지 상태(기본값)로 그려집니다.
    """
    cairosvg = _load_cairosvg()
    if cairosvg is None:
        raise RuntimeError(
            "cairosvg가 없습니다: pip3 install --user --break-system-packages cairosvg")
    with open(path, encoding="utf-8") as f:
        svg = f.read()

    def _family(name):
        if "mono" in name:
            return "'Noto Sans Mono CJK KR', monospace"
        return "'Noto Sans CJK KR', sans-serif"

    svg = re.sub(r'(font-family\s*[:=]\s*")([^"]*)(")',
                 lambda m: m.group(1) + _family(m.group(2)) + m.group(3), svg)
    svg = re.sub(r"(font-family\s*:\s*)([^;}\"]+)([;}])",
                 lambda m: m.group(1) + _family(m.group(2)) + m.group(3), svg)
    png = cairosvg.svg2png(bytestring=svg.encode("utf-8"),
                           output_width=width, background_color="white")
    return Image.open(io.BytesIO(png)).convert("RGB")


def _load_diagram(path):
    if path.lower().endswith(".svg"):
        return _render_svg(path)
    img = Image.open(path)
    if getattr(img, "is_animated", False):
        img.seek(0)
    return img.convert("RGB")


def _accent_color(img):
    """다이어그램에서 가장 많이 쓰인 선명한 색을 강조색으로 뽑습니다."""
    buckets = {}
    for r, g, b in img.resize((200, 113)).getdata():
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if s > 0.45 and 0.25 < v < 0.95:
            buckets.setdefault(round(h * 24), []).append((r, g, b))
    if not buckets:
        return COLORS["teal"][0]
    best = max(buckets.values(), key=len)
    return tuple(sum(c[i] for c in best) // len(best) for i in range(3))


def render_diagram(diagram_path, chip, title, out):
    """핵심 다이어그램이 주인공인 OG 카드.

    다이어그램을 흰 여백만 잘라 크게 넣고, 하단 어두운 띠에
    로고·시리즈·제목·도메인을 얹습니다. 띠 위쪽 가는 선과 로고
    배경은 다이어그램의 강조색을 따라갑니다.
    """
    band = 88
    if chip == "노트":
        chip = ""
    dia = _load_diagram(diagram_path)
    accent = _accent_color(dia)

    # 흰 여백 트리밍 (내용이 있는 범위 + 약간의 패딩만 남김)
    mask = dia.convert("L").point(lambda p: 0 if p > 248 else 255)
    bbox = mask.getbbox()
    if bbox:
        pad = 24
        bbox = (max(0, bbox[0] - pad), max(0, bbox[1] - pad),
                min(dia.width, bbox[2] + pad), min(dia.height, bbox[3] + pad))
        dia = dia.crop(bbox)

    img = Image.new("RGB", (W, H), (255, 255, 255))
    box_w, box_h = W - 32, H - band - 20
    scale = min(box_w / dia.width, box_h / dia.height)
    nw, nh = int(dia.width * scale), int(dia.height * scale)
    dia = dia.resize((nw, nh), Image.LANCZOS)
    img.paste(dia, ((W - nw) // 2, 10 + (box_h - nh) // 2))

    d = ImageDraw.Draw(img)
    y0 = H - band
    cy = y0 + band // 2
    d.rectangle([0, y0, W, H], fill=(29, 29, 31))
    d.rectangle([0, y0, W, y0 + 5], fill=accent)

    x = 40
    d.rounded_rectangle([x, cy - 22, x + 44, cy + 22], radius=11, fill=accent)
    for i, wline in enumerate((24, 24, 15)):
        ly = cy - 9 + i * 9
        d.line([x + 10, ly, x + 10 + wline, ly], fill=(255, 255, 255), width=4)
    d.text((x + 58, cy - 26), "노트", font=font(FONT_BOLD, 30),
           fill=(255, 255, 255))
    if chip:
        d.text((x + 58, cy + 10), chip, font=font(FONT_REG, 19),
               fill=(174, 174, 178))

    domain = "notes.restatolabs.com"
    dom_font = font(FONT_REG, 21)
    dom_w = d.textlength(domain, font=dom_font)
    d.text((W - 40 - dom_w, cy - 12), domain, font=dom_font,
           fill=(174, 174, 178))

    brand_w = max(d.textlength("노트", font=font(FONT_BOLD, 30)),
                  d.textlength(chip or "", font=font(FONT_REG, 19)))
    tx = x + 58 + brand_w + 36
    max_w = W - 40 - dom_w - 28 - tx
    title_font = font(FONT_BOLD, 22)
    for size in (34, 31, 28, 25, 22):
        title_font = font(FONT_BOLD, size)
        if d.textlength(title, font=title_font) <= max_w:
            break
    text = title
    while d.textlength(text, font=title_font) > max_w and len(text) > 4:
        text = text[:-2].rstrip() + "…"
    d.text((tx, cy - title_font.size * 0.62), text, font=title_font,
           fill=(255, 255, 255))

    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    img.save(out, optimize=True)
    return out


def extract_post(html_path):
    """글 HTML에서 제목·시리즈(eyebrow)·본문 첫 그림·OG 경로를 뽑습니다."""
    with open(html_path, encoding="utf-8") as f:
        src = f.read()

    def meta(prop):
        m = re.search(rf'property="{prop}" content="([^"]*)"', src)
        return html_lib.unescape(m.group(1)).strip() if m else ""

    title = meta("og:title")
    title = re.sub(r"\s*[·—-]\s*노트$", "", title)
    if not title:
        m = re.search(r"<h1[^>]*>(.*?)</h1>", src, re.S)
        title = re.sub(r"<[^>]+>", "", m.group(1)).strip() if m else ""

    chip = ""
    m = re.search(r'class="eyebrow">([^<]+)', src)
    if m:
        chip = html_lib.unescape(m.group(1)).strip()

    # 본문(article) 첫 그림 = 핵심 다이어그램 (피드 썸네일과 같은 기준)
    diagram = ""
    article = re.search(r"<article\b.*?</article>", src, re.S)
    body = article.group(0) if article else src
    for m in re.finditer(r'<img[^>]+src="(images/[^"?]+\.(?:svg|png|gif|webp))'
                         r'(?:\?[^"]*)?"', body):
        if not os.path.basename(m.group(1)).startswith("og-"):
            diagram = os.path.join(ROOT, m.group(1))
            break

    og = meta("og:image")
    out = os.path.join(ROOT, "images", os.path.basename(og)) if og else ""
    return {"title": title, "chip": chip, "diagram": diagram,
            "subtitle": meta("og:description"), "out": out}


def make_for_html(html_path, out=None):
    """글 HTML 하나에 맞는 OG 카드를 만듭니다. (방식, 출력 경로) 반환."""
    info = extract_post(html_path)
    out = out or info["out"]
    name = os.path.splitext(os.path.basename(out))[0]
    if info["diagram"] and os.path.exists(info["diagram"]):
        try:
            render_diagram(info["diagram"], info["chip"], info["title"], out)
            return "diagram", out
        except Exception as e:  # 렌더링 실패 시 텍스트 카드로 폴백
            print(f"경고: {name} 다이어그램 렌더링 실패({e}), 텍스트 카드로 대체")
    if name in PAGES:
        chip, title, subtitle, color = PAGES[name]
        render_text(chip, title, subtitle, color, out)
    else:
        render_text(info["chip"] or "노트", info["title"],
                    info["subtitle"], "teal", out)
    return "text", out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true",
                    help="모든 글·페이지의 OG 카드 재생성 (다이어그램 우선)")
    ap.add_argument("--html", help="글 HTML 파일 하나에서 제목·다이어그램을 뽑아 생성")
    ap.add_argument("--diagram", help="핵심 다이어그램 SVG/PNG 경로 (직접 지정)")
    ap.add_argument("--title")
    ap.add_argument("--chip", default="노트")
    ap.add_argument("--subtitle", default="")
    ap.add_argument("--color", default="teal", choices=sorted(COLORS))
    ap.add_argument("--out")
    args = ap.parse_args()

    if args.all:
        counts = {"diagram": 0, "text": 0}
        done = set()
        for html_path in sorted(glob.glob(os.path.join(ROOT, "*.html"))):
            info = extract_post(html_path)
            if not info["out"]:
                continue
            mode, out = make_for_html(html_path)
            counts[mode] += 1
            done.add(os.path.basename(out))
            print(f"wrote [{mode}]", out)
        # 글 HTML이 없는 공용 카드(og-default 등)는 PAGES 표로 생성
        for name, (chip, title, subtitle, color) in PAGES.items():
            if f"{name}.png" in done:
                continue
            out = os.path.join(ROOT, "images", f"{name}.png")
            render_text(chip, title, subtitle, color, out)
            counts["text"] += 1
            print("wrote [text]", out)
        print(f"완료: 다이어그램 {counts['diagram']}장, "
              f"텍스트 폴백 {counts['text']}장")
    elif args.html:
        mode, out = make_for_html(args.html, args.out)
        print(f"wrote [{mode}]", out)
    elif args.title and args.out:
        # --out이 og-<글파일명>.png이고 글 HTML이 있으면 다이어그램 자동 탐색
        diagram = args.diagram
        if not diagram:
            base = os.path.splitext(os.path.basename(args.out))[0]
            if base.startswith("og-"):
                html_path = os.path.join(ROOT, base[3:] + ".html")
                if os.path.exists(html_path):
                    diagram = extract_post(html_path)["diagram"]
        if diagram and os.path.exists(diagram):
            try:
                render_diagram(diagram, args.chip, args.title, args.out)
                print("wrote [diagram]", args.out)
                return
            except Exception as e:
                print(f"경고: 다이어그램 렌더링 실패({e}), 텍스트 카드로 대체")
        render_text(args.chip, args.title, args.subtitle, args.color, args.out)
        print("wrote [text]", args.out)
    else:
        ap.error("--all, --html, 또는 --title/--out 이 필요합니다")


if __name__ == "__main__":
    main()
