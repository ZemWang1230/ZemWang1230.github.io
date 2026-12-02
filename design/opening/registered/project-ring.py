# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["mitsuba==3.7.1", "pyoidn==2.5.1.0", "numpy==2.2.6", "opencv-python-headless==5.1.0.95", "Pillow==12.2.0", "PyYAML>=6,<7"]
# ///
"""Assemble the original photographed port buildings around the manufactured circular girder.

Run `uv run design/opening/registered/project-ring.py --help` from the repository.
Rotoscope coordinates are native pixel centers. Preserve straight alpha for PNG delivery and
filter premultiplied samples for intermediate camera textures and atmospheric holdouts.
"""

import argparse
import importlib.util
import io
import itertools
import json
import subprocess
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import cv2 as cv
import numpy as np
import yaml
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[3]
REGISTERED = ROOT / "design/opening/registered"
MESH = ROOT / "design/opening/fabricated-ring"
SOURCE = "357ba66fea5dad5097863cf821f8139b2ac3d0cd"
CAMERAS = yaml.safe_load((ROOT / "config.yaml").read_text())["opening"]
SIZES = {
    "orbit": (2880, 1801),
    "phone-orbit": (1344, 2912),
    "atlas-wide": (2172, 724),
    "atlas-phone": (934, 1685),
}
ATLAS = {"atlas-wide": "ring", "atlas-phone": "ring-portrait"}
PORTS = ("timelock", "htp", "tradego", "luxrwa")
# A garbage matte clips the former rail flush to the cast docking faces. Its free outer edges
# use the optical alpha from the source plate. Small masts crossing the old rail are picked
# independently of the deck so its window strip cannot survive alongside the fabricated beam.
ROTOSCOPE = {
    "orbit": {
        "timelock": [
            "58,888 134,863 172,840 189,842 192,849 226,849 239,847 249,852 261,854 284,854 289,841 295,842 300,852 313,854 321,857 340,858 346,864 362,867 372,872 388,873 403,881 402,932 375,938 359,948 352,960 338,954 323,946 310,937 298,935 281,932 244,932 208,938 199,945 185,943 150,940 58,944",
            "255,854 260,839 260,805 265,803 268,799 268,780 267,770 277,769 279,783 275,789 275,805 284,805 285,828 286,854",
            "158,928 201,932 201,958 190,969 197,988 202,1011 221,1022 229,1028 228,1071 165,1071",
        ],
        "htp": [
            "490,735 501,731 510,728 512,718 524,719 525,702 534,698 537,694 541,682 544,659 564,655 571,684 587,691 592,714 600,725 609,730 610,739 612,744 612,763 604,773 592,781 588,794 579,803 568,827 546,833 525,814 518,792 511,785 526,780 532,778 536,769 535,748 526,745 517,747 514,750 492,752",
        ],
        "tradego": [
            "2516,742 2520,735 2539,727 2540,712 2547,710 2548,696 2557,694 2564,710 2583,709 2594,695 2598,683 2610,682 2618,694 2628,684 2633,675 2636,667 2648,660 2656,675 2658,691 2666,704 2671,710 2673,723 2682,734 2700,738 2705,749 2704,774 2701,784 2692,789 2680,785 2665,783 2645,780 2627,779 2604,777 2594,777 2594,801 2572,801 2554,795 2542,783 2518,777",
            "2528,771 2553,785 2586,792 2595,799 2628,816 2648,831 2648,867 2543,876 2526,803",
        ],
        "luxrwa": [
            "1632,1004 1648,985 1669,980 1669,963 1683,947 1736,944 1758,965 1800,970 1873,973 1904,972 1908,841 1930,828 1950,843 1963,963 1967,950 1974,723 2007,716 2020,966 2098,963 2133,987 2155,1008 2171,1020 2177,1030 2186,1044 2186,1115 2176,1133 2169,1141 2168,1169 2158,1185 2111,1196 2102,1280 2051,1374 1964,1386 1894,1292 1885,1190 1850,1192 1806,1194 1774,1223 1747,1231 1720,1266 1700,1325 1643,1334 1629,1278 1630,1207 1636,1199 1652,1198 1671,1185 1681,1175 1689,1158 1691,1135 1686,1124 1687,1067 1682,1054 1668,1051 1663,1063 1646,1066 1633,1057",
            # Free slivers below the historical deck are original radiator bottoms and pump housings.
            "1545,1168 1603,1165 1644,1162 1675,1158 1690,1158 1720,1135 2020,1137 2177,1135 2190,1180 2190,1405 1545,1405",
        ],
    },
    # The mobile observation block uses its native vertical close-up. The smaller service
    # ports reuse the same detailed desktop hardware, rigidly mounted at the mobile sockets.
    "phone-orbit": {
        "luxrwa": [
            "731,1559 745,1547 762,1537 771,1527 809,1527 835,1538 850,1542 853,1492 877,1487 883,1517 890,1508 892,1468 916,1464 924,1537 950,1543 967,1542 979,1545 980,1552 989,1564 996,1573 995,1598 988,1613 982,1620 974,1630 966,1648 959,1678 949,1703 929,1729 917,1754 880,1758 848,1721 844,1672 820,1666 810,1651 782,1649 765,1657 754,1685 738,1695 726,1684 724,1650 737,1644 752,1638 761,1634 765,1625 764,1606 755,1598 746,1594 734,1589",
            "707,1635 742,1633 764,1626 836,1627 974,1625 995,1647 995,1777 707,1777",
        ],
    },
    "atlas-wide": {
        "timelock": [
            "61,339 81,322 105,319 108,311 116,311 116,301 136,300 139,291 145,285 148,275 154,274 155,269 169,274 189,271 204,267 216,265 232,265 247,267 259,278 266,280 272,287 281,289 291,291 296,296 309,296 313,299 325,301 325,332 317,337 307,340 301,345 296,352 289,354 286,365 279,364 270,358 259,353 246,347 231,344 211,343 198,344 175,349 162,352 152,353 143,348 115,349 96,350 81,349 57,342",
            "217,284 219,261 219,246 223,242 224,224 225,217 232,217 231,229 230,240 236,240 239,237 241,239 242,255 241,279",
            "127,346 158,346 161,352 160,370 159,383 164,389 176,401 185,408 186,444 175,446 141,429 131,386",
        ],
        "htp": [
            "682,176 699,171 700,163 713,159 714,151 720,148 723,149 724,137 729,137 730,119 740,118 741,140 747,143 751,140 754,148 755,156 763,158 771,161 780,165 783,176 779,181 779,188 771,195 764,197 760,202 752,206 747,218 741,240 731,238 724,221 717,215 714,201 716,194 716,182 708,178 699,180 683,179",
        ],
        "tradego": [
            "1837,217 1842,210 1850,210 1854,205 1862,207 1865,199 1871,199 1873,208 1886,209 1889,196 1895,191 1898,192 1901,185 1904,185 1905,178 1910,177 1914,202 1921,204 1923,190 1927,190 1929,202 1931,177 1934,174 1935,164 1948,161 1948,179 1949,197 1956,199 1957,209 1961,213 1964,218 1969,219 1976,219 1979,226 1977,238 1981,244 1980,251 1973,252 1972,258 1961,254 1949,251 1935,249 1918,246 1900,244 1898,249 1898,263 1881,262 1865,254 1853,252 1838,248",
            "1858,247 1875,256 1894,258 1904,264 1924,277 1941,289 1941,304 1924,308 1919,322 1891,322 1867,298",
        ],
        "luxrwa": [
            "1198,403 1214,401 1224,395 1245,397 1250,391 1262,392 1266,387 1283,382 1298,379 1303,370 1310,372 1323,376 1325,366 1335,365 1341,378 1351,374 1370,368 1416,371 1446,374 1455,377 1467,379 1477,385 1485,385 1495,391 1500,398 1500,408 1525,410 1532,421 1548,421 1557,426 1559,430 1558,480 1550,490 1532,492 1527,502 1505,506 1492,507 1489,533 1475,537 1472,558 1463,560 1460,614 1451,635 1441,647 1439,645 1437,620 1433,610 1431,585 1427,566 1420,553 1416,553 1416,541 1405,543 1397,548 1379,545 1378,569 1370,574 1369,597 1362,607 1358,599 1353,585 1350,579 1348,562 1343,560 1337,548 1327,548 1320,542 1306,534 1302,531 1300,505 1293,505 1293,529 1287,535 1277,534 1276,516 1269,516 1269,504 1264,499 1263,469 1263,460 1255,455 1256,443 1249,438 1237,434 1230,431 1230,426 1202,425",
            "1311,393 1313,365 1314,354 1315,345 1317,342 1320,342 1323,349 1324,376 1328,381 1328,354 1332,350 1333,337 1335,335 1340,338 1340,348 1344,351 1346,379 1349,375 1351,352 1355,348 1357,315 1360,311 1362,310 1362,293 1361,288 1362,282 1368,279 1373,283 1374,289 1370,294 1370,305 1379,304 1382,297 1386,293 1390,295 1391,318 1389,324 1393,332 1394,349 1397,351 1398,369 1402,369 1404,347 1409,347 1409,343 1415,341 1417,345 1421,349 1422,374 1426,380 1424,397",
        ],
    },
    "atlas-phone": {
        "timelock": [
            "51,1213 59,1208 62,1202 74,1198 79,1196 85,1197 85,1190 93,1188 104,1192 109,1186 116,1187 127,1182 135,1180 145,1173 154,1171 158,1165 167,1165 176,1171 187,1174 192,1180 172,1190 156,1203 149,1214 135,1226 131,1233 144,1238 150,1244 150,1272 134,1280 125,1284 125,1304 119,1318 116,1322 116,1347 112,1356 108,1348 106,1339 104,1336 103,1320 98,1316 95,1305 91,1299 88,1290 82,1289 79,1276 56,1282 40,1281 39,1277 56,1266 45,1266 43,1259 57,1252 61,1250 58,1244 52,1239",
            "93,1204 95,1168 97,1159 100,1157 102,1159 102,1170 106,1178 107,1149 109,1144 112,1140 114,1134 114,1125 116,1118 122,1118 124,1127 120,1132 120,1141 125,1142 128,1136 130,1145 130,1168 132,1170 133,1160 136,1157 139,1147 140,1140 144,1137 146,1141 145,1151 146,1164 148,1168 149,1188 148,1201",
        ],
        "htp": [
            "29,1024 39,1016 46,1010 45,1003 53,997 60,996 66,990 77,987 84,987 89,992 102,991 108,992 111,994 120,994 121,999 113,1002 107,1005 108,1010 107,1018 99,1020 97,1035 93,1034 92,1022 85,1020 82,1017 72,1018 63,1023 57,1025 57,1029 50,1029 46,1023 36,1025",
            "63,997 64,987 67,981 67,973 70,969 72,969 72,963 75,954 80,954 79,966 77,970 79,975 79,984 83,988 84,994",
        ],
        "tradego": [
            "687,253 691,249 699,247 701,240 709,237 716,235 728,233 749,235 760,231 770,226 780,226 785,225 791,226 792,235 797,237 802,235 805,239 801,246 789,248 785,253 769,253 761,254 753,257 748,257 747,269 748,275 742,276 741,300 745,303 745,318 741,320 737,313 735,301 730,301 729,294 725,299 723,312 719,310 716,299 713,301 711,296 708,294 704,288 695,290 688,287",
            "710,243 710,234 715,230 715,222 712,213 714,208 720,208 722,219 724,225 727,226 727,215 730,213 733,216 733,202 731,192 733,185 733,180 738,177 744,180 744,187 740,191 742,202 745,210 749,221 752,223 752,216 755,213 755,207 759,207 763,223 772,227 771,236",
        ],
        "luxrwa": [
            "558,721 571,711 580,706 588,703 593,697 593,689 599,685 604,679 611,675 620,674 628,667 645,665 657,659 671,654 680,647 681,642 691,638 702,633 708,630 716,629 709,640 713,646 724,644 730,642 743,641 746,637 753,636 763,635 772,637 780,638 781,645 781,654 785,667 784,684 779,695 775,703 776,724 771,727 770,741 767,753 765,765 763,764 764,783 767,804 768,815 761,832 758,839 754,837 752,824 752,807 748,802 744,790 740,787 737,773 736,762 731,758 728,743 723,743 719,754 710,757 707,765 702,767 697,772 696,787 699,804 693,810 686,803 683,795 678,791 675,779 672,777 671,765 667,763 664,771 661,780 656,782 652,778 654,760 650,751 644,744 633,746 625,749 613,752 602,751 595,751 590,759 585,764 580,763 576,755 575,749 567,747 564,741 559,738",
            "614,674 614,657 613,642 616,639 619,644 621,652 624,659 625,657 623,630 621,621 623,615 626,615 629,626 631,631 632,646 636,657 640,660 639,637 635,617 632,603 630,594 631,592 635,589 635,579 635,567 633,562 633,558 638,553 645,555 646,561 642,566 643,577 644,586 650,586 652,582 653,570 655,566 659,567 659,576 658,584 660,591 660,612 663,622 665,622 665,611 668,608 666,598 661,583 661,579 665,577 668,583 670,599 673,609 674,619 678,621 681,631 681,649 686,653 686,663 677,674 653,678 632,679",
        ],
    },
}
# Screen-space baffle plates on the stations occlude the ring locally. Their original alloy,
# glass and fasteners stay at the source exposure. Independent service craft retain optical alpha.
CRAFT = {
    "orbit": [
        (302, 690, 375, 723),
        (568, 914, 647, 952),
        (2372, 888, 2448, 922),
        (2198, 1213, 2338, 1264),
    ],
    "phone-orbit": [(138, 1340, 188, 1367), (1001, 1443, 1075, 1480), (999, 1657, 1050, 1696)],
    "atlas-wide": [
        (281, 174, 365, 195),
        (514, 339, 582, 365),
        (1639, 163, 1720, 187),
        (1687, 315, 1819, 352),
        (1634, 582, 1775, 628),
    ],
    "atlas-phone": [(321, 369, 402, 405), (773, 1008, 871, 1054), (335, 1237, 412, 1275)],
}
# Mobile sockets reuse one uniformly scaled, photographed building each. Coordinates are
# socket mounts, expressed as a translation of the desktop plate after uniform scale.
MOBILE_MOUNTS = {
    "timelock": (0.49, 42.4, 1038.0),
    "htp": (0.48, 58.4, 1024.2),
    "tradego": (0.52, -199.7, 982.3),
}


