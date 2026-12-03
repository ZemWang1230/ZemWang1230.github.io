# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["mitsuba==3.7.1", "numpy==2.2.6", "Pillow==12.2.0", "PyYAML==6.0.3", "pyoidn==2.5.1.0"]
# ///
"""Render the LuxRWA armillary and seat it on the existing photographed plinths."""

import argparse
import hashlib
import io
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "design/opening/fabricated-ring"))
import render as girder

mi = girder.mi
T = mi.ScalarTransform4f
BASELINE = "4fdfab911afe2db8db6964493bdec5dd119aa0d4"
VIEWS = {
    # original wall crop, native instrument width, mounting point in crop, camera elevation
    "wide": ("design/orbit/luxrwa-room.png", (464, 262, 320), 184, (148, 212), 6.0),
    "phone": ("design/opening/mobile-rooms/luxrwa.png", (29, 735, 352), 231, (174, 231), 5.0),
}


def unit(v):
    return np.asarray(v) / np.linalg.norm(v)


def metal(color, roughness, metallic=0.82):
    return {
        "type": "principled",
        "base_color": color if isinstance(color, dict) else {"type": "rgb", "value": color},
        "metallic": metallic,
        "roughness": roughness,
    }


def bitmap(pixels):
    return {
        "type": "bitmap",
        "bitmap": mi.Bitmap(np.ascontiguousarray(pixels, dtype=np.float32)),
        "raw": True,
    }


