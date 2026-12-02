# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.0.0", "Pillow==12.2.0"]
# ///
"""Register and light the Apollo 17 film scan for the orbital composite.

Run from any directory with uv run photograph.py. The source is packaged with
this file. The result is a straight-alpha disk; the black of space is separate.
"""

from pathlib import Path
import argparse
import hashlib
import json
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
CENTER = (2304.6, 2326.6)
# Free-angle limb fit on the scan, in source pixels (major, minor, major direction).
AXES = (1544.4, 1519.4, 68.5)
ROLL = 112.0  # camera roll, no reflection or change of geographic handedness
SUN = np.array([-0.65, -0.40, 0.64], dtype=float)
SUN /= np.linalg.norm(SUN)


def rotation(degrees):
    t = np.deg2rad(degrees)
    return np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]])


def linear(v):
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def srgb(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= 0.0031308, 12.92 * v, 1.055 * v ** (1 / 2.4) - 0.055)


def render(size, roll=ROLL, sun=SUN):
    radius = size / 2
    axes = rotation(AXES[2])
    matrix = axes @ np.diag(AXES[:2]) @ axes.T @ rotation(-roll) / radius
    shift = np.array(CENTER) - matrix @ np.array([radius, radius])
    transform = np.column_stack((matrix, shift)).reshape(-1).tolist()
    with Image.open(HERE / "as17-148-22727.jpg") as scan:
        scan = scan.convert("RGB").transform(
            (size, size),
            Image.Transform.AFFINE,
            transform,
            resample=Image.Resampling.BICUBIC,
        )
        measured = np.asarray(scan)

    out = np.empty((size, size, 4), dtype=np.uint8)
    u = (np.arange(size, dtype=np.float32)[None, :] + 0.5 - radius) / radius
    for top in range(0, size, 64):
        bottom = min(size, top + 64)
        v = (np.arange(top, bottom, dtype=np.float32)[:, None] + 0.5 - radius) / radius
        dist = np.hypot(u, v)
        z = np.sqrt(np.maximum(0, 1 - dist * dist))
        incidence = u * sun[0] + v * sun[1] + z * sun[2]
        # Moderate directional exposure change in scene-linear light. Keep the
        # cloud systems, surface detail, colour and film response of the scan.
        direct = np.clip(incidence / (0.47 + 0.53 * z), 0, 1.08)
        exposure = 0.027 + 0.99 * direct**0.88
        rgb = linear(measured[top:bottom].astype(np.float32) / 255)
        rgb *= exposure[..., None]
        rim = np.maximum(0, 1 - z) ** 4 * np.clip(0.12 + incidence, 0, 1)
        rgb += rim[..., None] * np.array([0.0008, 0.0032, 0.0078])
        out[top:bottom, :, :3] = np.rint(255 * srgb(rgb)).astype(np.uint8)
        out[top:bottom, :, 3] = np.rint(
            255 * np.clip((1 - dist) * radius + 0.5, 0, 1)
        ).astype(np.uint8)
    out[out[..., 3] == 0, :3] = 0
    return Image.fromarray(out)


SPACE = (4, 7, 10)
# Independent physical cameras in the existing star map. Coordinates are native pixels.
ATLAS = {
    "atlas-wide": ((2172, 724), (1085.574, 352.271), 316.831),
    "atlas-phone": ((934, 1685), (476.425, 782.205), 348.2),
}


def atlas_background(earth, frame, center, radius):
    size = int(round(2 * radius))
    disk = earth.resize((size, size), Image.Resampling.LANCZOS)
    sky = Image.new("RGB", frame, SPACE)
    sky.paste(
        disk,
        (round(center[0] - size / 2), round(center[1] - size / 2)),
        disk.getchannel("A"),
    )
    return sky


def record(path):
    with Image.open(path) as im:
        dims = list(im.size)
    return {
        "file": path.name,
        "size": dims,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--size", type=int, default=3072)
    parser.add_argument("--output", type=Path, default=HERE / "earth.png")
    parser.add_argument("--roll", type=float, default=ROLL)
    args = parser.parse_args()
    earth = render(args.size, args.roll)
    earth.save(args.output)
    if args.output == HERE / "earth.png":
        files = [record(args.output)]
        for name, (frame, center, radius) in ATLAS.items():
            dest = HERE / (name + ".png")
            atlas_background(earth, frame, center, radius).save(dest)
            files.append(record(dest))
        proof = {
            "credit": "Apollo 17 crew / NASA Johnson Space Center, Earth Science and Remote Sensing Unit. Astronaut photograph AS17-148-22727, December 7, 1972.",
            "record": "https://science.nasa.gov/resource/the-blue-marble/",
            "download": "https://images-assets.nasa.gov/image/as17-148-22727/as17-148-22727~orig.jpg",
            "mediaGuidelines": "https://www.nasa.gov/nasa-brand-center/images-and-media/",
            "source": record(HERE / "as17-148-22727.jpg"),
            "use": "Photographic layer of a fictional orbital structure. The original film scan is registered, rolled and directionally graded. No clouds or continents are generated; the dark background and the ring are compositing elements.",
            "rollDegrees": args.roll,
            "viewSpaceSunDirection": SUN.tolist(),
            "spaceRGB": list(SPACE),
            "sourceLimb": {
                "center": list(CENTER),
                "semiaxes": list(AXES[:2]),
                "majorAxisDegrees": AXES[2],
            },
            "output": files,
        }
        (HERE / "source.json").write_text(json.dumps(proof, indent=2) + "\n")