def historic(path):
    data = subprocess.check_output(["git", "-C", str(ROOT), "show", f"{SOURCE}:{path}"])
    return Image.open(io.BytesIO(data)).convert("RGBA")


def master(world, key):
    if world == key:
        base = "design/opening/registered/"
        return Image.alpha_composite(
            historic(f"{base}rear-{key}.png"), historic(f"{base}near-{key}.png")
        )
    if key.endswith("window"):
        native = Image.open(ROOT / f"design/opening/{key}.png").convert("RGBA")
        mask = (
            historic(f"public/opening/masks/{key}.png")
            .getchannel("A")
            .resize(native.size, Image.Resampling.LANCZOS)
        )
        # The close photography includes an unrelated passing shuttle. The existing wide craft have
        # separate flight paths. Isolate the contiguous real observation building at this magnification.
        alpha = np.asarray(mask)
        _, labels, stats, _ = cv.connectedComponentsWithStats(np.uint8(alpha > 32), 8)
        main = 1 + np.argmax(stats[1:, cv.CC_STAT_AREA])
        keep = cv.dilate(np.uint8(labels == main), np.ones((11, 11), np.uint8))
        native.putalpha(Image.fromarray(alpha * keep))
        return native
    return historic("design/opening/registered/near-" + key + ".png")


def transform(world, key):
    w, h = SIZES[world]
    outer = CAMERAS["landmarks"][world]
    child = CAMERAS["landmarks"][key]
    scale = outer[2] / child[2]
    return scale, w * (outer[0] - child[0] * scale), h * (outer[1] - child[1] * scale)


def film_mask(size, paths, transform=(1.0, 0.0, 0.0)):
    scale, ox, oy = transform
    a = np.zeros(size[::-1], np.uint8)
    for path in paths:
        points = np.array([[float(n) for n in pair.split(",")] for pair in path.split()])
        points = (points + 0.5 - [ox, oy]) / scale - 0.5
        cv.fillPoly(a, [np.rint(points * 16).astype("int32")], 255, cv.LINE_AA, shift=4)
    return Image.fromarray(a)


def limit_alpha(image, mask):
    out = image.copy()
    out.putalpha(ImageChops.multiply(image.getchannel("A"), mask))
    return out


# (tip centre, foot centre, half-width). Source pixels supply the flare and mast silhouette.
MASTS = {
    "atlas-wide": {
        "timelock": (226, 224, 225, 279, 11),
        "htp": (734, 128, 735, 165, 7),
        "tradego": (1930, 172, 1928, 215, 10),
        "luxrwa": (1366, 290, 1366, 355, 11),
    },
    "atlas-phone": {
        "timelock": (118, 1127, 122, 1182, 10),
        "htp": (74, 959, 75, 991, 7),
        "tradego": (744, 187, 749, 235, 10),
        "luxrwa": (637, 562, 645, 631, 16),
    },
}


def aerial(src, obj, coords):
    x0, y0, x1, y1, reach = coords
    left = min(x0, x1) - reach - 7
    right = max(x0, x1) + reach + 8
    top = y0 - reach - 5
    bottom = y1 + 1
    box = (left, top, right, bottom)
    patch = np.array(src.crop(box)).astype("float32")
    rgb = patch[..., :3]
    h, w = rgb.shape[:2]
    yy, xx = np.indices((h, w))
    xx = xx + left
    yy = yy + top
    # Form a local background estimate from the star field on both sides. A metallic mast and
    # its warm signal lamp have measurable red luminance above that background even at subpixel scale.
    edges = np.stack([np.median(rgb[:, :3, 0], axis=1), np.median(rgb[:, -3:, 0], axis=1)], axis=1)
    u = (xx - left) / (w - 1)
    sky = edges[:, 0, None] * (1 - u) + edges[:, 1, None] * u
    center = x0 + (x1 - x0) * np.clip((yy - y0) / (y1 - y0), 0, 1)
    visible = np.abs(xx - center) < reach
    a = np.clip((rgb[:, :, 0] - sky - 3) / 26, 0, 1) * visible
    old = np.array(obj.crop(box))
    olda = old[..., 3] / 255
    add = np.maximum(a - olda, 0)
    total = olda + add
    color = (old[..., :3] * olda[..., None] + rgb * add[..., None]) / np.maximum(
        total[..., None], 0.0001
    )
    old[..., :3] = np.uint8(np.clip(color, 0, 255))
    old[..., 3] = np.uint8(np.rint(total * 255))
    obj.paste(Image.fromarray(old), box[:2])
    return obj


# The historical middle shot contains a blurred duplicate service wing immediately above the
# left receiving flange. One complete removable pressure cassette is retained from the sharp
# approach photograph, at the same plate scale, with its chamfered mounting frame intact.
CASSETTE = "1114,894 1142,857 1156,845 1167,841 1278,839 1290,843 1289,864 1286,891 1284,1013 1273,1039 1258,1053 1249,1057 1143,1057 1115,1033"

# Native intermediate-camera mount details. The optical source supplies edges, finish, and the
# facing louver. The pump sits behind the CG suspension shoe so its top cannot cut across the ring.
PRESSURE_CASSETTE = "1114,894 1142,857 1156,845 1167,841 1195,841 1205,826 1226,814 1249,808 1271,804 1298,795 1310,791 1362,790 1411,792 1446,796 1474,800 1485,817 1485,845 1452,864 1421,873 1390,887 1357,917 1338,938 1329,966 1310,1022 1292,1053 1260,1057 1143,1057 1115,1033"
VENT_UPRIGHT = "1293,931 1323,897 1356,864 1369,858 1391,858 1368,882 1338,915 1332,943 1331,976 1332,1016 1335,1064 1340,1079 1340,1122 1351,1135 1345,1143 1318,1141 1299,1129 1298,1101 1289,1077 1288,1048 1292,1038"
STARBOARD_SHOULDER = "2382,901 2394,892 2410,891 2429,892 2447,896 2465,900 2549,972 2558,980 2557,1009 2583,1014 2593,1023 2591,1118 2586,1137 2568,1144 2555,1151 2543,1165 2529,1171 2517,1176 2516,1191 2502,1200 2501,1244 2494,1254 2487,1258 2484,1291 2467,1300 2467,1345 2443,1358 2434,1330 2432,1291 2407,1286 2402,1259 2398,1247 2404,1202 2415,1188 2443,1161 2474,1126 2477,1116 2477,991 2468,980 2418,931"
SUSPENDED_PUMP = "1081,1430 1100,1417 1130,1406 1163,1398 1198,1372 1235,1358 1284,1338 1321,1323 1356,1309 1389,1300 1412,1280 1414,1350 1396,1371 1384,1390 1384,1509 1362,1520 1351,1530 1342,1570 1328,1648 1300,1710 1092,1710 1062,1575 1074,1458 1075,1450"
MOUNT_HOLDOUTS = [
    "790,1160 1170,1153 1210,1164 1237,1191 1254,1223 1251,1254 1243,1274 1244,1290 1260,1293 1264,1322 1244,1330 1239,1358 1276,1366 1307,1378 1361,1392 1381,1413 1397,1440 1397,1730 790,1730",
    "950,645 1439,645 1439,680 1439,754 1401,766 1372,778 1341,789 1323,806 1303,832 1283,862 1265,896 1260,930 1261,993 1258,1032 1260,1117 1254,1162 1277,1183 1273,1210 1210,1255 950,1253",
    "2350,847 2630,836 2630,1408 2396,1408 2390,1311 2396,1244 2361,1225 2338,1213 2330,1186 2364,1159 2386,1135 2392,1116 2392,988 2378,970 2312,921 2299,906 2309,895 2374,895",
]


