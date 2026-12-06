#!/usr/bin/env python3
"""
Elf Bowling (1999 PC) Graphics Asset Pipeline.
Generates all 43 graphic assets via Gemini Nano Banana 2.1 (with gemini-3-pro-image
fallback option), performs pure-Python border flood-fill + connected-component
chroma-key extraction + magenta edge despill, resizes cleanly with /usr/bin/sips,
packs uniform horizontal sprite strips, and bundles into assets/graphics_bundle.js.
"""

import argparse
import base64
from collections import deque
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
import struct
import subprocess
import sys
import time
import zlib
import requests

ROOT_DIR = "/Users/taylorlehman/.gemini/antigravity/scratch/elf-bowling-v2"
REFS_DIR = os.path.join(ROOT_DIR, "research", "refs")
OUT_DIR = os.path.join(ROOT_DIR, "assets", "graphics")
RAW_DIR = os.path.join(OUT_DIR, "raw")
TMP_DIR = os.path.join(OUT_DIR, "tmp")
BUNDLE_PATH = os.path.join(ROOT_DIR, "assets", "graphics_bundle.js")

API_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
API_KEY = os.environ.get("GEMINI_API_KEY", "")
HEADERS = {
    "x-goog-api-key": API_KEY,
    "Content-Type": "application/json",
    "Api-Revision": "2026-05-20",
}

STYLE_BASE = (
    "Late-1990s Windows PC cartoon illustration style matching the 1999 game Elf Bowling "
    "(NStorm / NVision Design): thick crisp 2-3px black ink outlines, bright flat cel-shaded "
    "primary colors, bold cartoon proportions, expressive faces, zero photorealism, zero 3D CGI, "
    "zero modern vector gradients."
)

CHROMA_RULE = (
    "Placed on a completely flat, solid, unshaded pure magenta (#FF00FF) background. "
    "NO cast shadows on the background, NO ground plane, NO gradients in the background, "
    "NO text labels, NO frame numbers, NO dividing lines, NO borders, and NO cropped hats, ears, shoes, or limbs."
)


# ---------------------------------------------------------------------------
# Pure Python PNG Reader / Writer (RGB & RGBA, 8-bit non-interlaced)
# ---------------------------------------------------------------------------

def _paeth(a, b, c):
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def read_png(path):
    """Read an 8-bit RGB or RGBA PNG into (width, height, bytearray RGBA)."""
    with open(path, "rb") as f:
        data = f.read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Not a PNG file: {path}")
    pos = 8
    width = height = bit_depth = color_type = interlace = 0
    idat = bytearray()
    palette = None
    trns = None
    while pos < len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        ctype = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, bit_depth, color_type, comp, flt, interlace = struct.unpack(">IIBBBBB", chunk)
        elif ctype == b"PLTE":
            palette = [chunk[i:i + 3] for i in range(0, len(chunk), 3)]
        elif ctype == b"tRNS":
            trns = chunk
        elif ctype == b"IDAT":
            idat.extend(chunk)
        elif ctype == b"IEND":
            break

    if bit_depth != 8 or interlace != 0:
        raise ValueError(f"Unsupported PNG format ({bit_depth}-bit, interlace={interlace}) in {path}")

    bpp = {2: 3, 6: 4, 3: 1, 0: 1, 4: 2}.get(color_type)
    if bpp is None:
        raise ValueError(f"Unsupported color_type {color_type} in {path}")

    raw = zlib.decompress(bytes(idat))
    stride = width * bpp
    recon = bytearray(height * stride)
    in_pos = 0
    for y in range(height):
        ftype = raw[in_pos]
        in_pos += 1
        row_start = y * stride
        prev_start = (y - 1) * stride
        for x in range(stride):
            val = raw[in_pos + x]
            a = recon[row_start + x - bpp] if x >= bpp else 0
            b = recon[prev_start + x] if y > 0 else 0
            c = recon[prev_start + x - bpp] if (y > 0 and x >= bpp) else 0
            if ftype == 0:
                recon[row_start + x] = val
            elif ftype == 1:
                recon[row_start + x] = (val + a) & 0xFF
            elif ftype == 2:
                recon[row_start + x] = (val + b) & 0xFF
            elif ftype == 3:
                recon[row_start + x] = (val + ((a + b) >> 1)) & 0xFF
            elif ftype == 4:
                recon[row_start + x] = (val + _paeth(a, b, c)) & 0xFF
            else:
                raise ValueError(f"Unknown PNG filter {ftype}")
        in_pos += stride

    rgba = bytearray(width * height * 4)
    if color_type == 6:
        rgba[:] = recon
    elif color_type == 2:
        for i in range(width * height):
            si = i * 3
            di = i * 4
            rgba[di] = recon[si]
            rgba[di + 1] = recon[si + 1]
            rgba[di + 2] = recon[si + 2]
            rgba[di + 3] = 255
    elif color_type == 3 and palette is not None:
        for i in range(width * height):
            idx = recon[i]
            rgb = palette[idx]
            di = i * 4
            rgba[di] = rgb[0]
            rgba[di + 1] = rgb[1]
            rgba[di + 2] = rgb[2]
            rgba[di + 3] = trns[idx] if (trns and idx < len(trns)) else 255
    elif color_type == 0:
        for i in range(width * height):
            v = recon[i]
            di = i * 4
            rgba[di] = rgba[di + 1] = rgba[di + 2] = v
            rgba[di + 3] = 255
    elif color_type == 4:
        for i in range(width * height):
            si = i * 2
            di = i * 4
            v = recon[si]
            rgba[di] = rgba[di + 1] = rgba[di + 2] = v
            rgba[di + 3] = recon[si + 1]
    return width, height, rgba


def _png_chunk(ctype, data):
    return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", zlib.crc32(ctype + data) & 0xFFFFFFFF)


