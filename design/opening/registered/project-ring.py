# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.0.0", "opencv-python-headless==5.1.0.95", "Pillow==12.2.0", "PyYAML>=6,<7"]
# ///
"""Offline production of the registered foregrounds. Run `uv run project-ring.py`.

`--output DIR` renders a fresh copy. `--check` measures existing output rasters.
The baseline commit keeps the unmodified RGBA and high-resolution paint available
in the repository without checking duplicate source PNGs into the current tree.
All resampling and compositing is performed on premultiplied channels.
"""

import argparse
import io
import json
import subprocess
from pathlib import Path

import cv2 as cv
import numpy as np
import yaml
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
REGISTERED = ROOT / "design/opening/registered"
BASELINE = "441978a0dd9dcabbf853f63dc2516a97347aca4e"
OPENING = yaml.safe_load((ROOT / "config.yaml").read_text())["opening"]
# Each pair of image vectors is the image of the orthogonal radii of one planar circle.
# x=cx+a cos(t); y=cy+s cos(t)+b sin(t). Positive sine is the near semicircle.
MODELS = {
    "orbit": (1477.0, 903.0, 1268.0, -14.0, 220.0),
    "phone-orbit": (690.0, 1475.0, 533.0, -16.0, 131.0),
}
# Native rectangles around disconnected service craft; they remain on their registered flight paths.
BOXES = {
    "orbit": [
        (302, 690, 375, 723),
        (568, 914, 647, 952),
        (2372, 888, 2448, 922),
        (2198, 1213, 2338, 1264),
        (1461, 1011, 1487, 1040),
    ],
    "phone-orbit": [(138, 1340, 188, 1367), (1001, 1443, 1075, 1480), (999, 1657, 1050, 1696)],
}


def baseline(path):
    data = subprocess.check_output(["git", "-C", str(ROOT), "show", f"{BASELINE}:{path}"])
    return Image.open(io.BytesIO(data))


def registered_source(key):
    return np.array(baseline(f"design/opening/registered/{key}.png").convert("RGBa"))


def sample(src, x, y):
    return cv.remap(
        src, x.astype("float32"), y.astype("float32"), cv.INTER_CUBIC, borderMode=cv.BORDER_CONSTANT
    )


def blend(a, b, w):
    return np.rint(a * (1 - w[..., None]) + b * w[..., None]).clip(0, 255).astype("uint8")