def upper_endcap(image, world, key):
    # The window exposure crops the far left end of this machined cable tray. Extend its real
    # pipes and deck material just to the end cap outside that camera, in their local tangent
    # direction. This keeps the upper housing connected when the close plate hands off.
    raw = master(world, "window").convert("RGBa")
    x0 = -184
    y0 = 0
    width = 303
    height = 339
    yy, xx = np.indices((height, width), dtype="float32")
    x = xx + x0
    slopes = np.interp(
        yy, [0, 82, 130, 171, 245, 275, 339], [0.13, 0.12, 0.06, 0.03, 0.06, 0.02, -0.06]
    ).astype("float32")
    travel = np.float32(187.0)
    sample = np.array(raw.crop((0, 0, 350, 380)))
    ext = cv.remap(sample, x + travel, yy + slopes * travel, cv.INTER_CUBIC)
    actual = cv.remap(sample, x, yy, cv.INTER_CUBIC)
    u = np.clip(x / 39.0, 0, 1)
    u = u * u * (3 - 2 * u)
    paint = np.uint8(np.rint(ext * (1 - u[..., None]) + actual * u[..., None]))
    paint[..., :3] = np.minimum(paint[..., :3], paint[..., 3:4])
    patch = Image.fromarray(paint, "RGBa").convert("RGBA")
    wall = "-75,0 119,0 119,338 -39,338 -72,317 -97,301 -118,280 -140,249 -157,222 -158,162 -157,130 -150,109 -143,99 -136,88 -124,81 -115,71 -117,64 -119,48 -110,38 -102,33 -91,29 -87,20"
    patch = limit_alpha(patch, film_mask(patch.size, [wall], (1.0, x0, y0)))
    sp, xp, yp = transform(world, key)
    sc, xc, yc = transform(world, "window")
    r = sc / sp
    m = [
        [r, 0, (sc * x0 + xc - xp) / sp + (r - 1) / 2],
        [0, r, (sc * y0 + yc - yp) / sp + (r - 1) / 2],
    ]
    image.alpha_composite(warp(patch, image.size, m))
    return image


def photographed_mounts(image, world, key, work):
    if key.endswith("window"):
        return image
    src = Image.open(ROOT / "design/opening/approach.png").convert("RGBA")
    optical = (
        historic("public/opening/masks/approach.png")
        .getchannel("A")
        .resize(src.size, Image.Resampling.LANCZOS)
    )
    src.putalpha(optical)
    sp, xp, yp = transform(world, key)
    if world == "phone-orbit":
        cut = "701,1510 771,1510 776,1529 771,1547 767,1560 768,1588 757,1595 731,1601 703,1601"
        image = limit_alpha(image, ImageChops.invert(film_mask(image.size, [cut], (sp, xp, yp))))
        image.alpha_composite(
            warp(
                limit_alpha(src, film_mask(src.size, [CASSETTE])),
                image.size,
                [[0.185, 0, 527.3], [0, 0.185, 1392.4]],
            )
        )
        return image
    sc, xc, yc = transform(world, "approach")
    zoom = sc / sp
    ox = (xc - xp) / sp
    oy = (yc - yp) / sp
    cuts = film_mask(image.size, MOUNT_HOLDOUTS, (sp / sc, (xp - xc) / sc, (yp - yc) / sc))
    image = upper_endcap(limit_alpha(image, ImageChops.invert(cuts)), world, key)
    for outline, scale, x, y in [
        (PRESSURE_CASSETTE, 0.76, 242, 195),
        (VENT_UPRIGHT, 1.16, -279, -121),
        (STARBOARD_SHOULDER, 1.18, -526.86, -189.2),
        (SUSPENDED_PUMP, 1.08, -98, -183),
    ]:
        exposure = limit_alpha(src, film_mask(src.size, [outline]))
        ratio = scale * zoom
        matrix = [
            [ratio, 0, x * zoom + ox + (zoom - 1) / 2],
            [0, ratio, y * zoom + oy + (zoom - 1) / 2],
        ]
        part = warp(exposure, image.size, matrix)
        if outline == SUSPENDED_PUMP:
            part.save(work / f"under-{key}.png", compress_level=4)
        else:
            image.alpha_composite(part)
    return image


# The two towers, foot rings, railings and their instrument housing are one optical cutout.
# The working matte ends on hardware seams below the bases; both beacons keep source alpha.
TOWER_HOUSE = "334,190 1100,190 1100,945 1107,963 1108,982 1121,1005 1108,1040 1103,1108 1088,1141 1054,1159 994,1169 513,1169 397,1157 332,1147 304,1135 316,1102 316,1077 341,1050 357,1031 364,1007 358,983 335,976"
OLD_TOWER_DECK = "1728,-1340 2305,-1340 2305,783 2271,793 2244,786 2196,778 2148,773 2085,764 2035,758 1960,754 1874,753 1795,747 1743,747 1728,715"


def tower_house():
    src = master("phone-orbit", "phone-window")
    return limit_alpha(src, film_mask(src.size, [TOWER_HOUSE]))


def rigid_roof(image, key):
    wc, xc, yc = transform("orbit", "approach")
    ws, xs, ys = transform("orbit", key)
    k = wc / ws
    ox = (xc - xs) / ws
    oy = (yc - ys) / ws
    erased = film_mask(image.size, [OLD_TOWER_DECK], (ws / wc, (xs - xc) / wc, (ys - yc) / wc))
    front = limit_alpha(image, ImageChops.invert(erased))
    scale = 0.77 * k
    matrix = [[scale, 0, 1492 * k + ox + (k - 1) / 2], [0, scale, -18 * k + oy + (k - 1) / 2]]
    front.alpha_composite(warp(tower_house(), front.size, matrix))
    return front


def atlas_building(src, paths):
    # The atlas is a flattened photograph. The hand-traced working matte defines the old-truss
    # cuts; refine color boundaries along the silhouette, including thin pipes and the beacons.
    matte = film_mask(src.size, paths)
    box = matte.getbbox()
    left, top, right, bottom = box
    box = (
        max(0, left - 12),
        max(0, top - 12),
        min(src.width, right + 12),
        min(src.height, bottom + 12),
    )
    rgba = np.array(src.crop(box))
    guide = np.array(matte.crop(box))
    rgb = rgba[:, :, :3].copy()
    core = cv.erode(np.uint8(guide >= 160), np.ones((7, 7), np.uint8))
    allowed = cv.dilate(np.uint8(guide > 32), np.ones((5, 5), np.uint8))
    labels = np.full(guide.shape, cv.GC_BGD, np.uint8)
    labels[allowed > 0] = cv.GC_PR_BGD
    labels[guide > 64] = cv.GC_PR_FGD
    red, _green, blue = (c.astype("float32") for c in np.moveaxis(rgb, 2, 0))
    steel = ((red > 46) & (red > 1.18 * blue + 7)) | ((red > 92) & (red > blue * 0.96))
    labels[(core > 0) & steel] = cv.GC_FGD
    cv.setRNGSeed(7)
    cv.grabCut(
        rgb,
        labels,
        None,
        np.zeros((1, 65), np.float64),
        np.zeros((1, 65), np.float64),
        5,
        cv.GC_INIT_WITH_MASK,
    )
    hard = np.uint8(np.isin(labels, (cv.GC_FGD, cv.GC_PR_FGD))) * 255
    alpha = cv.GaussianBlur(hard, (3, 3), 0.55)
    alpha = np.minimum(alpha, guide)
    rgba[..., 3] = alpha
    out = Image.new("RGBA", src.size)
    out.paste(Image.fromarray(rgba), box[:2])
    return out


def warp(image, size, matrix):
    a = cv.warpAffine(
        np.array(image.convert("RGBa")), np.array(matrix, "float64"), size, flags=cv.INTER_LANCZOS4
    )
    return Image.fromarray(a, "RGBa").convert("RGBA")


def craft_plate(src, world, tr):
    scale, ox, oy = tr
    out = Image.new("RGBA", src.size)
    for box in CRAFT[world]:
        l, t, r, b = box
        b2 = (
            int((l - ox) / scale),
            int((t - oy) / scale),
            int(np.ceil((r - ox) / scale)),
            int(np.ceil((b - oy) / scale)),
        )
        b2 = (max(0, b2[0]), max(0, b2[1]), min(src.width, b2[2]), min(src.height, b2[3]))
        if b2[2] <= b2[0] or b2[3] <= b2[1]:
            continue
        obj = src.crop(b2)
        if world.startswith("atlas"):
            # Estimate the local sky from the frame of the crop. A spaceship's narrow luminous
            # hull and exhaust have a much higher red-channel contrast than the star field.
            colors = np.array(obj)[..., :3].astype("float32")
            red = colors[..., 0]
            y, x = np.indices(red.shape)
            border = (x < 3) | (y < 3) | (x >= red.shape[1] - 3) | (y >= red.shape[0] - 3)
            fit = np.column_stack([np.ones(border.sum()), x[border], y[border]])
            c = np.linalg.lstsq(fit, red[border], rcond=None)[0]
            sky = c[0] + c[1] * x + c[2] * y
            contrast = red - sky
            high = np.uint8(contrast > 13)
            _, lab, stats, _ = cv.connectedComponentsWithStats(high, 8)
            if len(stats) < 2:
                continue
            groups = stats[1:]
            area = groups[:, cv.CC_STAT_AREA]
            index = 1 + int(np.argmax(area))
            support = cv.dilate(np.uint8(lab == index), np.ones((5, 5), np.uint8))
            a = np.clip((contrast - 3) / 46, 0, 1) * support
            obj.putalpha(Image.fromarray(np.uint8(a * 255)))
        out.paste(obj, b2[:2])
    return out


def cutouts(work):
    work.mkdir(parents=True, exist_ok=True)
    ports = {}
    for world, keys in [
        ("orbit", ["orbit", "approach", "window"]),
        ("phone-orbit", ["phone-orbit", "phone-window"]),
        ("atlas-wide", ["atlas-wide"]),
        ("atlas-phone", ["atlas-phone"]),
    ]:
        for key in keys:
            atlas = world in ATLAS
            src = historic("design/orbit/" + ATLAS[world] + ".png") if atlas else master(world, key)
            tr = (1.0, 0.0, 0.0) if atlas else transform(world, key)
            layers = [Image.new("RGBA", src.size) for _ in range(2)]
            for id in PORTS:
                if world == "phone-orbit" and id in MOBILE_MOUNTS:
                    if key != world:
                        continue
                    k, x, y = MOBILE_MOUNTS[id]
                    obj = warp(ports[id], src.size, [[k, 0, x], [0, k, y]])
                else:
                    paths = ROTOSCOPE[world][id]
                    if key.endswith("window"):
                        if id != "luxrwa":
                            continue
                        obj = src.copy()
                    else:
                        obj = (
                            aerial(src, atlas_building(src, paths), MASTS[world][id])
                            if atlas
                            else limit_alpha(src, film_mask(src.size, paths, tr))
                        )
                    if id == "luxrwa" and not atlas:
                        obj = photographed_mounts(obj, world, key, work)
                        if world == "orbit":
                            obj = rigid_roof(obj, key)
                    if world == key == "orbit":
                        ports[id] = obj
                idx = 0 if id in ("htp", "tradego") else 1
                layers[idx].alpha_composite(obj)
            if not key.endswith("window"):
                layers[1].alpha_composite(craft_plate(src, world, tr))
            for name, img in zip(("rear", "near"), layers):
                img.save(work / f"{name}-{key}.png", compress_level=4)


# Each port mouth is surveyed at a visible fixed beam joint. The sign points into the
# receiving station along the physical ring, independent of how the camera is rolled.
# Mount depth is measured in metres and the coordinates are surveyed on the outer camera.
SOCKETS = {
    "orbit": [
        ("near", (223, 952), 1, 19),
        ("rear", (246, 857), -1, 15),
        ("rear", (527, 757), 1, 13),
        ("rear", (608, 742), -1, 13),
        ("rear", (2515, 764), 1, 15),
        ("rear", (2603, 784), -1, 15),
        ("near", (1635, 1118), -1, 38),
        ("near", (2186, 1082), 1, 25),
    ],
    "phone-orbit": [
        ("near", (164, 1516), 1, 19),
        ("rear", (180, 1444), -1, 15),
        ("rear", (310, 1394), 1, 13),
        ("rear", (349, 1382), -1, 13),
        ("rear", (1108, 1378), 1, 15),
        ("rear", (1160, 1390), -1, 15),
        ("near", (734, 1604), -1, 38),
        ("near", (1017, 1570), 1, 25),
    ],
    "atlas-wide": [
        ("near", (170, 368), 1, 20),
        ("rear", (210, 280), -1, 15),
        ("rear", (708, 191), 1, 13),
        ("rear", (781, 184), -1, 13),
        ("rear", (1839, 236), 1, 15),
        ("rear", (1900, 253), -1, 15),
        ("near", (1260, 480), -1, 24),
        ("near", (1559, 461), 1, 25),
    ],
    "atlas-phone": [
        ("near", (153, 1242), 1, 18),
        ("rear", (73, 1195), -1, 17),
        ("rear", (73, 1024), 1, 12),
        ("rear", (89, 988), -1, 13),
        ("rear", (693, 281), 1, 15),
        ("near", (765, 263), -1, 15),
        ("near", (620, 750), -1, 22),
        ("near", (752, 634), 1, 25),
    ],
}


