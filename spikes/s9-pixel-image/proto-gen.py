# PROTOTYPE, wipe me — 點陣圖道路／地形 autotile 試作（herdr-reclaim）。
# 問題：64×32 的格子上，道路用「中心＋四臂」圖層組出 16 種接法是否跨格無縫；建築要多完整。
# 執行：python3 /tmp/art-proto/gen.py  → sheet.png、preview.png（皆放大 2 倍，約等於 retina 實際像素）
import hashlib
from PIL import Image, ImageDraw

W, H = 64, 32          # 素材原尺寸 = 畫面邏輯像素（1 倍）
SHOW = 2               # 預覽放大：retina 上 1 邏輯像素 = 2 實體像素
OUT = "/tmp/art-proto"
N, E, S, Wd = 1, 2, 4, 8   # 北=右上邊、東=右下邊、南=左下邊、西=左上邊

def rnd(*key):
    d = hashlib.blake2b(repr(key).encode(), digest_size=4).digest()
    return int.from_bytes(d, "big") / 2**32

def logical(px, py):
    """格內像素中心 → 邏輯座標 (a 向東, b 向南)，菱形內 a,b ∈ [0,1)。"""
    u = (px + 0.5 - W / 2) / (W / 2)
    v = (py + 0.5) / (H / 2)
    return (u + v) / 2, (v - u) / 2

def inside(a, b):
    return 0 <= a < 1 and 0 <= b < 1

P = {
    "g0": (46, 92, 54), "g1": (82, 136, 62), "g2": (110, 160, 72), "g3": (160, 194, 96),
    "b0": (30, 64, 40), "b1": (52, 100, 50), "b2": (88, 140, 64), "bt": (84, 60, 40),
    "r0": (100, 70, 48), "r1": (150, 110, 70), "r2": (176, 138, 92), "r3": (124, 114, 104),
    "s0": (90, 84, 74), "s1": (122, 112, 96), "s2": (164, 158, 146), "s3": (66, 62, 56),
    "w0": (30, 56, 104), "w1": (42, 88, 146), "w2": (78, 136, 188), "w3": (170, 210, 232),
    "c0": (40, 38, 36), "c1": (132, 126, 112), "c2": (100, 94, 84), "c3": (74, 68, 60),
    "p0": (62, 42, 30), "p1": (136, 94, 56), "p2": (166, 122, 74),
    "k0": (100, 98, 94), "k1": (144, 140, 132), "k2": (176, 170, 160),
    "f0": (26, 28, 36), "f1": (34, 36, 46),
    # 建築
    "ol": (36, 30, 28),
    "wl": (214, 196, 160), "wr": (170, 150, 118),          # 灰泥牆：左亮右暗
    "sl": (150, 146, 138), "sr": (112, 108, 102),          # 石牆
    "tl": (184, 84, 60), "tr": (138, 58, 44), "tt": (110, 44, 36),   # 紅瓦
    "ql": (110, 116, 140), "qr": (80, 86, 110),            # 石板瓦（城鎮中心）
    "dr": (78, 50, 34), "wn": (240, 214, 120), "wf": (70, 56, 46),
    "fl": (200, 60, 50),
}

def blank(w=W, h=H):
    return Image.new("RGBA", (w, h), (0, 0, 0, 0))