def smooth(x, a, b):
    u = np.clip((x - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


def source(key):
    base = registered_source(key)
    h, w = base.shape[:2]
    prior = baseline(f"design/opening/{key}.png").convert("RGBA")
    alpha = (
        baseline(f"public/opening/masks/{key}.png")
        .getchannel("A")
        .resize((w, h), Image.Resampling.LANCZOS)
    )
    prior.putalpha(alpha)
    raw = np.array(prior.convert("RGBa"))
    _, lab, stats, _ = cv.connectedComponentsWithStats(np.uint8(raw[..., 3] > 24), 8)
    largest = 1 + int(np.argmax(stats[1:, -1]))
    support = cv.dilate(np.uint8(lab == largest), np.ones((9, 9), np.uint8))
    raw[support == 0] = 0
    y, x = np.ogrid[:h, :w]
    if key == "orbit":
        # Replace the previous local S-bend with the original painted span before tracing it.
        wgt = smooth(x, 2050, 2070) * (1 - smooth(x, 2600, 2650)) * (1 - smooth(y, 874, 883))
    else:
        # Restore the hidden truss under the old oval matte; the new circle will occlude it after projection.
        wgt = np.maximum(
            smooth(x, 164, 188) * (1 - smooth(x, 395, 415)) * (1 - smooth(y, 1458, 1470)),
            smooth(x, 899, 920) * (1 - smooth(x, 1130, 1150)) * (1 - smooth(y, 1435, 1447)),
        )
    base = blend(base, raw, wgt.astype("float32"))
    ships = np.zeros_like(base)
    for l, t, r, b in BOXES[key]:
        ships[t:b, l:r] = base[t:b, l:r]
        base[t:b, l:r] = 0
    return base, ships


def center(t, model):
    cx, cy, a, s, b = model
    return cx + a * np.cos(t), cy + s * np.cos(t) + b * np.sin(t)


def normal(t, model):
    _, _, a, s, b = model
    nx = b * np.cos(t) - s * np.sin(t)
    ny = a * np.sin(t)
    d = np.hypot(nx, ny)
    return nx / d, ny / d


def offsets(src, model, key):
    """Survey dense alpha cross-sections normal to the load-bearing deck, outside the occupied housings."""
    phone = key.startswith("phone")
    n = 2048
    t = np.arange(n) * 2 * np.pi / n
    x, y = center(t, model)
    nx, ny = normal(t, model)
    near = np.sin(t) >= 0
    if phone:
        good = (
            near & (((x > 233) & (x < 688)) | ((x > 1010) & (x < 1187)))
            | (~near & (((x > 205) & (x < 276)) | ((x > 987) & (x < 1105))))
            | (x > 1208)
        )
        fixed = near & (x >= 750) & (x <= 960)
        tip = abs(t - np.pi) < 0.018
        rad = 56
    else:
        good = (
            near & (((x > 395) & (x < 1480)) | ((x > 2283) & (x < 2670)))
            | (~near & (((x > 390) & (x < 603)) | ((x > 2193) & (x < 2494))))
            | (x > 2700)
        )
        fixed = near & (x >= 1635) & (x <= 2165)
        tip = abs(t - np.pi) < 0.018
        rad = 104
    r = np.arange(-rad, rad + 1, dtype="float32")
    vals = cv.remap(
        src[..., 3],
        (x[:, None] + nx[:, None] * r).astype("float32"),
        (y[:, None] + ny[:, None] * r).astype("float32"),
        cv.INTER_LINEAR,
    )
    d = np.full(n, np.nan)
    d[fixed | tip] = 0
    for j in np.flatnonzero(good):
        hits = r[vals[j] > 165]
        groups = [g for g in np.split(hits, np.flatnonzero(np.diff(hits) > 3) + 1) if len(g) >= 7]
        if groups:
            # The foreground crane/bridge can cross the same survey normal as the rail.
            # Select one connected metal deck profile, never both silhouettes together.
            band = min(groups, key=lambda g: abs(float(np.median(g))) - 0.15 * min(45, len(g)))
            if band[0] > -rad and band[-1] < rad:
                d[j] = np.mean(np.percentile(band, [8, 92]))
    known = np.isfinite(d)
    curve = np.interp(t, t[known], d[known], period=2 * np.pi).astype("float32")
    curve = cv.medianBlur(np.tile(curve, 3)[None, :], 5)[0, n : 2 * n]
    curve = cv.GaussianBlur(np.tile(curve, 3)[None, :], (0, 1), sigmaX=4.5)[0, n : 2 * n]
    return t, curve


def displacement(x, y, model, t, d, key):
    cx, cy, a, s, b = model
    u = (x - cx) / a
    v = (y - cy - s * u) / b
    ang = np.arctan2(v, u)
    by_x = np.copysign(np.arccos(np.clip(u, -1, 1)), v)
    # The radial coordinate stays regular at both turnarounds. On the spans,
    # use x sections to keep vertical antennae and window framing straight.
    w = smooth(1 - abs(u), 0.012, 0.11)
    ang += w * (by_x - ang)
    nx, ny = normal(ang, model)
    q = np.interp(ang, t, d, period=2 * np.pi).astype("float32")
    # The close camera is a native high-resolution insert. Its observation block is rigid.
    if key == "orbit":
        lock = smooth(x, 1510, 1640) * (1 - smooth(x, 2168, 2278)) * smooth(y, 738, 770)
    else:
        lock = smooth(x, 685, 730) * (1 - smooth(x, 968, 1008)) * smooth(y, 1424, 1450)
    return (1 - lock) * q * nx, (1 - lock) * q * ny


def back_y(x, model):
    cx, cy, a, s, b = model
    u = (x - cx) / a
    return cy + s * u - b * np.sqrt(np.maximum(0, 1 - u * u))


def material_strip(arr, model, left, right, reach, half_height):
    """Rectify photographic deck bays and choose two matching panel joints for a seamless repeat."""
    yy, xx = np.indices((half_height * 2 + 1, right - left + 1), dtype="float32")
    xx += left
    strip = sample(arr, xx, back_y(xx, model) + (yy - half_height))
    rgb = strip.astype("float32")
    width = strip.shape[1]
    # Include the structural alpha edges when matching joints. A wide separation retains a full run of unique panels.
    pairs = []
    for l in range(5, width // 3):
        for r in range(max(l + reach, width * 2 // 3), width - 6):
            delta = rgb[:, l - 3 : l + 4] - rgb[:, r - 3 : r + 4]
            pairs.append((np.mean(np.abs(delta)), l, r))
    _, l, r = min(pairs)
    return strip[:, l:r], int(left + l)


def rear_return(rear, near, strip, model):
    """Complete the rear girder *behind* the left docking house and its antenna."""
    cx, cy, a, s, _ = model
    start = cx - a
    tip = cy - s
    phone = a < 900
    x0 = max(0, int(start) - 55)
    x1 = int(start) + (154 if phone else 208)
    y0 = int(tip) - (113 if phone else 150)
    y1 = int(tip) + 22
    yy, xx = np.indices((y1 - y0, x1 - x0), dtype="float32")
    xx += x0
    yy += y0
    t = np.linspace(np.pi, np.pi + 0.71, 151)
    px, py = center(t, model)
    nx, ny = normal(t, model)
    length = np.r_[0, np.cumsum(np.hypot(np.diff(px), np.diff(py)))]
    sqd = np.full(xx.shape, np.inf, "float32")
    along = np.zeros_like(xx)
    offset = np.zeros_like(xx)
    for i in range(len(t) - 1):
        vx, vy = px[i + 1] - px[i], py[i + 1] - py[i]
        dx, dy = xx - px[i], yy - py[i]
        u = np.clip((dx * vx + dy * vy) / (vx * vx + vy * vy), 0, 1)
        rx, ry = dx - u * vx, dy - u * vy
        d2 = rx * rx + ry * ry
        closer = d2 < sqd
        along[closer] = (length[i] + u * (length[i + 1] - length[i]))[closer]
        offset[closer] = (rx * nx[i] + ry * ny[i])[closer]
        sqd[closer] = d2[closer]
    h, w = strip.shape[:2]
    upright = sample(np.tile(strip, (1, 3, 1)), along % w + w, (h - 1) * 0.5 - offset)
    # This newly uncovered material may reach only underneath the original opaque front house.
    # Its opaque cover in the near layer eliminates the matte seam at reduced resolution.
    inside = near[y0:y1, x0:x1, 3] >= 252
    cap = (yy <= tip + 3) & (along < length[-1] - 1) & (sqd < (23 if phone else 32) ** 2)
    upright[~(inside & cap)] = 0
    old = rear[y0:y1, x0:x1]
    rear[y0:y1, x0:x1] = over(upright, old)


def separate(arr, ships, model, key):
    h, w = arr.shape[:2]
    cx, _, a, _, _ = model
    yy, xx = np.ogrid[:h, :w]
    X = np.arange(w)
    if key == "orbit":
        cut = np.interp(
            X,
            [0, 210, 320, 385, 755, 1000, 1450, 2035, 2180, 2490, 2720, 2880],
            [851, 853, 852, 858, 873, 821, 731, 738, 818, 887, 889, 889],
        )
        front_mast = (xx > 254) & (xx < 284) & (yy > 766) & (yy < 856)
    else:
        cut = np.interp(
            X,
            [0, 155, 205, 238, 440, 650, 955, 1060, 1165, 1223, 1344],
            [1465, 1464, 1463, 1462, 1434, 1400, 1412, 1447, 1463, 1459, 1459],
        )
        front_mast = (xx > 168) & (xx < 185) & (yy > 1410) & (yy < 1472)
    behind = (yy < cut[None, :]) & ~front_mast
    rear = arr.copy()
    rear[~behind] = 0
    near = arr.copy()
    near[behind] = 0
    craft = ships[..., 3] > 0
    near[craft] = ships[craft]
    # Material for the hidden arc is the photographed truss, rectified into its own local tangent frame.
    # Only a minority of that arc can emerge beyond the planet during camera parallax.
    phone = key.startswith("phone")
    half = 29 if phone else 41
    if phone:
        left = (211, 277, 28)
        right = (989, 1102, 48)
        xmin, xmax = 310, 1040
        low, high = 1290, 1470
    else:
        left = (414, 605, 91)
        right = (2210, 2478, 128)
        xmin, xmax = 535, 2310
        low, high = 624, 834
    ls, lp = material_strip(rear, model, *left, half)
    rs, rp = material_strip(rear, model, *right, half)
    rear_return(rear, near, ls, model)
    # Extend the opaque deck under the right contact enough for separate downsampled alpha layers to meet.
    collar = (
        (xx > cx + a - 70) & (yy >= cut[None, :]) & (yy <= cut[None, :] + 8) & (arr[..., 3] >= 252)
    )
    rear[collar] = arr[collar]
    y, x = np.indices((high - low, xmax - xmin), dtype="float32")
    y += low
    x += xmin
    taper = 1 - (0.24 if phone else 0.31) * np.sin(np.pi * (x - xmin) / (xmax - xmin)) ** 2
    sy = (y - back_y(x, model)) / taper + half

    def tile(strip, origin):
        # Three copies provide filter samples on both sides of the wrap.
        n = strip.shape[1]
        return sample(np.tile(strip, (1, 3, 1)), (x - origin) % n + n, sy)

    left_run = tile(ls, lp)
    right_run = tile(rs, rp)
    side = smooth(x, cx - 45, cx + 45)
    run = blend(left_run, right_run, side)
    if not phone:
        # Translate the rear-left station along the analytic arc. The original photograph
        # placed its bridgehead directly on the limb, leaving no physical rail at its exit.
        x0, x1, y0, y1 = 346, 815, 600, 860
        gy, gx = np.indices((y1 - y0, x1 - x0), dtype="float32")
        gy += y0
        gx += x0
        sx = gx + 135 * smooth(gx, 353, 530)
        moved = sample(rear, sx, gy + back_y(sx, model) - back_y(gx, model))
        sel = smooth(gx, 346, 352) * (1 - smooth(gx, 798, 812))
        rear[y0:y1, x0:x1] = blend(rear[y0:y1, x0:x1], moved, sel)
    # Replace empty pixels behind the station. The authentic girder takes over in unbroken spans at either end.
    existing = rear[low:high, xmin:xmax]
    front_alpha = existing[..., 3:4] / 255
    near_entry = smooth(x, xmin, xmin + (10 if phone else 30))
    far_exit = 1 - smooth(x, xmax - (44 if phone else 85), xmax)
    run = np.rint(run * (near_entry * far_exit)[..., None]).clip(0, 255).astype("uint8")
    rear[low:high, xmin:xmax] = (
        np.rint(existing + run * (1 - front_alpha)).clip(0, 255).astype("uint8")
    )
    return near, rear


def over(bottom, top):
    return np.rint(top + bottom * (1 - top[..., 3:4] / 255)).clip(0, 255).astype("uint8")


def write_rgba(arr, path):
    Image.fromarray(arr, "RGBa").convert("RGBA").save(path, compress_level=4)


def camera_transform(world, key, size):
    """Child sample centers to the registered wide field, via the window brace and band."""
    width, height = size
    outer = OPENING["landmarks"][world]
    inner = OPENING["landmarks"][key]
    scale = outer[2] / inner[2]
    return scale, width * (outer[0] - inner[0] * scale), height * (outer[1] - inner[1] * scale)


def reproject_deck(key, world, src, t, deviation):
    model = MODELS[world]
    height, width = src.shape[:2]
    scale, ox, oy = camera_transform(world, key, (width, height))
    out = np.empty_like(src)
    for start in range(0, height, 128):
        y, x = np.indices((min(128, height - start), width), dtype="float32")
        y += start
        wx = (x + 0.5) * scale + ox - 0.5
        wy = (y + 0.5) * scale + oy - 0.5
        dx, dy = displacement(wx, wy, model, t, deviation, world)
        if key != world:
            for left, top, right, bottom in BOXES[world]:
                ship = (wx >= left) & (wx < right) & (wy >= top) & (wy < bottom)
                dx[ship] = 0
                dy[ship] = 0
        out[start : start + y.shape[0]] = sample(src, x + dx / scale, y + dy / scale)
    if key == "approach":
        # Excise the legacy medium-shot rear fragment. The actual rail is projected
        # separately through this camera and its own circular depth mask below.
        yy, xx = np.ogrid[:height, :width]
        out[(ox + (xx + 0.5) * scale - 0.5 > 2095) & (oy + (yy + 0.5) * scale - 0.5 < 800)] = 0
    return out


def project_to_camera(layer, world, child):
    h, w = layer.shape[:2]
    scale, ox, oy = camera_transform(world, child, (w, h))
    affine = np.float32([[scale, 0, ox + (scale - 1) * 0.5], [0, scale, oy + (scale - 1) * 0.5]])
    return cv.warpAffine(layer, affine, (w, h), flags=cv.WARP_INVERSE_MAP | cv.INTER_CUBIC)


def visible_rear(layer, key):
    h, w = layer.shape[:2]
    x, y, rx, _ = OPENING["planet"][key]
    row, col = np.ogrid[:h, :w]
    coverage = np.clip(np.hypot(col - x * w, row - y * h) - rx * w + 0.5, 0, 1)
    return np.rint(layer * coverage[..., None]).clip(0, 255).astype("uint8")


def render_world(key, output):
    model = MODELS[key]
    src, ships = source(key)
    t, d = offsets(src, model, key)
    registered = reproject_deck(key, key, src, t, d)
    near, rear = separate(registered, ships, model, key)
    write_rgba(rear, output / f"rear-{key}.png")
    write_rgba(near, output / f"near-{key}.png")
    write_rgba(over(visible_rear(rear, key), near), output / f"{key}.png")
    if key == "orbit":
        mid = reproject_deck("approach", key, registered_source("approach"), t, d)
        write_rgba(mid, output / "near-approach.png")
        # Use the delivered straight-alpha masters for the higher magnification entrance at the top edge.
        mid = np.array(Image.open(output / "near-approach.png").convert("RGBa"))
        rear_projected = project_to_camera(
            np.array(Image.open(output / "rear-orbit.png").convert("RGBa")), key, "approach"
        )
        write_rgba(over(visible_rear(rear_projected, "approach"), mid), output / "approach.png")


def archive_webp(output):
    (output / "webp").mkdir(exist_ok=True)
    for key in ["orbit", "phone-orbit", "approach"]:
        with Image.open(output / f"{key}.png") as im:
            for label, width, quality in [("720", 720, 85), ("full", im.width, 92)]:
                img = (
                    im
                    if im.width == width
                    else im.resize(
                        (width, round(im.height * width / im.width)), Image.Resampling.LANCZOS
                    )
                )
                img.save(
                    output / "webp" / f"{key}-{label}.webp", method=4, quality=quality, exact=True
                )


def survey(output, key):
    """Independent 0.1-degree sampling of delivered raster alpha, including the complete hidden arc."""
    near = np.array(Image.open(output / f"near-{key}.png").convert("RGBa"))
    rear = np.array(Image.open(output / f"rear-{key}.png").convert("RGBa"))
    full = over(rear, near)
    model = MODELS[key]
    phone = key.startswith("phone")
    t = np.arange(3600) * np.pi / 1800
    x, y = center(t, model)
    nx, ny = normal(t, model)
    radius = 54 if phone else 102
    dist = np.arange(-radius, radius + 1, dtype="float32")
    mx = (x[:, None] + nx[:, None] * dist).astype("float32")
    my = (y[:, None] + ny[:, None] * dist).astype("float32")
    profiles = cv.remap(full[..., 3], mx, my, cv.INTER_LINEAR)
    # Measure bare deck cross-sections. A station hull or tower is wider than the beam it attaches to.
    front = np.sin(t) > 0
    intervals = {
        "nearLeft": front & ((x > 235) & (x < 687) if phone else (x > 400) & (x < 1480)),
        "nearRight": front & ((x > 1012) & (x < 1190) if phone else (x > 2300) & (x < 2670)),
        "rightTurn": x > (1206 if phone else 2698),
        "rearLeft": ~front
        & (
            ((x > 211) & (x < 276)) | ((x > 396) & (x < 695))
            if phone
            else ((x > 392) & (x < 466)) | ((x > 665) & (x < 1475))
        ),
        "rearRight": ~front & ((x > 695) & (x < 1105) if phone else (x > 1475) & (x < 2490)),
    }
    details = {}
    all_errors = []
    for name, selection in intervals.items():
        errors = []
        for profile in profiles[selection]:
            hits = dist[profile >= 165]
            groups = [
                part
                for part in np.split(hits, np.flatnonzero(np.diff(hits) > 3) + 1)
                if len(part) >= 5 and part[0] > -radius and part[-1] < radius
            ]
            assert groups, f"{key}: missing deck in {name}"
            band = min(groups, key=lambda g: abs(float(np.median(g))) - 0.15 * min(45, len(g)))
            errors.append(float(np.mean(np.percentile(band, [12, 88]))))
        all_errors.extend(errors)
        details[name] = summarize(errors)
    full_center = profiles[:, radius - 5 : radius + 6].max(axis=1)
    rear_half = np.r_[np.arange(1800, 3600), 0]
    rear_samples = cv.remap(
        rear[..., 3],
        mx[rear_half, radius - 4 : radius + 5],
        my[rear_half, radius - 4 : radius + 5],
        cv.INTER_LINEAR,
    ).max(axis=1)
    assert np.all(full_center > 50) and np.all(rear_samples >= 100), f"{key}: physical ring is open"
    summary = summarize(all_errors)
    assert summary["rms"] < 2 and summary["p95"] < 3, f"{key}: deck left the conic"
    height, width = full.shape[:2]
    anchor = OPENING["landmarks"][key]
    ax, ay = round(width * anchor[0]), round(height * anchor[1])
    original = registered_source(key)
    actual = near[ay - 16 : ay + 17, ax - 16 : ax + 17]
    expected = original[ay - 16 : ay + 17, ax - 16 : ax + 17]
    window_error = np.abs(actual.astype("int16") - expected)
    assert np.max(window_error[..., :3]) <= 1 and not np.any(window_error[..., 3]), (
        f"{key}: hero window moved"
    )
    children = {}
    for child in ["approach", "window"] if key == "orbit" else ["phone-window"]:
        plate = project_to_camera(rear, key, child)
        vis = visible_rear(plate, child)[..., 3] > 5
        ys, xs = np.where(vis)
        children[child] = {
            "rawRearPixels": int((plate[..., 3] > 5).sum()),
            "visibleRearPixels": len(xs),
            "visibleRearBounds": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
            if len(xs)
            else None,
        }
        if child.endswith("window"):
            assert not np.any(plate[..., 3] > 5), f"{child}: close-up now needs a rear layer"
    return {
        "total": summary,
        "sections": details,
        "rearCenterlineCoveredSamples": int((rear_samples >= 100).sum()),
        "continuousFullRingSamples": int((full_center > 50).sum()),
        "anchorPatchMaxPremultipliedError": int(window_error.max()),
        "childCameraCoverage": children,
    }


def summarize(errors):
    values = np.asarray(errors)
    return {
        "samples": len(values),
        "rms": round(float(np.sqrt(np.mean(values * values))), 3),
        "p95": round(float(np.quantile(abs(values), 0.95)), 3),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=REGISTERED)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Measure the delivered raster layers without rewriting them.",
    )
    args = parser.parse_args()
    if not args.check:
        args.output.mkdir(parents=True, exist_ok=True)
        for key in MODELS:
            render_world(key, args.output)
        archive_webp(args.output)
    print(json.dumps({key: survey(args.output, key) for key in MODELS}, indent=2))