def load_renderer():
    spec = importlib.util.spec_from_file_location("fabricated_girder", MESH / "render.py")
    mdl = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mdl)
    return mdl


# Coplanar armour and milled casework in the native window exposure. Each UV rectangle is
# registered to one face. Only the local coating response survives the illumination fit.
PORT_FINISHES = {
    "cast_cover": (
        [(1869, 1507), (1944, 1507), (1945, 1635), (1869, 1642)],
        (0.167, 0.157, 0.141),
        0.43,
        0.39,
    ),
    "milled_cover": (
        [(214, 786), (272, 801), (272, 1027), (214, 1040)],
        (0.205, 0.188, 0.155),
        0.38,
        0.43,
    ),
    "sleeve_side": (
        [(1362, 1249), (1463, 1249), (1449, 1293), (1350, 1293)],
        (0.169, 0.179, 0.193),
        0.53,
        0.39,
    ),
    "sleeve_roof": (
        [(1516, 543), (1632, 544), (1645, 587), (1524, 586)],
        (0.270, 0.266, 0.245),
        0.54,
        0.35,
    ),
    "sleeve_skin": (
        [(2150, 1252), (2248, 1252), (2234, 1294), (2137, 1294)],
        (0.196, 0.204, 0.221),
        0.57,
        0.34,
    ),
    "sleeve_burnished": (
        [(749, 529), (881, 530), (866, 579), (733, 578)],
        (0.50, 0.423, 0.311),
        0.78,
        0.245,
    ),
}


def port_materials(g):
    raw = (
        np.array(Image.open(ROOT / "design/opening/window.png").convert("RGB")).astype("float32")
        / 255
    )
    radiance = np.where(raw <= 0.04045, raw / 12.92, ((raw + 0.055) / 1.055) ** 2.4)
    res = {}
    for name, (corners, coating, metal, rough) in PORT_FINISHES.items():
        pts = np.asarray(corners, "float32")
        w, h = np.maximum(
            8,
            np.rint([np.linalg.norm(pts[1] - pts[0]), np.linalg.norm(pts[3] - pts[0])]).astype(int),
        )
        dest = np.float32([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]])
        patch = cv.warpPerspective(
            radiance, cv.getPerspectiveTransform(pts, dest), (w, h), flags=cv.INTER_CUBIC
        )
        yy, xx = np.mgrid[-1 : 1 : complex(h), -1 : 1 : complex(w)]
        basis = np.stack([np.ones_like(xx), xx, yy, xx * yy, xx * xx, yy * yy], axis=-1).reshape(
            -1, 6
        )
        # Robust low-order log-irradiance recovery keeps real milled tracks and isolated scars,
        # without retaining the direct sun and directional colour gradient of the source plate.
        log = np.log(np.maximum(patch, 0.003))
        tone = log.mean(axis=2)
        selected = (tone > np.quantile(tone, 0.19)) & (tone < np.quantile(tone, 0.87))
        illum = np.exp(
            (
                basis @ np.linalg.lstsq(basis[selected.ravel()], log[selected], rcond=None)[0]
            ).reshape(h, w, 3)
        )
        residual = np.clip(patch / illum, 0.38, 1.58)
        lum = residual @ np.float32([0.2126, 0.7152, 0.0722])
        fine = lum - cv.GaussianBlur(lum, (0, 0), 1.25)
        mid = lum - fine
        finish = 1 + 0.38 * np.clip(mid - 1, -0.28, 0.28) + 0.62 * np.clip(fine, -0.21, 0.21)
        chroma = np.clip(1 + 0.12 * (residual - lum[..., None]), 0.97, 1.03)
        albedo = np.array(coating, dtype="float32") * finish[..., None] * chroma
        roughmap = np.clip(rough - 0.09 * (lum - 1) + 0.14 * np.abs(fine), 0.16, 0.68)

        def bitmap(a):
            return {
                "type": "bitmap",
                "bitmap": g.mi.Bitmap(np.asarray(a, "float32")),
                "raw": True,
                "wrap_mode": "clamp",
                "filter_type": "bilinear",
            }

        res[name] = g.mi.load_dict(
            {
                "type": "bumpmap",
                "scale": 0.019,
                "texture": bitmap(np.clip(0.50 + 0.60 * fine, 0, 1)),
                "surface": {
                    "type": "principled",
                    "base_color": bitmap(albedo),
                    "metallic": metal,
                    "roughness": bitmap(roughmap),
                },
            }
        )
    res["port_gasket"] = g.mi.load_dict(
        {
            "type": "principled",
            "base_color": {"type": "rgb", "value": [0.0054, 0.0068, 0.0076]},
            "metallic": 0.04,
            "roughness": 0.59,
        }
    )
    return res


def face_uv(model, material, first, a, b, r0, r1, low, high):
    """Place the scan individually along an arc face, across its roof or onto its radial end."""
    mesh = model.parts[material]
    for j in range(first, len(mesh.v)):
        x, y, z = mesh.v[j]
        angle = np.arctan2(-y, x)
        radial = np.hypot(x, y)
        nx, ny, nz = mesh.n[j]
        if abs(-nx * np.sin(angle) - ny * np.cos(angle)) > 0.72:
            u = (radial - r0) / (r1 - r0)
            v = (high - z) / (high - low)
        else:
            u = (angle - a) / (b - a)
            v = (radial - r0) / (r1 - r0) if abs(nz) > 0.58 else (high - z) / (high - low)
        mesh.uv[j] = (float(np.clip(u, 0, 1)), float(np.clip(v, 0, 1)))


def milled_leaf(g, model, start, radius, side, rect, finish):
    l, b, r, t = rect
    model.plaque("seal", start, radius, side, g.clipped_box(l, r, b, t, 0.94), 0.37)
    front = radius + side * 0.37
    model.plaque(
        finish,
        start,
        front,
        side,
        g.clipped_box(l + 0.29, r - 0.29, b + 0.29, t - 0.29, 0.86),
        0.41,
    )
    # The machined lip is physically narrower than the gasket and catches the station-side sun.
    model.plaque(
        "sleeve_burnished",
        start,
        front + side * 0.08,
        side,
        g.clipped_box(l + 1.9, r - 1.6, t - 0.89, t - 0.53, 0.11),
        0.14,
    )
    # The lower sill partly covers a suspension door. Keep access fasteners above that sill.
    zs = (b + 6.6, t - 4.1) if b < -30 else (b + 2.10, t - 2.10)
    for u in (l + 2.2, r - 2.2):
        for z in zs:
            model.pin(start, u, z, side, front + 0.10 * side, 0.81 if b < -30 else 0.73)
    if b < -30:
        for z in (b + 9.2, t - 7.2):
            model.plaque(
                "sleeve_side",
                start,
                front + side * 0.22,
                side,
                g.clipped_box(l + 0.45, l + 1.6, z - 1.10, z + 1.10, 0.19),
                0.39,
            )
            model.pipe(
                "cut",
                start + (l + 0.65) / g.R,
                start + (l + 1.53) / g.R,
                front + side * 0.43,
                z,
                0.27,
                2,
            )


