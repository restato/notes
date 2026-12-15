#!/usr/bin/env python3
"""애니메이션 다이어그램 SVG를 GIF로 변환합니다.

블로그 다이어그램의 움직임은 두 가지뿐입니다.
- CSS keyframes: 흐름 토큰의 translate/opacity, 막대의 scaleX reveal
- SMIL animateMotion/animate: 경로를 따라가는 토큰과 opacity

브라우저 없이, 시각 t에서의 transform/opacity를 직접 계산해 정적 SVG로
바꾼 뒤 cairosvg로 프레임 PNG를 렌더링하고 GIF로 묶습니다.
data-motion-mode가 loop/reveal인 SVG만 대상입니다.

사용법:
  python3 scripts/make_gif.py images/<다이어그램>.svg [더...]
  python3 scripts/make_gif.py --all          # images/의 애니메이션 전부
  python3 scripts/make_gif.py images/x.svg --mp4 /tmp/x.mp4   # Threads용 MP4도

출력은 같은 이름의 .gif (800x450). reveal은 끝난 뒤 1.5초 멈춰 있다가
처음부터 다시 돕니다. 파일이 2MB를 넘으면 fps를 낮춰 다시 만듭니다.

Threads는 GIF 첨부를 받지 않으므로(JPEG/PNG/WebP/MP4/MOV만), 공유할 때는
--mp4로 만든 MP4에 OG PNG를 cover로 붙여 --media-item으로 첨부합니다.
"""

import argparse
import copy
import io
import math
import os
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", NS)

EASINGS = {
    "linear": (0.0, 0.0, 1.0, 1.0),
    "ease": (0.25, 0.1, 0.25, 1.0),
    "ease-in": (0.42, 0.0, 1.0, 1.0),
    "ease-out": (0.0, 0.0, 0.58, 1.0),
    "ease-in-out": (0.42, 0.0, 0.58, 1.0),
}


def _load_cairosvg():
    try:
        import cairosvg
        return cairosvg
    except ImportError:
        import site
        user_site = site.getusersitepackages()
        if user_site not in sys.path:
            sys.path.insert(0, user_site)
        import cairosvg
        return cairosvg


def bezier_ease(p, x):
    """cubic-bezier(p) 이징을 x(시간 비율)에서 평가합니다."""
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    x1, y1, x2, y2 = p
    lo, hi = 0.0, 1.0
    for _ in range(40):
        t = (lo + hi) / 2
        bx = 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t ** 2 * x2 + t ** 3
        if bx < x:
            lo = t
        else:
            hi = t
    t = (lo + hi) / 2
    return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t ** 2 * y2 + t ** 3


def parse_time(s):
    s = s.strip()
    if s.endswith("ms"):
        return float(s[:-2]) / 1000
    return float(s.rstrip("s"))


def parse_transform(s):
    """transform 문자열을 (tx, ty, scale_x)로 바꿉니다."""
    tx = ty = 0.0
    sx = 1.0
    for name, args in re.findall(r"(translateX|translateY|translate|scaleX|scale)\(([^)]*)\)", s):
        nums = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", args)]
        if name == "translateX":
            tx = nums[0]
        elif name == "translateY":
            ty = nums[0]
        elif name == "translate":
            tx = nums[0]
            ty = nums[1] if len(nums) > 1 else 0.0
        elif name == "scaleX":
            sx = nums[0]
        elif name == "scale":
            sx = nums[0]
    return tx, ty, sx


class CssAnimation:
    def __init__(self, name, duration, easing, infinite, fill_both, delay, keyframes):
        self.name = name
        self.duration = duration
        self.easing = easing
        self.infinite = infinite
        self.fill_both = fill_both
        self.delay = delay
        # keyframes: [(비율, {속성: 값})] — 속성은 tx/ty/sx/opacity
        self.keyframes = keyframes

    def end(self):
        return self.delay + self.duration

    def value_at(self, t):
        """시각 t의 (tx, ty, sx, opacity)."""
        local = t - self.delay
        if local < 0:
            frac = 0.0 if self.fill_both else None
        elif self.infinite:
            frac = (local % self.duration) / self.duration
        elif local >= self.duration:
            frac = 1.0
        else:
            frac = local / self.duration
        if frac is None:
            return 0.0, 0.0, 1.0, 1.0
        defaults = {"tx": 0.0, "ty": 0.0, "sx": 1.0, "opacity": 1.0}
        out = {}
        for prop, default in defaults.items():
            stops = [(f, props[prop]) for f, props in self.keyframes if prop in props]
            if not stops:
                out[prop] = default
                continue
            if stops[0][0] > 0:
                stops.insert(0, (0.0, default))
            if stops[-1][0] < 1:
                stops.append((1.0, default))
            for (f0, v0), (f1, v1) in zip(stops, stops[1:]):
                if f0 <= frac <= f1:
                    seg = 0.0 if f1 == f0 else (frac - f0) / (f1 - f0)
                    out[prop] = v0 + (v1 - v0) * bezier_ease(self.easing, seg)
                    break
            else:
                out[prop] = stops[-1][1]
        return out["tx"], out["ty"], out["sx"], out["opacity"]


