# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["mitsuba==3.7.1", "numpy==2.2.6", "Pillow==12.2.0", "PyYAML==6.0.3", "pyoidn==2.5.1.0"]
# ///
"""Offline Mitsuba model and cameras for the fabricated orbital girder."""

import argparse
import json
from collections import defaultdict
from math import atan, cos, degrees, pi, sin, sqrt
from pathlib import Path
from tempfile import TemporaryDirectory

import drjit as dr
import mitsuba as mi
import numpy as np
import yaml
import pyoidn
from PIL import Image, ImageDraw

mi.set_variant("scalar_rgb")
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = 1000.0  # metres, measured to the structural neutral axis
BAYS = 128
PITCH = 2 * pi / BAYS
SUBDIV = 10
MARKS = yaml.safe_load((ROOT / "config.yaml").read_text())["opening"]["landmarks"]
SIZES = json.loads((ROOT / "public/opening/plates.json").read_text())
BASE = {
    "orbit": (1477, 903, 1268, -14, 220, 0),
    "phone-orbit": (690, 1475, 533, -16, 131, 0),
    "atlas-wide": (1086.95, 337.8, 940.378, 0, 142.979, 0.2056),
    "atlas-phone": (431.67, 740.91, 599.415, 0, 183.797, -51.314),
}
SIZES.update(
    {
        "atlas-wide": {"width": 2172, "height": 724},
        "atlas-phone": {"width": 934, "height": 1685},
    }
)


# The oblique central projection of a planar circle is an ellipse. Choosing the tangent at
# a complete structural bay lets both depth plates meet on the very same radial bulkhead.
TANGENT_BAY = 4
K = sin(TANGENT_BAY * PITCH)


def camera(key, roll=0):
    world = key if key in BASE else "phone-orbit" if key.startswith("phone-") else "orbit"
    cx, cy, a, slope, b, tilt = BASE[world]
    w, h = SIZES[key]["width"], SIZES[key]["height"]
    ellipse = np.array([[a, 0], [slope, b]])
    axes, (major, minor), _ = np.linalg.svd(ellipse)
    axes[:, 0] *= np.sign(axes[0, 0])
    axes[:, 1] *= np.sign(axes[1, 1])
    theta = np.radians(tilt + roll)
    rot = np.array([[np.cos(theta), -np.sin(theta)], [np.sin(theta), np.cos(theta)]]) @ axes
    center = np.array([cx, cy], dtype=float)
    zoom = 1.0
    if key != world:
        px, py, size = MARKS[key]
        bx, by, base_size = MARKS[world]
        zoom = size * w / (base_size * SIZES[world]["width"])
        center = (
            np.array([px * w, py * h])
            + (center - np.array([bx * SIZES[world]["width"], by * SIZES[world]["height"]])) * zoom
        )
    # For eye distance D and camera elevation e, k=R cos(e)/D. The centre of the
    # apparent ellipse lies b*k pixels below the principal point along its minor axis.
    elev_sin = minor / major * sqrt(1 - K * K)
    elev_cos = sqrt(1 - elev_sin**2)
    distance = R * elev_cos / K
    focal = major * zoom * sqrt(1 - K * K) * distance / R
    optic = center - minor * zoom * K * rot[:, 1]
    eye = distance * np.array([0, -elev_cos, elev_sin])
    right, down = rot @ np.array([[1, 0, 0], [0, -elev_sin, -elev_cos]])
    return optic, focal, right, down, eye


def project(points, cam):
    optic, focal, right, down, eye = cam
    q = np.asarray(points) - eye
    distance = q @ np.cross(right, down)
    return optic + (q @ np.array([right, down]).T) * focal / distance[..., None]


