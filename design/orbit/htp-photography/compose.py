# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.2.6", "opencv-python-headless==5.1.0.95", "Pillow==12.2.0"]
# ///
"""Rotoscope HTP's existing station and rephotograph its background on the Apollo Earth plate."""

import argparse
import io
import hashlib
import json
import subprocess
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image, ImageOps

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
REV = "357ba66fea5dad5097863cf821f8139b2ac3d0cd"
CAMERA = (1809.236, 1017.288, 1020.040)
SCALE = 2172 / 1200
# Artist's garbage mattes are in the 1200×400 overview; the optical edge is solved in 2172×724 native pixels.
BODY = "0,189 17,190 42,191 65,194 80,194 109,198 125,199 146,200 151,204 188,207 222,210 244,213 278,214 305,217 319,217 319,196 324,191 340,190 353,189 361,185 361,181 375,176 389,173 413,172 423,170 450,169 460,166 473,166 473,152 480,148 494,148 504,145 514,146 522,139 540,137 545,130 562,129 566,125 587,126 592,128 606,128 614,130 625,128 639,126 647,116 650,108 654,101 658,95 658,65 663,60 670,54 676,53 680,48 686,46 687,43 693,47 693,49 699,51 701,56 699,63 700,79 701,99 703,105 706,113 711,123 715,131 721,130 724,121 725,77 730,72 738,69 739,65 744,65 747,64 754,66 756,67 760,67 760,126 768,137 773,142 781,143 786,149 800,152 805,157 814,157 822,159 828,165 850,166 862,168 876,169 897,176 911,181 921,188 931,193 933,199 933,237 931,244 924,249 914,254 901,259 888,264 871,267 856,268 850,273 841,273 841,278 813,279 796,279 790,282 790,289 784,289 784,281 777,284 775,289 774,316 769,320 769,325 765,325 765,350 762,350 761,322 759,322 760,345 758,345 756,322 752,324 750,323 749,342 747,342 747,323 744,322 743,338 741,338 741,324 739,323 739,342 737,342 737,322 730,321 730,318 729,317 729,300 723,302 723,304 719,304 718,318 717,319 714,320 712,326 696,326 691,326 690,328 687,328 687,354 681,356 680,361 679,400 622,400 622,381 618,379 617,360 604,355 604,326 600,322 596,321 589,322 574,321 570,322 566,319 551,317 546,316 546,326 543,331 541,331 540,330 540,315 535,316 534,329 531,331 530,351 527,352 525,332 523,332 523,354 519,354 518,352 516,331 514,330 514,327 505,330 504,326 503,309 484,308 478,306 468,306 464,300 447,299 436,301 422,304 407,307 397,308 388,309 381,315 365,317 356,318 343,322 337,322 327,324 319,327 306,329 290,335 281,336 273,337 269,346 261,350 245,352 235,356 220,359 207,360 192,363 177,368 166,369 157,371 148,375 135,375 125,380 115,383 93,388 87,394 63,400 0,400"
# The uninterrupted turn behind the trading hall is likewise taken from the photograph, including its original girder.
RETURN = "797,156 818,156 848,155 871,153 893,153 918,152 938,151 965,151 985,151 1011,152 1035,152 1052,152 1060,150 1063,144 1070,141 1080,144 1087,149 1099,152 1114,154 1127,157 1137,160 1144,164 1148,169 1149,176 1146,184 1142,189 1132,195 1124,198 1113,200 1108,203 1093,207 1074,212 1062,216 1046,218 1030,222 1018,223 998,226 980,229 961,232 940,233 929,233 929,201 953,200 972,198 992,197 1008,194 1027,192 1045,189 1063,187 1080,183 1097,181 1108,178 1116,175 1122,171 1121,166 1115,164 1106,162 1093,161 1084,162 1079,168 1076,168 1075,175 1072,175 1071,169 1065,167 1063,165 1061,162 1050,160 1038,160 1025,160 1005,159 985,159 961,158 938,158 915,158 893,159 872,159 851,160 831,160 810,162 797,162"
SHIPS = [
    "308,151 313,150 314,148 322,148 327,149 333,151 334,153 326,154 320,154 312,153",
    "997,266 1004,265 1008,263 1018,263 1027,265 1034,267 1035,271 1028,272 1015,272 1003,270",
    "879,298 884,297 894,295 905,295 919,298 926,298 935,302 944,303 948,307 954,308 958,311 960,316 955,320 948,322 937,323 925,322 921,321 913,319 902,316 892,314 886,312 881,309 878,305",
]
# Fine free-standing lights, radio masts, handrails and exhaust live inside bounded optical extraction regions.
WIRES = [
    "0,173 24,177 53,182 75,184 78,155 85,151 93,153 95,160 89,162 88,187 154,194 215,201 254,207 254,189 251,186 257,182 264,185 264,189 261,190 261,207 294,211 321,213 321,223 273,220 213,213 150,207 91,199 42,193 0,190",
    "35,161 41,158 49,161 50,167 45,168 46,186 41,187 40,168 35,167",
    "481,155 484,138 487,135 487,125 491,122 494,126 492,134 495,138 496,151",
    "591,130 595,114 595,103 600,98 603,106 604,127",
    "677,58 678,27 681,27 684,49 685,17 682,11 685,5 694,4 697,12 691,18 692,42 698,53",
    "738,74 740,54 742,52 742,39 738,33 740,26 749,24 753,32 748,36 749,56 753,58 755,71 758,61 762,60 763,70",
    "807,162 811,142 812,131 817,128 818,136 816,142 817,160",
    "1040,155 1054,148 1066,143 1066,135 1069,132 1070,126 1074,124 1077,128 1076,135 1081,134 1083,138 1085,146 1094,147 1104,142 1110,139 1112,142 1107,147 1096,150 1088,153 1075,160 1070,172 1065,169 1063,157",
    "507,323 515,323 520,337 524,343 526,353 523,360 525,372 521,378 518,371 519,358 515,354",
    "727,316 773,315 770,335 767,349 768,365 770,372 764,378 760,375 761,370 763,366 761,354 757,352 754,346 749,348 743,345 742,352 738,356 734,354 734,346",
    "272,153 305,149 322,148 329,153 305,155",
    "1018,268 1031,265 1065,270 1067,273 1030,272",
    "928,311 948,304 977,313 1018,331 985,328 1015,344 962,329 934,321",
]
# These open volumes are masked independently of the continuous, occupied glazing.
OPEN = [
    "504,309 514,311 514,327 504,327",
    "515,314 518,313 518,328 514,329",
    "528,314 536,316 534,330 528,333",
    "538,314 545,314 544,330 537,332",
    "720,296 730,294 730,313 718,316",
    "741,321 762,320 763,347 738,352",
    "806,261 843,258 843,278 794,281",
]