def parse_css(svg_text):
    """<style>에서 클래스별 애니메이션과 keyframes를 뽑습니다.

    반환: {클래스명: (애니메이션 dict, transform-origin 문자열 or None, transform-box)}
    """
    style_match = re.search(r"<style>(.*?)</style>", svg_text, re.S)
    if not style_match:
        return {}
    css = style_match.group(1)
    css = re.sub(r"@media[^{]*\{(?:[^{}]|\{[^{}]*\})*\}", "", css)
    variables = dict(re.findall(r"(--[\w-]+):\s*([^;}]+)", css))

    def resolve(v):
        m = re.fullmatch(r"var\((--[\w-]+)\)", v.strip())
        return variables.get(m.group(1), v) if m else v

    keyframes = {}
    for name, body in re.findall(r"@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}", css):
        stops = []
        for selectors, decls in re.findall(r"([^{}]+)\{([^{}]*)\}", body):
            props = {}
            for decl in decls.split(";"):
                if ":" not in decl:
                    continue
                key, val = decl.split(":", 1)
                key, val = key.strip(), val.strip()
                if key == "transform":
                    tx, ty, sx = parse_transform(val)
                    props.update(tx=tx, ty=ty, sx=sx)
                elif key == "opacity":
                    props["opacity"] = float(val)
            for sel in selectors.split(","):
                sel = sel.strip()
                frac = 0.0 if sel == "from" else 1.0 if sel == "to" else float(sel.rstrip("%")) / 100
                stops.append((frac, dict(props)))
        keyframes[name] = sorted(stops)

    classes = {}
    css_no_kf = re.sub(r"@keyframes\s+[\w-]+\s*\{(?:[^{}]|\{[^{}]*\})*\}", "", css)
    for selector, decls in re.findall(r"([^{}]+)\{([^{}]*)\}", css_no_kf):
        selector = selector.strip()
        if not selector.startswith("."):
            continue
        entry = classes.setdefault(selector[1:], {})
        for decl in decls.split(";"):
            if ":" not in decl:
                continue
            key, val = decl.split(":", 1)
            key, val = key.strip(), val.strip()
            if key == "animation":
                parts = val.split()
                name = parts[0]
                duration = parse_time(parts[1])
                easing_raw = resolve(" ".join(parts[2:-1]) if len(parts) > 3 else parts[2])
                m = re.match(r"cubic-bezier\(([^)]*)\)", easing_raw)
                easing = tuple(float(v) for v in m.group(1).split(",")) if m else EASINGS[easing_raw]
                entry["animation"] = CssAnimation(
                    name, duration, easing,
                    infinite="infinite" in parts,
                    fill_both="both" in parts or "forwards" in parts,
                    delay=0.0,
                    keyframes=keyframes[name],
                )
            elif key == "animation-delay":
                entry["delay"] = parse_time(val)
            elif key == "transform-origin":
                entry["origin"] = val
            elif key == "transform-box":
                entry["transform_box"] = val
    return classes


def parse_path_points(path):
    """M/H/V/L(절대·상대) 경로를 점 목록으로 바꿉니다."""
    tokens = re.findall(r"[MHVLmhvl]|-?\d+(?:\.\d+)?", path)
    points = []
    x = y = 0.0
    cmd = None
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if tok.isalpha():
            cmd = tok
            i += 1
            continue
        if cmd in "MmLl":
            nx, ny = float(tokens[i]), float(tokens[i + 1])
            i += 2
            if cmd.islower():
                nx, ny = x + nx, y + ny
            x, y = nx, ny
            if cmd in "Mm":
                cmd = "L" if cmd == "M" else "l"
        elif cmd in "Hh":
            nx = float(tokens[i])
            i += 1
            x = x + nx if cmd == "h" else nx
        elif cmd in "Vv":
            ny = float(tokens[i])
            i += 1
            y = y + ny if cmd == "v" else ny
        points.append((x, y))
    return points


