"""
Генератор neon-скетчей для всех моделей AutoEvoFlow.

Читает: frontend/public/data/gallery/*.json
Пишет: frontend/public/images/sketches/[slug].png (640px wide)

Запуск:
  python generate-sketches.py               # все модели
  python generate-sketches.py --slug bmw-m1 # одна модель
  python generate-sketches.py --limit 20    # первые 20
  python generate-sketches.py --force       # перезаписать существующие

Требования: pip install pillow numpy
"""
import argparse
import json
import pathlib
import sys
import time
import urllib.request
from io import BytesIO

from PIL import Image, ImageEnhance, ImageFilter
import numpy as np

# ── Пути ─────────────────────────────────────────────────────────────────────
ROOT = pathlib.Path(__file__).parent
GALLERY_DIR = ROOT / "frontend/public/data/gallery"
OUT_DIR     = ROOT / "frontend/public/images/sketches"
CACHE_DIR   = ROOT / ".sketch-cache"

OUT_DIR.mkdir(parents=True, exist_ok=True)
CACHE_DIR.mkdir(parents=True, exist_ok=True)

# ── HTTP ──────────────────────────────────────────────────────────────────────
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0",
    "Referer":    "https://en.wikipedia.org/",
}
RATE_LIMIT = 1.2  # сек между запросами к Wikimedia

# ── Цвета марок ──────────────────────────────────────────────────────────────
BRAND_COLORS = {
    "bmw":         (0, 160, 255),
    "mercedes":    (180, 180, 180),
    "audi":        (200, 20, 20),
    "porsche":     (160, 100, 0),
    "volkswagen":  (20, 100, 200),
    "vw":          (20, 100, 200),
    "ferrari":     (220, 30, 30),
    "lamborghini": (220, 180, 0),
    "maserati":    (20, 80, 180),
    "alfa":        (200, 20, 20),
    "fiat":        (0, 100, 200),
    "lancia":      (0, 80, 180),
    "pagani":      (0, 220, 180),
    "bugatti":     (120, 0, 220),
    "toyota":      (200, 20, 20),
    "honda":       (220, 20, 60),
    "nissan":      (180, 60, 0),
    "mazda":       (200, 20, 20),
    "subaru":      (0, 60, 160),
    "mitsubishi":  (180, 0, 0),
    "lexus":       (0, 100, 180),
    "acura":       (200, 20, 20),
    "infiniti":    (0, 80, 160),
    "ford":        (0, 80, 180),
    "chevrolet":   (200, 150, 0),
    "cadillac":    (120, 90, 0),
    "dodge":       (200, 20, 20),
    "jeep":        (60, 120, 0),
    "lincoln":     (100, 80, 0),
    "chrysler":    (0, 60, 180),
    "buick":       (0, 80, 120),
    "pontiac":     (200, 60, 0),
    "rolls":       (160, 130, 0),
    "bentley":     (0, 100, 60),
    "jaguar":      (0, 120, 60),
    "aston":       (0, 60, 120),
    "land":        (60, 100, 0),
    "range":       (60, 100, 0),
    "mclaren":     (255, 100, 0),
    "lotus":       (0, 180, 0),
    "mini":        (0, 120, 200),
    "renault":     (220, 220, 0),
    "peugeot":     (0, 80, 160),
    "citroen":     (0, 150, 220),
    "ds":          (140, 100, 0),
    "alpine":      (0, 60, 200),
    "bugatti":     (100, 0, 200),
    "volvo":       (0, 60, 160),
    "saab":        (0, 80, 160),
    "koenigsegg":  (0, 180, 220),
    "hyundai":     (0, 60, 160),
    "kia":         (200, 20, 20),
    "genesis":     (80, 60, 0),
    "lada":        (180, 60, 0),
    "gaz":         (0, 120, 60),
    "uaz":         (60, 120, 0),
    "zaz":         (180, 100, 0),
    "moskvich":    (0, 100, 160),
    "pobeda":      (0, 80, 60),
    "zil":         (0, 60, 120),
}