def poly(s):
    return np.rint(
        np.array([tuple(map(float, p.split(","))) for p in s.split()]) * SCALE
    ).astype(np.int32)


def zone(shape, paths):
    mask = np.zeros(shape, np.uint8)
    for s in paths:
        cv.fillPoly(mask, [poly(s)], 255)
    return mask


def isolated(im):
    h, w = im.shape[:2]
    shape = (h, w)
    r, g, b = im.astype(np.float32).transpose(2, 0, 1)
    solid = zone(shape, [BODY, RETURN, *SHIPS])
    wire = zone(shape, WIRES)
    opens = zone(shape, OPEN)
    yy, xx = np.indices(shape)
    sphere = np.hypot(xx - CAMERA[0], yy - CAMERA[1]) < CAMERA[2] + 13
    # The long steel rail sweeps into the planet at native resolution. Tiny beacon posts are keyed above it.
    for x in np.arange(843, 1136, 1):
        if x < 1045:
            y = 154 - 2.1 * np.sin((x - 843) / 202 * np.pi)
        elif x < 1107:
            y = 153 + (x - 1045) * 0.045
        else:
            y = 157 + (x - 1107) * 0.15
        cv.line(
            wire,
            (round(x * SCALE), round((y - 5.0) * SCALE)),
            (round(x * SCALE), round((y + 1.5) * SCALE)),
            255,
            1,
        )
    for x, y in [
        (958, 189),
        (997, 186),
        (1039, 180.7),
        (1069, 176),
        (1097, 169),
        (1123, 161),
        (1137, 155),
        (1142, 157),
    ]:
        cv.rectangle(
            wire,
            (round((x - 2.3) * SCALE), round((y - 3.5) * SCALE)),
            (round((x + 2.3) * SCALE), round((y + 12) * SCALE)),
            255,
            -1,
        )
    # Strongly blue sky and cloud pixels in open trusses are explicit background seeds.
    is_bg = (b > r * 1.14 + 8) & (b > g * 1.025 + 3)
    solid[(opens > 0) & is_bg] = 0
    margin = cv.getStructuringElement(cv.MORPH_ELLIPSE, (13, 13))
    core = cv.erode(solid, cv.getStructuringElement(cv.MORPH_ELLIPSE, (15, 15)))
    outer = cv.dilate(solid, margin)
    grab = np.full(shape, cv.GC_BGD, np.uint8)
    grab[outer > 0] = cv.GC_PR_BGD
    grab[solid > 0] = cv.GC_PR_FGD
    grab[core > 0] = cv.GC_FGD
    grab[(opens > 0) & is_bg] = cv.GC_BGD
    # Protect strongly warm, visually identified hardware along the narrow optical edges.
    grab[(wire > 0) & (r > g * 1.10 + 5) & (r > b * 1.17 + 12)] = cv.GC_FGD
    grab[(wire > 0) & (grab == cv.GC_BGD) & (~is_bg)] = cv.GC_PR_FGD
    cv.setRNGSeed(3501)
    cv.grabCut(
        im[:, :, ::-1].copy(),
        grab,
        None,
        np.zeros((1, 65)),
        np.zeros((1, 65)),
        4,
        cv.GC_INIT_WITH_MASK,
    )
    hard = np.uint8((grab == cv.GC_FGD) | (grab == cv.GC_PR_FGD)) * 255
    # Recover warm subpixel railings and extinguish blue holes around the outer antenna structures.
    warm = np.minimum((r - b * 1.025 - 1) / 14, (r - g * 0.98) / 10)
    positive = np.clip(warm, 0, 1)
    thin = (wire > 0) & (core == 0)
    hard[thin & is_bg] = 0
    hard[thin & (positive > 0.65)] = 255
    hard[thin & (~sphere) & (r < 68) & (b > r + 2.6) & (g > r + 0.60)] = 0
    hard = clean_dark_fringe(im, hard)
    edges = cv.GaussianBlur(hard, (0, 0), 0.48).astype(np.float32) / 255
    edges[thin] = np.maximum(edges[thin], positive[thin])
    # Transparent edges use the nearest confirmed local background to remove blue fringe from the old planet.
    edges = fittings(im, edges)
    edges = np.maximum(edges, rail_body(im))
    return np.rint(edges * 255).astype(np.uint8)


