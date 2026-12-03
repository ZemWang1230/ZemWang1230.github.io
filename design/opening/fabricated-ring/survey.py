"""Measure the rendered plates against the projected circular production sections."""

import hashlib
import json
from math import pi

import numpy as np
from PIL import Image

# Measured in the (radius, height) section of the 1,000-metre ring.
# These continuous surfaces and their angular sweeps also locate the discrete wedge plates.
TRACKS = {
    "neutralAxis": (1000, 0),
    "upperOuterBead": (1029.12, 17.35),
    "upperInnerBead": (970.88, 17.35),
    "roofPanelOuterEdge": (1023.21, 21.395),
    "outerGlazingSill": (1025.0, -1.35),
    "outerWarrenBearing": (1028.5, -8.25),
    "innerWarrenBearing": (971.5, -8.25),
    "innerGlazingSill": (975.0, -1.35),
    "lowerOuterChord": (1028.5, -25.3),
    "lowerInnerChord": (971.5, -25.3),
    "guardRail": (977.8, 25.9),
}
# Circular profiles in metres which actually define the exposed rim instead of an ideal line of zero thickness.
EXTREMA = [
    (977.8, 26.45),
    (977.25, 25.9),
    (978.35, 25.9),
    (1023.2, 21.395),
    (988.62, 21.465),
    (1028.2, 20.7),
    (973.9, 21.15),
    (1029.5, 17),
    (970.5, 17),
    (1030.37, 17.35),
    (969.63, 17.35),
    (1029.88, -27.4),
    (1027.12, -27.4),
    (970.12, -27.4),
    (972.88, -27.4),
    (1030.5, -26.78),
    (969.5, -26.78),
]


def points(t, r, z):
    return np.column_stack((r * np.cos(t), -r * np.sin(t), np.full(t.shape, z)))


def measure(camera, project, key, half, path, limits, pitch):
    with Image.open(path) as im:
        assert im.mode == "RGBA", path
        alpha = np.array(im.getchannel("A"))
        w, h = im.size
    cam = camera(key)
    start, end = limits(half)
    t = np.linspace(start * pitch, end * pitch, 721)[1:-1]

    def curve(t, r, z):
        return project(points(t, r, z), cam)

    anchor = curve(t, 1000, 0)
    tan = curve(t + 0.0001, 1000, 0) - curve(t - 0.0001, 1000, 0)
    tan /= np.linalg.norm(tan, axis=1)[:, None]
    normal = np.column_stack((-tan[:, 1], tan[:, 0]))

    def visible(xy, delta=1):
        return (xy[:, 0] >= delta) & (xy[:, 0] < w - delta) & (xy[:, 1] >= delta) & (xy[:, 1] < h - delta)

    supports = {}
    for name, (r, z) in TRACKS.items():
        xy = curve(t, r, z)
        xy = xy[visible(xy)]
        if len(xy):
            pix = np.rint(xy - 0.5).astype(int)
            values = alpha[pix[:, 1], pix[:, 0]]
            coverage = np.mean(values >= 112)
            if name in (
                "neutralAxis",
                "upperOuterBead",
                "upperInnerBead",
                "lowerOuterChord",
                "lowerInnerChord",
            ):
                assert coverage > 0.985, (path.name, name, coverage)
            supports[name] = [len(values), round(float(coverage), 5)]
    expected = []
    for r, z in EXTREMA:
        # Intersect a circular production edge with the local image-normal survey line. Each
        # projected surface has its own tangent location on the turns of a perspective model.
        theta = t.copy()
        for _ in range(5):
            xy = curve(theta, r, z)
            grad = curve(theta + 0.0001, r, z) - curve(theta - 0.0001, r, z)
            denom = np.sum(grad * tan, axis=1) / 0.0002
            theta -= np.clip(
                np.sum((xy - anchor) * tan, axis=1) / np.maximum(denom, 1e-5),
                -0.09,
                0.09,
            )
        remote = (theta < start * pitch) | (theta > end * pitch)
        d = np.sum((curve(theta, r, z) - anchor) * normal, axis=1)
        d[remote] = np.nan
        expected.append(d)
    expected = np.array(expected)
    valid = np.any(np.isfinite(expected), axis=0)
    lo = np.where(valid, np.min(np.nan_to_num(expected, nan=np.inf), axis=0), 0)
    hi = np.where(valid, np.max(np.nan_to_num(expected, nan=-np.inf), axis=0), 0)
    valid &= visible(anchor + normal * lo[:, None], 3) & visible(anchor + normal * hi[:, None], 3)
    errors = []
    # The tips end on the common physical bulkhead of two independent plates. Measure the
    # material span and roof lines everywhere else, using the native alpha of this PNG.
    for i in np.flatnonzero(valid & (t > start * pitch + 0.052) & (t < end * pitch - 0.052)):
        ds = np.arange(np.floor(lo[i]) - 12, np.ceil(hi[i]) + 12.6, 0.5)
        pix = np.rint(anchor[i] + ds[:, None] * normal[i] - 0.5).astype(int)
        inside = (pix[:, 0] >= 0) & (pix[:, 0] < w) & (pix[:, 1] >= 0) & (pix[:, 1] < h)
        hits = ds[inside][alpha[pix[inside, 1], pix[inside, 0]] > 85]
        if len(hits):
            errors.append((hits.min() - lo[i], hits.max() - hi[i]))
    result = {
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "size": [w, h],
        "alphaSupportSamplesAndFraction": supports,
    }
    if errors:
        absolute = np.abs(np.array(errors))
        result["visibleSilhouette"] = {
            "sections": len(errors),
            "medianDeviationPx": np.round(np.median(absolute, axis=0), 3).tolist(),
            "p95DeviationPx": np.round(np.percentile(absolute, 95, axis=0), 3).tolist(),
        }
        # On close crops projecting ten pixels per metre, bolts and deck retainers are resolved.
        assert np.percentile(absolute, 95) < max(3.35, cam[1] / np.linalg.norm(cam[4]) * 1.75), (
            key,
            half,
            result["visibleSilhouette"],
        )
    return result


