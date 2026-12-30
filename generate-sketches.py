"""
Генератор neon-скетчей для всех моделей AutoEvoFlow.

Читает: frontend/public/data/gallery/*.json
Пишет: frontend/public/images/sketches/[slug].png (640px wide)
Создаёт gallery JSON если его нет (поиск на Wikimedia Commons).

Запуск:
  python generate-sketches.py               # все модели
  python generate-sketches.py --slug bmw-m1 # одна модель
  python generate-sketches.py --limit 20    # первые 20
  python generate-sketches.py --force       # перезаписать существующие
  python generate-sketches.py --no-search   # не искать фото если нет gallery

Требования: pip install pillow numpy
"""
import argparse
import datetime
import hashlib
import json
import pathlib
import re
import sys
import time
import urllib.parse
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
    "User-Agent": "AutoEvoFlow/1.0 (https://autoevo.agc-flow.online; gallery-bot)",
    "Referer":    "https://en.wikipedia.org/",
}
RATE_LIMIT = 1.5  # сек между запросами к Wikimedia

# ── Wikimedia Commons поиск ───────────────────────────────────────────────────
WIKIMEDIA_API = "https://commons.wikimedia.org/w/api.php"
ALLOWED_LICENSE_KEYS = ("cc by", "cc-by", "cc0", "public domain")


def slug_to_name(slug: str) -> str:
    """'toyota-camry-v90' → 'Toyota Camry V90' (3 буквы и меньше — CAPS)"""
    return " ".join(
        w.upper() if len(w) <= 3 else w.capitalize()
        for w in slug.replace("-", " ").split()
    )


def _api_get(params: dict) -> dict:
    url = WIKIMEDIA_API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read())


def search_commons_images(slug: str, max_results: int = 20) -> list:
    """Ищет CC BY/SA фото на Wikimedia Commons.

    Шаг 1 — allimages по префиксу названия (получаем имена файлов).
    Шаг 2 — imageinfo batch (получаем thumburl 1280px + extmetadata).
    Возвращает список в формате gallery JSON (совместим с fill-gallery-commons.js).
    """
    name = slug_to_name(slug)
    name_parts = name.split(maxsplit=1)
    gen_label = name_parts[1] if len(name_parts) > 1 else name_parts[0]

    # Шаг 1: список имён файлов через allimages
    raw = _api_get({
        "action": "query", "list": "allimages", "format": "json",
        "aifrom": name, "ailimit": max_results,
        "aiprop": "url",
    })
    time.sleep(0.5)

    all_imgs = raw.get("query", {}).get("allimages", [])
    # Фильтр: имя файла должно содержать все слова названия
    name_words = name.lower().split()
    file_names = []
    for img in all_imgs:
        fn = img.get("name", "")
        if all(w in fn.lower() for w in name_words):
            file_names.append("File:" + fn)
    if not file_names:
        file_names = ["File:" + img.get("name", "") for img in all_imgs]
    if not file_names:
        return []

    # Шаг 2: imageinfo batch — thumburl + метаданные
    info = _api_get({
        "action": "query", "format": "json",
        "titles": "|".join(file_names[:20]),
        "prop": "imageinfo",
        "iiprop": "url|size|extmetadata",
        "iiurlwidth": "1280",
    })
    time.sleep(0.5)

    images = []
    for page in info.get("query", {}).get("pages", {}).values():
        ii = (page.get("imageinfo") or [{}])[0]
        if not ii:
            continue

        meta = ii.get("extmetadata", {})
        lic = meta.get("LicenseShortName", {}).get("value", "").lower()
        if not any(k in lic for k in ALLOWED_LICENSE_KEYS):
            continue

        thumb_url = ii.get("thumburl", "")
        if not thumb_url:
            continue

        w = ii.get("thumbwidth") or 0
        h = ii.get("thumbheight") or 0
        if not w or not h:
            continue

        raw_title = page.get("title", "File:").replace("File:", "")
        title = re.sub(r"\.[a-z]{2,4}$", "", raw_title.replace("_", " "), flags=re.IGNORECASE)
        page_url = (
            "https://commons.wikimedia.org/wiki/"
            + urllib.parse.quote(page["title"].replace(" ", "_"), safe=":/")
        )
        artist = re.sub(r"<[^>]+>", "", meta.get("Artist", {}).get("value", "")).strip() or "Unknown"
        lic_full = meta.get("LicenseShortName", {}).get("value", "")
        lic_url  = meta.get("LicenseUrl", {}).get("value", "")
        img_id   = "commons-" + hashlib.md5(page_url.encode()).hexdigest()[:12]

        images.append({
            "id":       img_id,
            "gen":      slug,
            "genLabel": gen_label,
            "url":      thumb_url,
            "full":     ii.get("url", ""),
            "w":        w,
            "h":        h,
            "title":    title,
            "credit":   {
                "author":     artist,
                "license":    lic_full,
                "licenseUrl": lic_url,
                "pageUrl":    page_url,
            },
        })

    return images