def rail_body(im):
    """Follow both measured photometric edges of the *existing* rear girder inside its calibrated conic."""
    h, w = im.shape[:2]
    x = np.arange(1420, 2045)
    y0 = (
        307.48027
        - 0.060148 * (x - 2055.5)
        - 0.077355 * np.sqrt((2055.5 - x) * (x - 645))
    )
    d = np.arange(-16, 23)
    sy = np.rint(y0[None, :] + d[:, None]).astype(int)
    rgb = im[sy, x].astype(np.float32)
    red, green, blue = rgb.transpose(2, 0, 1)
    lum = 0.22 * red + 0.70 * green + 0.08 * blue
    # The upper sunlit lip provides a strong feature. Its centre is traced in the registered strip.
    candidates = (d >= -7) & (d <= 0)
    score = cv.GaussianBlur(lum, (9, 1), 2.1)[candidates]
    top = d[candidates][np.argmax(score, axis=0)].astype(np.float32)
    top = cv.GaussianBlur(cv.medianBlur(top[None, :], 5), (0, 1), 1.25).ravel() - 2.35
    # Bottom depth expands toward the return. Select the colour discontinuity nearest the expected
    # underside, while smoothing isolated scores from the individual window lights.
    bottom_hint = np.interp(
        x,
        [1420, 1510, 1580, 1660, 1740, 1820, 1890, 1945, 2005, 2045],
        [6, 7, 7, 7.5, 8, 9.5, 12, 13, 16, 19],
    )
    bottom = bottom_hint.copy()
    gradient = np.linalg.norm(rgb[1:] - rgb[:-1], axis=2)
    grad = cv.GaussianBlur(gradient, (11, 1), 2.6)
    for i, expected in enumerate(bottom_hint):
        valid = (d[:-1] > expected - 3) & (d[:-1] < expected + 3.1)
        idx = np.flatnonzero(valid)
        q = idx[np.argmax(grad[idx, i] - 0.8 * (d[idx] - expected) ** 2)]
        bottom[i] = d[q] + 0.5
    bottom = cv.GaussianBlur(bottom[None, :], (0, 1), 1.7).ravel()
    native = np.zeros((h, w), np.float32)
    for i, xx in enumerate(x):
        rr = np.arange(int(y0[i] + top[i]) - 2, int(y0[i] + bottom[i]) + 3)
        v = np.minimum(rr + 0.5 - (y0[i] + top[i]), (y0[i] + bottom[i]) - (rr + 0.5))
        native[rr, xx] = np.clip(v + 0.5, 0, 1)
    return native