def component_survey(build, polar, limits, pitch):
    """Inspect the generated vertices and cap triangles independently of the projected silhouettes."""
    totals = {
        "triangles": 0,
        "gussets": 0,
        "webEndsInShoes": 0,
        "sealedPlantVessels": 0,
        "closedBossEnds": 0,
        "glazedRooms": 0,
        "unlitRooms": 0,
        "expandedWarmRooms": [],
    }
    setbacks = []

    def bay_numbers(vertices):
        angle = np.arctan2(-vertices[:, 1], vertices[:, 0]) % (2 * pi)
        return np.floor(angle / pitch).astype(int) % 128

    def room_key(vertices, begin):
        cx, cy = vertices[:, :2].mean(axis=0)
        angle = np.arctan2(-cy, cx) % (2 * pi)
        bay = int(np.floor(angle / pitch)) % 128
        slot = round(((angle % pitch) * 1000 - 9.7) / 13.9)
        return (bay if bay >= begin else bay + 128, 1 if np.hypot(cx, cy) > 1000 else -1, slot)

    for half in ("near", "rear"):
        model = build(half)
        start, end = limits(half)
        totals["triangles"] += sum(len(part.f) for part in model.parts.values())
        web = np.asarray(model.parts["web"].v)
        web_bay = bay_numbers(web)
        seats = np.asarray(model.parts["chord"].v)
        seat_bay = bay_numbers(seats)
        gusset = np.asarray(model.parts["joint"].v)
        gusset_bay = bay_numbers(gusset)
        cap_triangles = {}
        for name in ("housing", "braid", "steel"):
            part = model.parts[name]
            tri = np.asarray(part.v)[np.asarray(part.f)]
            centroid = tri.mean(axis=1)
            keep = (centroid[:, 2] > -0.1) & (centroid[:, 2] < 4.0) & (np.ptp(tri[:, :, 2], axis=1) < 0.47)
            cap_triangles[name] = (tri[keep], bay_numbers(centroid[keep]))
        for i in range(start, end):
            key = i % 128
            left = i * pitch
            mid = left + pitch * 0.5
            for side in (-1, 1):
                radius = 1000 + 28.5 * side
                at = np.array(polar(mid, radius, -10.65))
                local = web[web_bay == key] - at
                local = local[np.linalg.norm(local, axis=1) < 1.9]
                # Two distinct chamfered beam end caps lie on planes through the same bearing.
                for t in (left + 0.0015, left + pitch - 0.00025):
                    axis = np.array(polar(t, radius, -23.65)) - at
                    axis /= np.linalg.norm(axis)
                    flat = local[np.abs(local @ axis) < 1e-5]
                    assert len(np.unique(np.round(flat, 5), axis=0)) >= 8, (half, key, side, "web cap")
                    totals["webEndsInShoes"] += 1
                support = seats[seat_bay == key]
                support = support[
                    (np.linalg.norm(support - at, axis=1) < 7) & (np.abs(support[:, 2] + 6.21) < 1e-5)
                ]
                assert len(support) >= 4, (half, key, side, "upper bearing")
                vertex = gusset[gusset_bay == key]
                for u, z in [(-1.44, -13.6), (1.44, -13.6), (-2.60, -7.11), (2.60, -7.11)]:
                    target = polar(mid + u / 1000, radius + side * 1.65, z)
                    assert np.min(np.linalg.norm(vertex - target, axis=1)) < 1e-5, (half, key, side, "gusset")
                totals["gussets"] += 1
                if i % 18 not in (0, 1, 8, 9, 14):
                    continue
                room_start = 4.2 + (0 if i % 2 else 1) * 13.9
                for mat, rest, z in [
                    ("braid" if i % 3 == 0 else "housing", (0.75, 24.8), 3.55),
                    ("steel", (3.35, 22.80), 0.32),
                ]:
                    tris, bays = cap_triangles[mat]
                    local = tris[bays == key]
                    for d in rest:
                        t = left + (room_start + d) / 1000
                        center = polar(t, 1000 + side * 25.55, z)
                        q = local - center
                        axis = np.array([-np.sin(t), -np.cos(t), 0])
                        flat = (np.max(np.abs(q @ axis), axis=1) < 1e-5) & (
                            np.max(np.linalg.norm(q, axis=2), axis=1) < 0.25
                        )
                        # Measure the actual end-cap mesh in its own plane, independent of camera tilt.
                        ring = np.unique(local[flat].reshape(-1, 3), axis=0) - center
                        boss_radius = 0.078 if mat == "steel" else 0.170
                        assert len(ring) >= 24 and np.max(np.abs(np.linalg.norm(ring, axis=1) - boss_radius)) < 1e-6, (
                            half, key, side, mat, "circular pressure closure",
                        )
                        totals["closedBossEnds"] += 1
                    totals["sealedPlantVessels"] += 1
        backs = {}
        for kind in ("lamp", "lamp_dim", "lamp_cool", "unlit"):
            for corners in np.asarray(model.parts[kind].v).reshape(-1, 8, 3):
                backs[room_key(corners, start)] = (kind, np.mean(np.hypot(corners[:, 0], corners[:, 1])))
        for glazing in np.asarray(model.parts["glass"].v).reshape(-1, 12, 3):
            bay, side, slot = room_key(glazing, start)
            kind, rear = backs.pop((bay, side, slot))
            reveal = (np.hypot(glazing[:, 0], glazing[:, 1]) - rear) * side
            setbacks.extend((reveal.min(), reveal.max()))
            room = (bay + 2 * slot + bay // 7) % 6
            standard = (4.8, 4.0, 4.3, 5.05, 4.05, 4.35)[room] - (1.0 if room in (0, 3) else 1.38)
            larger = side == 1 and bay in (19, 21, 31, 33) and kind != "unlit"
            assert abs(np.ptp(glazing[:, 2]) / standard - (1.20 if larger else 1.0)) < 1e-6
            if larger:
                totals["expandedWarmRooms"].append([bay, slot])
            totals["glazedRooms"] += 1
            totals["unlitRooms"] += int(kind == "unlit")
        assert not backs
    assert totals["gussets"] == 256 and totals["webEndsInShoes"] == 512
    assert len(totals["expandedWarmRooms"]) == 7
    totals["glazingToLinerSetbackMetres"] = [round(float(min(setbacks)), 3), round(float(max(setbacks)), 3)]
    return totals


def run(folder, camera, project, limits, pitch, base, marks, sizes, k, check, build, polar, materials):
    evidence = {
        "unit": "metre",
        "radius": 1000,
        "bayCount": 128,
        "bayPitchDegrees": 360 / 128,
        "nearPhysicalAnglesDegrees": [11.25, 168.75],
        "nearFarTransverseMagnificationRatio": round((1 + k) / (1 - k), 8),
        "sectionRadiusAndHeight": TRACKS,
        "silhouetteSectionVertices": EXTREMA,
        "cameras": {},
        "plates": {},
        "producerSha256": {
            name: hashlib.sha256((folder / name).read_bytes()).hexdigest()
            for name in ["render.py", "survey.py", "alloy-finish.png"]
        },
    }
    evidence["componentMeasurements"] = component_survey(build, polar, limits, pitch)
    evidence["surfaceReferences"] = {
        "finish": {
            "file": "alloy-finish.png",
            "artist": "Rob Tuytel",
            "license": "CC0",
            "url": "https://polyhaven.com/a/blue_metal_plate",
            "channels": ["luminance", "roughness", "normalX", "normalY"],
        },
        "principalMaterials": {
            key: {
                "linearBaseRGB": materials[key][0],
                "metallic": materials[key][1],
                "nominalRoughness": materials[key][2],
            }
            for key in ["cut", "eave", "web", "chord", "transfer", "liner", "housing", "braid"]
        },
        "metalFinishVariation": {"polishedCut": 0.17, "webTransferEaveChord": 0.38, "standardCoated": 0.70},
    }
    for key in sizes:
        optic, focal, right, down, eye = camera(key)
        matrix = np.array([right, down, np.cross(right, down)])
        assert np.max(np.abs(matrix @ matrix.T - np.eye(3))) < 1e-10
        world = key if key in base else ("phone-orbit" if key.startswith("phone-") else "orbit")
        cx, cy, a, s, b, roll = base[world]
        rot = np.radians(roll)
        rot = np.array([[np.cos(rot), -np.sin(rot)], [np.sin(rot), np.cos(rot)]])
        image_axes = rot @ np.array([[a, 0], [s, b]])
        center = np.array([cx, cy], dtype=float)
        if key != world:
            px, py, band = marks[key]
            bx, by, oband = marks[world]
            wh = np.array([sizes[key]["width"], sizes[key]["height"]])
            bwh = np.array([sizes[world]["width"], sizes[world]["height"]])
            mag = wh[0] * band / (bwh[0] * oband)
            center = wh * np.array([px, py]) + (center - bwh * np.array([bx, by])) * mag
            image_axes *= mag
        t = np.linspace(0, 2 * pi, 1025)
        xy = project(points(t, 1000, 0), (optic, focal, right, down, eye))
        q = np.linalg.solve(image_axes, (xy - center).T)
        residual = np.max(np.abs(np.linalg.norm(q, axis=0) - 1)) * np.linalg.norm(image_axes, 2)
        assert residual < 1e-6, (key, residual)
        evidence["cameras"][key] = {
            "framePx": [sizes[key]["width"], sizes[key]["height"]],
            "principalPointPx": np.round(optic, 7).tolist(),
            "focalLengthPx": round(float(focal), 8),
            "eyeMetres": np.round(eye, 8).tolist(),
            "screenRight": np.round(right, 10).tolist(),
            "screenDown": np.round(down, 10).tolist(),
            "ellipseMaxResidualPx": float(f"{residual:.3g}"),
            "projectedHullHeightPxAtFrontAndBack": [],
        }
        for theta in (pi / 2, 3 * pi / 2):
            tip = np.array([[1000 * np.cos(theta), -1000 * np.sin(theta), z] for z in (21.45, -27.4)])
            pos = project(tip, (optic, focal, right, down, eye))
            evidence["cameras"][key]["projectedHullHeightPxAtFrontAndBack"].append(
                round(float(np.linalg.norm(pos[1] - pos[0])), 3)
            )
        for half in ("near", "rear"):
            p = folder / f"{half}-{key}.png"
            if p.exists():
                evidence["plates"][p.name] = measure(camera, project, key, half, p, limits, pitch)
    assert len(evidence["plates"]) == 11, "Expected eleven native RGBA plates"
    output = folder / "geometry.json"
    serialized = json.dumps(evidence, indent=2) + "\n"
    if check:
        assert output.read_text() == serialized, (
            "The geometry, producer or RGBA masters differ from the recorded survey"
        )
        print(f"{len(evidence['plates'])} plates and their surface measurements verified")
    else:
        output.write_text(serialized)
        print(f"{len(evidence['plates'])} plates measured, {output}")