def ground(kind, variant=0):
    img = blank()
    px = img.load()
    for y in range(H):
        for x in range(W):
            a, b = logical(x, y)
            if not inside(a, b):
                continue
            n = rnd(kind, variant, x // 2, y)       # 兩像素一顆，顆粒較像點陣
            if kind in ("grass", "scrub"):
                c = "g3" if n < 0.03 else "g2" if n < 0.16 else "g0" if n > 0.94 else "g1"
            elif kind == "rubble":
                c = "s2" if n < 0.06 else "s3" if n > 0.92 else "s1" if n < 0.55 else "s0"
            elif kind == "water":
                wave = rnd("wv", variant, x // 4, y) < 0.35 and y % 3 == 0
                c = "w3" if n < 0.01 else "w2" if wave else "w0" if n > 0.93 else "w1"
            elif kind == "fog":
                c = "f1" if (x + y) % 2 == 0 and n < 0.5 else "f0"
            elif kind == "plaza":
                i, j = int(a * 6), int(b * 6)
                fa, fb = a * 6 - i, b * 6 - j
                c = "k0" if fa < 0.12 or fb < 0.12 else ("k2" if rnd("pz", i, j) < 0.4 else "k1")
            px[x, y] = P[c]
    if kind == "scrub":
        for k in range(4):
            bush(img, 10 + int(rnd("bx", variant, k) * 38), 6 + int(rnd("by", variant, k) * 14))
    if kind == "rubble":
        for k in range(6):
            sx, sy = 10 + int(rnd("rx", variant, k) * 42), 6 + int(rnd("ry", variant, k) * 18)
            for dx, dy, c in ((0, 0, "s2"), (1, 0, "s2"), (2, 0, "s2"), (0, 1, "s1"), (1, 1, "s3"), (2, 1, "s3")):
                if inside(*logical(sx + dx, sy + dy)):
                    px[sx + dx, sy + dy] = P[c]
    return img

def bush(img, cx, cy):
    px = img.load()
    shape = ["  22  ", " 2211 ", "221111", "111110", " 1100 ", "  tt  "]
    for dy, row in enumerate(shape):
        for dx, ch in enumerate(row):
            if ch == " ":
                continue
            x, y = cx + dx, cy + dy
            if 0 <= x < W and 0 <= y < H and inside(*logical(x, y)):
                px[x, y] = P["bt" if ch == "t" else "b" + ch]

def band(mask, a, b, r):
    """路面幾何（邏輯座標）：中心方塊＋有接的臂；超出本格時看鄰格同一條臂。"""
    near_a, near_b = abs(a - 0.5) <= r, abs(b - 0.5) <= r
    if 0 <= a < 1 and 0 <= b < 1:
        if near_a and near_b:
            return True
        if near_a and ((b < 0.5 and mask & N) or (b >= 0.5 and mask & S)):
            return True
        if near_b and ((a < 0.5 and mask & Wd) or (a >= 0.5 and mask & E)):
            return True
        return False
    if b < 0 and 0 <= a < 1: return bool(mask & N) and near_a
    if b >= 1 and 0 <= a < 1: return bool(mask & S) and near_a
    if a < 0 and 0 <= b < 1: return bool(mask & Wd) and near_b
    if a >= 1 and 0 <= b < 1: return bool(mask & E) and near_b
    return False

def road_layer(mask, material="dirt"):
    """只有路面（透明底），疊在地形上；16 種接法都由同一條幾何算出來。"""
    r = 0.24 if material == "bridge" else 0.19
    img = blank()
    px = img.load()
    for y in range(H):
        for x in range(W):
            a, b = logical(x, y)
            if not inside(a, b) or not band(mask, a, b, r):
                continue
            edge = any(not band(mask, *logical(x + dx, y + dy), r) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))
            n = rnd(material, mask, x // 2, y)
            if material == "dirt":
                c = "r0" if edge else ("r3" if n < 0.05 else "r2" if n < 0.2 else "r1")
            else:  # 木棧橋：邊是欄杆，板條垂直於行進方向
                on_ns = abs(a - 0.5) <= r and (mask & (N | S) or not (mask & (E | Wd)))
                in_hub = abs(a - 0.5) <= r and abs(b - 0.5) <= r
                t = b if (on_ns and not (in_hub and not mask & (N | S))) or (on_ns and not in_hub) else a
                c = "p0" if edge else ("p0" if int(t * 20) % 3 == 0 else "p2" if n < 0.3 else "p1")
            px[x, y] = P[c]
    return img

# ---- 立體物：在世界畫布上用多邊形畫（ImageDraw 無反鋸齒＝點陣邊緣）

class World:
    def __init__(self, img, ox, oy):
        self.img, self.d, self.ox, self.oy = img, ImageDraw.Draw(img), ox, oy

    def pt(self, a, b, z=0):
        """世界邏輯座標 (a,b) 與高度 z（像素）→ 畫布座標。"""
        return (round(self.ox + W / 2 + (a - b) * W / 2), round(self.oy + (a + b) * H / 2 - z))

    def poly(self, pts, fill, outline="ol"):
        self.d.polygon(pts, fill=P[fill], outline=P[outline] if outline else None)

    def face_quad(self, p0, p1, t0, t1, z0, z1, fill, outline=None):
        """牆面上的小方塊（門、窗）：沿 p0→p1 的比例 t、高度 z。"""
        def at(t, z):
            return (round(p0[0] + (p1[0] - p0[0]) * t), round(p0[1] + (p1[1] - p0[1]) * t - z))
        self.poly([at(t0, z0), at(t1, z0), at(t1, z1), at(t0, z1)], fill, outline)

    def house(self, a0, b0, a1, b1, wall=14, roof=12, walls=("wl", "wr"), tiles=("tl", "tr"), ridge_a=True,
              door=True, windows=2, chimney=False):
        """方盒＋山形屋頂。占地 (a0,b0)-(a1,b1)，ridge_a=True 屋脊沿東西向。"""
        T, R, B, L = self.pt(a0, b0), self.pt(a1, b0), self.pt(a1, b1), self.pt(a0, b1)
        up = lambda p, z: (p[0], p[1] - z)
        self.poly([L, B, up(B, wall), up(L, wall)], walls[0])          # 南牆（左前）
        self.poly([B, R, up(R, wall), up(B, wall)], walls[1])          # 東牆（右前）
        if door:
            self.face_quad(L, B, 0.42, 0.58, 0, wall * 0.62, "dr", "ol")
        for k in range(windows):
            t = 0.18 + 0.64 * (k + 0.5) / windows
            self.face_quad(B, R, t - 0.07, t + 0.07, wall * 0.4, wall * 0.75, "wn", "wf")
        if ridge_a:
            mb = (b0 + b1) / 2
            rl, rr = self.pt(a0, mb, wall + roof), self.pt(a1, mb, wall + roof)
            self.poly([up(B, wall), up(R, wall), rr], walls[1])         # 東側山牆
            self.poly([up(L, wall), up(B, wall), rr, rl], tiles[0])     # 南側屋面
            self.d.line([rl, rr], fill=P["tt"])
        else:
            ma = (a0 + a1) / 2
            rt, rb = self.pt(ma, b0, wall + roof), self.pt(ma, b1, wall + roof)
            self.poly([up(L, wall), up(B, wall), rb], walls[0])         # 南側山牆
            self.poly([up(B, wall), up(R, wall), rt, rb], tiles[1])     # 東側屋面
            self.d.line([rt, rb], fill=P["tt"])
        if chimney:
            c = self.pt(a0 + (a1 - a0) * 0.3, b0 + (b1 - b0) * 0.35, wall + roof + 2)
            self.poly([(c[0] - 2, c[1] - 5), (c[0] + 2, c[1] - 5), (c[0] + 2, c[1] + 4), (c[0] - 2, c[1] + 4)], "sr")

    def tower(self, a0, b0, a1, b1, wall=34, roof=16):
        """方塔＋尖頂＋旗子。"""
        T, R, B, L = self.pt(a0, b0), self.pt(a1, b0), self.pt(a1, b1), self.pt(a0, b1)
        up = lambda p, z: (p[0], p[1] - z)
        self.poly([L, B, up(B, wall), up(L, wall)], "sl")
        self.poly([B, R, up(R, wall), up(B, wall)], "sr")
        for z in (wall * 0.35, wall * 0.7):
            self.face_quad(L, B, 0.4, 0.6, z, z + 6, "wn", "wf")
            self.face_quad(B, R, 0.4, 0.6, z, z + 6, "wn", "wf")
        apex = self.pt((a0 + a1) / 2, (b0 + b1) / 2, wall + roof + 6)
        self.poly([up(L, wall), up(B, wall), apex], "ql")
        self.poly([up(B, wall), up(R, wall), apex], "qr")
        self.d.line([apex, (apex[0], apex[1] - 8)], fill=P["ol"])
        self.poly([(apex[0], apex[1] - 8), (apex[0] + 6, apex[1] - 6), (apex[0], apex[1] - 4)], "fl", None)

    def cliff(self, x, y, h=14):
        T, R, B, L = self.pt(x, y), self.pt(x + 1, y), self.pt(x + 1, y + 1), self.pt(x, y + 1)
        up = lambda p: (p[0], p[1] - h)
        self.poly([L, B, up(B), up(L)], "c2", "c3")
        self.poly([B, R, up(R), up(B)], "c3", "c3")
        self.poly([up(T), up(R), up(B), up(L)], "c1", "c2")

MASK_NAMES = ["孤", "北", "東", "北東", "南", "直NS", "東南", "T缺西", "西", "北西", "直EW", "T缺南", "南西", "T缺東", "T缺北", "十"]

def sheet():
    tiles = [ground("grass"), ground("grass", 1), ground("scrub"), ground("rubble"), ground("water"), ground("plaza"), ground("fog")]
    cols, cw, ch = 8, W + 8, H + 10
    rows = 1 + 2 + 2 + 2
    img = Image.new("RGBA", (cols * cw + 8, rows * ch + 8), (24, 24, 28, 255))
    for i, t in enumerate(tiles):
        img.alpha_composite(t, (8 + i * cw, 8))
    for mask in range(16):
        col, row = mask % 8, mask // 8
        base = ground("grass"); base.alpha_composite(road_layer(mask))
        img.alpha_composite(base, (8 + col * cw, 8 + (1 + row) * ch))
        wb = ground("water"); wb.alpha_composite(road_layer(mask, "bridge"))
        img.alpha_composite(wb, (8 + col * cw, 8 + (3 + row) * ch))
        img.alpha_composite(road_layer(mask), (8 + col * cw, 8 + (5 + row) * ch))
    return img.resize((img.width * SHOW, img.height * SHOW), Image.NEAREST)

# ---- 預覽：一小塊城，含十字、T、轉角、死路、直橋、轉角橋、接城鎮中心，以及幾棟建築
R = 7
roads = set()
for i in range(2, 5):
    roads |= {(i, 0), (-i, 0), (0, i), (0, -i)}
roads |= {(4, -1), (4, -2), (4, -3), (3, -3), (2, -3), (1, -3)}
roads |= {(5, 0), (6, 0), (7, 0)}
roads |= {(5, -3), (6, -3), (6, -4), (6, -5), (7, -5)}
roads |= {(-1, 3), (-2, 3), (1, 3), (2, 3)}
water = {(6, y) for y in range(-R, R + 1)} | {(-4, -4), (-5, -4), (-4, -5), (-5, -5)}
cliffs = {(-5, 2), (-5, 3), (-6, 2), (-6, 3), (-6, 4)}
center = {(x, y) for x in (-1, 0, 1) for y in (-1, 0, 1)}
# 建築：(x, y, w, h, 種類)；w 沿東(a)、h 沿南(b)
buildings = [(2, 1, 2, 1, "house"), (2, -2, 2, 1, "house"), (-3, 1, 2, 1, "house"), (1, 4, 2, 2, "hall"),
             (-3, -2, 2, 1, "house"), (2, -5, 2, 2, "barn")]

def terrain(c):
    if c in water: return "water"
    if c in cliffs: return "cliff"
    if c[0] >= 3 and c[1] >= 4: return "rubble"
    return "scrub" if rnd("t", c) < 0.25 else "grass"

def mask_of(c):
    x, y = c
    m = 0
    for bit, n in ((N, (x, y - 1)), (E, (x + 1, y)), (S, (x, y + 1)), (Wd, (x - 1, y))):
        if n in roads or n in center: m |= bit
    return m

def preview():
    pad = 70
    cw, ch = (2 * R + 1) * W, (2 * R + 1) * H + pad
    img = Image.new("RGBA", (cw, ch), (18, 18, 22, 255))
    ox, oy = cw // 2 - W // 2, pad + R * H
    world = World(img, ox, oy)
    occupied = {(x + i, y + j) for x, y, w, h, _ in buildings for i in range(w) for j in range(h)}
    cells = sorted(((x, y) for x in range(-R, R + 1) for y in range(-R, R + 1)), key=lambda c: (c[0] + c[1], c[0]))
    for c in cells:                                   # 第一層：平的地面
        x, y = c
        left, top = ox + (x - y) * W // 2, oy + (x + y) * H // 2
        if max(abs(x), abs(y)) > 6:
            img.alpha_composite(ground("fog", int(rnd("v", c) * 3)), (left, top)); continue
        if c in center:
            img.alpha_composite(ground("plaza"), (left, top)); continue
        t = terrain(c)
        img.alpha_composite(ground("grass" if c in occupied else ("rubble" if t == "cliff" else t), int(rnd("v", c) * 3)), (left, top))
        if c in roads:
            img.alpha_composite(road_layer(mask_of(c), "bridge" if t == "water" else "dirt"), (left, top))
    # 第二層：立體物依占地最前面一格（x+y 最大）由後往前畫
    solids = [((x + 1) + (y + 1), "cliff", (x, y)) for x, y in cliffs]
    solids += [((x + w) + (y + h), kind, (x, y, w, h)) for x, y, w, h, kind in buildings]
    solids.append((4, "center", None))
    for _, kind, arg in sorted(solids, key=lambda s: s[0]):
        if kind == "cliff":
            world.cliff(*arg)
        elif kind == "center":   # 城鎮中心：石造大廳＋鐘塔
            world.tower(-0.75, -0.75, -0.05, -0.05)
            world.house(-0.3, 0.05, 1.6, 1.55, wall=20, roof=16, walls=("sl", "sr"), tiles=("ql", "qr"), windows=3)
        else:
            x, y, w, h = arg
            ins = 0.12
            if kind == "house":
                world.house(x + ins, y + ins, x + w - ins, y + h - ins, chimney=True)
            elif kind == "hall":
                world.house(x + ins, y + ins, x + w - ins, y + h - ins, wall=16, roof=16, windows=3)
            else:  # 穀倉：木牆、屋脊南北向
                world.house(x + ins, y + ins, x + w - ins, y + h - ins, wall=16, roof=14, walls=("p2", "p1"),
                            tiles=("tl", "tr"), ridge_a=False, windows=1)
    return img.resize((img.width * SHOW, img.height * SHOW), Image.NEAREST)

def sprite_house(w, h, extra=48, **kw):
    """單棟建築的透明底圖：寬 (w+h)*W/2，高 (w+h)*H/2 + extra；底部菱形對齊占地。"""
    img = blank((w + h) * W // 2, (w + h) * H // 2 + extra)
    world = World(img, h * W // 2 - W // 2, extra)
    world.house(0.12, 0.12, w - 0.12, h - 0.12, **kw)
    return img

def checker():
    """取樣測試圖：1 像素棋盤＋1 像素斜線；平滑取樣會糊成灰。"""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 255))
    px = img.load()
    for y in range(H):
        for x in range(W):
            px[x, y] = (255, 255, 255, 255) if (x + y) % 2 == 0 else (0, 0, 0, 255)
            if x < 16: px[x, y] = (255, 0, 0, 255) if (x // 2 + y // 2) % 2 == 0 else (0, 0, 255, 255)
    return img

def bled(img):
    """外擴 1 像素（複製最近的不透明色）：相鄰格互相蓋住接縫，平滑取樣也不露底色。"""
    out = img.copy()
    src, dst = img.load(), out.load()
    for y in range(img.height):
        for x in range(img.width):
            if src[x, y][3]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < img.width and 0 <= ny < img.height and src[nx, ny][3]:
                    dst[x, y] = src[nx, ny]
                    break
    return out

def export(dir):
    import os
    os.makedirs(dir, exist_ok=True)
    for v in range(3):
        ground("grass", v).save(f"{dir}/grass-{v}.png")
        bled(ground("grass", v)).save(f"{dir}/grass-b{v}.png")
    ground("water").save(f"{dir}/water-0.png")
    for m in range(16):
        road_layer(m).save(f"{dir}/road-{m:02d}.png")
        bled(road_layer(m)).save(f"{dir}/road-b{m:02d}.png")
    sprite_house(2, 1, chimney=True).save(f"{dir}/house.png")
    c = checker()
    c.save(f"{dir}/checker-1x.png")
    c.resize((W * 2, H * 2), Image.NEAREST).save(f"{dir}/checker-2x.png")
    Image.new("RGBA", (W, H), (220, 40, 40, 255)).save(f"{dir}/red.png")
    Image.new("RGBA", (W, H), (40, 200, 60, 255)).save(f"{dir}/green.png")

import sys
if len(sys.argv) > 1:
    export(sys.argv[1])
else:
    sheet().save(f"{OUT}/sheet.png")
    preview().save(f"{OUT}/preview.png")
print("ok")