def clean_dark_fringe(im, hard):
    y, x = np.indices(hard.shape, dtype=np.float32)
    xn = x / SCALE
    yn = y / SCALE
    r, g, b = im.astype(np.float32).transpose(2, 0, 1)
    lower = np.interp(
        xn.flat,
        [0, 45, 95, 162, 210, 270, 350, 420, 482],
        [379, 374, 364, 348, 337, 327, 307, 294, 292],
    ).reshape(x.shape)
    # Genuine dark sky under the left beam is blue, smooth and visible from the edge. Restrict this
    # key to the underside so reflected steel and the occupied glazing retain their native colour.
    zone = (xn < 485) & (yn > lower) & (r < 30) & (b > r + 4) & (g > r + 1.4) & (b < 61)
    return np.where(zone, 0, hard).astype(np.uint8)


# Optical spill is additive in scene-linear light. Recover it from the photographed pixels across a
# local background estimate. The masks end outside the visible bloom instead of following a colour threshold.
BEACONS = [
    (43.7, 164.3, 13, 8),
    (83.4, 156.2, 12, 8),
    (89.8, 156.1, 13, 8),
    (257.7, 188.4, 14, 9),
    (688.9, 12.0, 11, 10),
    (746.4, 31.5, 12, 11),
    (597.5, 103.1, 4, 4),
    (490.2, 126, 5, 4),
    (1071.9, 129.4, 5.5, 5.8),
    (523.0, 373.8, 4.0, 4.2),
    (738.6, 354.5, 3.8, 4.2),
    (764.4, 372.7, 5.8, 6.6),
    (957.8, 190.6, 5.2, 5.2),
    (997.6, 187.1, 5.3, 5.4),
    (1038.7, 181.6, 4.9, 4.8),
]