DEFAULT_COLOR = (120, 120, 140)


def brand_color(slug: str) -> tuple:
    slug_lower = slug.lower()
    for brand, color in BRAND_COLORS.items():
        if slug_lower.startswith(brand) or f"-{brand}-" in slug_lower or f"-{brand}" in slug_lower:
            return color
    return DEFAULT_COLOR


# ── Выбор лучшего фото ───────────────────────────────────────────────────────

# Ракурс 3/4 — наиболее выразительный для скетча
THREEQUARTER_KEYWORDS = [
    "front left", "front right", "front_left", "front_right",
    "frontleft", "frontright", "three quarter", "three-quarter",
    "three_quarter", "3/4", "3-4", "3_4",
    "fl ", " fl_", "_fl_", "fr ", " fr_", "_fr_",
]
FRONT_KEYWORDS = ["front", "_front", "front_", "front-", "-front"]
REAR_KEYWORDS  = [
    "rear", "back", "behind", "_rear", "rear_", "-rear", "rear-",
    "rl ", " rl_", "_rl_", "rr ", " rr_", "_rr_",
]


def _angle_score(title: str) -> int:
    """Возвращает приоритет ракурса: 3 = 3/4 фронт, 2 = фронт, 1 = нейтральный, 0 = задний."""
    t = title.lower()
    if any(k in t for k in REAR_KEYWORDS):
        return 0
    if any(k in t for k in THREEQUARTER_KEYWORDS):
        return 3
    if any(k in t for k in FRONT_KEYWORDS):
        return 2
    return 1


def pick_best_image(images: list) -> dict:
    """Выбирает фото с лучшим ракурсом 3/4 спереди.

    Приоритет: 3/4 фронт > фронт > нейтральный > задний.
    Внутри одного уровня — соотношение ближе к 1.8:1 (типичный 3/4-снимок).
    """
    if not images:
        return None

    def sort_key(img):
        angle = _angle_score(img.get("title", ""))
        w, h = img.get("w", 1280), img.get("h", 720)
        ratio = w / max(h, 1)
        ratio_penalty = abs(ratio - 1.8)  # 1.8:1 — идеальный 3/4-ракурс
        return (-angle, ratio_penalty)   # сначала лучший угол, потом ближе к 1.8:1

    ranked = sorted(images, key=sort_key)
    # Если лучшее — задний ракурс, всё же берём первое из не-задних (или первое вообще)
    best = ranked[0]
    if _angle_score(best.get("title", "")) == 0:
        non_rear = [img for img in images if _angle_score(img.get("title", "")) > 0]
        return non_rear[0] if non_rear else images[0]
    return best


# ── Алгоритм скетча ──────────────────────────────────────────────────────────