def smil_value(children, t):
    """SMIL 자식 목록 [(태그, 속성)]의 시각 t (tx, ty, opacity)."""
    tx = ty = 0.0
    opacity = 1.0
    for tag, child in children:
        dur = parse_time(child.get("dur", "5s"))
        frac = (t % dur) / dur
        if tag == "animateMotion":
            points = parse_path_points(child.get("path", ""))
            lengths = [0.0]
            for (x0, y0), (x1, y1) in zip(points, points[1:]):
                lengths.append(lengths[-1] + math.hypot(x1 - x0, y1 - y0))
            total = lengths[-1] or 1.0
            key_points = [float(v) for v in child.get("keyPoints", "0;1").split(";")]
            key_times = [float(v) for v in child.get("keyTimes", "0;1").split(";")]
            dist_frac = key_points[-1]
            for (t0, p0), (t1, p1) in zip(zip(key_times, key_points), zip(key_times[1:], key_points[1:])):
                if t0 <= frac <= t1:
                    seg = 0.0 if t1 == t0 else (frac - t0) / (t1 - t0)
                    dist_frac = p0 + (p1 - p0) * seg
                    break
            dist = dist_frac * total
            for (x0, y0), (x1, y1), l0, l1 in zip(points, points[1:], lengths, lengths[1:]):
                if l0 <= dist <= l1:
                    seg = 0.0 if l1 == l0 else (dist - l0) / (l1 - l0)
                    tx, ty = x0 + (x1 - x0) * seg, y0 + (y1 - y0) * seg
                    break
            else:
                tx, ty = points[-1]
        elif tag == "animate" and child.get("attributeName") == "opacity":
            values = [float(v) for v in child.get("values", "1").split(";")]
            key_times = [float(v) for v in child.get("keyTimes", "0;1").split(";")]
            opacity = values[-1]
            for (t0, v0), (t1, v1) in zip(zip(key_times, values), zip(key_times[1:], values[1:])):
                if t0 <= frac <= t1:
                    seg = 0.0 if t1 == t0 else (frac - t0) / (t1 - t0)
                    opacity = v0 + (v1 - v0) * seg
                    break
    return tx, ty, opacity


def origin_xy(el, entry):
    origin = entry.get("origin")
    inline = re.search(r"transform-origin:\s*([^;]+)", el.get("style", ""))
    if inline:
        origin = inline.group(1).strip()
    if origin:
        nums = re.findall(r"-?\d+(?:\.\d+)?", origin)
        if len(nums) >= 2:
            return float(nums[0]), float(nums[1])
        if "left" in origin:  # transform-box: fill-box; left center
            return float(el.get("x", 0)), float(el.get("y", 0)) + float(el.get("height", 0)) / 2
    return 0.0, 0.0


def build(svg_path):
    """(프레임 SVG 문자열을 만드는 함수, 전체 길이 초, 모드)를 반환합니다."""
    text = open(svg_path, encoding="utf-8").read()
    mode_match = re.search(r'data-motion-mode="(\w+)"', text)
    mode = mode_match.group(1) if mode_match else "none"
    classes = parse_css(text)
    tree = ET.parse(svg_path)
    root = tree.getroot()

    animated = []  # (요소, 종류, 데이터)
    total = 0.0
    for el in root.iter():
        el_classes = (el.get("class") or "").split()
        for cls in el_classes:
            entry = classes.get(cls)
            if entry and "animation" in entry:
                anim = copy.copy(entry["animation"])
                delay = entry.get("delay", 0.0)
                inline = re.search(r"animation-delay:\s*([\d.]+)s", el.get("style", ""))
                if inline:
                    delay = float(inline.group(1))
                # 같은 클래스의 다른 요소(막대 등)는 지연만 다를 수 있어
                # 클래스 지연(.bar2)은 그 클래스를 함께 가진 요소에만 적용
                for other in el_classes:
                    if other != cls and "delay" in classes.get(other, {}):
                        delay = classes[other]["delay"]
                anim.delay = delay
                animated.append((el, "css", (anim, origin_xy(el, entry))))
                total = max(total, anim.duration if anim.infinite else anim.end())
                break
        smil_children = [(c.tag.rsplit("}", 1)[-1], dict(c.attrib)) for c in el
                         if c.tag.rsplit("}", 1)[-1] in ("animateMotion", "animate")]
        if smil_children:
            animated.append((el, "smil", smil_children))
            for c in el:
                total = max(total, parse_time(c.get("dur", "5s")))

    # style과 SMIL 요소는 정적 프레임에서 제거 (cairosvg가 애니메이션을 모름)
    for parent in root.iter():
        for child in list(parent):
            if child.tag.rsplit("}", 1)[-1] in ("style", "animateMotion", "animate"):
                parent.remove(child)

    if mode == "reveal":
        total += 1.5  # 끝난 상태를 잠깐 보여주고 다시 시작

    def frame_svg(t):
        for el, kind, data in animated:
            if kind == "css":
                anim, (ox, oy) = data
                tx, ty, sx, opacity = anim.value_at(t)
                transform = f"translate({tx:.2f} {ty:.2f})"
                if sx != 1.0:
                    transform += f" translate({ox:.2f} {oy:.2f}) scale({sx:.4f} 1) translate({-ox:.2f} {-oy:.2f})"
            else:
                tx, ty, opacity = smil_value(data, t)
                transform = f"translate({tx:.2f} {ty:.2f})"
            el.set("transform", transform)
            el.set("opacity", f"{opacity:.3f}")
        return ET.tostring(root, encoding="unicode")

    return frame_svg, total, mode