def optics(im, matte):
    h, w = matte.shape
    a = matte.astype(np.float32) / 255
    native = linear(im)
    extra = np.zeros_like(native)

    def apply(box, weight, reference, allow):
        y, x = box
        old = native[y, x]
        excess = old - reference
        # Cloud texture has broad neutral or blue differences. Emission requires positive red excess.
        energy = np.maximum(0, excess[:, :, 0])
        spill = np.stack(
            (
                energy,
                np.minimum(np.maximum(excess[:, :, 1], 0), energy * 1.04),
                np.minimum(np.maximum(excess[:, :, 2], 0), energy),
            ),
            axis=-1,
        )
        replace = weight * allow
        a[y, x] *= 1 - replace
        extra[y, x] = np.maximum(extra[y, x], spill * replace[..., None])

    for cx, cy, rx, ry in BEACONS:
        cx *= SCALE
        cy *= SCALE
        rx *= SCALE
        ry *= SCALE
        left = max(0, int(cx - 1.6 * rx))
        r = min(w, int(cx + 1.6 * rx + 1))
        t = max(0, int(cy - 1.6 * ry))
        b = min(h, int(cy + 1.6 * ry + 1))
        yy, xx = np.mgrid[t:b, left:r]
        dx = (xx - cx) / rx
        dy = (yy - cy) / ry
        dist = np.hypot(dx, dy)
        refmask = (dist > 1.17) & (dist < 1.53) & (yy < cy + 0.85 * ry)
        if not refmask.any():
            continue
        reference = np.median(native[t:b, left:r][refmask], axis=0)[None, None, :]
        weight = np.clip((1.35 - dist) / 0.40, 0, 1)
        # True narrow mast hardware remains in the foreground below its luminous tip.
        allow = np.ones_like(weight)
        stem = (abs(xx - cx) < 1.23 * SCALE) & (yy > cy + 1.00 * SCALE)
        allow[stem] = 0
        apply((slice(t, b), slice(left, r)), weight, reference, allow)
    for cx, cy, dx, dy, length, width in [
        (959.4, 314.7, 1, 0.235, 78, 4.6),
        (1031.5, 268.7, 1, 0.083, 38, 1.3),
        (313.9, 151.0, -1, 0.008, 38, 1.0),
    ]:
        cx *= SCALE
        cy *= SCALE
        length *= SCALE
        width *= SCALE
        v = np.array([dx, dy], np.float32)
        v /= np.linalg.norm(v)
        normal = np.array([-v[1], v[0]])
        p = np.array([cx, cy])
        q = p + length * v
        pad = width + length * 0.16 + 6
        left = max(0, int(min(p[0], q[0]) - pad))
        r = min(w, int(max(p[0], q[0]) + pad + 1))
        t = max(0, int(min(p[1], q[1]) - pad))
        b = min(h, int(max(p[1], q[1]) + pad + 1))
        yy, xx = np.mgrid[t:b, left:r]
        X = xx - cx
        Y = yy - cy
        u = X * v[0] + Y * v[1]
        across = X * normal[0] + Y * normal[1]
        spread = width + np.maximum(0, u) * 0.13
        along = np.clip((u + 2 * SCALE) / (3 * SCALE), 0, 1) * np.clip(
            (length - u) / (0.20 * length), 0, 1
        )
        weight = along * np.clip((1.36 - np.abs(across) / spread) / 0.42, 0, 1)
        baseX = cx + u * v[0]
        baseY = cy + u * v[1]
        marg = spread * 1.65 + 1

        def ref(sign):
            sx = np.clip(np.rint(baseX + sign * marg * normal[0]).astype(int), 0, w - 1)
            sy = np.clip(np.rint(baseY + sign * marg * normal[1]).astype(int), 0, h - 1)
            return native[sy, sx]

        f = np.clip(0.5 + across / (2 * marg), 0, 1)[..., None]
        reference = (1 - f) * ref(-1) + f * ref(1)
        apply((slice(t, b), slice(left, r)), weight, reference, 1)
    return np.rint(a * 255).astype(np.uint8), extra