def write_png(path, width, height, rgba, opaque=False):
    """Write RGBA (or RGB if opaque=True) bytearray to an 8-bit PNG."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if opaque:
        color_type = 2
        raw = bytearray(height * (1 + width * 3))
        for y in range(height):
            out_row = y * (1 + width * 3)
            raw[out_row] = 0
            in_row = y * width * 4
            for x in range(width):
                si = in_row + x * 4
                di = out_row + 1 + x * 3
                raw[di] = rgba[si]
                raw[di + 1] = rgba[si + 1]
                raw[di + 2] = rgba[si + 2]
    else:
        color_type = 6
        stride = width * 4
        raw = bytearray(height * (1 + stride))
        for y in range(height):
            out_row = y * (1 + stride)
            raw[out_row] = 0
            in_row = y * stride
            raw[out_row + 1:out_row + 1 + stride] = rgba[in_row:in_row + stride]

    ihdr = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(_png_chunk(b"IHDR", ihdr))
        f.write(_png_chunk(b"IDAT", idat))
        f.write(_png_chunk(b"IEND", b""))


def sips_convert_to_png(src_path, dst_path):
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    subprocess.run(["/usr/bin/sips", "-s", "format", "png", src_path, "--out", dst_path],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def sips_resize_png(src_path, dst_path, target_w, target_h):
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    subprocess.run(["/usr/bin/sips", "-z", str(target_h), str(target_w), src_path, "--out", dst_path],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def sips_to_jpeg(src_path, dst_path, quality=88):
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    subprocess.run(
        ["/usr/bin/sips", "-s", "format", "jpeg", "-s", "formatOptions", str(quality), src_path, "--out", dst_path],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )


# ---------------------------------------------------------------------------
# Chroma-Key Background Removal, Interior Hole Removal, Edge Despill & Slicing
# ---------------------------------------------------------------------------

def _is_bg_magenta(r, g, b):
    # Pure magenta is (255, 0, 255). Allow JPEG compression tolerance while
    # protecting dark black outlines (r,g,b < 80) and skin/red/purple fills.
    m = min(r, b) - g
    return r > 135 and b > 135 and g < 145 and m > 42


def _is_strong_magenta(r, g, b):
    m = min(r, b) - g
    return r > 170 and b > 170 and g < 115 and m > 75


def remove_magenta_background(width, height, rgba, interior_holes=True):
    """Flood-fill from edges, optionally clear enclosed magenta holes, and despill."""
    total = width * height
    is_bg = bytearray(total)
    q = deque()

    # Seed all 4 borders
    for x in range(width):
        for y in (0, height - 1):
            idx = y * width + x
            pi = idx * 4
            if _is_bg_magenta(rgba[pi], rgba[pi + 1], rgba[pi + 2]):
                is_bg[idx] = 1
                q.append(idx)
    for y in range(1, height - 1):
        for x in (0, width - 1):
            idx = y * width + x
            pi = idx * 4
            if not is_bg[idx] and _is_bg_magenta(rgba[pi], rgba[pi + 1], rgba[pi + 2]):
                is_bg[idx] = 1
                q.append(idx)

    while q:
        idx = q.popleft()
        x = idx % width
        y = idx // width
        if x > 0:
            n = idx - 1
            if not is_bg[n]:
                pi = n * 4
                if _is_bg_magenta(rgba[pi], rgba[pi + 1], rgba[pi + 2]):
                    is_bg[n] = 1
                    q.append(n)
        if x + 1 < width:
            n = idx + 1
            if not is_bg[n]:
                pi = n * 4
                if _is_bg_magenta(rgba[pi], rgba[pi + 1], rgba[pi + 2]):
                    is_bg[n] = 1
                    q.append(n)
        if y > 0:
            n = idx - width
            if not is_bg[n]:
                pi = n * 4
                if _is_bg_magenta(rgba[pi], rgba[pi + 1], rgba[pi + 2]):
                    is_bg[n] = 1
                    q.append(n)
        if y + 1 < height:
            n = idx + width
            if not is_bg[n]:
                pi = n * 4
                if _is_bg_magenta(rgba[pi], rgba[pi + 1], rgba[pi + 2]):
                    is_bg[n] = 1
                    q.append(n)

    # Interior enclosed magenta holes (e.g., between arms/legs/antlers/claw grid)
    if interior_holes:
        for idx in range(total):
            if is_bg[idx]:
                continue
            pi = idx * 4
            if _is_strong_magenta(rgba[pi], rgba[pi + 1], rgba[pi + 2]):
                # Flood-fill this interior magenta pocket
                pocket = [idx]
                is_bg[idx] = 1
                pq = deque([idx])
                while pq:
                    cur = pq.popleft()
                    cx = cur % width
                    cy = cur // width
                    for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                        if 0 <= nx < width and 0 <= ny < height:
                            n = ny * width + nx
                            if not is_bg[n]:
                                npi = n * 4
                                if _is_bg_magenta(rgba[npi], rgba[npi + 1], rgba[npi + 2]):
                                    is_bg[n] = 1
                                    pq.append(n)
                                    pocket.append(n)

    # Zero out background alpha
    for idx in range(total):
        if is_bg[idx]:
            rgba[idx * 4 + 3] = 0

    # Distance-2 anti-aliased edge despill & alpha feathering
    edge1 = bytearray(total)
    for y in range(height):
        row = y * width
        for x in range(width):
            idx = row + x
            if is_bg[idx]:
                continue
            has_bg_nb = False
            for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if 0 <= nx < width and 0 <= ny < height and is_bg[ny * width + nx]:
                    has_bg_nb = True
                    break
            if has_bg_nb:
                edge1[idx] = 1

    edge2 = bytearray(total)
    for y in range(height):
        row = y * width
        for x in range(width):
            idx = row + x
            if is_bg[idx] or edge1[idx]:
                continue
            for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if 0 <= nx < width and 0 <= ny < height and edge1[ny * width + nx]:
                    edge2[idx] = 1
                    break

    for idx in range(total):
        if not (edge1[idx] or edge2[idx]):
            continue
        pi = idx * 4
        r, g, b = rgba[pi], rgba[pi + 1], rgba[pi + 2]
        m = min(r, b) - g
        if m > 12:
            # Despill purple/magenta halo toward green/neutral
            cap = g + 12
            if r > cap:
                rgba[pi] = cap
            if b > cap:
                rgba[pi + 2] = cap
            if edge1[idx] and m > 30:
                # Semi-transparent anti-aliased boundary pixel
                alpha = max(0, min(255, int(255 * (1.0 - (m - 25) / 140.0))))
                rgba[pi + 3] = alpha

    # Clean up tiny isolated foreground specks (< 12 pixels)
    visited = bytearray(total)
    for idx in range(total):
        if visited[idx] or rgba[idx * 4 + 3] == 0:
            continue
        comp = []
        q = deque([idx])
        visited[idx] = 1
        while q:
            cur = q.popleft()
            comp.append(cur)
            cx = cur % width
            cy = cur // width
            for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                if 0 <= nx < width and 0 <= ny < height:
                    n = ny * width + nx
                    if not visited[n] and rgba[n * 4 + 3] > 0:
                        visited[n] = 1
                        q.append(n)
        if len(comp) < 15:
            for cidx in comp:
                rgba[cidx * 4 + 3] = 0

    return rgba


def crop_rgba(width, height, rgba, x0, y0, x1, y1):
    """Crop [x0..x1, y0..y1) from RGBA buffer."""
    cw = x1 - x0
    ch = y1 - y0
    out = bytearray(cw * ch * 4)
    for y in range(ch):
        src_start = ((y0 + y) * width + x0) * 4
        dst_start = (y * cw) * 4
        out[dst_start:dst_start + cw * 4] = rgba[src_start:src_start + cw * 4]
    return cw, ch, out


def tight_bbox(width, height, rgba, x0=0, y0=0, x1=None, y1=None):
    if x1 is None:
        x1 = width
    if y1 is None:
        y1 = height
    min_x, min_y = x1, y1
    max_x, max_y = -1, -1
    for y in range(y0, y1):
        row = y * width
        for x in range(x0, x1):
            if rgba[(row + x) * 4 + 3] > 16:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y
    if max_x < min_x:
        return None
    return (min_x, min_y, max_x + 1, max_y + 1)


def split_horizontal_frames(width, height, rgba, expected_n, y0=0, y1=None):
    """Slice a horizontal row of N sprites into N tight (x0, y0, x1, y1) boxes."""
    if y1 is None:
        y1 = height
    if expected_n == 1:
        bb = tight_bbox(width, height, rgba, 0, y0, width, y1)
        return [bb] if bb else [(0, y0, width, y1)]

    # Column pixel counts
    col_counts = [0] * width
    for x in range(width):
        c = 0
        for y in range(y0, y1):
            if rgba[(y * width + x) * 4 + 3] > 20:
                c += 1
        col_counts[x] = c

    # Find non-empty horizontal spans
    spans = []
    in_span = False
    sx = 0
    for x in range(width):
        if col_counts[x] > 0:
            if not in_span:
                in_span = True
                sx = x
        else:
            if in_span:
                spans.append([sx, x])
                in_span = False
    if in_span:
        spans.append([sx, width])

    # Drop tiny noise spans (< 4px wide)
    spans = [s for s in spans if (s[1] - s[0]) >= 4]

    # Merge closest adjacent spans if there are > expected_n (e.g., separated smoke puff / droplet)
    while len(spans) > expected_n:
        best_i = 0
        best_gap = 10**9
        for i in range(len(spans) - 1):
            gap = spans[i + 1][0] - spans[i][1]
            if gap < best_gap:
                best_gap = gap
                best_i = i
        spans[best_i][1] = spans[best_i + 1][1]
        spans.pop(best_i + 1)

    # Split widest span at local minimum if < expected_n
    while len(spans) < expected_n and len(spans) > 0:
        best_i = max(range(len(spans)), key=lambda i: spans[i][1] - spans[i][0])
        a, b = spans[best_i]
        mid = (a + b) // 2
        search_lo = a + max(4, (b - a) // 4)
        search_hi = b - max(4, (b - a) // 4)
        if search_lo < search_hi:
            split_x = min(range(search_lo, search_hi), key=lambda x: col_counts[x])
        else:
            split_x = mid
        spans[best_i:best_i + 1] = [[a, split_x], [split_x, b]]

    boxes = []
    for sx0, sx1 in spans:
        bb = tight_bbox(width, height, rgba, sx0, y0, sx1, y1)
        if bb:
            boxes.append(bb)
    while len(boxes) < expected_n:
        boxes.append(boxes[-1] if boxes else (0, y0, width, y1))
    return boxes[:expected_n]


def pack_frames_to_strip(frame_buffers, target_w, target_h, anchor_x, anchor_y, margin=2, prefix="f"):
    """
    Scale each trimmed RGBA frame cleanly via sips (preserving aspect ratio!)
    and place into a uniform horizontal strip (target_w * N, target_h) aligned
    by anchor (e.g. bottom-center when anchor_y >= 0.85, center when 0.5).
    """
    n = len(frame_buffers)
    strip_w = target_w * n
    strip_h = target_h
    strip = bytearray(strip_w * strip_h * 4)

    # Compute uniform scale across all frames in the animation so character height
    # stays consistent from frame to frame!
    avail_w = max(4, target_w - margin * 2)
    avail_h = max(4, target_h - margin * 2)

    max_fw = max(fw for fw, fh, _ in frame_buffers)
    max_fh = max(fh for fw, fh, _ in frame_buffers)
    # Use a shared scale based on max bounding box, clamping per-frame if wider
    shared_scale = min(avail_w / max_fw, avail_h / max_fh)

    os.makedirs(TMP_DIR, exist_ok=True)
    for idx, (fw, fh, fbuf) in enumerate(frame_buffers):
        scale = min(shared_scale, avail_w / fw, avail_h / fh)
        rw = max(1, int(round(fw * scale)))
        rh = max(1, int(round(fh * scale)))

        src_tmp = os.path.join(TMP_DIR, f"{prefix}_{os.getpid()}_{idx}_src.png")
        dst_tmp = os.path.join(TMP_DIR, f"{prefix}_{os.getpid()}_{idx}_dst.png")
        write_png(src_tmp, fw, fh, fbuf, opaque=False)
        sips_resize_png(src_tmp, dst_tmp, rw, rh)
        sw, sh, sbuf = read_png(dst_tmp)
        for p in (src_tmp, dst_tmp):
            try:
                os.remove(p)
            except OSError:
                pass

        # Alignment inside cell [idx*target_w .. (idx+1)*target_w]
        cell_x = idx * target_w
        if anchor_x <= 0.1:
            dx = cell_x + (target_w - sw) // 2
        else:
            dx = cell_x + int(round(target_w * anchor_x - sw * 0.5))
        dx = max(cell_x, min(cell_x + target_w - sw, dx))

        if anchor_y >= 0.85:
            # Bottom-aligned (ground baseline)
            dy = target_h - margin - sh
        elif anchor_y <= 0.35:
            # Top-aligned (hanging pinsetter claw)
            dy = margin
        else:
            dy = (target_h - sh) // 2
        dy = max(0, min(target_h - sh, dy))

        for y in range(sh):
            dst_y = dy + y
            if dst_y < 0 or dst_y >= strip_h:
                continue
            for x in range(sw):
                dst_x = dx + x
                if dst_x < cell_x or dst_x >= cell_x + target_w:
                    continue
                si = (y * sw + x) * 4
                di = (dst_y * strip_w + dst_x) * 4
                strip[di:di + 4] = sbuf[si:si + 4]

    return strip_w, strip_h, strip


def pack_exact_stretch(frame_buffers, target_w, target_h, prefix="ex"):
    """For single-frame UI rectangles/logos where exact WxH fill is desired."""
    n = len(frame_buffers)
    strip_w = target_w * n
    strip_h = target_h
    strip = bytearray(strip_w * strip_h * 4)
    os.makedirs(TMP_DIR, exist_ok=True)
    for idx, (fw, fh, fbuf) in enumerate(frame_buffers):
        src_tmp = os.path.join(TMP_DIR, f"{prefix}_{os.getpid()}_{idx}_src.png")
        dst_tmp = os.path.join(TMP_DIR, f"{prefix}_{os.getpid()}_{idx}_dst.png")
        write_png(src_tmp, fw, fh, fbuf, opaque=False)
        sips_resize_png(src_tmp, dst_tmp, target_w, target_h)
        sw, sh, sbuf = read_png(dst_tmp)
        for p in (src_tmp, dst_tmp):
            try:
                os.remove(p)
            except OSError:
                pass
        for y in range(min(sh, target_h)):
            for x in range(min(sw, target_w)):
                si = (y * sw + x) * 4
                di = (y * strip_w + idx * target_w + x) * 4
                strip[di:di + 4] = sbuf[si:si + 4]
    return strip_w, strip_h, strip


# ---------------------------------------------------------------------------
# Gemini Nano Banana 2.1 API Caller
# ---------------------------------------------------------------------------

def _mime_for(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == ".png":
        return "image/png"
    return "image/jpeg"


def generate_raw_image(key, spec, force=False):
    os.makedirs(RAW_DIR, exist_ok=True)
    raw_jpg = os.path.join(RAW_DIR, f"{key}.jpg")
    raw_png = os.path.join(RAW_DIR, f"{key}.png")
    if not force and os.path.exists(raw_png):
        return raw_png

    input_items = [{"type": "text", "text": spec["prompt"]}]
    for ref_name in spec.get("refs", []):
        ref_path = os.path.join(REFS_DIR, ref_name)
        if not os.path.exists(ref_path):
            raise FileNotFoundError(f"Missing ref image: {ref_path}")
        with open(ref_path, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        input_items.append({
            "type": "image",
            "mime_type": _mime_for(ref_path),
            "data": b64,
        })

    payload = {
        "model": spec.get("model", "gemini-nano-banana-2.1"),
        "input": input_items,
        "response_format": {
            "type": "image",
            "mime_type": "image/jpeg",
            "aspect_ratio": spec.get("aspect_ratio", "16:9" if spec["frames"] >= 3 else "4:3"),
            "image_size": spec.get("image_size", "2K"),
        },
    }

    last_err = None
    for attempt in range(3):
        try:
            resp = requests.post(API_URL, headers=HEADERS, json=payload, timeout=180)
            if resp.status_code != 200:
                last_err = f"HTTP {resp.status_code}: {resp.text[:400]}"
                time.sleep(2 + attempt * 2)
                continue
            data = resp.json()
            img_b64 = None
            for step in data.get("steps", []):
                if step.get("type") == "model_output":
                    for c in step.get("content", []):
                        if c.get("type") == "image" and c.get("data"):
                            img_b64 = c["data"]
                            break
            if not img_b64:
                for o in data.get("outputs", []):
                    if o.get("type") == "image" and o.get("data"):
                        img_b64 = o["data"]
                        break
            if not img_b64:
                last_err = f"No image in response for {key}: {list(data.keys())}"
                time.sleep(2)
                continue

            img_bytes = base64.b64decode(img_b64)
            with open(raw_jpg, "wb") as f:
                f.write(img_bytes)
            sips_convert_to_png(raw_jpg, raw_png)
            return raw_png
        except Exception as e:
            last_err = str(e)
            time.sleep(2 + attempt * 2)

    raise RuntimeError(f"Failed generating {key}: {last_err}")


# ---------------------------------------------------------------------------
# Complete 37-Asset Manifest (Sections 2.2 - 2.6 of game_design_spec.md)
# ---------------------------------------------------------------------------

ASSETS = [
    # --- 2.2 Clean 800x600 Backgrounds ---
    {
        "key": "bg_title_finale",
        "kind": "bg",
        "frames": 1,
        "w": 800,
        "h": 600,
        "anchor": (0.0, 0.0),
        "aspect_ratio": "4:3",
        "refs": ["yt__e94mO0Sy9s_sddefault.jpg", "yt_GzoNfW3liaE_3.jpg"],
        "prompt": (
            f"{STYLE_BASE} Recreate ONLY the completely empty winter landscape background from the Title/Finale screens "
            "at 4:3 aspect ratio: solid pure black (#000000) night sky across the top 24% (y=0..145), jagged icy cyan-and-white "
            "snow-capped mountain peaks across the horizon (y=75..165), and a smooth solid periwinkle-blue (#7D8EC6) snowfield "
            "filling the lower 75% (y=145..600). CRITICAL: Remove ALL logos, ALL text, Santa portrait medallion, parchment scroll, "
            "buttons, elves, Christmas lights, and falling snowflakes. Pure empty winter sky, mountains, and snowfield only."
        ),
    },
    {
        "key": "bg_gameplay_split",
        "kind": "bg",
        "frames": 1,
        "w": 800,
        "h": 600,
        "anchor": (0.0, 0.0),
        "aspect_ratio": "4:3",
        "refs": ["giantbomb_title.png", "hg101_3.png", "yt_GzoNfW3liaE_maxresdefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Recreate ONLY the completely empty 50/50 split-screen bowling lane background at 4:3 aspect ratio, "
            "divided vertically down the exact center by a crisp solid black bar (10px wide at x=395..405). "
            "LEFT HALF (x=0..395): lavender-blue winter sky, white snow-capped mountain peak in upper-left, steep 1-point "
            "perspective glossy icy-blue and white center-lit bowling lane widening toward the bottom with dark blue-purple "
            "gutter troughs and white snowbanks on both sides, leading straight into an empty pitch-black arched ice cave mouth "
            "in the upper middle (x=151..248, y=206..286). "
            "RIGHT HALF (x=405..800): zoomed-in wide glossy icy-blue/white pin deck (y=324..600) with dark blue-purple side ice walls, "
            "leading into an enlarged pitch-black arched ice cave mouth (x=425..774, y=138..324) with icy purple-blue ridge. "
            "CRITICAL: ZERO elves, ZERO Santa, ZERO frogs, ZERO reindeer, ZERO rabbits, ZERO bowling balls, ZERO scoreboard, "
            "ZERO 10-pin box, ZERO aiming cones, ZERO Christmas lights, ZERO text. Pure empty icy split-screen scenery only."
        ),
    },

    # --- 2.3 Elf Pin Sprites ---
    {
        "key": "elf_idle",
        "kind": "sprite",
        "frames": 2,
        "w": 96,
        "h": 144,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf from the reference screenshot, standing straight facing forward, "
            "wearing red Santa hat with white fur brim and yellow-gold bell/pom-pom, pointed ears, round pink nose, bushy white "
            "mustache and beard, forest green tunic with black belt, red socks, and curled orange-gold elf shoes. "
            "Exactly 2 full-body frames arranged side-by-side in one horizontal row with a wide empty gap between them: "
            "LEFT frame: droopy half-lidded bored eyes open, arms relaxed at sides; "
            "RIGHT frame: eyes blinked shut with subtle relaxed knee bounce. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_panic",
        "kind": "sprite",
        "frames": 2,
        "w": 96,
        "h": 144,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["yt_wbkK_eH-ma4_maxresdefault.jpg", "yt_GzoNfW3liaE_maxresdefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf screaming in terror before being hit by the bowling ball. "
            "Red Santa hat with white fur & yellow bell, green tunic with black belt, curled orange shoes. "
            "Exactly 2 full-body frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: both arms thrown straight up overhead, wide bulging terrified eyes, huge open oval screaming mouth; "
            "RIGHT frame: higher panicked jump/tremble with arms flung wider and mouth screaming even wider. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_dodge_sidestep",
        "kind": "sprite",
        "frames": 2,
        "w": 112,
        "h": 144,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf dodging with cocky attitude. "
            "Red Santa hat with yellow bell, white beard/mustache, green tunic, black belt, curled orange shoes. "
            "CRITICAL: Draw ONLY the elf character by himself — DO NOT draw any bowling ball or speed lines! "
            "Exactly 2 full-body frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: rapid sideways hop/lean to the left with cheeky smirk; "
            "RIGHT frame: smug triumphant pose with hands on hips and cocky grin. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_dodge_splits",
        "kind": "sprite",
        "frames": 2,
        "w": 128,
        "h": 144,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf performing a mid-air jumping splits dodge over the bowling ball. "
            "Red Santa hat with yellow bell, white beard, green tunic, curled orange shoes. "
            "Exactly 2 full-body frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: leaping upward, legs beginning to splay out, huge smug grin; "
            "RIGHT frame: full mid-air horizontal splits with both legs kicked wide out to the sides and arms spread cheerfully. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_tumble",
        "kind": "sprite",
        "frames": 4,
        "w": 128,
        "h": 128,
        "anchor": (0.5, 0.5),
        "aspect_ratio": "16:9",
        "refs": ["yt_GzoNfW3liaE_maxresdefault.jpg", "yt_t9iGGwG5EjM_hq.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf tumbling as a knocked-over mid-air ragdoll! "
            "Red Santa hat with yellow bell, white beard, green tunic, curled orange shoes. "
            "Exactly 4 distinct spinning/flailing poses arranged left-to-right in ONE horizontal row with wide empty gaps between each pose: "
            "1) tilted 45 degrees backward arms flailing, shocked eyes; "
            "2) upside-down head-first with orange curled shoes pointing up; "
            "3) sideways horizontal spin with hat askew and wide shocked eyes; "
            "4) angled forward tumble arms and legs sprawled. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_knocked_down",
        "kind": "sprite",
        "frames": 2,
        "w": 128,
        "h": 96,
        "anchor": (0.5, 0.8),
        "aspect_ratio": "4:3",
        "refs": ["yt_GzoNfW3liaE_maxresdefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf sprawled knocked down flat on the ice after being bowled over. "
            "Red Santa hat, white beard, green tunic, curled orange shoes. "
            "Exactly 2 full-body poses side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: sprawled sideways/flat on back with squinting dazed eyes and tongue sticking out groggily; "
            "RIGHT frame: sprawled face-down/sideways with green tunic hiked up exposing bare peach buttocks. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_moon",
        "kind": "sprite",
        "frames": 4,
        "w": 96,
        "h": 144,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "16:9",
        "refs": ["hg101_4.png", "giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf turned around facing away in a slapstick 1999 cartoon rear-facing wiggle taunt (exact pose of the elves in hg101_4.png). "
            "Red Santa hat with white fur & yellow bell, green tunic lifted in back, green trousers lowered around curled orange shoes, plain solid peach cartoon rear cheeks matching hg101_4.png (no patterns, no polka dots). "
            "Exactly 4 full-body frames arranged left-to-right in ONE horizontal row with wide empty space between each frame: "
            "1) centered pose; 2) hips wiggled left; 3) centered pose; 4) hips wiggled right. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_fart_strain",
        "kind": "sprite",
        "frames": 2,
        "w": 96,
        "h": 144,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf straining to fart, then looking guilty. "
            "Red Santa hat with yellow bell, white beard, green tunic with black belt, curled orange shoes. "
            "Exactly 2 full-body frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: furrowed angry eyebrows, puffed rosy cheeks, clenched teeth, fists clenched straining hard; "
            "RIGHT frame: relaxed posture with sheepish side-eye guilty smirk looking toward neighbor. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_nose_pinch",
        "kind": "sprite",
        "frames": 2,
        "w": 96,
        "h": 144,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf reacting in disgust to a neighbor's fart. "
            "Red Santa hat with yellow bell, white beard, green tunic, curled orange shoes. "
            "Exactly 2 full-body frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: one hand tightly pinching his pink nose shut, disgusted grimace, other hand waving air away; "
            "RIGHT frame: still pinching nose shut while pointing accusingly sideways with the other hand. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_fart_cloud",
        "kind": "sprite",
        "frames": 3,
        "w": 96,
        "h": 80,
        "anchor": (0.5, 0.5),
        "aspect_ratio": "16:9",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of a cartoon toxic lime-green fart gas puff cloud (#55CC22 to #99EE44) with bold dark green/black "
            "cartoon cloud outlines and wispy stink swirls. "
            "Exactly 3 separate cloud frames arranged left-to-right in ONE horizontal row with wide empty space between each: "
            "1) small compact green puff; 2) larger billowing green stink cloud; 3) wide dissipating wispy green gas puff. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_sign_local",
        "kind": "sprite",
        "frames": 2,
        "w": 116,
        "h": 168,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "model": "gemini-3-pro-image",
        "refs": ["yt__e94mO0Sy9s_sddefault.jpg", "giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf holding up a rectangular white/tan cardboard picket sign on a wooden stick. "
            "The sign MUST read clearly in bold hand-painted black capital letters on 3 lines:\n"
            "ELVES\nLOCAL 542\nON STRIKE!\n"
            "Elf wears red Santa hat with yellow bell, white beard, green tunic, curled orange shoes. "
            "Exactly 2 full-body frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: holding picket sign lower near shoulder; RIGHT frame: pumping picket sign higher overhead. "
            "Keep every letter crisp and exact: ELVES LOCAL 542 ON STRIKE! "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_sign_santasux",
        "kind": "sprite",
        "frames": 2,
        "w": 116,
        "h": 168,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "model": "gemini-3-pro-image",
        "refs": ["hg101_3.png", "giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf holding up a rectangular white cardboard picket sign on a brown wooden stick. "
            "The sign MUST read clearly in bold hand-painted black capital letters on 2 lines:\n"
            "SANTA\nSUX!\n"
            "Elf wears red Santa hat with yellow bell, white beard, green tunic, curled orange shoes. "
            "Exactly 2 full-body frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: holding SANTA SUX! sign at chest/shoulder height; RIGHT frame: pumping SANTA SUX! sign high overhead. "
            "Spell SANTA SUX! accurately and legibly. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_sign_wages",
        "kind": "sprite",
        "frames": 2,
        "w": 116,
        "h": 168,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "model": "gemini-3-pro-image",
        "refs": ["hg101_3.png", "giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic NStorm Elf holding up a rectangular white cardboard picket sign on a brown wooden stick. "
            "The sign MUST read clearly in bold hand-painted black capital letters on 3 lines:\n"
            "FEWER TOYS!\nHIGHER\nWAGES!\n"
            "Elf wears red Santa hat with yellow bell, white beard, green tunic, curled orange shoes. "
            "Exactly 2 full-body frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: holding picket sign mid-height; RIGHT frame: pumping picket sign high overhead shouting in protest. "
            "Spell FEWER TOYS! HIGHER WAGES! accurately. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "elf_dance",
        "kind": "sprite",
        "frames": 4,
        "w": 104,
        "h": 144,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "16:9",
        "refs": ["yt_GzoNfW3liaE_3.jpg", "giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic Elf doing the 90s hip-hop 'Elf, Elf, Baby!' dance (as seen in yt_GzoNfW3liaE_3.jpg). "
            "Red Santa hat with yellow bell, happy grin, white beard, green tunic with black belt, curled orange shoes. "
            "Exactly 4 full-body dance frames arranged left-to-right in ONE horizontal row with wide empty space between each: "
            "1) knees bent, arms crossed in front of chest, leaning left; "
            "2) standing bounce, arms pumping out; "
            "3) knees bent, arms crossed, leaning right; "
            "4) upbeat hip-hop groove pointing/snapping fingers. "
            f"{CHROMA_RULE}"
        ),
    },

    # --- 2.4 Pinsetter & Santa Sprites ---
    {
        "key": "pinsetter_claw",
        "kind": "sprite",
        "frames": 2,
        "w": 84,
        "h": 180,
        "anchor": (0.5, 0.25),
        "aspect_ratio": "4:3",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of a mechanical bowling pinsetter head-gripper claw on a long vertical metallic steel rod extending from the top. "
            "At the bottom of the rod is a curved gray gridded metallic wire-mesh cage/basket gripper sized to clamp an elf's head. "
            "Exactly 2 frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: claw prongs closed in tight clamping position; "
            "RIGHT frame: claw prongs opened wide in release position. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "pinsetter_sweep",
        "kind": "sprite",
        "frames": 1,
        "w": 390,
        "h": 160,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "16:9",
        "refs": ["yt_GzoNfW3liaE_maxresdefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Single mechanical bowling alley sweep bar rake: a very wide horizontal silver-gray steel blade/bar across the bottom "
            "with a black cartoon outline and subtle metallic sheen, attached at its center to a vertical metallic piston rod extending straight up. "
            "Cleanly centered horizontally. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "santa_back_peek",
        "kind": "sprite",
        "frames": 2,
        "w": 140,
        "h": 120,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of Santa Claus from behind/rear 3/4 view (matching bottom-left of giantbomb_title.png), "
            "showing his red Santa hat with white fur trim and white pom-pom, flowing curly white hair, white collar, and hint of side profile mustache. "
            "Exactly 2 frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: facing forward down-lane; RIGHT frame: subtle head bob/hat pom-pom tilt. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "santa_back_throw",
        "kind": "sprite",
        "frames": 3,
        "w": 240,
        "h": 210,
        "anchor": (0.45, 1.0),
        "aspect_ratio": "16:9",
        "refs": ["yt_wbkK_eH-ma4_maxresdefault.jpg", "yt_6xiqUzUQzYk_maxresdefault.jpg", "hg101_5.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of Santa Claus from rear 3/4 view from the waist up, wearing red Santa hat, curly white hair, "
            "and bright red bowling shirt with white cursive 'Santa' + bowling ball & 2 pins emblem on the back. "
            "Exactly 3 poses arranged left-to-right in ONE horizontal row with wide empty space between each: "
            "1) backswing windup holding a glossy black bowling ball in right hand pulled back; "
            "2) forward release crouch extending arm down-lane; "
            "3) outstretched bowling follow-through pose pointing right hand down-lane (exact pose of yt_wbkK_eH-ma4_maxresdefault.jpg). "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "santa_back_celebrate",
        "kind": "sprite",
        "frames": 2,
        "w": 240,
        "h": 220,
        "anchor": (0.45, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["yt_wbkK_eH-ma4_maxresdefault.jpg", "yt_GzoNfW3liaE_maxresdefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of Santa Claus from rear 3/4 view from waist up, wearing red Santa hat, curly white hair, "
            "and bright red bowling shirt with white cursive 'Santa' + bowling ball & pins emblem on the back. "
            "Exactly 2 celebratory frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: thrusting BOTH arms straight overhead in a big 'V' victory pose with clenched fists; "
            "RIGHT frame: pumping both raised fists slightly higher in joyful strike celebration. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "santa_front_happy",
        "kind": "sprite",
        "frames": 2,
        "w": 220,
        "h": 200,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["yt_GzoNfW3liaE_maxresdefault.jpg", "yt__e94mO0Sy9s_sddefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of front-facing chest-up Santa Claus turning toward the viewer (matching bottom-left of yt_GzoNfW3liaE_maxresdefault.jpg): "
            "red Santa hat with white trim, round wire glasses, big rosy pink nose & cheeks, white mustache & fluffy beard, "
            "bright red bowling shirt with white cursive 'Santa' on the sleeve/chest. "
            "Exactly 2 frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: jolly wide open-mouth smile/chuckle; RIGHT frame: cheerful winking grin. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "santa_front_annoyed",
        "kind": "sprite",
        "frames": 2,
        "w": 220,
        "h": 200,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "4:3",
        "refs": ["yt_GzoNfW3liaE_maxresdefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of front-facing chest-up Santa Claus matching yt_GzoNfW3liaE_maxresdefault.jpg "
            "(red Santa hat, round wire glasses, rosy nose, white mustache & beard, red shirt with 'Santa' cursive on sleeve), "
            "but with annoyed/grumpy/sheepish reaction expressions for gutter balls and misses. "
            "Exactly 2 frames side-by-side in one horizontal row with wide empty space between them: "
            "LEFT frame: furrowed brows, squinted eyes, sheepish grumpy frown; "
            "RIGHT frame: exasperated eye-roll/grimace shrugging slightly. "
            f"{CHROMA_RULE}"
        ),
    },

    # --- 2.5 Wildlife & Hazard Sprites ---
    {
        "key": "frog_kalvin",
        "kind": "sprite",
        "frames": 4,
        "w": 64,
        "h": 56,
        "anchor": (0.5, 0.9),
        "aspect_ratio": "16:9",
        "refs": ["giantbomb_title.png", "yt_6xiqUzUQzYk_maxresdefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of Kalvin Kroaker, the bright green cartoon frog with yellow belly and red-and-white Santa hat "
            "(as seen in giantbomb_title.png and yt_6xiqUzUQzYk_maxresdefault.jpg). "
            "Exactly 4 frames arranged left-to-right in ONE horizontal row with wide empty space between each: "
            "1) crouched idle facing right; "
            "2) mid-hop stretched diagonally upward facing right; "
            "3) throat-puffed croaking pose; "
            "4) flattened pancake-splat green frog carcass in a small crimson blood puddle (still wearing tiny Santa hat). "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "hawk_swoop",
        "kind": "sprite",
        "frames": 3,
        "w": 128,
        "h": 96,
        "anchor": (0.5, 0.5),
        "aspect_ratio": "16:9",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of a cartoon brown feathered hawk/eagle predator with hooked yellow beak, sharp talons, and spread wings. "
            "Exactly 3 frames arranged left-to-right in ONE horizontal row with wide empty space between each: "
            "1) swooping diagonally down-right with wings swept back and talons open; "
            "2) braking wings spread wide grabbing downward; "
            "3) flying diagonally up-right clutching a tiny squashed green frog wearing a red Santa hat in its talons. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "reindeer_stand",
        "kind": "sprite",
        "frames": 3,
        "w": 112,
        "h": 112,
        "anchor": (0.5, 0.95),
        "aspect_ratio": "16:9",
        "refs": ["yt_GzoNfW3liaE_maxresdefault.jpg", "hg101_5.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of the classic brown cartoon reindeer with tan antlers and hooves facing right (as seen on the left snowbank in yt_GzoNfW3liaE_maxresdefault.jpg). "
            "Exactly 3 full-body frames arranged left-to-right in ONE horizontal row with wide empty space between each: "
            "1) walk stride A (front-left leg forward); "
            "2) walk stride B (front-right leg forward); "
            "3) standing still looking slightly toward viewer/lane with subtle ear/head turn. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "reindeer_ko",
        "kind": "sprite",
        "frames": 1,
        "w": 128,
        "h": 88,
        "anchor": (0.5, 0.85),
        "aspect_ratio": "4:3",
        "refs": ["yt_t9iGGwG5EjM_hq.jpg", "yt_zEMkveCkraQ_1.jpg"],
        "prompt": (
            f"{STYLE_BASE} Single sprite of the brown reindeer collapsed KNOCKED OUT belly-down and face-first flat on the ground "
            "(matching yt_t9iGGwG5EjM_hq.jpg): legs splayed flat out behind, antlers drooping forward, wide dazed eyes, and a glossy black "
            "bowling ball half-buried beneath its chest. CRITICAL: NO dizzy stars, NO snow patch underneath. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "rabbit_hop",
        "kind": "sprite",
        "frames": 4,
        "w": 64,
        "h": 56,
        "anchor": (0.5, 0.9),
        "aspect_ratio": "16:9",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of a cute fluffy white cartoon rabbit with pink inner ears, fluffy tail, and dark cartoon outlines. "
            "Exactly 4 frames arranged left-to-right in ONE horizontal row with wide empty space between each: "
            "1) crouched idle sniffing facing right; "
            "2) mid-hop stretched forward; "
            "3) skidding alert upright ears; "
            "4) comical squatting poop pose looking sideways. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "rabbit_poop",
        "kind": "sprite",
        "frames": 1,
        "w": 32,
        "h": 24,
        "anchor": (0.5, 0.8),
        "aspect_ratio": "1:1",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Single small cartoon coiled brown dropping / poop smudge pile with crisp black outline, centered cleanly. "
            f"{CHROMA_RULE}"
        ),
    },

    # --- 2.6 Props, Logos & UI Sprites ---
    {
        "key": "bowling_ball",
        "kind": "sprite",
        "frames": 4,
        "w": 96,
        "h": 96,
        "anchor": (0.5, 0.5),
        "aspect_ratio": "16:9",
        "refs": ["yt_wbkK_eH-ma4_maxresdefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of a glossy jet-black 16-pound bowling ball with a crisp curved white specular shine arc and 3 dark gray finger holes. "
            "Exactly 4 identical-sized circular balls arranged left-to-right in ONE horizontal row with wide empty space between each, "
            "showing the 3 finger holes rotating smoothly across 4 roll angles (top-right, bottom-right, bottom-left, top-left). "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "aim_cone",
        "kind": "sprite",
        "frames": 4,
        "w": 32,
        "h": 48,
        "anchor": (0.5, 1.0),
        "aspect_ratio": "16:9",
        "refs": ["giantbomb_title.png", "yt_GzoNfW3liaE_maxresdefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of 4 narrow upright triangular bowling-pin aiming cones with thin black outlines, arranged left-to-right in ONE horizontal row with wide empty gaps: "
            "1) dark maroon-red (#660A0A) cone; "
            "2) bright glowing yellow (#FFEE00) cone; "
            "3) bright orange (#FF7700) cone; "
            "4) bright royal blue (#1166DD) cone. "
            "All 4 cones must have the exact same upright narrow triangle silhouette. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "ui_scoreboard_wood",
        "kind": "sprite_stretch",
        "frames": 1,
        "w": 660,
        "h": 160,
        "anchor": (0.0, 0.0),
        "aspect_ratio": "16:9",
        "model": "gemini-3-pro-image",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Extract and isolate ONLY the horizontal wooden '*nstormomatic' scoreboard plank floating centered in the middle of a large solid #FF00FF magenta canvas with wide empty #FF00FF magenta space above and below it: "
            "dark brown wood-grain horizontal rounded-edge plank with thick black border, a wide solid pitch-black inner display rectangle cutout, "
            "white italic cursive 'Santa' on the left inside the black cutout, and white retro cursive '*nstormomatic' logo centered along the bottom wooden rim. "
            "CRITICAL: Leave the inner score area to the right of 'Santa' completely empty solid pitch black (NO frame numbers 1-10, NO white boxes, NO EXIT button, NO Christmas lights). "
            "Remove ALL icy bowling lane, ALL mountains, ALL Santa head, ALL pin box, and everything outside the wooden plank, replacing everything outside the wooden plank with flat solid #FF00FF magenta. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "ui_christmas_bulb",
        "kind": "bulbs",
        "frames": 14,
        "w": 24,
        "h": 28,
        "anchor": (0.5, 0.5),
        "aspect_ratio": "16:9",
        "interior_holes": False,
        "refs": ["giantbomb_title.png", "yt__e94mO0Sy9s_sddefault.jpg"],
        "prompt": (
            f"{STYLE_BASE} Sprite sheet of classic 1999 cartoon C7/teardrop Christmas light bulbs, each with a small dark green metal socket base and crisp black outline, "
            "arranged in 2 clean horizontal rows of 7 bulbs each (14 bulbs total) with wide empty space between every bulb! "
            "TOP ROW (7 bright glowing LIT bulbs left-to-right): 1) bright red, 2) bright lime green, 3) bright royal blue, 4) bright yellow, 5) bright cyan, 6) bright hot-pink/violet (#EE33AA), 7) bright orange. "
            "BOTTOM ROW (same 7 colors in dark unlit DIM glass state): 1) dark maroon, 2) dark forest green, 3) dark navy blue, 4) dark olive-yellow, 5) dark teal, 6) dark plum-purple, 7) dark burnt-orange. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "ui_pin_box",
        "kind": "sprite_stretch",
        "frames": 1,
        "w": 116,
        "h": 108,
        "anchor": (0.5, 0.5),
        "aspect_ratio": "4:3",
        "refs": ["giantbomb_title.png"],
        "prompt": (
            f"{STYLE_BASE} Recreate ONLY the empty bottom-center metallic silver-blue beveled square-ish HUD box from giantbomb_title.png: "
            "light silver-blue vertical/diagonal gradient (#D8E2EA to #A8B8C8) with a crisp 2px black outer border. "
            "CRITICAL: Completely EMPTY inside — NO red circles, NO yellow/brown dots! Empty beveled metallic box only. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "ui_scroll",
        "kind": "sprite_stretch",
        "frames": 1,
        "w": 440,
        "h": 260,
        "anchor": (0.0, 0.0),
        "aspect_ratio": "16:9",
        "refs": ["yt__e94mO0Sy9s_sddefault.jpg", "yt_28TyIsCwkQo_2.jpg"],
        "prompt": (
            f"{STYLE_BASE} Recreate ONLY the empty unrolled tan parchment scroll from the Title screen (yt__e94mO0Sy9s_sddefault.jpg): "
            "warm tan/khaki paper (#C6BC98) with a curled paper roll edge on the top-left and curled bottom-right edge with warm brown shading (#9F946E) and crisp dark outline. "
            "CRITICAL: Completely BLANK parchment surface — ZERO text, ZERO snowflakes, ZERO buttons. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "logo_elf_bowling",
        "kind": "sprite",
        "frames": 1,
        "w": 500,
        "h": 150,
        "anchor": (0.5, 0.5),
        "aspect_ratio": "16:9",
        "model": "gemini-3-pro-image",
        "refs": ["yt__e94mO0Sy9s_sddefault.jpg", "yt_GzoNfW3liaE_3.jpg"],
        "prompt": (
            f"{STYLE_BASE} Recreate ONLY the iconic 'elf bowling' title logo from yt__e94mO0Sy9s_sddefault.jpg: "
            "chunky tilted white brush-script lowercase text reading 'elf' stacked above 'bowling' with a thick heavy black outline, "
            "and on the right side a glossy black 3-hole bowling ball smashing into 2 flying white bowling pins with red neck stripes. "
            "Spell 'elf' and 'bowling' cleanly and legibly. NO background mountains, NO snowflakes, NO copyright text. "
            f"{CHROMA_RULE}"
        ),
    },
    {
        "key": "santa_medallion",
        "kind": "sprite",
        "frames": 1,
        "w": 192,
        "h": 192,
        "anchor": (0.5, 0.5),
        "aspect_ratio": "1:1",
        "refs": ["yt__e94mO0Sy9s_sddefault.jpg", "yt_28TyIsCwkQo_2.jpg"],
        "prompt": (
            f"{STYLE_BASE} Recreate ONLY the circular Santa Portrait Medallion badge from the upper-left of the Title screen (yt__e94mO0Sy9s_sddefault.jpg): "
            "a crisp circular badge bordered by a light icy-blue ring and dark blue interior background, showing chest-up Santa Claus facing 3/4 right, "
            "winking and smiling warmly with round wire glasses, rosy nose/cheeks, fluffy white beard/mustache, red Santa hat, and red suit with white cursive 'Santa' on the sleeve. "
            "Keep the entire circle intact and uncropped. "
            f"{CHROMA_RULE}"
        ),
    },
]


# ---------------------------------------------------------------------------
# Processing Per Asset Type
# ---------------------------------------------------------------------------

def process_asset(spec, raw_png_path):
    key = spec["key"]
    kind = spec["kind"]
    out_png = os.path.join(OUT_DIR, f"{key}.png")
    os.makedirs(OUT_DIR, exist_ok=True)

    if kind == "bg":
        # Resize opaque 4:3 image cleanly to 800x600
        tmp_resized = os.path.join(TMP_DIR, f"{key}_800x600.png")
        sips_resize_png(raw_png_path, tmp_resized, spec["w"], spec["h"])
        w, h, rgba = read_png(tmp_resized)
        try:
            os.remove(tmp_resized)
        except OSError:
            pass
        if key == "bg_gameplay_split":
            # Enforce crisp 10px solid #000000 center divider bar at x=395..405
            for y in range(h):
                for x in range(395, 405):
                    di = (y * w + x) * 4
                    rgba[di] = 0
                    rgba[di + 1] = 0
                    rgba[di + 2] = 0
                    rgba[di + 3] = 255
        write_png(out_png, w, h, rgba, opaque=True)
        # Also create compressed JPEG copy for compact bundling of opaque 800x600 backgrounds
        out_jpg = os.path.join(OUT_DIR, f"{key}.jpg")
        sips_to_jpeg(out_png, out_jpg, quality=88)
        return out_png

    w, h, rgba = read_png(raw_png_path)
    interior_holes = spec.get("interior_holes", True)
    rgba = remove_magenta_background(w, h, rgba, interior_holes=interior_holes)

    if kind == "bulbs":
        # Two rows of 7 bulbs = 14 frames
        mid_y = h // 2
        # Find vertical split row near mid_y with fewest opaque pixels
        row_counts = [0] * h
        for y in range(h):
            c = 0
            row = y * w
            for x in range(w):
                if rgba[(row + x) * 4 + 3] > 20:
                    c += 1
            row_counts[y] = c
        split_y = min(range(h // 3, (2 * h) // 3), key=lambda y: row_counts[y])
        top_boxes = split_horizontal_frames(w, h, rgba, 7, y0=0, y1=split_y)
        bot_boxes = split_horizontal_frames(w, h, rgba, 7, y0=split_y, y1=h)
        boxes = top_boxes + bot_boxes
        frame_bufs = [crop_rgba(w, h, rgba, x0, y0, x1, y1) for (x0, y0, x1, y1) in boxes]
        sw, sh, strip = pack_frames_to_strip(frame_bufs, spec["w"], spec["h"], 0.5, 0.5, margin=2, prefix=key)
        write_png(out_png, sw, sh, strip, opaque=False)
        return out_png

    boxes = split_horizontal_frames(w, h, rgba, spec["frames"])
    frame_bufs = [crop_rgba(w, h, rgba, x0, y0, x1, y1) for (x0, y0, x1, y1) in boxes]

    if kind == "sprite_stretch":
        sw, sh, strip = pack_exact_stretch(frame_bufs, spec["w"], spec["h"], prefix=key)
    else:
        ax, ay = spec["anchor"]
        margin = 1 if spec["w"] <= 36 else 2
        sw, sh, strip = pack_frames_to_strip(frame_bufs, spec["w"], spec["h"], ax, ay, margin=margin, prefix=key)

    write_png(out_png, sw, sh, strip, opaque=False)
    return out_png


def write_bundle():
    graphics_map = {}
    meta_map = {}
    for spec in ASSETS:
        key = spec["key"]
        if spec["kind"] == "bg":
            # Use JPEG for opaque 800x600 backgrounds to keep bundle compact & fast
            jpg_path = os.path.join(OUT_DIR, f"{key}.jpg")
            png_path = os.path.join(OUT_DIR, f"{key}.png")
            src = jpg_path if os.path.exists(jpg_path) else png_path
            mime = "image/jpeg" if src.endswith(".jpg") else "image/png"
        else:
            src = os.path.join(OUT_DIR, f"{key}.png")
            mime = "image/png"
        with open(src, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        graphics_map[key] = f"data:{mime};base64,{b64}"
        meta_map[key] = {
            "frameCount": spec["frames"],
            "frameWidth": spec["w"],
            "frameHeight": spec["h"],
            "anchorX": spec["anchor"][0],
            "anchorY": spec["anchor"][1],
        }

    js_content = (
        "// Auto-generated by tools/build_graphics.py — 1999 Elf Bowling Clean-Slate Rebuild\n"
        "// Total assets: " + str(len(ASSETS)) + "\n"
        "window.ELF_BOWL_GRAPHICS = " + json.dumps(graphics_map, separators=(",", ":")) + ";\n"
        "window.ELF_BOWL_GRAPHICS_META = " + json.dumps(meta_map, indent=2) + ";\n"
    )
    os.makedirs(os.path.dirname(BUNDLE_PATH), exist_ok=True)
    with open(BUNDLE_PATH, "w", encoding="utf-8") as f:
        f.write(js_content)
    size_kb = os.path.getsize(BUNDLE_PATH) / 1024.0
    print(f"Wrote {BUNDLE_PATH} ({len(ASSETS)} assets, {size_kb:.1f} KB)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", help="Comma-separated asset keys to process", default="")
    parser.add_argument("--repack-only", action="store_true", help="Skip API calls and re-slice from raw/")
    parser.add_argument("--force", action="store_true", help="Force regenerate raw images")
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(RAW_DIR, exist_ok=True)
    os.makedirs(TMP_DIR, exist_ok=True)

    only_set = set(k.strip() for k in args.only.split(",") if k.strip()) if args.only else None
    targets = [s for s in ASSETS if (only_set is None or s["key"] in only_set)]
    print(f"Processing {len(targets)} asset(s) (repack_only={args.repack_only}, force={args.force})...")

    def run_one(spec):
        k = spec["key"]
        raw_png = os.path.join(RAW_DIR, f"{k}.png")
        if not args.repack_only:
            raw_png = generate_raw_image(k, spec, force=args.force)
        elif not os.path.exists(raw_png):
            raise FileNotFoundError(f"Missing raw PNG for {k}: {raw_png}")
        out_png = process_asset(spec, raw_png)
        return k, out_png

    errors = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futs = {pool.submit(run_one, spec): spec["key"] for spec in targets}
        for fut in as_completed(futs):
            k = futs[fut]
            try:
                _, out_png = fut.result()
                print(f"  [OK] {k} -> {os.path.basename(out_png)}")
            except Exception as e:
                print(f"  [ERR] {k}: {e}", file=sys.stderr)
                errors.append((k, str(e)))

    if errors:
        print(f"Completed with {len(errors)} error(s): {errors}", file=sys.stderr)
        sys.exit(1)

    # Only write full bundle if all 37 assets exist
    missing = [s["key"] for s in ASSETS if not os.path.exists(os.path.join(OUT_DIR, f"{s['key']}.png"))]
    if not missing:
        write_bundle()
    else:
        print(f"Skipped bundle write; {len(missing)} assets not yet generated: {missing[:10]}...")


if __name__ == "__main__":
    main()