def bay_limits(half):
    return (
        (TANGENT_BAY, BAYS // 2 - TANGENT_BAY)
        if half == "near"
        else (BAYS // 2 - TANGENT_BAY, BAYS + TANGENT_BAY)
    )


def polar(t, r, z):
    return (r * cos(t), -r * sin(t), z)


def normalized(v):
    return v / np.linalg.norm(v)


class Mesh:
    def __init__(self):
        self.v, self.n, self.uv, self.f = [], [], [], []

    def face(self, vertices, normals, uv=None):
        k = len(self.v)
        self.v.extend(vertices)
        self.n.extend(normals)
        self.uv.extend(uv or [(0, 0)] * len(vertices))
        self.f.extend((k, k + i, k + i + 1) for i in range(1, len(vertices) - 1))

    def make(self, label, material, emitter=None):
        p = mi.Properties()
        p["bsdf"] = material
        if emitter:
            p["emitter"] = emitter
        g = mi.Mesh(
            label,
            len(self.v),
            len(self.f),
            p,
            has_vertex_normals=True,
            has_vertex_texcoords=True,
        )
        v = mi.traverse(g)
        for k, buf, typ in [
            ("vertex_positions", self.v, np.float32),
            ("vertex_normals", self.n, np.float32),
            ("vertex_texcoords", self.uv, np.float32),
            ("faces", self.f, np.uint32),
        ]:
            v[k] = np.asarray(buf, dtype=typ).ravel()
        v.update()
        return g


class Model:
    def __init__(self):
        self.parts = defaultdict(Mesh)

    def skin(self, mat, t0, t1, p, q, steps=1):
        """Sweep one cross-section edge on circular arcs, with true radial shading normals."""
        r0, z0 = p
        r1, z1 = q
        dr, dz = r1 - r0, z1 - z0
        mag = np.hypot(dr, dz)
        nr, nz = -dz / mag, dr / mag
        m = self.parts[mat]
        for i in range(steps):
            a = t0 + (t1 - t0) * i / steps
            b = t0 + (t1 - t0) * (i + 1) / steps
            na = (nr * cos(a), -nr * sin(a), nz)
            nb = (nr * cos(b), -nr * sin(b), nz)
            v0 = (r0 - R if abs(dr) > abs(dz) else z0) / 33
            v1 = (r1 - R if abs(dr) > abs(dz) else z1) / 33
            m.face(
                [
                    polar(a, r0, z0),
                    polar(b, r0, z0),
                    polar(b, r1, z1),
                    polar(a, r1, z1),
                ],
                [na, nb, nb, na],
                [
                    (a * R / 64, v0),
                    (b * R / 64, v0),
                    (b * R / 64, v1),
                    (a * R / 64, v1),
                ],
            )

    def profile(self, mat, a, b, points, steps, caps=False):
        for p, q in zip(points, points[1:] + points[:1]):
            self.skin(mat, a, b, p, q, steps)
        if caps:
            for t, order, d in [(a, points, -1), (b, points[::-1], 1)]:
                n = (-d * sin(t), -d * cos(t), 0)
                self.parts[mat].face(
                    [polar(t, r, z) for r, z in order],
                    [n] * len(order),
                    [(r / 33, z / 33) for r, z in order],
                )

    def tile(self, mat, a, b, ri, ro, lo, hi, chamfer, steps=3):
        """Beveled trapezoidal cover plate. The two end cuts occupy radial planes."""
        self.profile(
            mat,
            a,
            b,
            [
                (ri + chamfer, hi),
                (ro - chamfer, hi),
                (ro, hi - chamfer),
                (ro, lo),
                (ri, lo),
                (ri, hi - chamfer),
            ],
            steps,
            True,
        )

    def pipe(self, mat, a, b, r, z, radius, steps):
        self.turned_lip(mat, a, b, r, z, radius, radius, steps, sides=20)

    def turned_lip(self, mat, a, b, r, z, width, height, steps, sides=12):
        """Rolled bead with analytic smooth normals across and along the semi-elliptical section."""
        m = self.parts[mat]
        for j in range(sides):
            v = pi / 2 - j * 2 * pi / sides
            v1 = pi / 2 - (j + 1) * 2 * pi / sides
            for i in range(steps):
                t = a + (b - a) * i / steps
                t1 = a + (b - a) * (i + 1) / steps
                vertices = []
                normals = []
                for u, w in [(t, v), (t1, v), (t1, v1), (t, v1)]:
                    vertices.append(polar(u, r + width * cos(w), z + height * sin(w)))
                    nr = cos(w) / width
                    nz = sin(w) / height
                    length = sqrt(nr * nr + nz * nz)
                    normals.append((nr * cos(u) / length, -nr * sin(u) / length, nz / length))
                m.face(vertices, normals, [
                    (u * R / 64, w * (width + height) / 66)
                    for u, w in [(t, v), (t1, v), (t1, v1), (t, v1)]
                ])

    def bar(self, mat, p, q, hint, width, depth):
        """Rectangular extruded section with four chamfered engineering edges."""
        p = np.array(p)
        q = np.array(q)
        v = normalized(q - p)
        x = normalized(np.cross(v, hint))
        y = np.cross(v, x)
        d = min(width, depth) * (0.105 if mat in ("steel", "titanium", "web", "transfer") else 0.20)
        w = width / 2
        h = depth / 2
        profile = [
            (-w + d, -h),
            (w - d, -h),
            (w, -h + d),
            (w, h - d),
            (w - d, h),
            (-w + d, h),
            (-w, h - d),
            (-w, -h + d),
        ]
        offs = [x * a + y * b for a, b in profile]
        m = self.parts[mat]
        for i, (o, e) in enumerate(zip(offs, offs[1:] + offs[:1])):
            norm = normalized(np.cross(e - o, v))
            bevel = "cut" if mat in ("steel", "titanium", "web", "transfer") and i % 2 else mat
            self.parts[bevel].face([p + o, p + e, q + e, q + o], [norm] * 4)
        m.face([p + o for o in offs[::-1]], [-v] * 8)
        m.face([q + o for o in offs], [v] * 8)

    def roof(self, mat, a, b, ri, ro, z):
        """Top face of a heat-control panel, with its own metre-aligned surface finish."""
        n = 8
        m = self.parts[mat]
        for k in range(n):
            u = k / n
            v = (k + 1) / n
            left = a + (b - a) * u
            right = a + (b - a) * v
            m.face(
                [
                    polar(left, ri, z),
                    polar(right, ri, z),
                    polar(right, ro, z),
                    polar(left, ro, z),
                ],
                [(0, 0, 1)] * 4,
                [(u, 0), (v, 0), (v, 1), (u, 1)],
            )

    def plaque(self, mat, start, radius, side, points, depth=0):
        """A radial extrusion on the bulkhead, defined in local arc metres and height."""
        m = self.parts[mat]
        lo = min(u for u, z in points)
        hi = max(u for u, z in points)
        bot = min(z for u, z in points)
        top = max(z for u, z in points)
        verts = []
        norms = []
        tex = []
        back = []
        for u, z in points:
            t = start + u / R
            verts.append(polar(t, radius, z))
            norms.append((side * cos(t), -side * sin(t), 0))
            tex.append(((u - lo) / (hi - lo), 1 - (z - bot) / (top - bot)))
            back.append(polar(t, radius - side * depth, z))
        if side > 0:
            verts.reverse()
            norms.reverse()
            tex.reverse()
            back.reverse()
        m.face(verts, norms, tex)
        if depth:
            for i, p in enumerate(verts):
                j = (i + 1) % len(verts)
                q = verts[j]
                n = normalized(np.cross(np.subtract(back[i], p), np.subtract(q, p)))
                self.parts["steel"].face([p, back[i], back[j], q], [n] * 4)

    def vessel(self, mat, start, end, r, z, radius):
        """A round pressure vessel, with coaxial dished heads, test bosses and retaining bands."""
        n = 24
        m = self.parts[mat]
        length = (end - start) * R
        cap = min(1.7, length / 7)
        forms = [
            (0, 0.10),
            (0.24 * cap, 0.65),
            (0.67 * cap, 0.96),
            (cap, 1),
            (length - cap, 1),
            (length - 0.67 * cap, 0.96),
            (length - 0.24 * cap, 0.65),
            (length, 0.10),
        ]
        for (u, s1), (v, s2) in zip(forms, forms[1:]):
            a = start + u / R
            b = start + v / R
            for j in range(n):
                f = pi / 2 - j * 2 * pi / n
                g = pi / 2 - (j + 1) * 2 * pi / n
                vs = []
                norms = []
                for t, k, fov in [(a, s1, f), (b, s2, f), (b, s2, g), (a, s1, g)]:
                    vs.append(polar(t, r + k * radius * cos(fov), z + k * radius * sin(fov)))
                    nr, nm = cos(fov), sin(fov)
                    tang = -radius * (s2 - s1) / (v - u)
                    norm = normalized(
                        np.array(
                            [
                                nr * cos(t) - tang * sin(t),
                                -nr * sin(t) - tang * cos(t),
                                nm,
                            ]
                        )
                    )
                    norms.append(norm)
                m.face(vs, norms)
        # Blind end caps close the small central bosses where pressure-test fittings attach.
        for t, direction in [(start, -1), (end, 1)]:
            end_points = [
                polar(
                    t,
                    r + 0.10 * radius * cos(pi / 2 - j * 2 * pi / n),
                    z + 0.10 * radius * sin(pi / 2 - j * 2 * pi / n),
                )
                for j in range(n)
            ]
            normal = (-direction * sin(t), -direction * cos(t), 0)
            m.face(end_points if direction < 0 else end_points[::-1], [normal] * n)
        for u in (cap + 0.69, length - cap - 0.69):
            profile = [
                (
                    r + 1.09 * radius * cos(pi / 2 - i * 2 * pi / n),
                    z + 1.09 * radius * sin(pi / 2 - i * 2 * pi / n),
                )
                for i in range(n)
            ]
            self.profile("cut", start + u / R, start + (u + 0.51) / R, profile, 1, True)

    def pin(self, t, u, z, side, front, scale=1.0):
        """The yoke has a dark washer, a machined pin and an inset hex socket."""
        for d, r, mat, n in [
            (0, 1.36, "liner", 32),
            (0.18, 1.11, "cut", 32),
            (0.39, 0.73, "titanium", 6),
            (0.43, 0.29, "seal", 6),
        ]:
            face_radius = front + side * d * scale
            # plaque's u is arc length at the neutral axis, not at the face of the yoke.
            points = [
                (u + scale * r * cos(2 * pi * i / n) * R / face_radius, z + scale * r * sin(2 * pi * i / n))
                for i in range(n)
            ]
            self.plaque(mat, t, face_radius, side, points, 0 if not d else 0.12)

    def bolt(self, a, r, top, radius):
        x, y, _ = polar(a, r, top)
        slots = 6
        verts = [
            (
                x + radius * cos(2 * pi * i / slots + a),
                y + radius * sin(2 * pi * i / slots + a),
                top,
            )
            for i in range(slots)
        ]
        self.parts["fastener"].face(verts, [(0, 0, 1)] * slots)
        for i, j in zip(range(slots), [1, 2, 3, 4, 5, 0]):
            p, q = verts[i], verts[j]
            normal = (
                cos(2 * pi * (i + 0.5) / slots + a),
                sin(2 * pi * (i + 0.5) / slots + a),
                0,
            )
            self.parts["steel"].face([(p[0], p[1], top - 0.38), (q[0], q[1], top - 0.38), q, p], [normal] * 4)


def clipped_box(left, right, bottom, top, bevel):
    return [
        (left + bevel, bottom),
        (right - bevel, bottom),
        (right, bottom + bevel),
        (right, top - bevel),
        (right - bevel, top),
        (left + bevel, top),
        (left, top - bevel),
        (left, bottom + bevel),
    ]


def band(lo, hi, ri, ro, c):
    return [
        (ri + c, hi),
        (ro - c, hi),
        (ro, hi - c),
        (ro, lo + c),
        (ro - c, lo),
        (ri + c, lo),
        (ri, lo + c),
        (ri, hi - c),
    ]


def build(half):
    m = Model()
    start, end = bay_limits(half)
    a = start * PITCH
    b = end * PITCH
    ns = (end - start) * SUBDIV
    # The pressure shell, uninterrupted load flanges and the four lower chords close through 360°.
    m.profile("liner", a, b, band(-9, 17, 977, 1023, 2), ns)
    m.profile("eave", a, b, band(12, 18.3, 970.5, 1029.5, 1.3), ns)
    m.profile("darkmetal", a, b, band(-12, -7, 971.5, 1028.5, 1.0), ns)
    m.profile("deck", a, b, band(17.5, 20.1, 971, 1029, 1), ns)
    for side in (-1, 1):
        r = R + side * 28.5
        for z, rad, mat in [(-8.1, 0.8, "steel")]:
            m.pipe(mat, a, b, r, z, rad, ns)
        m.profile("chord", a, b, band(-8.98, -7.51, r - 1.42, r + 1.42, 0.24), ns)
        m.turned_lip("cut", a, b, R + side * 29.12, 17.35, 1.25, 1.32, ns)
        m.turned_lip("cut", a, b, R + side * 29.55, -23.59, 0.78, 0.70, ns)
        m.profile("chord", a, b, band(-27.4, -23.25, r - 2.0, r + 2.0, 0.62), ns)
        m.pipe("pipe", a, b, R + side * 22.25, -16.2, 0.82, ns)
        m.pipe("silver", a, b, R + side * 22.25, -18.65, 0.96, ns)
        m.pipe("darkmetal", a, b, R + side * 22.25, -20.9, 0.58, ns)
        m.pipe("silver", a, b, R + side * 18.6, -21.0, 0.75, ns)
        m.pipe("titanium", a, b, R + side * 12.7, -13.7, 2.1, ns)
        # Mullions sit forward of a recessed sealed glazing channel under the top coping.
        for low, high, mat in [(6.6, 12.25, "darkmetal"), (-6.8, -1.25, "side")]:
            rr = R + side * 24.6
            m.profile(mat, a, b, band(low, high, rr - 0.95, rr + 0.95, 0.44), ns)
        m.pipe("silver", a, b, R + side * 29.45, 14.4, 0.51, ns)
        for z in [6.9, -1.35]:
            m.pipe("silver", a, b, R + side * 25.0, z, 0.46, ns)
    # An inner and an outer deck guide plus the sheathed feed behind the inner guard.
    m.pipe("silver", a, b, 977.8, 25.9, 0.55, ns)
    m.pipe("steel", a, b, 977.8, 23.45, 0.42, ns)
    m.pipe("braid", a, b, 984.6, 21.9, 0.74, ns)
    m.pipe("silver", a, b, 986.30, 21.21, 0.41, ns)
    for i in range(start, end):
        left = i * PITCH
        right = (i + 1) * PITCH
        mid = (left + right) * 0.5

        def offset(metres):
            return left + metres / R

        rad = (cos(mid), -sin(mid), 0)
        # Every fourth joint is a heavier transfer bulkhead with plated cheeks.
        joint = 1.65 if i % 4 == 0 else 0.97
        m.tile(
            "titanium",
            left + 0.06 / R,
            left + joint / R,
            970.7,
            1029.3,
            18.0,
            21.0,
            0.36,
            1,
        )
        finish = ("pale", "deck", "pale", "pearl", "deck", "pale", "deck", "pearl")[(i + int(i / 7)) % 8]
        t0 = left + (joint + 0.50) / R
        t1 = right - 0.48 / R
        m.tile(finish, t0, t1, 988.0, 1007.65, 19.65, 21.45, 0.62, 8)
        m.tile(
            "pearl" if i % 5 in (0, 1) else "pale",
            t0,
            t1,
            1008.28,
            1023.70,
            19.65,
            21.38,
            0.49,
            8,
        )
        type_a = (
            "radiator"
            if (i % 16 in (0, 1, 6, 7, 8, 12))
            else ("roof_alloy" if i % 5 in (0, 2) else "roof_ceramic")
        )
        type_b = "roof_alloy" if i % 12 in (4, 5, 6, 10) else "roof_ceramic"
        m.roof(type_a, t0, t1, 988.62, 1007.03, 21.465)
        m.roof(type_b, t0, t1, 1008.77, 1023.21, 21.395)
        if type_a == "radiator":
            for k in range(4):
                radius = 989.7 + k * 1.03
                m.tile(
                    "web",
                    t0 + 2.10 / R,
                    t1 - 2.10 / R,
                    radius,
                    radius + 0.34,
                    21.45,
                    21.89,
                    0.09,
                    7,
                )
        if i % 6 in (0, 3):
            m.tile("seal", offset(7), offset(13.7), 1012, 1019.6, 21.34, 21.58, 0.20, 2)
            m.tile(
                "titanium",
                offset(7.5),
                offset(13.2),
                1012.45,
                1019.15,
                21.53,
                21.86,
                0.19,
                2,
            )
        m.tile("secondary", t0, t1, 973.8, 983.2, 19.65, 21.15, 0.42, 8)
        m.tile("titanium", t0, t1, 1024.4, 1028.4, 19.55, 20.70, 0.31, 8)
        # Bolted access lids and finned heat exchangers share a utility corridor; the broad roof stays clear.
        if i % 4 in (0, 1, 3):
            la, lb = offset(18.5), offset(28.3 if i % 4 != 3 else 32)
            m.tile("seal", la, lb, 993, 1003.1, 21.40, 21.75, 0.14, 3)
            m.tile(
                "secondary",
                la + 0.45 / R,
                lb - 0.45 / R,
                993.55,
                1002.55,
                21.56,
                22.03,
                0.22,
                3,
            )
            if i % 4 == 1:
                for g in range(5):
                    t = la + (0.9 + g * 1.72) / R
                    m.tile("steel", t, t + 0.35 / R, 994.1, 1002.0, 21.95, 22.46, 0.12, 1)
        for t in (left + 3.1 / R, right - 3.1 / R):
            for radius in (990.9, 1020.9):
                m.bolt(t, radius, 21.76, 0.42)
        for f in (0.12, 0.63):
            t = left + f * PITCH
            m.bar(
                "steel",
                polar(t, 977.8, 20.8),
                polar(t, 977.8, 25.9),
                (cos(t), -sin(t), 0),
                0.63,
                0.65,
            )
        # Two longitudinal chord pairs and two physical faces of Warren bracing.
        for side in (-1, 1):
            rr = R + side * 28.5
            m.bar(
                "transfer",
                polar(left + 0.55 / R, rr, -24.4),
                polar(left + 0.55 / R, rr, 13.2),
                rad,
                2.0 if i % 4 else 3.2,
                2.55,
            )
            m.bar(
                "web",
                polar(left + 1.5 / R, rr, -23.65),
                polar(mid, rr, -10.65),
                rad,
                1.62,
                1.8,
            )
            m.bar(
                "web",
                polar(mid, rr, -10.65),
                polar(right - 0.25 / R, rr, -23.65),
                rad,
                1.62,
                1.8,
            )
            # A double-shear shoe bolts the meeting diagonals to an outboard shelf on the upper chord.
            # Its heel overlaps the solid pressure-deck flange on both faces of the space frame.
            u = PITCH * R * 0.5
            cap = rr + side * 1.65
            m.tile("chord", mid - 3.20 / R, mid + 3.20 / R, rr - 1.5, rr + 1.5, -10.78, -6.21, 0.29, 2)
            m.plaque(
                "joint",
                left,
                cap,
                side,
                [
                    (u - 1.44, -13.6),
                    (u + 1.44, -13.6),
                    (u + 3.05, -11.72),
                    (u + 2.60, -7.11),
                    (u - 2.60, -7.11),
                    (u - 3.05, -11.72),
                ],
                0.83,
            )
            m.pin(left, u - 1.12, -8.29, side, cap + 0.07 * side, 0.44)
            m.pin(left, u + 1.12, -8.29, side, cap + 0.07 * side, 0.44)
            m.pin(left, u, -11.14, side, cap + 0.07 * side, 0.53)
            if i % 4 == 0:
                m.bar(
                    "secondary",
                    polar(left + joint * 0.58 / R, rr, -7.2),
                    polar(left + joint * 0.58 / R, rr, 13.6),
                    rad,
                    4.35,
                    3.8,
                )
            # A plated transfer diaphragm carries loads into the upper chord. Widest sections
            # sit at the head and heel. The front face is bolted and separate from the K-web.
            major_joint = i % 4 == 0
            cheek = R + side * 30.0
            if major_joint:
                m.plaque(
                    "joint",
                    left,
                    cheek,
                    side,
                    [
                        (-2.0, -6.8),
                        (2.0, -6.8),
                        (2.0, 5.8),
                        (4.2, 10.2),
                        (4.2, 14.8),
                        (-4.2, 14.8),
                        (-4.2, 10.2),
                        (-2.0, 5.8),
                    ],
                    1.5,
                )
            m.plaque(
                "joint",
                left,
                cheek,
                side,
                clipped_box(-1.9, 1.9, -25.5, -21.9, 0.45),
                0.65,
            )
            if i % 4 in (0, 3):
                # Outside diagonal transfer arms pass in front of glazing and attach to double-shear lugs.
                low, high = (5.6, 32.4) if i % 4 == 0 else (42.8, 16.0)
                near = R + side * 29.4
                m.bar(
                    "transfer",
                    polar(offset(low), near, -23.9),
                    polar(offset(high), near, 13.55),
                    rad,
                    2.1,
                    2.05,
                )
                m.bar(
                    "steel",
                    polar(offset(low), near + side * 1.04, -23.9),
                    polar(offset(high), near + side * 1.04, 13.55),
                    rad,
                    0.93,
                    0.32,
                )
                for u, z in [(low, -23.0), (high, 11.9)]:
                    m.plaque(
                        "joint",
                        left,
                        near + side * 1.4,
                        side,
                        clipped_box(u - 2.0, u + 2.0, z - 2.1, z + 2.1, 0.7),
                        0.53,
                    )
                    m.pin(left, u, z, side, near + side * 1.46)
            finish = "side_a" if i % 3 else "side_b"
            m.plaque(
                finish,
                left,
                R + side * 26.0,
                side,
                clipped_box(2.1, 46.6, -7.0, -1.7, 0.74),
                1.25,
            )
            m.plaque(
                "fascia",
                left,
                R + side * 26.15,
                side,
                clipped_box(2.1, 46.7, 7.50, 12.25, 0.78),
                1.0,
            )
            # Three cassette positions per pressure compartment. A minority of units are lit.
            for j in range(3):
                x = 4.2 + j * 13.9
                typ = (i * 7 + j * 3 + i // 4) % 15
                # The four companion stations need whole equipment rooms. Pressure vessels,
                # pipe runs and blank service doors occupy two adjacent bays in each plant block.
                plant = i % 18 in (0, 1, 8, 9, 14)
                if plant and ((j < 2) if i % 2 else (j > 0)):
                    if (i % 2 and j == 0) or (not i % 2 and j == 1):
                        x0 = x + 0.75
                        x1 = x + 24.8
                        rc = R + side * 25.55
                        m.plaque(
                            "access_b",
                            left,
                            R + side * 23.85,
                            side,
                            clipped_box(x - 0.18, x + 26.30, -0.70, 7.44, 0.75),
                            0.55,
                        )
                        m.vessel(
                            "braid" if i % 3 == 0 else "housing",
                            offset(x0),
                            offset(x1),
                            rc,
                            3.55,
                            1.70,
                        )
                        m.vessel(
                            "steel",
                            offset(x0 + 2.6),
                            offset(x1 - 2.0),
                            rc,
                            0.32,
                            0.78,
                        )
                        for k in (x0 - 1.0, x1 + 0.48):
                            m.bar(
                                "cut",
                                polar(offset(k), rc, 0.10),
                                polar(offset(k), rc, 5.75),
                                rad,
                                0.54,
                                0.73,
                            )
                    continue
                if typ in (0, 3, 7, 10, 14) or (i % 8 == 6 and j != 2):
                    cover = "vent" if (i + j) % 3 == 0 else ("access_a" if (i + j) % 2 else "access_b")
                    m.plaque(
                        cover,
                        left,
                        R + side * 26.18,
                        side,
                        clipped_box(x, x + 11.5, -0.51, 7.64, 0.73),
                        1.8,
                    )
                    if cover == "vent":
                        for g in range(4):
                            z = 1.1 + g * 1.22
                            m.plaque(
                                "darkmetal",
                                left,
                                R + side * 26.5,
                                side,
                                clipped_box(x + 2, x + 9.4, z, z + 0.43, 0.12),
                                0.65,
                            )
                    continue
                # One occupied chamber has a continuous rear liner nearly three metres behind its
                # outer face. Raised jambs and angled glazing expose the reveals at oblique angles.
                room_left = x + 0.1
                room_right = x + 10.9
                room = (i + 2 * j + i // 7) % 6
                bottom = 1.00 if room in (0, 3) else 1.38
                top = (4.8, 4.0, 4.3, 5.05, 4.05, 4.35)[room]
                dark = (i * 17 + j * 7 + i // 7) % 13 in (0, 4, 8)
                # Seven occupied chambers in four banks adjacent to the main berth have taller clear apertures.
                # The dark rooms, heat plant and rear pressure facade keep their standard frames.
                if side == 1 and i in (19, 21, 31, 33) and not dark:
                    top += 0.20 * (top - bottom)
                lamp = (
                    "unlit"
                    if dark
                    else ("lamp_cool" if typ in (2, 11) else ("lamp_dim" if room in (1, 3, 5) else "lamp"))
                )
                m.plaque(
                    lamp,
                    left,
                    R + side * 23.32,
                    side,
                    clipped_box(room_left, room_right, bottom - 0.33, top + 0.35, 0.15),
                )
                rr = R + side * 25.90
                ri = R + side * 23.40
                m.tile(
                    "liner",
                    offset(room_left - 0.50),
                    offset(room_right + 0.5),
                    min(rr, ri),
                    max(rr, ri),
                    bottom - 0.54,
                    bottom,
                    0.19,
                    3,
                )
                m.tile(
                    "darkmetal",
                    offset(room_left - 0.70),
                    offset(room_right + 0.65),
                    min(rr, ri),
                    max(rr, ri),
                    top,
                    top + 0.73,
                    0.21,
                    3,
                )
                for u, thick in [
                    (room_left - 0.40, 0.66),
                    (room_right - 0.21, 0.73),
                    (room_left + (room_right - room_left) * (0.43 if room % 2 else 0.65), 0.51),
                ]:
                    m.tile(
                        "steel",
                        offset(u),
                        offset(u + thick),
                        min(rr, ri),
                        max(rr, ri),
                        bottom - 0.05,
                        top + 0.15,
                        0.19,
                        1,
                    )
                rg = R + side * 25.21
                glazing = (
                    ((rg + side * 0.32, top), (rg, bottom))
                    if side == 1
                    else ((rg, bottom), (rg + side * 0.32, top))
                )
                m.skin("glass", offset(room_left), offset(room_right), *glazing, 3)
                # A rear cabinet and a hanging light shield interrupt the view independently of the glass mullion.
                if room in (0, 2, 3, 5):
                    m.plaque(
                        "liner",
                        left,
                        R + side * 23.92,
                        side,
                        clipped_box(room_left + 0.55, room_left + 2.70, bottom - 0.30, bottom + 0.80, 0.17),
                        0.37,
                    )
                if room % 3 == 0:
                    m.plaque(
                        "darkmetal",
                        left,
                        R + side * 24.27,
                        side,
                        clipped_box(room_right - 2.8, room_right - 2.50, bottom, top, 0.09),
                        0.21,
                    )
                # Bolted cover and sill enclose the entire inset instead of framing individual lights.
                m.plaque(
                    "fascia",
                    left,
                    R + side * 26.42,
                    side,
                    clipped_box(x - 0.36, x + 11.25, top + 0.35, 7.36, 0.40),
                    1.75,
                )
                m.plaque(
                    "side_b",
                    left,
                    R + side * 26.30,
                    side,
                    clipped_box(x - 0.20, x + 11.18, -0.92, bottom - 0.24, 0.26),
                    1.55,
                )
            # The lower void contains grouped insulated coolant pipes, ring clamps and occasional
            # environmental-control cassettes behind the load-bearing diagonals.
            if i % 7 in (1, 2, 5):
                cr = R + side * 21.35
                m.tile(
                    "liner",
                    offset(9),
                    offset(27),
                    cr - 2.45,
                    cr + 2.45,
                    -21.4,
                    -12.7,
                    0.95,
                    4,
                )
                m.plaque(
                    "vent" if i % 7 == 5 else "access_b",
                    left,
                    cr + side * 2.7,
                    side,
                    clipped_box(10.2, 25.9, -20.4, -13.7, 0.85),
                    0.5,
                )
            for u in (6.1, 31.0):
                for z, radpipe in [(-16.2, 0.93), (-18.65, 1.10), (-20.9, 0.65)]:
                    rc = R + side * 22.25
                    m.tile(
                        "titanium",
                        offset(u),
                        offset(u + 0.68),
                        rc - radpipe,
                        rc + radpipe,
                        z - radpipe,
                        z + radpipe,
                        0.29,
                        1,
                    )
        # A transverse tie makes the lower lattice a space frame at the turns and over the limb.
        m.bar(
            "darkmetal",
            polar(left, 973.8, -24.8),
            polar(left, 1027.0, -24.8),
            (0, 0, 1),
            2.1,
            2.8,
        )
        m.bar(
            "darkmetal",
            polar(left, 975.0, -23.8),
            polar(mid, 1025.0, -23.8),
            (0, 0, 1),
            1.1,
            1.3,
        )
    return m


# Linear base reflectances, metallic fraction and GGX roughness. The oxide, ceramic coating and bare
# cut edges have separate responses to both the direct sun and the broad planetary reflection.
MATERIALS = {
    "pale": ((0.39, 0.38, 0.35), 0.36, 0.40),
    "pearl": ((0.33, 0.34, 0.33), 0.40, 0.43),
    "deck": ((0.285, 0.292, 0.286), 0.45, 0.44),
    "secondary": ((0.175, 0.19, 0.193), 0.53, 0.39),
    "titanium": ((0.32, 0.32, 0.294), 0.68, 0.34),
    "steel": ((0.19, 0.206, 0.211), 0.66, 0.35),
    "darkmetal": ((0.062, 0.070, 0.077), 0.48, 0.46),
    "side": ((0.067, 0.075, 0.079), 0.46, 0.42),
    "bright": ((0.48, 0.49, 0.472), 0.72, 0.29),
    "silver": ((0.37, 0.39, 0.39), 0.72, 0.38),
    "seal": ((0.029, 0.033, 0.036), 0.07, 0.72),
    "liner": ((0.037, 0.048, 0.057), 0.28, 0.53),
    "housing": ((0.155, 0.185, 0.197), 0.69, 0.31),
    "cut": ((0.680, 0.608, 0.504), 0.94, 0.180),
    "web": ((0.066, 0.075, 0.081), 0.61, 0.43),
    "transfer": ((0.230, 0.235, 0.210), 0.68, 0.35),
    "eave": ((0.062, 0.069, 0.074), 0.61, 0.44),
    "chord": ((0.131, 0.147, 0.154), 0.67, 0.37),
    "braid": ((0.32, 0.219, 0.119), 0.64, 0.35),
    "pipe": ((0.195, 0.139, 0.084), 0.61, 0.39),
    "fastener": ((0.28, 0.29, 0.28), 0.72, 0.33),
    "unlit": ((0.030, 0.044, 0.052), 0.36, 0.25),
}
LAMPS = {
    "lamp": (1.18, 0.68, 0.28),
    "lamp_dim": (0.65, 0.34, 0.15),
    "lamp_cool": (0.53, 0.64, 0.65),
}


def texture():
    """Repeatable, fine brushed finish and sparse lengthwise abrasion in material coordinates."""
    rng = np.random.default_rng(4110)
    n = 512

    def noise(w, h):
        small = rng.standard_normal((h, w)).astype(np.float32)
        padded = np.pad(small, 1, mode="wrap")
        im = Image.fromarray(padded).resize(((w + 2) * n // w, (h + 2) * n // h), Image.Resampling.BICUBIC)
        return np.array(im)[n // h : n // h + n, n // w : n // w + n]

    y, x = np.indices((n, n))
    fine = rng.normal(0, 0.015, (n, n))
    finish = 1 + 0.027 * noise(8, 8) + 0.019 * noise(16, 64) + 0.014 * noise(8, 256) + fine
    # Hairline scuffs displace reflectance by a few percent at close-camera scale.
    for _ in range(32):
        cx, cy = rng.integers(0, n, 2)
        length = rng.uniform(3, 23)
        slope = rng.uniform(-0.19, 0.19)
        t = (x - cx + n / 2) % n - n / 2
        dy = (y - cy - slope * t + n / 2) % n - n / 2
        finish += rng.uniform(-0.13, 0.14) * np.exp(-((t / length) ** 2) - (dy / 0.58) ** 2)
    return finish.astype(np.float32)


def fabrication_textures(name, grain):
    """Linear reflectance, roughness and height maps for machined access panels, gaskets and grilles."""
    size = 512
    levels = {
        "fascia": 0.072,
        "side_a": 0.074,
        "side_b": 0.054,
        "vent": 0.059,
        "access_a": 0.146,
        "access_b": 0.091,
        "joint": 0.192,
    }
    base = levels[name]
    img = Image.new("F", (size, size), 1.0)
    pen = ImageDraw.Draw(img)
    relief = Image.new("F", (size, size), 0.45)
    height = ImageDraw.Draw(relief)
    wide = name in ("side_a", "side_b", "fascia")
    xstep = 3 if wide else 6

    def box(rect, val, rel=None):
        pen.rectangle(rect, fill=val)
        if rel is not None:
            height.rectangle(rect, fill=rel)

    def groove(x, y, x1, y1):
        pen.line((x, y, x1, y1), fill=0.50, width=2)
        height.line((x, y, x1, y1), fill=0.26, width=3)
        pen.line((x, y + 3, x1, y1 + 3), fill=1.09, width=2)

    if wide:
        cuts = (142, 345) if name == "fascia" else ((97, 290, 411) if name == "side_a" else (212, 366))
        for k in cuts:
            groove(k, 14, k, 485)
        if name != "fascia":
            width = 91 if name == "side_a" else 70
            box((31, 120, 31 + width, 371), 0.71, 0.29)
            box((34, 133, 28 + width, 359), 0.90, 0.47)
            for k in range(3):
                box((38 + k * 4, 230, 39 + k * 4, 300), 0.39, 0.24)
        else:
            box((165, 185, 197, 245), 0.66)
            box((166, 189, 190, 228), 0.56)
            for k in range(3):
                box((205, 194 + k * 12, 217 - 2 * k, 198 + k * 12), 1.48)
    elif name in ("access_a", "access_b"):
        # Recessed inspection door, an inset hinge, a compression latch, tiny etched maintenance index.
        pen.rounded_rectangle((47, 42, 464, 461), radius=29, fill=0.44)
        height.rounded_rectangle((47, 42, 464, 461), radius=29, fill=0.22)
        pen.rounded_rectangle((53, 52, 458, 457), radius=23, fill=0.955)
        height.rounded_rectangle((53, 52, 458, 457), radius=23, fill=0.47)
        for yy in (114, 342):
            box((38, yy, 68, yy + 40), 0.44, 0.52)
            box((43, yy + 6, 63, yy + 32), 1.17, 0.65)
        box((370, 215, 432, 275), 0.51, 0.25)
        box((379, 226, 425, 238), 1.34, 0.57)
        if name == "access_a":
            for k in range(4):
                box((93, 81 + k * 7, 153 - k * 9, 85 + k * 7), 1.43)
        else:
            groove(72, 311, 430, 311)
            box((110, 335, 185, 350), 0.58)
    elif name == "vent":
        box((42, 64, 469, 444), 0.54, 0.21)
        for k in range(11):
            box((57, 80 + 31 * k, 453, 90 + 31 * k), 0.26, 0.15)
            box((57, 92 + 31 * k, 453, 100 + 31 * k), 1.12, 0.60)
    else:
        pen.line((127, 26, 127, 478), fill=0.75, width=5)
        pen.line((380, 26, 380, 478), fill=0.79, width=4)
    for px in (16, 497):
        for py in (65, 435) if wide else (27, 483):
            ry = 11 if wide else 6
            pen.ellipse((px - xstep, py - ry, px + xstep, py + ry), fill=0.44)
            pen.ellipse((px - xstep + 1, py - ry + 1, px + xstep - 1, py + ry - 3), fill=1.42)
            height.ellipse((px - xstep, py - ry, px + xstep, py + ry), fill=0.63)
    field = np.asarray(img) * grain
    tint = np.array([0.99, 1.015, 1.03], dtype=np.float32)
    if name == "access_b":
        field = field.copy()
        tint = np.tile(tint, (size, size, 1))
        tint[75:91, 110:204] = [1.47, 0.96, 0.53]
    return (
        (base * field[..., None] * tint).astype(np.float32),
        np.clip(0.42 + (1 - field) * 0.13, 0.19, 0.64).astype(np.float32),
        np.array(relief),
    )


def roof_finish(kind, grain):
    n = grain.shape[0]
    y, x = np.mgrid[:n, :n] / n
    channel = {
        "radiator": (0.071, 0.085, 0.094),
        "roof_alloy": (0.205, 0.219, 0.226),
        "roof_ceramic": (0.39, 0.386, 0.362),
    }[kind]
    # Slight oxidation collects toward the fasteners and the gasket. Brush marks follow manufacturing direction.
    edge = np.minimum.reduce([x, 1 - x, y, 1 - y])
    value = grain.copy()
    value *= 1 - 0.14 * np.exp(-edge * 24)
    for px in (0.05, 0.95):
        for py in (0.13, 0.89):
            value *= 1 - 0.09 * np.exp(-(((x - px) / 0.025) ** 2) - ((y - py) / 0.045) ** 2)
    if kind == "radiator":
        mask = (y > 0.30) & (y < 0.88) & (x > 0.06) & (x < 0.95)
        phase = (y * 50) % 1
        value *= np.where(mask, np.where(phase < 0.16, 0.62, np.where(phase < 0.27, 1.27, 1)), 1)
    if kind != "radiator":
        for j in range(3):
            value = np.where(
                (x > 0.085) & (x < 0.12 - j * 0.007) & (y > 0.24 + j * 0.015) & (y < 0.246 + j * 0.015),
                0.58,
                value,
            )
    return (value[..., None] * np.array(channel)).astype(np.float32)


def lamp_bitmap(power):
    # View into the compartment: indirect light on a warm liner, ceiling luminaire,
    # darker floor, cabinet jamb and a sill. The real glass lies nearly two metres forward.
    y, x = np.mgrid[0:128, 0:160]
    x = x / 159
    y = y / 127
    face = 0.085 + 0.46 * np.exp(-(((y - 0.36) / 0.27) ** 2)) * (0.43 + 0.57 * x)
    face += 1.65 * np.exp(-(((y - 0.22) / 0.043) ** 2)) * ((x > 0.12) & (x < 0.87))
    face *= np.where((x > 0.63) & (x < 0.68) & (y > 0.24), 0.32, 1.0)
    face *= np.where(y > 0.80, 0.49, 1.0)
    face += 0.15 * ((x > 0.10) & (x < 0.43) & (y > 0.48) & (y < 0.56))
    return mi.Bitmap((face[..., None] * np.array(power)).astype(np.float32))


def materials():
    scan = np.asarray(Image.open(HERE / "alloy-finish.png"), dtype=np.float32) / 255
    luma = scan[..., 0]
    rough_delta = scan[..., 1] - np.median(scan[..., 1])
    nxy = (scan[..., 2:] * 2 - 1) * 0.86
    nz = np.sqrt(np.maximum(0, 1 - np.sum(nxy * nxy, axis=2)))
    normal = (np.dstack((nxy, nz)) * 0.5 + 0.5).astype(np.float32)
    finish = texture() * np.clip(1 + 0.58 * (luma / np.median(luma) - 1), 0.68, 1.43)
    mats = {}
    emit = {}

    def bitmap(a, wrap="repeat"):
        return {
            "type": "bitmap",
            "bitmap": mi.Bitmap(np.asarray(a, dtype=np.float32)),
            "raw": True,
            "wrap_mode": wrap,
            "filter_type": "bilinear",
        }

    def surface(color, metal, rough, wrap="repeat", variation=0.70):
        modulated = np.clip(rough + variation * rough_delta, 0.12, 0.78)
        return {
            "type": "principled",
            "base_color": bitmap(color, wrap),
            "metallic": metal,
            "roughness": bitmap(modulated, wrap),
        }

    for name, (color, metal, rough) in MATERIALS.items():
        # Polished edges and shrouded steel retain a more even finish than coated roof plates.
        variation = (
            0.17 if name == "cut" else (0.38 if name in ("web", "transfer", "eave", "chord") else 0.70)
        )
        im = (1 + variation / 0.70 * (finish - 1))[:, :, None] * np.array(color, dtype=np.float32)
        mats[name] = mi.load_dict(surface(im, metal, rough, variation=variation))
    for name in ("fascia", "side_a", "side_b", "vent", "access_a", "access_b", "joint"):
        albedo, rough, height = fabrication_textures(name, finish)
        mats[name] = mi.load_dict(
            {
                "type": "bumpmap",
                "scale": 0.023,
                "texture": bitmap(height, "clamp"),
                "surface": surface(albedo, 0.54, rough, "clamp"),
            }
        )
    for name in ("radiator", "roof_alloy", "roof_ceramic"):
        im = roof_finish(name, finish)
        dish = surface(
            im,
            0.57 if name != "roof_ceramic" else 0.25,
            0.35 if name != "radiator" else 0.50,
            "clamp",
        )
        mats[name] = mi.load_dict(
            {"type": "normalmap", "normalmap": bitmap(normal, "clamp"), "surface": dish}
        )
    mats["glass"] = mi.load_dict(
        {
            "type": "thindielectric",
            "int_ior": 1.53,
            "specular_transmittance": {"type": "rgb", "value": [0.91, 0.94, 0.96]},
        }
    )
    for name, power in LAMPS.items():
        mats[name] = mi.load_dict(
            {
                "type": "diffuse",
                "reflectance": {"type": "rgb", "value": [0.33, 0.24, 0.14]},
            }
        )
        emit[name] = mi.load_dict(
            {
                "type": "area",
                "sampling_weight": 0.05,
                "radiance": {
                    "type": "bitmap",
                    "bitmap": lamp_bitmap(power),
                    "raw": True,
                    "wrap_mode": "clamp",
                },
            }
        )
    return mats, emit


def environment():
    # Mitsuba's lat-long parameterization uses +Y at the pole. Align that pole to world +Z.
    # The planet subtends a broad solid angle beneath the hull. A small neutral sky floor
    # leaves black service bays readable without a second artificial directional key.
    h, w = 96, 192
    y, x = np.mgrid[:h, :w]
    theta = pi * (y + 0.5) / h
    phi = 2 * pi * (x + 0.5) / w
    ez = np.cos(theta)
    ex = np.sin(theta) * np.sin(phi)
    ey = np.sin(theta) * np.cos(phi)
    earth = np.clip((-0.25 * ex + 0.1 * ey - 0.95 * ez + 0.25) / 1.12, 0, 1) ** 1.6
    high = np.clip((-0.46 * ex - 0.16 * ey + 0.84 * ez + 0.08) / 1.08, 0, 1) ** 4
    limb = np.exp(-(((ez + 0.12) / 0.16) ** 2)) * np.clip(0.60 - 0.50 * ex + 0.08 * ey, 0, 1) ** 2
    env = (
        np.array([0.026, 0.035, 0.047])
        + earth[..., None] * np.array([0.28, 0.39, 0.52])
        + high[..., None] * np.array([0.16, 0.128, 0.088])
        + limb[..., None] * np.array([0.42, 0.335, 0.245])
    )
    return {
        "type": "envmap",
        "sampling_weight": 2.6,
        "bitmap": mi.Bitmap(env.astype(np.float32)),
        "to_world": mi.ScalarTransform4f().rotate([1, 0, 0], 90),
    }


def make_scene(model, samples, film, camera, max_depth, additional_materials=None):
    mats, emit = materials()
    if additional_materials:
        mats.update(additional_materials)
    T = mi.ScalarTransform4f
    w, h = film["width"], film["height"]
    optic, focal, right, down, eye = camera
    cam = T().look_at(origin=eye, target=[0, 0, 0], up=-down)
    film.update(
        {
            "type": "hdrfilm",
            "pixel_format": "rgba",
            "component_format": "float32",
            "rfilter": {"type": "gaussian", "stddev": 0.45},
        }
    )
    # The sun is above the track and ahead of the leftmost berth. Both camera plates share this direction.
    to_sun = normalized(-0.65 * right - 0.40 * down - 0.64 * np.cross(right, down))
    scene = {
        "type": "scene",
        "integrator": {
            "type": "path",
            "max_depth": max_depth,
            "rr_depth": 4,
            "hide_emitters": True,
        },
        "sun": {
            "type": "directional",
            "sampling_weight": 8.0,
            "direction": -to_sun,
            "irradiance": {"type": "rgb", "value": [4.65, 4.0, 3.35]},
        },
        "sky": environment(),
        "sensor": {
            "type": "perspective",
            "to_world": cam,
            "fov_axis": "x",
            "fov": degrees(2 * atan(w / (2 * focal))),
            "principal_point_offset_x": 0.5 - optic[0] / w,
            "principal_point_offset_y": 0.5 - optic[1] / h,
            "near_clip": 1.0,
            "far_clip": 9000.0,
            "film": film,
            "sampler": {"type": "independent", "sample_count": samples},
        },
    }
    # Native PLY ownership keeps Mitsuba's CPU integrators entirely off the Python GIL.
    # The temporary mesh is also the exact triangulation used for ray intersections.
    with TemporaryDirectory(prefix="fabricated-ring-") as tmp:
        for k, obj in model.parts.items():
            geometry = obj.make(k, mats[k])
            meshfile = str(Path(tmp) / (k + ".ply"))
            geometry.write_ply(meshfile)
            item = {"type": "ply", "filename": meshfile, "bsdf": mats[k]}
            if k in emit:
                item["emitter"] = emit[k]
            scene["s_" + k] = item
        return mi.load_dict(scene)


def projected_bounds(cam, half, w, h):
    beg, end = bay_limits(half)
    angles = np.linspace(beg * PITCH, end * PITCH, 801)
    samples = np.vstack(
        [
            np.column_stack((r * np.cos(angles), -r * np.sin(angles), np.full(angles.shape, z)))
            for r in (967, 1033)
            for z in (-30, 29)
        ]
    )
    p = project(samples, cam)
    xmin, ymin = np.maximum(0, np.floor(p.min(axis=0)) - 4).astype(int)
    xmax, ymax = np.minimum([w, h], np.ceil(p.max(axis=0)) + 4).astype(int)
    return int(xmin), int(ymin), int(xmax), int(ymax)


def display(samples):
    a = np.clip(samples[..., 3:4], 0, 1)
    rgb = np.maximum(samples[..., :3] / np.maximum(a, 1e-8), 0)
    # Luminance-preserving film shoulder; sRGB is applied only once, after unpremultiplication.
    luma = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    film = (luma * (2.05 * luma + 0.075)) / (luma * (1.84 * luma + 0.64) + 0.115)
    rgb *= np.minimum(film, 1)[:, :, None] / np.maximum(luma[:, :, None], 1e-7)
    rgb = np.clip(rgb, 0, 1)
    rgb = np.where(rgb <= 0.0031308, 12.92 * rgb, 1.055 * np.maximum(rgb, 0) ** (1 / 2.4) - 0.055)
    out = np.rint(np.concatenate([rgb, a], axis=2) * 255).astype(np.uint8)
    out[out[..., 3] == 0] = 0
    return Image.fromarray(out)


def render(key, half, samples, ratio, output, roll, crop, max_depth):
    optic, focal, right, down, eye = camera(key, roll)
    w = round(SIZES[key]["width"] * ratio)
    h = round(SIZES[key]["height"] * ratio)
    cam = (optic * ratio, focal * ratio, right, down, eye)
    box = projected_bounds(cam, half, w, h)
    if crop:
        x, y, cw, ch = crop
        if min(x, y) < 0 or min(cw, ch) < 1 or x + cw > w or y + ch > h:
            raise ValueError("Crop must be inside the scaled native image")
        box = (max(box[0], x), max(box[1], y), min(box[2], x + cw), min(box[3], y + ch))
    else:
        x = y = 0
        cw, ch = w, h
    out = Image.new("RGBA", (cw, ch))
    left, top, right_edge, bottom = box
    if right_edge > left and bottom > top:
        film = {
            "width": w,
            "height": h,
            "crop_offset_x": left,
            "crop_offset_y": top,
            "crop_width": right_edge - left,
            "crop_height": bottom - top,
        }
        scene = make_scene(build(half), samples, film, cam, max_depth)
        img = np.array(mi.render(scene, seed=7017))
        guides = mi.load_dict({"type": "aov", "aovs": "normal:sh_normal,albedo:albedo"})
        aux = np.array(mi.render(scene, integrator=guides, spp=4, seed=507))
        clean = pyoidn.denoise(img[..., :3], aux[..., 3:6], aux[..., :3], hdr=True, clean_aux=True)
        img[..., :3] = np.maximum(0, 0.92 * clean + 0.08 * img[..., :3])
        out.paste(display(img), (left - x, top - y))
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".render-", dir=output.parent) as stage:
        complete = Path(stage) / output.name
        out.save(complete, compress_level=6)
        complete.replace(output)
    print(f"{output} {out.size[0]}×{out.size[1]} ({half}, {samples} spp)", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    proof = ap.add_mutually_exclusive_group()
    proof.add_argument(
        "--survey",
        action="store_true",
        help="Measure the native PNGs and write geometry.json",
    )
    proof.add_argument(
        "--check",
        action="store_true",
        help="Verify all native plates and the recorded silhouette measurements",
    )
    ap.add_argument("--camera", choices=list(SIZES), default="orbit")
    ap.add_argument("--half", choices=["near", "rear"], default="near")
    ap.add_argument("--samples", type=int, default=80)
    ap.add_argument("--threads", type=int, default=5)
    ap.add_argument("--scale", type=float, default=1)
    ap.add_argument("--roll", type=float, default=0, help="additional camera roll in degrees")
    ap.add_argument("--crop", type=int, nargs=4, metavar=("X", "Y", "W", "H"))
    ap.add_argument("--depth", type=int, default=5)
    ap.add_argument("--output", type=Path)
    args = ap.parse_args()
    if min(args.threads, args.samples, args.scale, args.depth) <= 0:
        ap.error("Scale, threads, depth and samples must be positive")
    if args.survey or args.check:
        import sys

        sys.dont_write_bytecode = True
        import survey

        survey.run(
            HERE,
            camera,
            project,
            bay_limits,
            PITCH,
            BASE,
            MARKS,
            SIZES,
            K,
            args.check,
            build,
            polar,
            MATERIALS,
        )
        raise SystemExit(0)
    dr.set_thread_count(args.threads)
    render(
        args.camera,
        args.half,
        args.samples,
        args.scale,
        args.output or HERE / f"{args.half}-{args.camera}.png",
        args.roll,
        args.crop,
        args.depth,
    )