def surface_maps():
    # Physical engraved hour marks, a rolled edge and subtle lathe lines on the ring stock.
    y, x = np.mgrid[:96, :2160]
    distance = np.minimum(x % 30, 30 - x % 30)
    length = np.where(((x + 15) // 30) % 6 == 0, 62, 33)
    marks = (distance < 1.8) & (y >= 7) & (y < length)
    grain = np.random.default_rng(42).normal(0, 0.016, x.shape)
    brass = np.array([0.60, 0.31, 0.083]) * (0.97 + 0.033 * np.sin(y * 2.4) + grain)[..., None]
    brass[marks] *= 0.16
    w, h = 1536, 768
    land = Image.new("L", (w, h))
    pen = ImageDraw.Draw(land)
    for feature in json.loads((HERE / "land.geojson").read_text())["features"]:
        geometry = feature["geometry"]
        polygons = (
            geometry["coordinates"]
            if geometry["type"] == "MultiPolygon"
            else [geometry["coordinates"]]
        )
        for polygon in polygons:
            for i, boundary in enumerate(polygon):
                pen.polygon(
                    [((lon + 180) * w / 360, (90 - lat) * h / 180) for lon, lat in boundary],
                    fill=0 if i else 255,
                )
    land = np.asarray(land, dtype=float) / 255
    y, x = np.mgrid[:h, :w]
    grid = (np.abs(np.sin(np.pi * x / (w / 24))) < 0.045) | (
        np.abs(np.sin(np.pi * y / (h / 12))) < 0.045
    )
    sea, coast = np.array([0.11, 0.071, 0.037]), np.array([0.48, 0.27, 0.095])
    copper = sea + (coast - sea) * land[..., None]
    copper[grid] *= 0.43
    copper *= (1 + np.random.default_rng(3).normal(0, 0.039, x.shape))[..., None]
    return metal(bitmap(brass), 0.22, 0.90), metal(bitmap(copper), 0.33, 0.79)


def band(name, normal, radius, breadth, thickness, material):
    """Turn a chamfered section through exactly one revolution, on a single axis."""
    n = unit(normal)
    a = unit(np.cross(n, [0, 0, 1]))
    b = np.cross(n, a)
    r, z = breadth / 2, thickness / 2
    bevel = min(r, z) * 0.34
    section = [
        (-r + bevel, z),
        (r - bevel, z),
        (r, z - bevel),
        (r, -z + bevel),
        (r - bevel, -z),
        (-r + bevel, -z),
        (-r, -z + bevel),
        (-r, z - bevel),
    ]
    angles = np.linspace(0, np.pi * 2, 385)
    radial = np.cos(angles[:, None]) * a + np.sin(angles[:, None]) * b
    assert (
        np.max(np.abs(radial @ n)) < 1e-12
        and np.max(np.abs(np.linalg.norm(radial, axis=1) - 1)) < 1e-12
    )
    mesh = girder.Mesh()
    for (r0, z0), (r1, z1) in zip(section, section[1:] + section[:1]):
        p = radial * (radius + r0) + z0 * n
        q = radial * (radius + r1) + z1 * n
        dr, dz = r1 - r0, z1 - z0
        normals = (-dz * radial + dr * n) / np.hypot(dr, dz)
        v0, v1 = (
            (r0 / breadth, r1 / breadth) if abs(dr) > abs(dz) else (z0 / thickness, z1 / thickness)
        )
        for i in range(len(angles) - 1):
            u0, u1 = i / 384, (i + 1) / 384
            mesh.face(
                [p[i], q[i], q[i + 1], p[i + 1]],
                [normals[i], normals[i], normals[i + 1], normals[i + 1]],
                [(u0, v0 + 0.5), (u0, v1 + 0.5), (u1, v1 + 0.5), (u1, v0 + 0.5)],
            )
    return mesh.make(name, mi.load_dict(material))


def render(view, size, samples):
    brass, atlas = surface_maps()
    nickel = metal([0.31, 0.29, 0.24], 0.26)
    bronze = metal([0.26, 0.145, 0.065], 0.32)
    meridian, horizon, pole = unit([0.76, 0, 0.65]), np.array([0, 1, 0]), unit([-0.27, 0.954, 0.13])
    inner = unit(np.cross(pole, [0.94, 0, 0.40]))
    camera = np.radians(VIEWS[view][4])
    scene = {
        "type": "scene",
        "integrator": {"type": "path", "max_depth": 7, "hide_emitters": True},
        "sensor": {
            "type": "orthographic",
            "to_world": T().look_at(
                origin=[0, 9 * np.sin(camera), 9 * np.cos(camera)], target=[0, 0, 0], up=[0, 1, 0]
            )
            @ T().scale(1.48),
            "sampler": {"type": "independent", "sample_count": samples},
            "film": {
                "type": "hdrfilm",
                "width": size,
                "height": size,
                "pixel_format": "rgba",
                "rfilter": {"type": "gaussian", "stddev": 0.5},
            },
        },
        "hall": {
            "type": "envmap",
            "filename": str(HERE / "workshop_1k.hdr"),
            "scale": 0.82,
            "to_world": T().rotate([0, 1, 0], 102),
        },
        "horizon": band("horizon", horizon, 1.22, 0.076, 0.053, brass),
        "meridian": band("meridian", meridian, 0.937, 0.049, 0.060, brass),
        "ecliptic": band("ecliptic", pole, 0.762, 0.042, 0.059, brass),
        "gimbal": band("gimbal", inner, 0.638, 0.042, 0.046, bronze),
        "globe": {
            "type": "sphere",
            "to_world": T().rotate([0, 0, 1], 16)
            @ T().rotate([1, 0, 0], -83)
            @ T().rotate([0, 0, 1], 158)
            @ T().scale(0.492),
            "bsdf": atlas,
        },
    }

    def shaft(name, p, q, radius, mat):
        scene[name] = {"type": "cylinder", "p0": p, "p1": q, "radius": radius, "bsdf": mat}
        # Mitsuba cylinders are open; cap both machined ends.
        direction = unit(np.subtract(q, p))
        for end, point, sign in [("a", p, -1), ("b", q, 1)]:
            up = [1, 0, 0] if abs(direction[0]) < 0.8 else [0, 1, 0]
            scene[name + end] = {
                "type": "disk",
                "to_world": T().look_at(
                    origin=point, target=np.asarray(point) + sign * direction, up=up
                )
                @ T().scale(radius),
                "bsdf": mat,
            }

    for index, (outer, inside, ro, ri) in enumerate(
        [
            (horizon, meridian, 1.22, 0.937),
            (meridian, pole, 0.937, 0.762),
            (pole, inner, 0.762, 0.638),
        ]
    ):
        for side in (-1, 1):
            axle = side * unit(np.cross(outer, inside))
            key = f"bearing{index}_{side}"
            shaft(key, axle * (ri - 0.018), axle * (ro + 0.028), 0.027, nickel)
            shaft(key + "cap", axle * (ro + 0.014), axle * (ro + 0.048), 0.049, bronze)
    shaft("polar_axle", -pole * 0.641, pole * 0.641, 0.029, nickel)
    shaft("pedestal_neck", [0, -1.088, 0], [0, -0.919, 0], 0.078, bronze)
    shaft("foot", [0, -1.098, 0], [0, -1.054, 0], 0.176, brass)

    for name, pos, scale, rgb in [
        ("window", [-3, 4, 3.8], [1.8, 0.65, 1], [7.6, 6.1, 4.3]),
        ("roof", [2, 3.8, -1.2], [2.8, 0.65, 1], [7, 8.5, 10]),
        ("docklight", [3, 0.4, 1.4], [0.52, 2.4, 1], [4.6, 2.9, 1.2]),
        ("floor", [-1.4, -3, 1.9], [2.0, 1.8, 1], [0.83, 0.55, 0.31]),
    ]:
        scene[name] = {
            "type": "rectangle",
            "to_world": T().look_at(origin=pos, target=[0, 0, 0], up=[0, 1, 0]) @ T().scale(scale),
            "emitter": {"type": "area", "radiance": {"type": "rgb", "value": rgb}},
        }
    # Linear premultiplied samples; use the same film shoulder as the orbital girder.
    return girder.display(np.array(mi.render(mi.load_dict(scene), seed=1712)))


def compose(view, prop, output):
    path, (left, top, size), width, (cx, foot), _ = VIEWS[view]
    original = subprocess.check_output(["git", "show", f"{BASELINE}:{path}"], cwd=ROOT)
    master = Image.open(io.BytesIO(original)).convert("RGB")
    patch = master.crop((left, top, left + size, top + size))
    wall = Image.open(HERE / f"wall-{view}.png").convert("RGB")
    coverage = Image.new("L", patch.size)
    pen = ImageDraw.Draw(coverage)
    body, rim = (
        ((59, 58, 231, 214), (46, 124, 244, 164))
        if view == "wide"
        else ((64, 40, 279, 233), (48, 119, 296, 178))
    )
    pen.ellipse(body, fill=255)
    pen.rounded_rectangle(rim, radius=9, fill=255)
    coverage = coverage.filter(ImageFilter.GaussianBlur(2.1))
    # Keep the original plinth and adjacent exhibits right up to the mounting collar.
    coverage.paste(0, (0, foot - 1, size, size))
    patch.paste(wall, mask=coverage)
    prop = prop.crop(prop.getchannel("A").getbbox()).convert("RGBa")
    prop = prop.resize((width, round(prop.height * width / prop.width)), Image.Resampling.LANCZOS)
    prop = prop.convert("RGBA")
    rgb = np.array(prop)
    # A distant object shares the hall's cool atmospheric black point and optical softness.
    rgb[:, :, :3] = np.rint(np.array([14, 18, 21]) + 0.90 * rgb[:, :, :3])
    prop = Image.fromarray(rgb)
    patch.paste(prop, (cx - width // 2, foot - prop.height), prop.getchannel("A"))
    master.paste(patch, (left, top))
    master.save(output)


def deliver(view):
    source = ROOT / VIEWS[view][0]
    master = Image.open(source)
    phone = view == "phone"
    manifest = source.parent / "sources.json"
    records = json.loads(manifest.read_text())
    entry = next(
        item
        for item in records["assets"]
        if (item["id"] == "luxrwa" if phone else item["key"] == "luxrwa-room")
    )
    digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    if phone:
        entry["master"]["sha256"] = digest(source)
        # These two records describe the earlier source photograph used to make the portrait.
        entry["desktopReference"]["revision"] = BASELINE
        entry["comparisonToBaseInterpolation"]["measuredAtRevision"] = BASELINE
        variants = entry["files"]
    else:
        entry["sha256"] = digest(source)
        variants = [*entry["variants"], entry["fallback"]]
        records["geometryReview"]["unchangedInspections"]["desktopAndPortraitRooms"].pop(
            "luxrwa", None
        )
    entry["armillary"] = "design/orbit/armillary/README.md"
    for spec in variants:
        file = ROOT / spec["path"]
        width = spec["width"]
        size = (width, round(master.height * width / master.width))
        picture = master if size == master.size else master.resize(size, Image.Resampling.LANCZOS)
        if file.suffix == ".webp":
            picture.save(file, quality=spec["quality"], method=6)
        else:
            picture.save(file, quality=82, subsampling="4:2:0", progressive=True, optimize=True)
        spec.update(bytes=file.stat().st_size, sha256=digest(file))
    manifest.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--view", choices=VIEWS, required=True)
    parser.add_argument("--size", type=int, default=2048)
    parser.add_argument("--samples", type=int, default=96)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--prop", type=Path)
    args = parser.parse_args()
    girder.dr.set_thread_count(3)
    prop = render(args.view, args.size, args.samples)
    if args.prop:
        prop.save(args.prop)
    compose(args.view, prop, args.output or ROOT / VIEWS[args.view][0])
    if not args.output:
        deliver(args.view)