def make_neon_sketch(img_pil: Image.Image, color_rgb: tuple) -> Image.Image:
    r, g, b = color_rgb
    gray = img_pil.convert("L")
    gray = ImageEnhance.Contrast(gray).enhance(2.0)
    edges = gray.filter(ImageFilter.FIND_EDGES)
    edges = ImageEnhance.Brightness(edges).enhance(4.0)
    edges = ImageEnhance.Contrast(edges).enhance(5.0)
    e = np.array(edges, dtype=np.float64)
    mx = e.max()
    if mx > 0:
        e = e / mx
    e = np.power(e, 0.5)
    e_255 = np.clip(e * 255, 0, 255)
    ch_r = np.clip(e_255 * r / 255, 0, 255).astype(np.uint8)
    ch_g = np.clip(e_255 * g / 255, 0, 255).astype(np.uint8)
    ch_b = np.clip(e_255 * b / 255, 0, 255).astype(np.uint8)
    sharp = Image.fromarray(np.stack([ch_r, ch_g, ch_b], axis=-1), "RGB")
    glow = sharp.filter(ImageFilter.GaussianBlur(radius=5))
    s  = np.array(sharp, dtype=np.float64) / 255
    gw = np.array(glow,  dtype=np.float64) / 255
    screen = 1 - (1 - s) * (1 - gw)
    result = np.clip(screen * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(result, "RGB")


def prepare_crop(img: Image.Image) -> Image.Image:
    """Убираем нижние 20% (земля/асфальт)."""
    w, h = img.size
    return img.crop((0, 0, w, int(h * 0.80)))


def save_sketch(sketch: Image.Image, out_path: pathlib.Path, max_width: int = 640):
    w, h = sketch.size
    if w > max_width:
        sketch = sketch.resize((max_width, int(h * max_width / w)), Image.LANCZOS)
    sketch.save(out_path, "PNG", optimize=True)


# ── Загрузка ──────────────────────────────────────────────────────────────────

def download_image(url: str, cache_path: pathlib.Path) -> Image.Image:
    if cache_path.exists() and cache_path.stat().st_size > 20_000:
        return Image.open(cache_path)
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = resp.read()
    cache_path.write_bytes(data)
    time.sleep(RATE_LIMIT)
    return Image.open(BytesIO(data))


# ── Основной цикл ─────────────────────────────────────────────────────────────

def process_one(slug: str, force: bool = False) -> str:
    """Обрабатывает одну модель. Возвращает статус: 'ok' | 'skip' | 'error:<msg>'"""
    out_path = OUT_DIR / f"{slug}.png"
    if out_path.exists() and not force:
        return "skip"

    gallery_path = GALLERY_DIR / f"{slug}.json"
    if not gallery_path.exists():
        return "error:no gallery file"

    data = json.loads(gallery_path.read_text("utf-8"))
    images = data.get("images", [])
    if not images:
        return "error:no images"

    best = pick_best_image(images)
    url = best.get("url")
    if not url:
        return "error:no url"

    # Кэш-путь: используем id фото
    img_id = best.get("id", slug).replace("/", "_")
    cache_path = CACHE_DIR / f"{img_id}.jpg"

    try:
        img = download_image(url, cache_path)
    except Exception as ex:
        return f"error:download:{ex}"

    img = img.convert("RGB")
    img = prepare_crop(img)

    color = brand_color(slug)
    try:
        sketch = make_neon_sketch(img, color)
    except Exception as ex:
        return f"error:sketch:{ex}"

    save_sketch(sketch, out_path)
    return "ok"


def main():
    parser = argparse.ArgumentParser(description="Generate neon sketches for AutoEvoFlow models")
    parser.add_argument("--slug",  help="Process single model by slug")
    parser.add_argument("--limit", type=int, help="Max models to process")
    parser.add_argument("--force", action="store_true", help="Overwrite existing sketches")
    parser.add_argument("--dry-run", action="store_true", help="Show what would be processed, no downloads")
    args = parser.parse_args()

    if args.slug:
        slugs = [args.slug]
    else:
        slugs = sorted(p.stem for p in GALLERY_DIR.glob("*.json"))

    if args.limit:
        slugs = slugs[:args.limit]

    total = len(slugs)
    ok = skip = errors = 0

    print(f"AutoEvoFlow Sketch Generator — {total} моделей")
    print(f"Output: {OUT_DIR}")
    print()

    for i, slug in enumerate(slugs, 1):
        out_path = OUT_DIR / f"{slug}.png"
        prefix = f"[{i:3d}/{total}]"

        if args.dry_run:
            exists = "✓" if out_path.exists() else "·"
            print(f"{prefix} {exists} {slug}")
            continue

        status = process_one(slug, force=args.force)

        if status == "skip":
            skip += 1
            if i % 50 == 0:
                print(f"{prefix} ... (пропущено {skip} уже готовых)")
        elif status == "ok":
            ok += 1
            color = brand_color(slug)
            print(f"{prefix} OK  {slug}  rgb{color}")
        else:
            errors += 1
            print(f"{prefix} ERR {slug}: {status}", file=sys.stderr)

    print()
    print(f"Готово: {ok} новых, {skip} пропущено, {errors} ошибок")


if __name__ == "__main__":
    main()