def fittings(im, alpha):
    """Native-pixel holdouts for the transparent gaps in the three open trussed fittings."""
    r, g, b = im.astype(np.float32).transpose(2, 0, 1)
    out = alpha.copy()
    regions = [
        ((911, 557, 991, 599), "light"),
        ((1318, 539, 1351, 575), "shade"),
        ((1441, 478, 1532, 503), "shade"),
    ]
    for (x0, y0, x1, y1), location in regions:
        q = np.s_[y0:y1, x0:x1]
        red = r[q]
        blue = b[q]
        if location == "light":
            value = np.maximum(
                np.clip((110 - blue) / 29, 0, 1),
                np.clip((13 - (blue - red)) / 12, 0, 1),
            )
        else:
            value = np.clip((18 - (blue - red)) / 13, 0, 1) * np.clip(
                (red - 0.46 * blue) / 6, 0, 1
            )
        yy, xx = np.indices(value.shape)
        weight = np.minimum.reduce(
            [xx + 0.5, yy + 0.5, (x1 - x0) - xx - 0.5, (y1 - y0) - yy - 0.5]
        )
        weight = np.clip(weight / 1.5, 0, 1)
        out[q] = out[q] * (1 - weight) + value * weight
    # The paired lamps are carried on individual metal stems. Source pixels between them are sky.
    for x0, x1, y0, y1, centres in [
        (136, 175, 289, 332, [(152.7, 2.0), (163.0, 2.2)]),
        (65, 96, 301, 325, [(76.5, 1.05), (85.0, 1.05)]),
        (449, 486, 347, 370, [(465.2, 1.5), (473.4, 1.55)]),
    ]:
        x = np.arange(x0, x1, dtype=float)
        columns = np.zeros_like(x)
        for center, radius in centres:
            columns = np.maximum(
                columns, np.clip(radius + 0.6 - np.abs(x - center), 0, 1)
            )
        out[y0:y1, x0:x1] = columns
    # Two narrow radio needles are visible in the otherwise empty sky beside the beacon masts.
    needles = np.zeros(im.shape[:2], np.uint8)
    for a, z in [
        ((1237, 36), (1237, 79)),
        ((1231, 68), (1231, 89)),
        ((1337, 70), (1338, 113)),
    ]:
        cv.line(needles, a, z, 255, 1, cv.LINE_AA)
    out = np.maximum(out, needles / 255)
    return out


def local_background(im, matte):
    bg = np.uint8(matte > 2)
    _, labels = cv.distanceTransformWithLabels(
        bg, cv.DIST_L2, 5, labelType=cv.DIST_LABEL_PIXEL
    )
    colors = np.zeros((labels.max() + 1, 3), np.uint8)
    free = ~bg.astype(bool)
    colors[labels[free]] = im[free]
    return colors[labels]


def linear(rgb):
    s = rgb.astype(np.float32) / 255
    return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)


def encode(x):
    return np.rint(
        255
        * np.clip(
            np.where(
                x <= 0.0031308, 12.92 * x, 1.055 * np.maximum(x, 0) ** (1 / 2.4) - 0.055
            ),
            0,
            1,
        )
    ).astype(np.uint8)


def planet_background(size, earth):
    cx, cy, r = CAMERA
    d = round(2 * r)
    bg = Image.new("RGBA", size, (4, 7, 10, 255))
    sphere = earth.resize((d, d), Image.Resampling.LANCZOS)
    bg.alpha_composite(sphere, (round(cx - r), round(cy - r)))
    return np.asarray(bg.convert("RGB"))


def compose(source, earth, matte, extra):
    raw = planet_background((source.shape[1], source.shape[0]), earth)
    a = matte[:, :, None].astype(np.float32) / 255
    old = local_background(source, matte)
    result = linear(source) + (1 - a) * (linear(raw) - linear(old))
    result[matte == 0] = linear(raw[matte == 0])
    result += extra
    return Image.fromarray(encode(result))


def proofs(im, where):
    for name, size in [("desktop", (668, 388)), ("phone", (349, 200))]:
        ImageOps.fit(im, size, method=Image.Resampling.LANCZOS).save(
            where / f"{name}.jpg", quality=96, subsampling=0
        )
    im.resize((1200, 400), Image.Resampling.LANCZOS).save(
        where / "wide.jpg", quality=95, subsampling=0
    )