def socket_model(g, world, half):
    model = g.Model()
    cam = g.camera(world)
    zones = []
    lower, upper = g.bay_limits(half)
    angles = np.linspace(lower * g.PITCH, upper * g.PITCH, 13001)
    center = g.project(
        np.column_stack([g.R * np.cos(angles), -g.R * np.sin(angles), np.zeros_like(angles)]), cam
    )
    for layer, mount, direction, length in SOCKETS[world]:
        if layer != half:
            continue
        t = angles[np.argmin(np.sum((center - mount) ** 2, axis=1))]

        def interval(start, end, angle=t, toward=direction):
            return sorted([angle + toward * start / g.R, angle + toward * end / g.R])

        starboard = world in ("orbit", "phone-orbit") and length == 25

        def section(name, start, end, ri, ro, low, high, radius, starboard=starboard):
            a, b = interval(start, end)
            if starboard and name in ("secondary", "deck", "titanium", "pale"):
                name = "sleeve_roof" if name in ("deck", "pale") else "sleeve_side"
            first = len(model.parts[name].v)
            outer = g.band(low, high, ri, ro, radius)
            inner = g.band(-28.05, 26.6, 968.4, 1031.6, 2.1)
            steps = max(2, round((end - start) / 6))
            model.profile(name, a, b, outer, steps)
            model.profile(name, a, b, inner[::-1], steps)
            # This annular end wall has a real bore. A solid planar cap would hide the incoming
            # ring, particularly at the turning ports where the view looks into the connector.
            for theta, sign in ((a, -1), (b, 1)):
                norm = (-sign * np.sin(theta), -sign * np.cos(theta), 0)
                for i, j in zip(range(8), [1, 2, 3, 4, 5, 6, 7, 0]):
                    pts = [g.polar(theta, *v) for v in (outer[i], outer[j], inner[j], inner[i])]
                    if starboard and sign > 0:
                        pts.reverse()
                    model.parts[name].face(pts, [norm] * 4)
            if starboard and name in PORT_FINISHES:
                face_uv(model, name, first, a, b, ri, ro, low, high)

        # Two projecting bolted flanges capture a compressible gasket. The deeper body slides
        # between the pressure bulkheads. Its upper saddle closes under the photographed roof.
        heavy = length >= 22
        section("darkmetal", -1.6, length, 966.7, 1033.3, -29.4, 27.6, 3.0)
        section("titanium", -0.4, 2.4, 964.7, 1035.3, -31.2, 28.6, 4.0)
        section("seal", 2.4, 4.25, 965.9, 1034.1, -30.1, 27.5, 3.8)
        section("secondary", 4.25, length + 1.5, 965.0, 1035.0, -31.7, 29.3, 4.0)
        section("pale", 5.3, 7.4, 963.4, 1036.6, -32.8, 30.5, 4.3)
        if heavy:
            section("deck", 11, length + 2.0, 962.0, 1038, -35.0, 34.0, 4.8)
            section("titanium", length * 0.65, length * 0.65 + 1.6, 961.7, 1038.3, -35.4, 35.0, 4.8)
        for side in (-1, 1):
            radial = 1035.1 if side == 1 else 964.9
            p0, p1 = interval(8.6, min(length, 17.4))
            model.tile("seal", p0, p1, radial - 0.32, radial + 0.32, -5.7, 7.8, 0.24, 2)
            p0, p1 = interval(8.9, min(length, 17.1))
            model.tile("titanium", p0, p1, radial - 0.45, radial + 0.45, -5.0, 7.0, 0.22, 2)
            if heavy:
                # Bolt-on access leaf with a recessed latch and milled hinge, mounted above the
                # lower compression shoe. Its UVs belong to this plaque, not a tiled ring texture.
                a, b = interval(12.3, length - 0.9)
                rr = g.R + side * 38.28
                model.plaque(
                    "sleeve_side" if starboard else "access_a",
                    a,
                    rr,
                    side,
                    g.clipped_box(0, (b - a) * g.R, -17.5, 17.4, 1.30),
                    0.65,
                )
                model.plaque(
                    "joint",
                    a,
                    rr + 0.10 * side,
                    side,
                    g.clipped_box(1, (b - a) * g.R - 1.0, 21.0, 24.3, 0.50),
                    0.45,
                )
            for along, z in ((0.8, 20.0), (0.8, -16.0), (6.3, 18.3), (6.3, -18.3)):
                angle = t + direction * along / g.R
                rho = g.R + side * (35.7 if along < 1 else 37.0)
                normal = (side * np.cos(angle), -side * np.sin(angle), 0)
                verts = [
                    g.polar(
                        angle + 0.9 / g.R * np.cos(k * np.pi / 3),
                        rho,
                        z + 0.9 * np.sin(k * np.pi / 3),
                    )
                    for k in range(6)
                ]
                model.parts["fastener"].face(verts, [normal] * 6)
        if starboard:
            trim_first, trim_last = interval(11.25, length + 1.7)
            span = (trim_last - trim_first) * g.R
            for sd in (-1, 1):
                face = 1000 + sd * 38.55
                milled_leaf(
                    g, model, trim_first, face, sd, (0.35, -26.4, span - 0.35, 24.5), "sleeve_skin"
                )
            # Pad stays within the approved outside silhouette. Its top rises into the unused
            # inner clearance, exposing an actual metal sleeve below the now narrower seal.
            sa, sb = interval(length * 0.28, length + 23)
            start_pad = len(model.parts["sleeve_side"].v)
            model.profile("sleeve_side", sa, sb, g.band(-30.8, 32.65, 964.7, 1035.3, 3.8), 7, True)
            face_uv(model, "sleeve_side", start_pad, sa, sb, 964.7, 1035.3, -30.8, 32.65)
            model.roof("sleeve_roof", sa + 0.18 / g.R, sb - 0.2 / g.R, 969.5, 1030.5, 32.72)
            # A calibrated physical seal at the inboard cap occupies the remaining edge of its former
            # broad shadow. The daylight-facing remainder exposes the sleeved metal face.
            lip = t + direction * (length + 2.035) / g.R
            outside = g.band(-34.81, 33.94, 962.17, 1037.83, 4.66)
            inside = g.band(-33.86, 32.56, 963.10, 1036.90, 4.30)
            n = (-np.sin(lip), -np.cos(lip), 0)
            for k in range(8):
                j = (k + 1) % 8
                verts = [g.polar(lip, *v) for v in (inside[k], inside[j], outside[j], outside[k])]
                model.parts["port_gasket"].face(verts, [n] * 4)
            for along in (13.5, 23.5):
                for rr in (973.5, 1000, 1028):
                    model.bolt(t + direction * along / g.R, rr, 34.34, 0.71)
            for f in (2.0, 8.0, 14.0):
                for rr in (972.2, 1028):
                    model.bolt(sa + f / g.R, rr, 32.96, 0.67)
        for along in (0.8, 6.3):
            for rr in (974.8, 993, 1007, 1025.2):
                model.bolt(t + direction * along / g.R, rr, 29.2 if along < 1 else 31.0, 0.62)
        # The two main observation-station sockets slide over a solid transfer housing farther
        # inboard. Their exposed ends stay open. The left housing also carries the service pumps.
        if world in ("orbit", "phone-orbit") and heavy:
            ca, cb = interval(length * 0.37, length + 27)
            model.profile("titanium", ca, cb, g.band(-30.8, 31.0, 967.3, 1032.7, 4.2), 7, True)
            for sd in (-1, 1):
                model.plaque(
                    "side_b",
                    ca,
                    1000 + sd * 33.1,
                    sd,
                    g.clipped_box(1, (cb - ca) * g.R - 1, -21.5, 20.2, 2.4),
                    1.1,
                )
            model.tile("secondary", ca + 0.4 / g.R, cb - 0.4 / g.R, 971, 1029, 31, 32.1, 0.55, 7)
            if length > 30:
                ca, cb = interval(-12, length + 8)
                model.profile("steel", ca, cb, g.band(-37, -28.3, 983.5, 1018.5, 1.3), 7, True)
                ca, cb = interval(-4, length + 8)
                model.profile("side", ca, cb, g.band(-67, -61.8, 985.8, 1017.8, 1.8), 7, True)
                # The transverse receiver closes the bay over the real pump manifold. The
                # hoist assembly sits behind the vertical shoes and the bolted inspection leaf.
                shell_start, shell_end = interval(-6.5, length + 7)
                first_cover = len(model.parts["cast_cover"].v)
                model.profile(
                    "cast_cover",
                    shell_start,
                    shell_end,
                    g.band(-68.1, -36.7, 987.3, 1014.7, 3.8),
                    6,
                    True,
                )
                face_uv(
                    model,
                    "cast_cover",
                    first_cover,
                    shell_start,
                    shell_end,
                    987.3,
                    1014.7,
                    -68.1,
                    -36.7,
                )
                span = (shell_end - shell_start) * g.R
                split = span * 0.54
                for lo, hi, mat in [
                    (1.0, split - 0.27, "cast_cover"),
                    (split + 0.33, span - 1.0, "milled_cover"),
                ]:
                    milled_leaf(g, model, shell_start, 1016.14, 1, (lo, -65.7, hi, -38.9), mat)
                # A shallow stamped-in release handle belongs to the field-service cover.
                handle_l, handle_r = split + 4.1, split + 9.9
                model.plaque(
                    "liner",
                    shell_start,
                    1016.76,
                    1,
                    g.clipped_box(handle_l, handle_r, -57.2, -54.4, 0.48),
                    0.43,
                )
                model.plaque(
                    "sleeve_burnished",
                    shell_start,
                    1016.96,
                    1,
                    g.clipped_box(handle_l + 0.53, handle_r - 0.43, -55.3, -54.72, 0.16),
                    0.49,
                )

                for along in (-3.0, 17.0, 34.0):
                    angle = t + direction * along / g.R
                    u = (np.cos(angle), -np.sin(angle), 0)
                    for rho in (987.0, 1012.5):
                        model.bar(
                            "steel",
                            g.polar(angle, rho, -35),
                            g.polar(angle, rho, -62.2),
                            u,
                            3.8,
                            4.8,
                        )
                        model.bar(
                            "titanium",
                            g.polar(angle, rho, -39),
                            g.polar(angle, rho, -44.3),
                            u,
                            4.8,
                            5.4,
                        )
                a, b = interval(19, 38)
                model.profile("liner", a, b, g.band(-75.0, -62.0, 987.6, 1017.0, 2.2), 6, True)
                model.plaque(
                    "vent",
                    a,
                    1017.1,
                    1,
                    g.clipped_box(0.8, (b - a) * g.R - 0.8, -73.8, -64.0, 1.0),
                    0.40,
                )
        zones.append((t, direction, length))
    return model, zones


def sleeves(work):
    g = load_renderer()
    g.dr.set_thread_count(3)
    finishes = port_materials(g)
    for world, keys in [
        ("orbit", ["orbit", "approach", "window"]),
        ("phone-orbit", ["phone-orbit", "phone-window"]),
        ("atlas-wide", ["atlas-wide"]),
        ("atlas-phone", ["atlas-phone"]),
    ]:
        for half in ("near", "rear"):
            couplings, zones = socket_model(g, world, half)
            model = g.build(half)
            # Render the sleeve and actual crossing beam in the same scene. At a turnaround the
            # continuous rail is closer than most of the inner sleeve wall and must occlude it.
            for material, mesh in couplings.parts.items():
                target = model.parts[material]
                first = len(target.v)
                target.v.extend(mesh.v)
                target.n.extend(mesh.n)
                target.uv.extend(mesh.uv)
                target.f.extend((a + first, b + first, c + first) for a, b, c in mesh.f)
            for key in keys:
                cam = g.camera(key)
                size = SIZES[world]
                out = Image.new("RGBA", size)
                for t, direction, length in zones:
                    mounted = world in ("orbit", "phone-orbit") and length >= 22
                    back = -15 if mounted and length > 30 else -4
                    forward = length + (30 if mounted else 4)
                    low = -78 if mounted and length > 30 else -39
                    arc = np.linspace(t + back / g.R * direction, t + forward / g.R * direction, 9)
                    vertices = np.array(
                        [g.polar(a, r, z) for a in arc for r in (958, 1042) for z in (low, 39)]
                    )
                    pts = g.project(vertices, cam)
                    l, u = np.maximum(0, np.floor(pts.min(axis=0)) - 3).astype(int)
                    r, b = np.minimum(size, np.ceil(pts.max(axis=0)) + 3).astype(int)
                    if l >= r or u >= b:
                        continue
                    film = {
                        "width": size[0],
                        "height": size[1],
                        "crop_offset_x": int(l),
                        "crop_offset_y": int(u),
                        "crop_width": int(r - l),
                        "crop_height": int(b - u),
                    }
                    extra = (
                        finishes if world in ("orbit", "phone-orbit") and half == "near" else None
                    )
                    scene = g.make_scene(model, 32, film, cam, 5, additional_materials=extra)
                    pixels = np.array(g.mi.render(scene, seed=7017))
                    guides = g.mi.load_dict(
                        {"type": "aov", "aovs": "normal:sh_normal,albedo:albedo"}
                    )
                    aux = np.array(g.mi.render(scene, integrator=guides, spp=4, seed=507))
                    clean = g.pyoidn.denoise(
                        pixels[..., :3], aux[..., 3:6], aux[..., :3], hdr=True, clean_aux=True
                    )
                    pixels[..., :3] = np.maximum(0, 0.92 * clean + 0.08 * pixels[..., :3])
                    patch = g.display(pixels)
                    # Feather only the unaltered neighbouring rail around the coupled render.
                    local = pts - [l, u]
                    mask = np.zeros((b - u, r - l), np.uint8)
                    cv.fillConvexPoly(
                        mask,
                        cv.convexHull(np.rint(local * 16).astype("int32")),
                        255,
                        cv.LINE_AA,
                        shift=4,
                    )
                    mask = cv.GaussianBlur(mask, (3, 3), 0.65)
                    patch = limit_alpha(patch, Image.fromarray(mask))
                    out.alpha_composite(patch, (l, u))
                out.save(work / f"flange-{half}-{key}.png", compress_level=4)
                print(f"{half} {key} couplings", flush=True)


PHONE_RECT = (-1792, -256, 5120, 3200)
PHONE_DETAIL = (4096, 2560)