def create_gallery_json(slug: str, images: list) -> pathlib.Path:
    """Создаёт gallery JSON в том же формате что fill-gallery-commons.js."""
    gallery_path = GALLERY_DIR / f"{slug}.json"
    data = {
        "v":           1,
        "slug":        slug,
        "generatedAt": datetime.datetime.utcnow().isoformat() + "Z",
        "images":      images,
    }
    gallery_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return gallery_path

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

# Интерьерные снимки — исключаем
INTERIOR_KEYWORDS = [
    "interior", "cockpit", "dashboard", "inside", "cabin",
    "steering", "wheel", "seat", "instrument", "console",
    "салон", "интерьер", "руль",
]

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
    """Возвращает приоритет ракурса: 3=3/4 фронт, 2=фронт, 1=нейтральный, 0=задний/-1=интерьер."""
    t = title.lower()
    if any(k in t for k in INTERIOR_KEYWORDS):
        return -1  # хуже заднего
    if any(k in t for k in REAR_KEYWORDS):
        return 0
    if any(k in t for k in THREEQUARTER_KEYWORDS):
        return 3
    if any(k in t for k in FRONT_KEYWORDS):
        return 2
    return 1


def _visual_exterior_score(url: str) -> float:
    """Быстрая визуальная оценка: насколько фото похоже на экстерьер.

    Скачивает 200px миниатюру (кешируется). Возвращает 0.0–1.0.
    Метрики:
      - Насыщенность цвета: яркий кузов > серый интерьер
      - Гладкость центра: панели кузова гладкие > приборная панель детальная
    """
    small_url = re.sub(r'/(\d+)px-', '/200px-', url)
    cache_key  = "v_" + hashlib.md5(small_url.encode()).hexdigest()[:16]
    cache_path = CACHE_DIR / f"{cache_key}.jpg"
    try:
        if cache_path.exists() and cache_path.stat().st_size > 500:
            img = Image.open(cache_path).convert("RGB")
        else:
            req = urllib.request.Request(small_url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = resp.read()
            cache_path.write_bytes(data)
            time.sleep(0.3)
            img = Image.open(BytesIO(data)).convert("RGB")
    except Exception:
        return 0.5  # нейтральная оценка при ошибке

    arr = np.array(img, dtype=np.float32) / 255.0
    h, w = arr.shape[:2]

    # 1. Насыщенность — экстерьер ярче
    r, g, b = arr[:,:,0], arr[:,:,1], arr[:,:,2]
    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    sat = ((max_c - min_c) / (max_c + 0.001)).mean()

    # 2. Градиент центра — высокий = много деталей (интерьер)
    gray = np.mean(arr, axis=2)
    gy = np.abs(np.diff(gray, axis=0))
    gx = np.abs(np.diff(gray, axis=1))
    cy0, cy1 = h // 4, 3 * h // 4
    cx0, cx1 = w // 4, 3 * w // 4
    center_grad = (gy[cy0:cy1, :].mean() + gx[:, cx0:cx1].mean()) / 2
    smooth = max(0.0, 1.0 - center_grad * 8)

    return float(sat * 0.4 + smooth * 0.6)


def pick_best_image(images: list) -> dict:
    """Выбирает фото с лучшим ракурсом 3/4 спереди.

    Этап 1 (title-based): 3/4 фронт > фронт > нейтральный > задний > интерьер.
    Этап 2 (visual, только для нейтральных): скачивает 200px миниатюры и
    выбирает с наибольшим визуальным экстерьер-скором.
    """
    if not images:
        return None

    def sort_key_text(img):
        angle = _angle_score(img.get("title", ""))
        w, h = img.get("w", 1280), img.get("h", 720)
        ratio = w / max(h, 1)
        ratio_penalty = abs(ratio - 1.8)
        return (-angle, ratio_penalty)

    ranked = sorted(images, key=sort_key_text)
    best = ranked[0]
    best_angle = _angle_score(best.get("title", ""))

    # Если только задние/интерьерные — берём первый не-задний и не-интерьер
    if best_angle <= 0:
        exterior = [img for img in images if _angle_score(img.get("title", "")) > 0]
        return exterior[0] if exterior else images[0]

    # Нашли явный 3/4 или front → берём без визуальной проверки
    if best_angle >= 2:
        return best

    # Нейтральные заголовки: визуальная проверка среди топ-5 кандидатов
    neutral_top = [img for img in ranked if _angle_score(img.get("title", "")) == 1][:5]
    if len(neutral_top) <= 1:
        return best

    scored = [(img, _visual_exterior_score(img.get("url", ""))) for img in neutral_top]
    scored.sort(key=lambda x: -x[1])
    return scored[0][0]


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

def process_one(slug: str, force: bool = False, search: bool = True) -> str:
    """Обрабатывает одну модель. Возвращает статус: 'ok' | 'skip' | 'found+ok' | 'error:<msg>'"""
    out_path = OUT_DIR / f"{slug}.png"
    if out_path.exists() and not force:
        return "skip"

    gallery_path = GALLERY_DIR / f"{slug}.json"
    found_on_commons = False

    if not gallery_path.exists():
        if not search:
            return "error:no gallery file"
        # Автопоиск на Commons
        try:
            images = search_commons_images(slug)
        except Exception as ex:
            return f"error:commons-search:{ex}"
        if not images:
            return "error:commons-empty"
        create_gallery_json(slug, images)
        found_on_commons = True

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
    return "found+ok" if found_on_commons else "ok"


def main():
    parser = argparse.ArgumentParser(description="Generate neon sketches for AutoEvoFlow models")
    parser.add_argument("--slug",      help="Process single model by slug")
    parser.add_argument("--limit",     type=int, help="Max models to process")
    parser.add_argument("--force",     action="store_true", help="Overwrite existing sketches")
    parser.add_argument("--dry-run",   action="store_true", help="Show what would be processed, no downloads")
    parser.add_argument("--no-search", action="store_true", help="Skip Commons auto-search for missing galleries")
    args = parser.parse_args()

    if args.slug:
        slugs = [args.slug]
    else:
        slugs = sorted(p.stem for p in GALLERY_DIR.glob("*.json"))

    if args.limit:
        slugs = slugs[:args.limit]

    total = len(slugs)
    ok = skip = errors = found = 0

    print(f"AutoEvoFlow Sketch Generator — {total} моделей")
    print(f"Output: {OUT_DIR}")
    if not args.no_search:
        print("Commons-поиск: включён (--no-search чтобы отключить)")
    print()

    for i, slug in enumerate(slugs, 1):
        out_path = OUT_DIR / f"{slug}.png"
        prefix = f"[{i:3d}/{total}]"

        if args.dry_run:
            has_gallery = (GALLERY_DIR / f"{slug}.json").exists()
            has_sketch  = out_path.exists()
            mark = "✓" if has_sketch else ("G" if has_gallery else "?")
            print(f"{prefix} {mark} {slug}")
            continue

        status = process_one(slug, force=args.force, search=not args.no_search)

        if status == "skip":
            skip += 1
            if i % 50 == 0:
                print(f"{prefix} ... (пропущено {skip} уже готовых)")
        elif status == "ok":
            ok += 1
            color = brand_color(slug)
            print(f"{prefix} OK   {slug}  rgb{color}")
        elif status == "found+ok":
            ok += 1
            found += 1
            color = brand_color(slug)
            print(f"{prefix} FIND {slug}  rgb{color}  ← gallery создан из Commons")
        else:
            errors += 1
            print(f"{prefix} ERR  {slug}: {status}", file=sys.stderr)

    print()
    if found:
        print(f"Найдено на Commons: {found} новых gallery JSON")
    print(f"Готово: {ok} новых скетчей, {skip} пропущено, {errors} ошибок")


if __name__ == "__main__":
    main()