def limb_survey(original):
    # The original blue atmospheric crest is broad; measure its outward brightness drop on clear rays.
    start = np.array(
        [
            [830, 724],
            [891, 573],
            [1185, 189],
            [1372, 98],
            [1629, 13],
            [1800, 0],
            [1972, 14],
            [2171, 76],
        ]
    )

    def fit(points):
        mean = points.mean(axis=0)
        x, y = (points - mean).T
        u, v, c = np.linalg.lstsq(
            np.c_[2 * x, 2 * y, np.ones(len(x))], x * x + y * y, rcond=None
        )[0]
        return mean + [u, v], np.sqrt(u * u + v * v + c)

    center, radius = fit(start)
    h, w = original.shape[:2]
    raw = original.astype(float)
    for _ in range(3):
        marks = []
        for angle in np.linspace(-170, -60, 700):
            v = np.array([np.cos(np.radians(angle)), np.sin(np.radians(angle))])
            d = np.arange(round(radius) - 48, round(radius) + 48.5, 0.5)
            xy = np.rint(center + v[None, :] * d[:, None]).astype(int)
            xx, yy = xy.T
            if np.any(xx < 0) or np.any(xx >= w) or np.any(yy < -20) or np.any(yy >= h):
                continue
            red, green, blue = raw[np.clip(yy, 0, h - 1), xx].T
            light = 0.60 * blue + 0.40 * green
            indices = np.arange(12, len(d) - 15)
            valid = (
                (yy[indices] >= 1)
                & (yy[indices] < h - 1)
                & ((blue - red)[indices - 6] >= 14)
                & ((blue - red)[indices] >= 17)
            )
            if not np.any(valid):
                continue
            ix = indices[valid]
            score = np.array(
                [
                    light[i - 12 : i - 4].mean() - light[i + 6 : i + 13].mean()
                    for i in ix
                ]
            )
            best = np.argmax(score)
            if score[best] > 28:
                marks.append(center + d[ix[best]] * v)
        marks = np.asarray(marks)
        for _ in range(4):
            c, r = fit(marks)
            error = np.abs(np.linalg.norm(marks - c, axis=1) - r)
            marks = marks[error < max(2.5, np.median(error) * 2.8)]
        center, radius = fit(marks)
    residual = np.abs(np.linalg.norm(marks - center, axis=1) - radius)
    assert np.max(np.abs(np.r_[center, radius] - CAMERA)) < 0.003
    return {
        "nativeCenterAndRadius": list(CAMERA),
        "clearRays": len(marks),
        "medianCrestResidualPx": round(float(np.median(residual)), 3),
        "p95CrestResidualPx": round(float(np.percentile(residual, 95)), 3),
    }


def digest(path):
    return {
        "path": str(path.relative_to(ROOT)),
        "bytes": path.stat().st_size,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }


def evidence(source_bytes, original, earth_path, matte, extra, plate):
    photo = json.loads((earth_path.parent / "source.json").read_text())
    maskfile = HERE / "foreground-matte.png"
    candidate = HERE.parent / "htp-port.png"
    png = np.asarray(plate)
    raw = planet_background(plate.size, Image.open(earth_path))
    no_light = np.max(extra, axis=2) == 0
    vacant = (matte == 0) & no_light
    solid = (matte == 255) & no_light
    assert np.all(png[vacant] == raw[vacant]) and np.all(png[solid] == original[solid])
    x = np.arange(1484, 2036)
    far = (
        307.48027
        - 0.060148 * (x - 2055.5)
        - 0.077355 * np.sqrt((2055.5 - x) * (x - 645))
    )
    rail = matte[np.rint(far).astype(int), x]
    assert rail.min() > 230, "Rear steel girder has a gap"
    # Rays across the original unobstructed atmospheric crest must contain only the new photograph or space.
    geometry = cv.dilate(
        zone(matte.shape, [BODY, RETURN, *SHIPS, *WIRES]), np.ones((29, 29), np.uint8)
    )
    rays = 0
    h, w = matte.shape
    center = np.array(CAMERA[:2])
    rad = CAMERA[2]
    for t in np.linspace(-np.pi, 0, 721):
        xy = np.rint(
            center + np.arange(rad - 8, rad + 8.1)[:, None] * [np.cos(t), np.sin(t)]
        ).astype(int)
        xx, yy = xy.T
        if (
            np.any(xx < 0)
            or np.any(xx >= w)
            or np.any(yy < 0)
            or np.any(yy >= h)
            or np.any(geometry[yy, xx])
        ):
            continue
        assert np.all(matte[yy, xx] == 0) and np.all(png[yy, xx] == raw[yy, xx]), (
            "Source atmosphere leaked through"
        )
        rays += 1
    assert rays > 50
    open_points = [
        (925, 580),
        (945, 580),
        (972, 580),
        (1359, 610),
        (1019, 606),
        (1280, 623),
    ]
    for x0, y0 in open_points:
        assert matte[y0, x0] < 1 and np.all(png[y0, x0] == raw[y0, x0]), (
            "Exposed aperture",
            x0,
            y0,
        )
    return {
        "foreground": {
            "revision": REV,
            "path": "design/orbit/htp-port.png",
            "sha256": hashlib.sha256(source_bytes).hexdigest(),
            "size": [2172, 724],
        },
        "earth": {
            **digest(earth_path),
            "credit": photo["credit"],
            "record": photo["record"],
            "sourceScanSha256": photo["source"]["sha256"],
        },
        "deepSpaceRGB": [4, 7, 10],
        "camera": limb_survey(original),
        "isolation": "Artist-defined native optical mattes and constrained segmentation preserve the original station, thin railings, masts, closed girder and three craft. The far-return survey follows the original steel, including its cold shadow face. The three open trussed fittings are independently keyed. Beacon bloom and exhaust are recovered in linear light from their local old backgrounds.",
        "physicalMatte": digest(maskfile),
        "compositor": digest(Path(__file__).resolve()),
        "candidate": digest(candidate),
        "validation": {
            "opaqueForegroundPixelsEqualToSource": int(solid.sum()),
            "uncoveredPixelsEqualToNewBackground": int(vacant.sum()),
            "continuousFarGirderColumns": len(rail),
            "cleanUnobstructedLimbRays": rays,
            "minimumFarGirderOpacity": int(rail.min()),
            "verifiedAperturesNativeXY": open_points,
            "reviewedCoverCrops": [[668, 388], [349, 200]],
        },
    }


