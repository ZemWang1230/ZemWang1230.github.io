# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.2.6", "opencv-python-headless==5.1.0.95", "Pillow==12.2.0", "PyYAML>=6,<7"]
# ///
"""Composite the supersampled rear steel with the original rear stations and receiving sleeves.

Pass the native cutout/sleeve directory produced by registered/project-ring.py. For example,
`uv run design/opening/fabricated-ring/compose-rear-detail.py --stations /tmp/opening-stations`.
Generate the input directory with `uv run design/opening/registered/project-ring.py --cutouts DIR --sleeves DIR`.
Outputs are cropped in native camera coordinates, with their own factor of 2 or 3 for delivery.
"""

import argparse
import hashlib
import importlib.util
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import cv2 as cv
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
REGISTERED = ROOT / "design/opening/registered"
# Use the same coverage, metal-only contact shadow and depth order as the canonical assembled rear plate.
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("registered_opening", REGISTERED / "project-ring.py")
registered = importlib.util.module_from_spec(spec)
spec.loader.exec_module(registered)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def full_bounds(images, pad=5):
    boxes = [im.getchannel("A").getbbox() for im in images]
    boxes = [b for b in boxes if b]
    w, h = images[0].size
    return (
        max(0, min(b[0] for b in boxes) - pad),
        max(0, min(b[1] for b in boxes) - pad),
        min(w, max(b[2] for b in boxes) + pad),
        min(h, max(b[3] for b in boxes) + pad),
    )


def enlarge(source, box, size):
    # Filter premultiplied RGB and coverage together, including the fractional mast and antenna edges.
    raw = source.crop(box).convert("RGBa").resize(size, Image.Resampling.LANCZOS).convert("RGBA")
    data = np.array(raw)
    data[data[:, :, 3] == 0] = 0
    return Image.fromarray(data)


def save_png(im, file):
    with TemporaryDirectory(dir=file.parent, prefix=".rear-detail-") as tmp:
        ready = Path(tmp) / file.name
        im.save(ready, compress_level=6)
        ready.replace(file)


def compose(layout, steel_info, stations):
    key = steel_info["camera"]
    s = steel_info["scale"]
    offset_x, offset_y, _, _ = steel_info["bbox"]
    naked = HERE / steel_info["file"]
    assert digest(naked) == steel_info["sha256"]
    native_path = HERE / f"rear-{key}.png"
    final_path = REGISTERED / f"rear-{key}.png"
    station_path = stations / f"rear-{key}.png"
    flange_path = stations / f"flange-rear-{key}.png"
    ring, native, station, flange = [
        registered.open_rgba(p) for p in (native_path, final_path, station_path, flange_path)
    ]
    native_scale = 0.49 if layout == "phone" else 1.0
    reference = registered.over_station(ring, flange, station, native_scale)
    assert np.array_equal(np.asarray(reference), np.asarray(native)), (
        f"{key}: supplied stations/sleeves differ from the official rear composite"
    )
    box = full_bounds((native, ring, station, flange))
    left, top, right, bottom = box
    w = right - left
    h = bottom - top
    size = (w * s, h * s)
    steel = Image.new("RGBA", size)
    hi = registered.open_rgba(naked)
    steel.paste(hi, ((offset_x - left) * s, (offset_y - top) * s))
    high_station = enlarge(station, box, size)
    high_flange = enlarge(flange, box, size)
    complete = registered.over_station(steel, high_flange, high_station, native_scale * s)
    data = np.asarray(complete)
    hull = np.asarray(high_station)
    f = np.asarray(high_flange)
    base = np.asarray(steel)
    opaque = hull[:, :, 3] == 255
    assert opaque.any() and np.array_equal(data[opaque], hull[opaque]), (
        f"{key}: solid structure leaked steel detail"
    )
    # Outside the finite filter footprint of the photo/sleeve contact, preserve the ray-traced master exactly.
    zone = np.uint8((hull[:, :, 3] > 0) | (f[:, :, 3] > 0))
    reach = int(np.ceil(5 * 4 * native_scale * s + 4 * s))
    kernel = np.ones((2 * reach + 1, 2 * reach + 1), np.uint8)
    bare = (base[:, :, 3] > 127) & (cv.dilate(zone, kernel) == 0)
    assert bare.any() and np.array_equal(base[bare], data[bare]), f"{key}: bare steel changed during assembly"
    reduced = complete.convert("RGBa").resize((w, h), Image.Resampling.LANCZOS).convert("RGBA")
    a = np.asarray(native.crop(box).getchannel("A")) > 127
    b = np.asarray(reduced.getchannel("A")) > 127
    iou = np.count_nonzero(a & b) / np.count_nonzero(a | b)
    assert iou > 0.97, f"{key}: registration differs from the native exposure"
    occupied = complete.getchannel("A").getbbox()
    margins = (occupied[0], occupied[1], size[0] - occupied[2], size[1] - occupied[3])
    assert min(margins) >= 2 * s
    file = HERE / f"delivery-rear-{layout}.png"
    save_png(complete, file)
    record = {
        "file": file.name,
        "camera": key,
        "nativeFrame": list(native.size),
        "bbox": [left, top, w, h],
        "bboxConvention": "left, top, width, height in original camera pixels",
        "scale": s,
        "size": list(size),
        "bytes": file.stat().st_size,
        "sha256": digest(file),
        "inputs": {
            "detailSteel": steel_info["sha256"],
            "registeredRear": digest(final_path),
            "rearStations": digest(station_path),
            "rearSleeves": digest(flange_path),
        },
        "checks": {
            "occupiedBBoxInStrip": list(occupied),
            "alphaMarginInStripPx": list(margins),
            "downsampledAlphaIoUWithRegistered": round(float(iou), 6),
            "opaqueStationPixelsPreserved": int(opaque.sum()),
            "uncoveredMetalPixelsPreserved": int(bare.sum()),
        },
    }
    print(layout, record["bbox"], record["size"], record["sha256"], flush=True)
    return record


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stations", type=Path, required=True)
    args = parser.parse_args()
    details = json.loads((HERE / "detail-rear.json").read_text())
    info = {layout: compose(layout, details[layout], args.stations) for layout in ("phone", "wide")}
    (HERE / "delivery-rear.json").write_text(json.dumps(info, indent=2) + "\n")