def phone_girder_detail(work):
    g = load_renderer()
    g.dr.set_thread_count(5)
    m = g.build("near")
    sockets, _ = socket_model(g, "phone-orbit", "near")
    for key, part in sockets.parts.items():
        dst = m.parts[key]
        offset = len(dst.v)
        dst.v.extend(part.v)
        dst.n.extend(part.n)
        dst.uv.extend(part.uv)
        dst.f.extend((a + offset, b + offset, c + offset) for a, b, c in part.f)
    x0, y0, rw, _rh = PHONE_RECT
    w, h = PHONE_DETAIL
    s = w / rw
    opt, focal, right, down, eye = g.camera("phone-window")
    cam = ((opt - [x0, y0]) * s, focal * s, right, down, eye)
    begin, end = g.bay_limits("near")
    angles = np.linspace(begin * g.PITCH, end * g.PITCH, 2001)
    q = np.array([g.polar(a, r, z) for a in angles for r in (958, 1042) for z in (-82, 38)])
    p = g.project(q, cam)
    p = p[(p[:, 0] > -120) & (p[:, 0] < w + 120)]
    top = max(0, int(np.floor(p[:, 1].min())) - 12)
    bot = min(h, int(np.ceil(p[:, 1].max())) + 12)
    film = {
        "width": w,
        "height": h,
        "crop_offset_x": 0,
        "crop_offset_y": top,
        "crop_width": w,
        "crop_height": bot - top,
    }
    scene = g.make_scene(m, 80, film, cam, 5, additional_materials=port_materials(g))
    v = np.array(g.mi.render(scene, seed=7017))
    aov = g.mi.load_dict({"type": "aov", "aovs": "normal:sh_normal,albedo:albedo"})
    aux = np.array(g.mi.render(scene, integrator=aov, spp=4, seed=507))
    clean = g.pyoidn.denoise(v[..., :3], aux[..., 3:6], aux[..., :3], hdr=True, clean_aux=True)
    v[..., :3] = np.maximum(0, 0.92 * clean + 0.08 * v[..., :3])
    dst = Image.new("RGBA", (w, h))
    dst.paste(g.display(v), (0, top))
    dst.save(work / "phone-girder-overscan.png", compress_level=4)
    print("Rendered full perspective mobile detail", w, h, top, bot, flush=True)


# The two complete native portrait glass bays remain the optical anchor. The outer bays,
# casing, shoulders and equipment rack come from the full-size photographed station.
FACE_SCALE = (0.71851, 0.645)
FACE_OFFSET = (-504.25, 832.65)
MIDDLE_GLAZING = "241,1284 257,1281 979,1281 998,1287 999,1309 998,1528 993,1550 975,1554 262,1554 241,1549 240,1532 240,1305"


def mobile_building(work):
    x0, y0, rw, rh = PHONE_RECT
    fullsize = (rw, rh)
    sx, sy = FACE_SCALE
    tx, ty = FACE_OFFSET
    wc, xc, yc = transform("orbit", "window")
    wm, xm, ym = transform("orbit", "approach")
    r = wc / wm
    ox = (xc - xm) / wm
    oy = (yc - ym) / wm
    ax = sx / r
    ay = sy / r
    photo_to_full = [
        [ax, 0, tx - x0 - ax * ox + (ax - 1) / 2],
        [0, ay, ty - y0 - ay * oy + (ay - 1) / 2],
    ]
    # Medium-shot native material extends well past the close film gate. Its masts and feet
    # already use the identical housing cutout and camera registration as the native close-up.
    parent = open_rgba(work / "near-approach.png")
    allow = Image.new("L", parent.size)
    allow.paste(255, (906, 30, 2607, 1775))
    parent = limit_alpha(parent, allow)
    full = warp(parent, fullsize, photo_to_full)
    close = open_rgba(work / "near-window.png")
    matrix = [[sx, 0, tx - x0 + (sx - 1) / 2], [0, sy, ty - y0 + (sy - 1) / 2]]
    detail = warp(close, fullsize, matrix)
    # A painter's insert is bounded only at its source film gate; the exterior is real native
    # intermediate photography. The taper never clips the complete mast or an isolated roof item.
    left = round(tx - x0)
    top = round(ty - y0)
    dw = round(close.width * sx)
    dh = round(close.height * sy)
    yy, xx = np.ogrid[:dh, :dw]
    tail = np.minimum(
        np.minimum(xx, dw - 1 - xx) / (dw * 0.025), np.minimum(yy, dh - 1 - yy) / (dh * 0.028)
    )
    u = np.clip(tail, 0, 1)
    u = u * u * (3 - 2 * u)
    rect = (left, top, left + dw, top + dh)
    a = np.asarray(full.crop(rect).convert("RGBa"))
    b = np.asarray(detail.crop(rect).convert("RGBa"))
    # Only the physical observation face receives this second exposure. Outside its armour,
    # the complete mid-camera shoulder supplies the true silhouette against the new steel.
    face = "30,698 240,490 408,422 2478,420 2583,438 2708,534 2810,654 2810,1144 2682,1308 2510,1388 1960,1430 1010,1432 410,1411 160,1300 42,1213"
    zone = np.asarray(film_mask(close.size, [face]).resize((dw, dh), Image.Resampling.LANCZOS))
    u *= cv.GaussianBlur(zone, (0, 0), 12).astype("float32") / 255
    u *= np.clip((np.minimum(a[..., 3], b[..., 3]).astype("float32") - 200) / 55, 0, 1)
    mix = np.rint(a * (1 - u[..., None]) + b * u[..., None]).clip(0, 255).astype("uint8")
    full.paste(Image.fromarray(mix, "RGBa").convert("RGBA"), (left, top))
    native = master("phone-orbit", "phone-window")
    gate = film_mask(native.size, [MIDDLE_GLAZING])
    gate = Image.fromarray(cv.GaussianBlur(np.array(gate), (0, 0), 2.1))
    glass = limit_alpha(native, gate)
    full.alpha_composite(glass, (-x0, -y0))
    pumps = warp(open_rgba(work / "under-approach.png"), fullsize, photo_to_full)
    return full, pumps


def mobile_exposures(work):
    if not (work / "phone-girder-overscan.png").is_file():
        phone_girder_detail(work)
    x0, y0, w, h = PHONE_RECT
    front, pumps = mobile_building(work)
    steel = open_rgba(work / "phone-girder-overscan.png")
    native_beam = steel.resize((w, h), Image.Resampling.LANCZOS)
    assembly = over_station(
        native_beam,
        Image.new("RGBA", (w, h)),
        front,
        0.49 / transform("phone-orbit", "phone-window")[0],
        pumps,
    )
    original = assembly.crop((-x0, -y0, -x0 + 1344, -y0 + 2912))
    overscan = assembly.resize(PHONE_DETAIL, Image.Resampling.LANCZOS)
    # Only the bare girder crosses the left and right film boundaries. Six output pixels
    # hand its coverage to the matching outer girder, with the station fully opaque.
    a = np.array(overscan.getchannel("A"))
    ramp = np.linspace(0, 1, 6, dtype="float32")
    a[:, :6] = np.rint(a[:, :6] * ramp).astype("uint8")
    a[:, -6:] = np.rint(a[:, -6:] * ramp[::-1]).astype("uint8")
    overscan.putalpha(Image.fromarray(a))
    return original, overscan


def phone_far_detail(parent, detail):
    x0, y0, w, h = PHONE_RECT
    r, ox, oy = transform("phone-orbit", "phone-window")
    ox += x0 * r
    oy += y0 * r
    l = int(np.ceil(ox))
    t = int(np.ceil(oy))
    dw = int(np.floor(ox + w * r)) - l
    dh = int(np.floor(oy + h * r)) - t
    # Sample onto integer parent pixel centres, retaining the fractional source origin.
    f = PHONE_DETAIL[0] / w
    source_box = ((l - ox) * f / r, (t - oy) * f / r, (l + dw - ox) * f / r, (t + dh - oy) * f / r)
    sample = np.array(
        detail.convert("RGBa").resize((dw, dh), Image.Resampling.LANCZOS, box=source_box)
    )
    rect = (l, t, l + dw, t + dh)
    yy, xx = np.ogrid[:dh, :dw]
    e = np.minimum(np.minimum(xx, dw - 1 - xx), np.minimum(yy, dh - 1 - yy))
    u = np.clip(e / 2, 0, 1).astype("float32")
    old = np.array(parent.crop(rect).convert("RGBa"))
    mix = np.rint(old * (1 - u[..., None]) + sample * u[..., None]).clip(0, 255).astype("uint8")
    mix[..., :3] = np.minimum(mix[..., :3], mix[..., 3:4])
    parent.paste(Image.fromarray(mix, "RGBa").convert("RGBA"), rect[:2])
    return parent


ATLAS_LIMB = {"atlas-wide": (1085.574, 352.271, 316.831), "atlas-phone": (476.425, 782.205, 348.2)}


def over_station(ring, flange, station, scale, behind=None):
    ring = Image.alpha_composite(ring, flange)
    # The photographed station attenuates only the metal that receives its shadow. The warm
    # area lights are recessed and this edge never paints a glow or a shadow onto empty sky.
    a = np.asarray(station.getchannel("A"))
    w, h = ring.size
    small = max(0.7, 1.9 * scale)
    wide = max(1.0, 4.0 * scale)
    cast = cv.warpAffine(
        a,
        np.array([[1.0, 0.0, 2.3 * scale], [0.0, 1.0, 1.15 * scale]]),
        (w, h),
        flags=cv.INTER_LINEAR,
    )
    near = cv.GaussianBlur(cast, (0, 0), small)
    far = cv.GaussianBlur(cast, (0, 0), wide)
    shade = 1.0 - (0.34 * near.astype("float32") + 0.18 * far.astype("float32")) / 255
    pixels = np.array(ring)
    pixels[..., :3] = np.rint(pixels[..., :3] * shade[..., None]).astype("uint8")
    result = Image.fromarray(pixels)
    if behind is not None:
        result = Image.alpha_composite(behind, result)
    return Image.alpha_composite(result, station)


def planet_cut(layer, limb):
    cx, cy, r = limb
    w, h = layer.size
    y, x = np.ogrid[:h, :w]
    outside = np.clip(np.hypot(x - cx, y - cy) - r + 0.5, 0, 1)
    return limit_alpha(layer, Image.fromarray(np.uint8(np.rint(255 * outside))))


def opening_limb(key, size):
    x, y, r, _ = CAMERAS["planet"][key]
    return x * size[0], y * size[1], r * size[0]


def open_rgba(path):
    with Image.open(path) as src:
        return src.convert("RGBA")


def placed_plate(work, mesh, key, world, depth):
    scale = 1 if world not in ("phone-orbit", "atlas-phone") else 0.49
    if world not in ATLAS:
        scale /= transform(world, key)[0]
    return over_station(
        open_rgba(mesh / f"{depth}-{key}.png"),
        open_rgba(work / f"flange-{depth}-{key}.png"),
        open_rgba(work / f"{depth}-{key}.png"),
        scale,
        open_rgba(work / f"under-{key}.png")
        if depth == "near" and key in ("orbit", "approach")
        else None,
    )


def project_parent(image, world, child):
    r, x, y = transform(world, child)
    s = 1 / r
    m = [[s, 0, (0.5 - x) * s - 0.5], [0, s, (0.5 - y) * s - 0.5]]
    return warp(image, image.size, m)