def render_frames(svg_path, fps=8, width=800):
    from PIL import Image
    cairosvg = _load_cairosvg()
    frame_svg, total, mode = build(svg_path)
    height = round(width * 675 / 1200)
    count = max(2, round(total * fps))
    frames = []
    for i in range(count):
        png = cairosvg.svg2png(bytestring=frame_svg(i / fps).encode(),
                                output_width=width, output_height=height)
        frames.append(Image.open(io.BytesIO(png)).convert("RGB"))
    return frames, total, mode


def save_gif(frames, out_path, fps):
    """ffmpeg 팔레트 최적화(diff)로 저장합니다. 없으면 PIL 폴백."""
    import shutil
    if shutil.which("ffmpeg"):
        with tempfile.TemporaryDirectory() as tmp:
            for i, frame in enumerate(frames):
                frame.save(os.path.join(tmp, f"{i:04d}.png"))
            subprocess.run(
                ["ffmpeg", "-y", "-v", "error", "-framerate", str(fps),
                 "-i", os.path.join(tmp, "%04d.png"),
                 "-vf", "split[a][b];[a]palettegen=stats_mode=diff[p];"
                        "[b][p]paletteuse=dither=none",
                 "-loop", "0", out_path],
                check=True)
    else:
        frames[0].save(out_path, save_all=True, append_images=frames[1:],
                       duration=round(1000 / fps), loop=0, optimize=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("svgs", nargs="*", help="변환할 SVG 경로")
    parser.add_argument("--all", action="store_true",
                        help="images/의 loop/reveal 다이어그램 전부")
    parser.add_argument("--fps", type=int, default=8)
    parser.add_argument("--mp4", help="Threads 첨부용 MP4도 이 경로에 생성 (SVG 1개일 때)")
    args = parser.parse_args()

    paths = list(args.svgs)
    if args.all:
        images = os.path.join(ROOT, "images")
        for name in sorted(os.listdir(images)):
            if not name.endswith(".svg"):
                continue
            text = open(os.path.join(images, name), encoding="utf-8").read()
            if re.search(r'data-motion-mode="(loop|reveal)"', text):
                paths.append(os.path.join(images, name))
    if not paths:
        parser.error("SVG 경로를 주거나 --all을 쓰세요")

    for path in paths:
        out = os.path.splitext(path)[0] + ".gif"
        fps = args.fps
        while True:
            frames, total, mode = render_frames(path, fps=fps)
            save_gif(frames, out, fps)
            size = os.path.getsize(out)
            if size <= 2 * 1024 * 1024 or fps <= 4:
                break
            fps -= 2
        print(f"{os.path.basename(out)}  {mode} {total:.1f}s {len(frames)}프레임 "
              f"{fps}fps {size / 1024:.0f}KB")
        if args.mp4:
            with tempfile.TemporaryDirectory() as tmp:
                for i, frame in enumerate(frames):
                    frame.save(os.path.join(tmp, f"{i:04d}.png"))
                subprocess.run(
                    ["ffmpeg", "-y", "-v", "error", "-framerate", str(fps),
                     "-i", os.path.join(tmp, "%04d.png"),
                     "-c:v", "libx264", "-pix_fmt", "yuv420p",
                     "-movflags", "+faststart", args.mp4],
                    check=True)
            print(f"{args.mp4}  {os.path.getsize(args.mp4) / 1024:.0f}KB")


if __name__ == "__main__":
    main()
