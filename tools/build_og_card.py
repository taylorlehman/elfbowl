#!/usr/bin/env python3
"""
Build static OpenGraph preview card and browser/Apple touch icons for Elf Bowling.

Outputs (kept outside assets/graphics_bundle.js so ELF_BOWL_GRAPHICS keys stay intact):
  - assets/og-card.png          (1200x630, <250 KB)
  - assets/favicon-32.png       (32x32)
  - assets/apple-touch-icon.png (180x180)
"""

import base64
import json
import os
import re
import subprocess
import tempfile

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ASSETS_DIR = os.path.join(ROOT_DIR, "assets")
BUNDLE_PATH = os.path.join(ASSETS_DIR, "graphics_bundle.js")
APP_ICON_PATH = os.path.join(
    ROOT_DIR,
    "ios",
    "ElfBowling",
    "ElfBowling",
    "Assets.xcassets",
    "AppIcon.appiconset",
    "AppIcon-1024.png",
)

OG_CARD_PATH = os.path.join(ASSETS_DIR, "og-card.png")
FAVICON_PATH = os.path.join(ASSETS_DIR, "favicon-32.png")
APPLE_ICON_PATH = os.path.join(ASSETS_DIR, "apple-touch-icon.png")

CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "google-chrome",
    "chromium",
]


def find_chrome():
    for candidate in CHROME_CANDIDATES:
        if os.path.isabs(candidate) and os.path.exists(candidate):
            return candidate
    for candidate in CHROME_CANDIDATES:
        if not os.path.isabs(candidate):
            res = subprocess.run(["which", candidate], capture_output=True, text=True)
            if res.returncode == 0 and res.stdout.strip():
                return res.stdout.strip()
    raise RuntimeError("Google Chrome / Chromium binary not found for OG card rendering.")