def registered_detail(parent, child, world, parent_key, child_key):
    """Downsample the complete native child exposure into the matching parent footprint."""
    sc, xc, yc = transform(world, child_key)
    sp, xp, yp = transform(world, parent_key)
    r = sc / sp
    w, h = child.size
    ox = (xc - xp) / sp
    oy = (yc - yp) / sp
    l = max(0, int(np.floor(ox)))
    t = max(0, int(np.floor(oy)))
    right = min(w, int(np.ceil(ox + w * r)))
    bottom = min(h, int(np.ceil(oy + h * r)))
    if right <= l or bottom <= t:
        return parent
    rect = (l, t, right, bottom)
    dw, dh = right - l, bottom - t
    # Area sampling before the fractional subpixel placement avoids doubling the fine rails
    # during the live resolution crossfade and keeps their true, antialiased cross-sections.
    reduced = cv.resize(
        np.array(child.convert("RGBa")),
        (max(1, round(w * r * 2)), max(1, round(h * r * 2))),
        interpolation=cv.INTER_AREA,
    )
    sy, sx = reduced.shape[:2]
    rx = w * r / sx
    ry = h * r / sy
    m = np.array([[rx, 0, ox - l + (rx - 1) / 2], [0, ry, oy - t + (ry - 1) / 2]])
    projected = cv.warpAffine(reduced, m, (dw, dh), flags=cv.INTER_LANCZOS4)
    yy, xx = np.ogrid[t:bottom, l:right]
    edge = np.minimum(
        np.minimum(xx + 0.5 - ox, ox + w * r - 0.5 - xx) / (w * r * 0.024),
        np.minimum(yy + 0.5 - oy, oy + h * r - 0.5 - yy) / (h * r * 0.024),
    )
    a = np.clip(edge, 0, 1)
    a = a * a * (3 - 2 * a)
    px, py, _ = CAMERAS["landmarks"][parent_key]
    distance = np.maximum(abs(xx - round(w * px)), abs(yy - round(h * py)))
    pin = np.clip((distance - 17) / 12, 0, 1)
    a *= pin * pin * (3 - 2 * pin)
    original = np.asarray(parent.crop(rect).convert("RGBa"))
    patch = np.uint8(np.rint(original * (1 - a[..., None]) + projected * a[..., None]))
    patch[..., :3] = np.minimum(patch[..., :3], patch[..., 3:4])
    parent.paste(Image.fromarray(patch, "RGBa").convert("RGBA"), rect[:2])
    return parent


def assemble(work, mesh, output, atlas_background, atlas_output):
    output.mkdir(parents=True, exist_ok=True)
    for world, keys in [
        ("orbit", ["orbit", "approach", "window"]),
        ("phone-orbit", ["phone-orbit", "phone-window"]),
    ]:
        far = placed_plate(work, mesh, world, world, "rear")
        far.save(output / f"rear-{world}.png", compress_level=4)
        if world == "phone-orbit":
            close, detail = mobile_exposures(work)
            wide = phone_far_detail(placed_plate(work, mesh, world, world, "near"), detail)
            # Keep the separate photographed service craft along their flight paths beyond the
            # observation hull. They do not form part of either zoom exposure of the station.
            ships = craft_plate(master(world, world), world, (1.0, 0.0, 0.0))
            r, ox, _ = transform(world, "phone-window")
            gate_x = ox + PHONE_RECT[0] * r
            for box in CRAFT[world]:
                if box[2] > gate_x:
                    wide.alpha_composite(ships.crop(box), box[:2])
            fronts = {world: wide, "phone-window": close}
            asset = output / "phone-window-overscan.png"
            detail.save(asset, compress_level=4)
            info = {
                "file": asset.name,
                "nativeFrame": [1344, 2912],
                "bbox": list(PHONE_RECT),
                "size": list(PHONE_DETAIL),
                "sha256": sha256(asset.read_bytes()).hexdigest(),
                "reference": "phone-window",
                "scale": 0.8,
                "outerGirderHandoffPixels": 6,
                "method": "An 80-sample off-axis perspective rendering of the original near girder and its mounted couplings shares the full surveyed portrait extent with the native photographic observation buildings. Both antennae, their foot rings and the vent housing form one unbroken optical cutout. The two central portrait glazing bays retain their native exposure. The visible roof, outer bays, shoulders, pump rack and side assemblies come from full-resolution desktop photography in the same station coordinates. The native portrait still and the far observation block are sampled from this same continuous exposure.",
            }
            (output / "overscan.json").write_text(json.dumps(info, indent=2) + "\n")
        else:
            fronts = {key: placed_plate(work, mesh, key, world, "near") for key in keys}
            for child, parent in itertools.pairwise(reversed(keys)):
                fronts[parent] = registered_detail(
                    fronts[parent], fronts[child], world, parent, child
                )
        for key in keys:
            front = fronts[key]
            rear = far if key == world else project_parent(far, world, key)
            if key.endswith("window"):
                assert rear.getchannel("A").getextrema()[1] < 6, (
                    f"{key}: an exterior rear layer entered the calibrated window shot"
                )
            else:
                front.save(output / f"near-{key}.png", compress_level=4)
            combined = Image.alpha_composite(
                planet_cut(rear, opening_limb(key, SIZES[world])), front
            )
            combined.save(output / f"{key}.png", compress_level=4)
    if atlas_output:
        atlas_output.mkdir(parents=True, exist_ok=True)
        for world, name in ATLAS.items():
            rear = placed_plate(work, mesh, world, world, "rear")
            near = placed_plate(work, mesh, world, world, "near")
            bg = open_rgba(atlas_background / (world + ".png"))
            assert bg.size == SIZES[world]
            bg.alpha_composite(planet_cut(rear, ATLAS_LIMB[world]))
            bg.alpha_composite(near)
            bg.convert("RGB").save(atlas_output / (name + ".png"), compress_level=6)


def metadata(path):
    p = Path(path)
    image = Image.open(p)
    return {
        "path": str(p.relative_to(ROOT)),
        "width": image.width,
        "height": image.height,
        "format": image.format,
        "mode": image.mode,
        "bytes": p.stat().st_size,
        "sha256": sha256(p.read_bytes()).hexdigest(),
    }


def fit_width(image, w):
    return (
        image
        if image.width == w
        else image.resize((w, round(image.height * w / image.width)), Image.Resampling.LANCZOS)
    )


def exports(output, atlas_output):
    (output / "webp").mkdir(exist_ok=True)
    for key in CAMERAS["landmarks"]:
        im = open_rgba(output / (key + ".png"))
        for label, width, q in [("720", 720, 85), ("full", im.width, 92)]:
            fit_width(im, width).save(
                output / "webp" / f"{key}-{label}.webp", method=4, quality=q, exact=True
            )
    if atlas_output != ROOT / "design/orbit":
        return
    file = atlas_output / "sources.json"
    records = json.loads(file.read_text())
    for rec in records["assets"]:
        name = rec["key"]
        world = next((k for k, v in ATLAS.items() if v == name), None)
        if world is None:
            continue
        im = Image.open(atlas_output / (name + ".png")).convert("RGB")
        rec["sha256"] = metadata(atlas_output / (name + ".png"))["sha256"]
        rec["origin"] = (
            "Photographic port buildings isolated at native resolution, bolted into the manufactured continuous mesh with camera-space occlusion of the Apollo 17 Earth photograph."
        )
        rec["geometryCorrection"] = {
            "sourceRevision": SOURCE,
            "stationSource": "design/orbit/" + name + ".png",
            "assembly": "design/opening/registered/project-ring.py",
            "girder": "design/opening/fabricated-ring/render.py",
            "photography": "design/opening/photography/" + world + ".png",
            "planetCenterAndRadiusPx": ATLAS_LIMB[world],
            "scale": "Both dimensions retain the original registered canvas. The navigational anchors refer to solid building pixels at the original coordinates.",
        }
        for variant in rec["variants"]:
            path = ROOT / variant["path"]
            scaled = fit_width(im, variant["width"])
            scaled.save(path, quality=variant["quality"], method=6)
            data = metadata(path)
            variant.update({k: data[k] for k in ("width", "height", "bytes", "sha256")})
        fallback = rec["fallback"]
        path = ROOT / fallback["path"]
        scaled = fit_width(im, fallback["width"])
        scaled.save(path, quality=82, subsampling=2, progressive=True, optimize=True)
        data = metadata(path)
        fallback.update({k: data[k] for k in ("width", "height", "bytes", "sha256")})
    note = records["geometryReview"]
    note["mapMethod"] = (
        "The four photographed port buildings retain their positions in the registered landscape and portrait photographs. The isolated near and rear halves and their couplings render from a single closed 3D model through separate calibrated perspective cameras. The rear half is covered by the photographic Earth disk before the near exposure is composited."
    )
    note["registrationResiduals"] = (
        "The physical girder uses the camera and geometry in design/opening/fabricated-ring/render.py. Each of the eight interactive station anchors is independently checked against the isolated photographic buildings."
    )
    note["planetMethod"] = (
        "Use the corrected radius and center for the native 3:1 and portrait compositions. The Earth is the Apollo 17 photographic disk in design/opening/photography."
    )
    file.write_text(json.dumps(records, indent=2, ensure_ascii=False) + "\n")


def tower_survey(output):
    info = json.loads((output / "overscan.json").read_text())
    q = output / info["file"]
    assert (
        info["nativeFrame"] == [1344, 2912]
        and info["bbox"] == list(PHONE_RECT)
        and info["size"] == list(PHONE_DETAIL)
        and sha256(q.read_bytes()).hexdigest() == info["sha256"]
    )
    source = np.asarray([[561.5, 486.0], [826.0, 287.0]])
    mid = source * 0.77 + [1492, -18]
    s, x, y = transform("orbit", "approach")
    near, sx, sy = transform("orbit", "window")
    room = (mid - [(sx - x) / s, (sy - y) / s]) / (near / s)
    phone = room * FACE_SCALE + FACE_OFFSET
    ps, px, py = transform("phone-orbit", "phone-window")
    ox, oy, rw, _ = PHONE_RECT
    detail = (phone - [ox, oy]) * (PHONE_DETAIL[0] / rw)
    results = {}
    for key, points, imgname in [
        ("approach", mid, "near-approach"),
        ("orbit", mid * s + [x, y], "near-orbit"),
        ("phone-window", phone, "phone-window"),
        ("phone-orbit", phone * ps + [px, py], "near-phone-orbit"),
        ("overscan", detail, "phone-window-overscan"),
    ]:
        im = open_rgba(output / (imgname + ".png"))
        a = np.asarray(im.getchannel("A"))
        _, lab, _, _ = cv.connectedComponentsWithStats(np.uint8(a > 36), 8)
        if key == "overscan":
            ax, ay, _ = CAMERAS["landmarks"]["phone-window"]
            anchor = (np.array([1344 * ax, 2912 * ay]) - [ox, oy]) * (PHONE_DETAIL[0] / rw)
        else:
            ax, ay, _ = CAMERAS["landmarks"][key]
            anchor = np.array(im.size) * [ax, ay]
        xref, yref = np.rint(anchor).astype(int)
        body = lab[yref, xref]
        assert body != 0
        tip = []
        for pxy in points:
            tx, ty = np.rint(pxy).astype(int)
            patch = lab[max(0, ty - 3) : ty + 4, max(0, tx - 3) : tx + 4]
            assert np.any(patch == body), f"{key}: beacon detached from the observation building"
            tip.append([int(tx), int(ty)])
        results[key] = {
            "beaconPixels": tip,
            "bothHaveContinuousOpaquePathToObservationWindow": True,
        }
    return results