def publish_variants(plate):
    records_path = HERE.parent / "sources.json"
    records = json.loads(records_path.read_text())
    asset = next(a for a in records["assets"] if a["key"] == "htp-port")
    master = HERE.parent / "htp-port.png"
    asset["source"] = str(master.relative_to(ROOT))
    asset["sha256"] = digest(master)["sha256"]
    asset["photographicComposite"] = "design/orbit/htp-photography/source.json"
    for item in [*asset["variants"], asset["fallback"]]:
        dest = ROOT / item["path"]
        image = plate.resize((item["width"], item["height"]), Image.Resampling.LANCZOS)
        if dest.suffix == ".webp":
            image.save(dest, method=6, quality=item["quality"])
        else:
            image.save(dest, quality=82, subsampling=2, progressive=True, optimize=True)
        item.update(digest(dest))
    records_path.write_text(json.dumps(records, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--proofs", type=Path)
    args = ap.parse_args()
    cv.setNumThreads(1)
    earth_path = ROOT / "design/opening/photography/earth.png"
    data = subprocess.check_output(
        ["git", "-C", str(ROOT), "show", f"{REV}:design/orbit/htp-port.png"]
    )
    original = np.array(Image.open(io.BytesIO(data)).convert("RGB"))
    matte, extra = optics(original, isolated(original))
    plate = compose(original, Image.open(earth_path).convert("RGBA"), matte, extra)
    if args.check:
        assert np.array_equal(
            matte, np.asarray(Image.open(HERE / "foreground-matte.png"))
        )
        assert np.array_equal(
            np.asarray(plate), np.asarray(Image.open(HERE.parent / "htp-port.png"))
        )
    else:
        Image.fromarray(matte).save(HERE / "foreground-matte.png", optimize=True)
        plate.save(HERE.parent / "htp-port.png", compress_level=6)
    record = evidence(data, original, earth_path, matte, extra, plate)
    body = json.dumps(record, indent=2, ensure_ascii=False) + "\n"
    if args.check:
        assert (HERE / "source.json").read_text() == body
        print(
            "HTP foreground, Apollo exposure, rail, apertures and delivery hashes verified"
        )
    else:
        (HERE / "source.json").write_text(body)
        publish_variants(plate)
    if args.proofs:
        args.proofs.mkdir(exist_ok=True, parents=True)
        proofs(plate, args.proofs)