def extract_bundle_assets(keys):
    """Extract base64 data URIs and frame metadata from assets/graphics_bundle.js via Node."""
    js = (
        "const fs=require('fs'),vm=require('vm');"
        "const ctx={window:{}};"
        "vm.createContext(ctx);"
        "vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),ctx);"
        "const req=JSON.parse(process.argv[2]);"
        "const out={};"
        "for(const k of req){out[k]={uri:ctx.window.ELF_BOWL_GRAPHICS[k],meta:ctx.window.ELF_BOWL_GRAPHICS_META[k]};}"
        "process.stdout.write(JSON.stringify(out));"
    )
    res = subprocess.run(
        ["node", "-e", js, BUNDLE_PATH, json.dumps(keys)],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(res.stdout)


def file_to_data_uri(path):
    with open(path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    return "data:image/png;base64," + b64


def build_html(assets, app_icon_uri):
    payload_json = json.dumps({"assets": assets, "appIcon": app_icon_uri})
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  html, body {{
    margin: 0;
    padding: 0;
    width: 1200px;
    height: 630px;
    overflow: hidden;
    background: #0d1b38;
  }}
  canvas {{
    display: block;
    width: 1200px;
    height: 630px;
  }}
</style>
</head>
<body>
<canvas id="c" width="1200" height="630"></canvas>
<script>
(function () {{
  var DATA = {payload_json};
  var canvas = document.getElementById('c');
  var ctx = canvas.getContext('2d');

  function loadImage(src) {{
    return new Promise(function (resolve, reject) {{
      var img = new Image();
      img.onload = function () {{ resolve(img); }};
      img.onerror = reject;
      img.src = src;
    }});
  }}

  var keys = Object.keys(DATA.assets);
  var promises = keys.map(function (k) {{
    return loadImage(DATA.assets[k].uri).then(function (img) {{
      return [k, img, DATA.assets[k].meta];
    }});
  }});
  promises.push(loadImage(DATA.appIcon).then(function (img) {{
    return ['__app_icon__', img, null];
  }}));

  function roundRectPath(x, y, w, h, r) {{
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }}

  function drawSprite(map, key, frame, x, y, drawW, drawH, anchorX, anchorY) {{
    var entry = map[key];
    if (!entry) return;
    var img = entry.img;
    var m = entry.meta || {{}};
    var fw = m.frameWidth || img.width;
    var fh = m.frameHeight || img.height;
    var ax = typeof anchorX === 'number' ? anchorX : (typeof m.anchorX === 'number' ? m.anchorX : 0.5);
    var ay = typeof anchorY === 'number' ? anchorY : (typeof m.anchorY === 'number' ? m.anchorY : 1.0);
    ctx.drawImage(img, frame * fw, 0, fw, fh, x - drawW * ax, y - drawH * ay, drawW, drawH);
  }}

  Promise.all(promises).then(function (loaded) {{
    var map = {{}};
    for (var i = 0; i < loaded.length; i++) {{
      map[loaded[i][0]] = {{ img: loaded[i][1], meta: loaded[i][2] }};
    }}

    // 1. Winter mountain backdrop stretched cleanly across 1200x630
    ctx.drawImage(map.bg_title_finale.img, 0, 0, 1200, 630);

    // Subtle rich night-sky & snow contrast overlay so typography pops
    var grad = ctx.createLinearGradient(0, 0, 1200, 630);
    grad.addColorStop(0, 'rgba(10, 20, 48, 0.34)');
    grad.addColorStop(0.55, 'rgba(14, 28, 62, 0.16)');
    grad.addColorStop(1, 'rgba(8, 16, 40, 0.42)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1200, 630);

    // Decorative snowfall dots
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    var snow = [
      [85, 62, 3], [190, 48, 2.5], [340, 74, 3.5], [478, 52, 2.5], [520, 120, 3],
      [645, 58, 2.5], [820, 44, 3], [1035, 62, 3.5], [1125, 118, 2.5], [1100, 260, 3],
      [486, 290, 2.5], [512, 415, 3], [740, 250, 2.5], [960, 240, 3], [1135, 420, 2.5]
    ];
    for (var s = 0; s < snow.length; s++) {{
      ctx.beginPath();
      ctx.arc(snow[s][0], snow[s][1], snow[s][2], 0, Math.PI * 2);
      ctx.fill();
    }}

    // 2. Left hero arcade card using AppIcon-1024.png
    var cardX = 56, cardY = 82, cardSize = 408;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    roundRectPath(cardX, cardY, cardSize, cardSize, 28);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(cardX, cardY, cardSize, cardSize, 28);
    ctx.clip();
    ctx.drawImage(map.__app_icon__.img, cardX, cardY, cardSize, cardSize);
    ctx.restore();

    // Crisp retro gold & black double frame on hero card
    ctx.save();
    roundRectPath(cardX, cardY, cardSize, cardSize, 28);
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
    roundRectPath(cardX + 5, cardY + 5, cardSize - 10, cardSize - 10, 23);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#FFEE00';
    ctx.stroke();
    ctx.restore();

    // Nostalgia year ribbon pinned to top-left of hero card
    ctx.save();
    roundRectPath(cardX + 18, cardY - 18, 254, 38, 19);
    ctx.fillStyle = '#152a55';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
    ctx.fillStyle = '#FFEE00';
    ctx.font = 'italic 900 18px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText("1999 HOLIDAY CLASSIC", cardX + 145, cardY + 1);
    ctx.restore();

    // 3. Right column: Logo + tagline + striking/mooning elf trio
    drawSprite(map, 'logo_elf_bowling', 0, 818, 134, 540, 162, 0.5, 0.5);

    // Subtitle badge under logo
    ctx.save();
    roundRectPath(512, 224, 620, 44, 12);
    ctx.fillStyle = 'rgba(13, 27, 56, 0.84)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FFEE00';
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 21px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Knock the striking Elf Toy Makers Union back to work!', 822, 246);
    ctx.restore();

    // Striking & mooning elves on snowy ground (aligned cleanly above CTA)
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 6;
    drawSprite(map, 'elf_sign_local', 0, 626, 488, 152, 220, 0.5, 1.0);
    drawSprite(map, 'elf_moon', 2, 822, 486, 132, 198, 0.5, 1.0);
    drawSprite(map, 'elf_sign_wages', 0, 1022, 488, 152, 220, 0.5, 1.0);
    ctx.restore();

    // 4. Bottom glossy red CTA pill (full-impact, centered nicely inside border)
    var ctaX = 165, ctaY = 514, ctaW = 870, ctaH = 62;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    roundRectPath(ctaX, ctaY, ctaW, ctaH, 31);
    var ctaGrad = ctx.createLinearGradient(ctaX, ctaY, ctaX, ctaY + ctaH);
    ctaGrad.addColorStop(0, '#FF4A4A');
    ctaGrad.addColorStop(0.45, '#D80000');
    ctaGrad.addColorStop(1, '#850000');
    ctx.fillStyle = ctaGrad;
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctaX, ctaY, ctaW, ctaH, 31);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#000000';
    ctx.stroke();

    // Specular highlight along top of red pill
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(ctaX + 36, ctaY + 6);
    ctx.lineTo(ctaX + ctaW - 36, ctaY + 6);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'italic 900 28px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('\u25B6 PLAY INSTANTLY IN BROWSER \u2014 NO INSTALL', ctaX + ctaW / 2, ctaY + ctaH / 2 + 1);
    ctx.restore();

    // 5. Perimeter Christmas light wire & lit bulbs (safe 20px inset)
    ctx.save();
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 3.5;
    ctx.strokeRect(20, 20, 1160, 590);
    ctx.restore();

    var idx = 0;
    var x, y;
    for (x = 46; x <= 1154; x += 79) {{
      drawSprite(map, 'ui_christmas_bulb', idx % 7, x, 20, 26, 30, 0.5, 0.5);
      idx++;
    }}
    for (y = 80; y <= 550; y += 78) {{
      drawSprite(map, 'ui_christmas_bulb', idx % 7, 1180, y, 26, 30, 0.5, 0.5);
      idx++;
    }}
    for (x = 1154; x >= 46; x -= 79) {{
      drawSprite(map, 'ui_christmas_bulb', idx % 7, x, 610, 26, 30, 0.5, 0.5);
      idx++;
    }}
    for (y = 550; y >= 80; y -= 78) {{
      drawSprite(map, 'ui_christmas_bulb', idx % 7, 20, y, 26, 30, 0.5, 0.5);
      idx++;
    }}

    document.title = 'OG_READY';
  }});
}})();
</script>
</body>
</html>
"""


def optimize_png(src_path, dst_path, max_bytes=245000):
    """Quantize cleanly with ffmpeg palettegen/paletteuse to guarantee crisp <250 KB PNG."""
    if os.path.getsize(src_path) <= max_bytes:
        with open(src_path, "rb") as fin, open(dst_path, "wb") as fout:
            fout.write(fin.read())
        return

    with tempfile.TemporaryDirectory() as tmpdir:
        for colors in (256, 192, 160, 128, 96):
            pal = os.path.join(tmpdir, f"pal_{colors}.png")
            out = os.path.join(tmpdir, f"out_{colors}.png")
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-i",
                    src_path,
                    "-vf",
                    f"palettegen=max_colors={colors}:stats_mode=single",
                    pal,
                ],
                check=True,
            )
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-i",
                    src_path,
                    "-i",
                    pal,
                    "-lavfi",
                    "paletteuse=dither=sierra2_4a",
                    "-compression_level",
                    "9",
                    out,
                ],
                check=True,
            )
            size = os.path.getsize(out)
            if size <= max_bytes or colors == 96:
                with open(out, "rb") as fin, open(dst_path, "wb") as fout:
                    fout.write(fin.read())
                return


def build_icons():
    subprocess.run(
        ["/usr/bin/sips", "-z", "32", "32", APP_ICON_PATH, "--out", FAVICON_PATH],
        check=True,
        capture_output=True,
    )
    subprocess.run(
        ["/usr/bin/sips", "-z", "180", "180", APP_ICON_PATH, "--out", APPLE_ICON_PATH],
        check=True,
        capture_output=True,
    )


def main():
    if not os.path.exists(BUNDLE_PATH):
        raise FileNotFoundError(f"Missing graphics bundle: {BUNDLE_PATH}")
    if not os.path.exists(APP_ICON_PATH):
        raise FileNotFoundError(f"Missing AppIcon: {APP_ICON_PATH}")

    assets = extract_bundle_assets(
        [
            "bg_title_finale",
            "logo_elf_bowling",
            "elf_sign_local",
            "elf_sign_wages",
            "elf_moon",
            "ui_christmas_bulb",
        ]
    )
    app_icon_uri = file_to_data_uri(APP_ICON_PATH)
    html = build_html(assets, app_icon_uri)

    chrome = find_chrome()
    with tempfile.TemporaryDirectory() as tmpdir:
        html_path = os.path.join(tmpdir, "og_card.html")
        raw_png = os.path.join(tmpdir, "og_raw.png")
        with open(html_path, "w", encoding="utf-8") as f:
            f.write(html)

        subprocess.run(
            [
                chrome,
                "--headless=new",
                "--disable-gpu",
                "--hide-scrollbars",
                "--force-device-scale-factor=1",
                "--window-size=1200,630",
                "--virtual-time-budget=2500",
                f"--screenshot={raw_png}",
                f"file://{html_path}",
            ],
            check=True,
            capture_output=True,
        )
        optimize_png(raw_png, OG_CARD_PATH, max_bytes=245000)

    build_icons()

    for label, p in [
        ("og-card.png", OG_CARD_PATH),
        ("favicon-32.png", FAVICON_PATH),
        ("apple-touch-icon.png", APPLE_ICON_PATH),
    ]:
        info = subprocess.run(
            ["/usr/bin/sips", "-g", "pixelWidth", "-g", "pixelHeight", p],
            capture_output=True,
            text=True,
            check=True,
        ).stdout
        w = re.search(r"pixelWidth:\s*(\d+)", info)
        h = re.search(r"pixelHeight:\s*(\d+)", info)
        print(f"Built {label}: {w.group(1)}x{h.group(1)} ({os.path.getsize(p):,} bytes)")


if __name__ == "__main__":
    main()