def verify(output, work):
    results = {}
    anchors = {}
    maxerror = {}
    for world, keys in [
        ("orbit", ["window", "approach", "orbit"]),
        ("phone-orbit", ["phone-window", "phone-orbit"]),
    ]:
        for key in keys:
            image = open_rgba(output / (key + ".png"))
            src = historic("design/opening/registered/" + key + ".png")
            w, h = image.size
            assert (w, h) == SIZES[world]
            x, y, _ = CAMERAS["landmarks"][key]
            x = round(x * w)
            y = round(y * h)
            box = (x - 16, y - 16, x + 17, y + 17)
            expected = src.crop(box)
            if key == "phone-orbit":
                # This far exposure contains the full-resolution mobile miniature sampled at
                # its exact plate coordinates. Validate against that optical master directly.
                over = open_rgba(output / "phone-window-overscan.png")
                r, ox, oy = transform(key, "phone-window")
                origx, origy, rw, _ = PHONE_RECT
                ox += origx * r
                oy += origy * r
                k = r * rw / over.width
                left, up, right, down = box
                area = ((left - ox) / k, (up - oy) / k, (right - ox) / k, (down - oy) / k)
                expected = (
                    over.convert("RGBa")
                    .resize((33, 33), Image.Resampling.LANCZOS, box=area)
                    .convert("RGBA")
                )
            delta = np.abs(np.array(image.crop(box), np.int16) - np.array(expected, np.int16))
            maxerror[key] = int(delta.max())
            assert maxerror[key] <= 2, (
                f"{key}: window brace changed by {maxerror[key]} unassociated channel levels"
            )
        for child, parent in itertools.pairwise(keys):
            i = open_rgba(
                output / ((child if child.endswith("window") else "near-" + child) + ".png")
            )
            p = open_rgba(output / ("near-" + parent + ".png"))
            s0, x0, y0 = transform(world, child)
            s1, x1, y1 = transform(world, parent)
            r = s0 / s1
            w, h = i.size
            # Compare at native parent pixel centres. The parent stays unfiltered: resampling
            # both images separately would count different rounding phases as a camera shift.
            ox, oy = (x0 - x1) / s1, (y0 - y1) / s1
            left, top = int(np.ceil(ox)) + 1, int(np.ceil(oy)) + 1
            right, bottom = int(np.floor(ox + w * r)) - 1, int(np.floor(oy + h * r)) - 1
            footprint = ((left - ox) / r, (top - oy) / r, (right - ox) / r, (bottom - oy) / r)
            childv = np.asarray(
                i.convert("RGBa").resize(
                    (right - left, bottom - top), Image.Resampling.LANCZOS, box=footprint
                )
            )
            parentv = np.asarray(p.convert("RGBa").crop((left, top, right, bottom)))
            hits1 = childv[..., 3] > 128
            hits2 = parentv[..., 3] > 128
            union = hits1 | hits2
            delta = np.abs(childv.astype(np.float32) - parentv.astype(np.float32))
            overlap = float(np.sum(hits1 & hits2) / max(1, union.sum()))
            assert overlap >= 0.99, (
                f"{child}/{parent}: neighbouring foreground masks no longer register"
            )
            results[child + " to " + parent] = {
                "childFootprintInParentPixels": [
                    round((x0 - x1) / s1, 3),
                    round((y0 - y1) / s1, 3),
                    round(w * r, 3),
                    round(h * r, 3),
                ],
                "silhouetteIoU": round(overlap, 5),
                "meanPremultipliedColorErrorOnUnion": round(float(delta[union, :3].mean()), 2),
            }
    clear_spans = {}
    if work:
        # These crop boxes cover the entire old sidewall and roof in uninterrupted spans.
        # Any remaining photographed chord or window strip would give nonzero alpha here.
        for camera, depth, box in (
            ("orbit", "near", (444, 974, 1422, 1198)),
            ("orbit", "rear", (704, 613, 1393, 797)),
            ("phone-orbit", "near", (247, 1542, 669, 1647)),
            ("phone-orbit", "rear", (395, 1312, 886, 1434)),
            ("atlas-wide", "near", (335, 384, 1131, 541)),
            ("atlas-wide", "rear", (873, 142, 1630, 209)),
            ("atlas-phone", "near", (190, 978, 376, 1159)),
            ("atlas-phone", "rear", (242, 453, 481, 634)),
        ):
            alpha = (
                open_rgba(work / f"{depth}-{camera}.png").getchannel("A").crop(box).getextrema()[1]
            )
            assert alpha == 0, f"{camera}/{depth}: photographed truss remains in an unoccupied span"
            clear_spans[camera + "/" + depth] = {"rect": box, "maxPhotographicAlpha": alpha}
    if work:
        locations = yaml.safe_load((ROOT / "config.yaml").read_text())["stations"]
        for world, layout in [("atlas-wide", "wide"), ("atlas-phone", "portrait")]:
            a = Image.alpha_composite(
                open_rgba(work / f"rear-{world}.png"), open_rgba(work / f"near-{world}.png")
            ).getchannel("A")
            w, h = a.size
            anchors[world] = {}
            for id, points in locations.items():
                x, y = points[layout]
                xy = (round(w * x / 100), round(h * y / 100))
                alpha = a.getpixel(xy)
                anchors[world][id] = {"pixel": xy, "buildingAlpha": alpha}
                assert alpha >= 192, f"{world}/{id} no longer lands on a physical port"
    return {
        "windowBraceMaxRGBAError": maxerror,
        "cameraOverlap": results,
        "towerConnectivity": tower_survey(output),
        "braceReference": "Native close and desktop exposures use the historical optical window brace. The portrait exterior is independently sampled against the overscan miniature on the exact native far-camera pixel grid.",
        "navigationAnchors": anchors,
        "unoccupiedSpans": clear_spans,
    }


def describe(output, checks):
    record = output / "provenance.json"
    proof = json.loads(record.read_text())
    proof["method"] = (
        "The native high-resolution station windows and masts are taken from the original optical mattes. The other port buildings and independent craft are rotoscoped out of the historical registered foregrounds. All historical track spans are excluded. The replacement girder and bolted receiving sleeves are triangulated metal components sharing the same perspective camera and ray-traced finishes."
    )
    proof["repairSourceUse"] = (
        "The retained ImageGen records document the observation-building photography used in the mattes. All girder and sleeve pixels are ray-traced from the current mesh."
    )
    proof["portraitOverscan"] = json.loads((output / "overscan.json").read_text())
    proof["antennaAssembly"] = (
        "Two complete antennae retain their lamp, mast, foot rings and shared vent housing as one native cutout in every opening exposure. Former medium and close tower bases were removed before compositing."
    )
    proof["stationHardware"] = {
        "photographicReference": "design/opening/approach.png",
        "housingFinish": {
            "reference": "design/opening/window.png",
            "sourcePlaneCorners": {
                name: corners for name, (corners, _, _, _) in PORT_FINISHES.items()
            },
            "surface": "Planar optical samples are rectified and fitted with a robust quadratic log-irradiance field in scene-linear light. Their residual albedo, milled height detail and roughness have individual face UVs. Captive fasteners, narrow cut edges, the two lower inspection leaves and the inboard dark seal are physical geometry.",
        },
        "calibration": "The native colonnade, vent upright, spring inspection cheek and hydraulic pump retain their cast edges and fasteners. The short top cover uses the native window photograph outside its original viewport. Only these individual fixed components are placed in the registered camera.",
        "depth": "An inboard transfer housing fills the main port sockets. The lower pump sits behind the ray-traced suspension bracket, inspection plate and girder; the window bulkhead and its facing spring cheek sit above them.",
    }
    proof["finalTopology"] = (
        "The planet is bounded by the calibrated spherical disk. An unoccluded far half includes its two distant ports. The foreground holds the near girder, near observation building and turn station. Each sleeve is a short hollow, chamfered section with a radial end flange. The actual incoming girder hides the bore on sight lines looking along the tube."
    )
    proof["rendering"] = (
        "Apply deep space, rear girder/ports, the photographic sphere, then front girder/ports. Static foregrounds include the same camera-specific planet holdout. The close camera loads native steel and window detail, with optical alpha and no interpolated edge fillers."
    )
    proof["registrationScope"] = (
        "Each child camera is a crop and a uniform magnification about the same physical observation-window diagonal. The four exterior panoramic lenses use their own calibrated projections of the same steelwork."
    )
    proof["checks"] = checks
    proof["circularProjection"] = {
        "source": "design/opening/fabricated-ring/render.py",
        "assembly": "design/opening/registered/project-ring.py",
        "sourceCommit": SOURCE,
        "geometryAndCameras": "design/opening/fabricated-ring/geometry.json",
        "photography": "design/opening/photography/source.json",
        "rebuild": "uv run design/opening/registered/project-ring.py",
        "check": "uv run design/opening/registered/project-ring.py --check",
    }
    proof["plates"] = [
        {
            "art": key,
            "master": metadata(output / f"{key}.png"),
            "webp": [metadata(output / "webp" / f"{key}-{s}.webp") for s in ("720", "full")],
        }
        for key in CAMERAS["landmarks"]
    ]
    proof["previews"] = [
        metadata(output / "previews" / (name + ".jpg")) for name in ("desktop", "phone")
    ]
    proof["previewMethod"] = (
        "The registered opening stops are composited with the Apollo 17 disk using the source camera scale. Additional native-detail crops show the window brace and coupled metalwork."
    )
    proof["depthLayers"] = [
        metadata(output / p)
        for p in [
            "near-approach.png",
            "near-orbit.png",
            "rear-orbit.png",
            "near-phone-orbit.png",
            "rear-phone-orbit.png",
        ]
    ]
    record.write_text(json.dumps(proof, indent=2, ensure_ascii=False) + "\n")
    file = output / "delivery.json"
    delivery = json.loads(file.read_text())
    delivery["subjectIsolation"] = "design/opening/registered/provenance.json"
    overscan = metadata(output / "phone-window-overscan.png")
    if not any(item["path"] == overscan["path"] for item in delivery["images"]):
        delivery["images"].append({k: overscan[k] for k in ("path", "width", "height", "sha256")})
    delivery["portraitDetail"] = "design/opening/registered/overscan.json"
    for item in delivery["images"]:
        f = ROOT / item["path"]
        meta = metadata(f)
        item.update({k: meta[k] for k in item if k in meta})
    file.write_text(json.dumps(delivery, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument(
        "--cutouts",
        type=Path,
        help="Build the two unoccluded photographic building plates per camera in this directory",
    )
    args.add_argument(
        "--sleeves", type=Path, help="Render the short physical ring couplings into this directory"
    )
    args.add_argument(
        "--assemble",
        type=Path,
        help="Use photographic cutouts and rendered couplings already present in this directory",
    )
    args.add_argument(
        "--output", type=Path, default=REGISTERED, help="Assembled opening master directory"
    )
    args.add_argument(
        "--mesh", type=Path, default=MESH, help="Source directory for transparent girder renders"
    )
    args.add_argument(
        "--atlas-background",
        type=Path,
        default=ROOT / "design/opening/photography",
        help="Source directory for atlas-wide.png and atlas-phone.png background photographs",
    )
    args.add_argument(
        "--atlas-output",
        type=Path,
        help="Assembled landscape and portrait atlas masters; defaults to design/orbit with the production output",
    )
    args.add_argument("--check", action="store_true", help="Measure the delivered opening masters")
    opts = args.parse_args()
    output = opts.output.resolve()
    atlas_output = (
        opts.atlas_output.resolve()
        if opts.atlas_output
        else ROOT / "design/orbit"
        if output == REGISTERED
        else None
    )
    if opts.cutouts:
        cutouts(opts.cutouts)
    if opts.sleeves:
        opts.sleeves.mkdir(parents=True, exist_ok=True)
        sleeves(opts.sleeves)
    if opts.check or opts.assemble or (not opts.cutouts and not opts.sleeves):
        with TemporaryDirectory(prefix="orbital-couplings-") as tmp:
            work = opts.assemble or Path(tmp)
            if not opts.assemble:
                cutouts(work)
                if not opts.check:
                    sleeves(work)
            if not opts.check:
                assemble(work, opts.mesh, output, opts.atlas_background, atlas_output)
                exports(output, atlas_output)
            checks = verify(output, work)
            if not opts.check and output == REGISTERED:
                describe(output, checks)
            print(json.dumps(checks, indent=2))
