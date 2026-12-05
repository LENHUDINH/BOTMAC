#!/usr/bin/env python3
"""Sinh toàn bộ asset pixel-art (texture + icon) cho giao diện Minecraft.

Chạy: python3 tools/gen-assets.py
Kết quả: public/assets/textures/*.png và public/assets/icons/*.png
Tất cả ảnh đều được vẽ bằng code (không dùng asset có bản quyền của Mojang).
"""
import os
import random
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX_DIR = os.path.join(ROOT, 'public', 'assets', 'textures')
ICO_DIR = os.path.join(ROOT, 'public', 'assets', 'icons')
os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(ICO_DIR, exist_ok=True)

TILE = 16
ICON = 16


def hexc(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def noise_tile(base, variants, seed, size=TILE, density=1.0):
    """Tạo texture nhiễu pixel kiểu Minecraft."""
    rnd = random.Random(seed)
    img = Image.new('RGBA', (size, size), hexc(base))
    px = img.load()
    for y in range(size):
        for x in range(size):
            if rnd.random() < density:
                px[x, y] = hexc(rnd.choice(variants))
    return img


def save(img, folder, name):
    path = os.path.join(folder, name)
    img.save(path, 'PNG', optimize=True)
    return path


# ---------------------------------------------------------------- textures
def make_textures():
    """Bảng màu 'bình minh trên đồng cỏ' — sáng, ấm, tươi.

    Mọi texture đều được kéo sáng so với bản đêm trước đó để tổng thể
    giao diện trông như buổi sớm Minecraft thay vì hang tối.
    """
    made = []

    # --- Đất & cỏ: tông nắng sớm ---
    made.append(save(noise_tile('#a97a52', ['#9c6f49', '#b8875c', '#8f6440', '#c4936a'], 11), TEX_DIR, 'dirt.png'))
    made.append(save(noise_tile('#7fc45c', ['#72b850', '#8ed06a', '#66a946', '#9bdc78'], 12), TEX_DIR, 'grass.png'))
    made.append(save(noise_tile('#a8a8a8', ['#9c9c9c', '#b4b4b4', '#909090', '#c0c0c0'], 13), TEX_DIR, 'stone.png'))
    made.append(save(noise_tile('#6e6e78', ['#65656f', '#787882', '#5c5c66', '#84848e'], 14), TEX_DIR, 'deepslate.png'))
    made.append(save(noise_tile('#4a4a4a', ['#3e3e3e', '#585858', '#333333', '#646464'], 15), TEX_DIR, 'bedrock.png'))

    # --- Gỗ sáng, thớ rõ ---
    planks = noise_tile('#d4a86a', ['#c99d5f', '#dfb476', '#bd9155'], 16, density=0.55)
    p = planks.load()
    for y in (0, 5, 10, 15):
        for x in range(TILE):
            p[x, y] = hexc('#a8814c')
    for x in (3, 11):
        for y in range(TILE):
            if y % 5 != 0:
                p[x, y] = hexc('#c0955a')
    made.append(save(planks, TEX_DIR, 'planks.png'))

    dark = noise_tile('#8a6440', ['#7e5a38', '#966e48', '#725032'], 17, density=0.5)
    d = dark.load()
    for y in (0, 5, 10, 15):
        for x in range(TILE):
            d[x, y] = hexc('#6b4c2e')
    made.append(save(dark, TEX_DIR, 'dark_planks.png'))

    # --- Khoáng & khối đặc ---
    made.append(save(noise_tile('#3a2a52', ['#463462', '#2e2044', '#523c70', '#241a36'], 18), TEX_DIR, 'obsidian.png'))
    made.append(save(noise_tile('#a04a4a', ['#8f4040', '#b05555', '#7d3636', '#c06464'], 19), TEX_DIR, 'netherrack.png'))
    made.append(save(noise_tile('#4fbf63', ['#45b057', '#5cd070', '#3a9c4c', '#6ee082'], 20), TEX_DIR, 'emerald.png'))
    made.append(save(noise_tile('#f7d968', ['#eccb52', '#ffe884', '#dcbb45', '#fff4a8'], 21, density=0.7), TEX_DIR, 'gold.png'))
    made.append(save(noise_tile('#5aa8e8', ['#4f9cdc', '#6cb8f4', '#4489c8', '#7ec8ff'], 22), TEX_DIR, 'water.png'))
    made.append(save(noise_tile('#f07a3a', ['#f98c46', '#dc6a2c', '#ffa05c', '#c85a20'], 23), TEX_DIR, 'lava.png'))
    made.append(save(noise_tile('#d94a4a', ['#e85c5c', '#c43c3c', '#f47070', '#b02e2e'], 24), TEX_DIR, 'redstone.png'))
    made.append(save(noise_tile('#6fe0d8', ['#5fd0c8', '#84f0e8', '#4fb8b0', '#9cfff8'], 25), TEX_DIR, 'diamond.png'))
    made.append(save(noise_tile('#5a86e0', ['#4f78d0', '#6c98f0', '#4468b8', '#84acff'], 26), TEX_DIR, 'lapis.png'))
    made.append(save(noise_tile('#b98ce8', ['#a87cd8', '#cba0f4', '#9668c8', '#dcb4ff'], 27), TEX_DIR, 'amethyst.png'))
    made.append(save(noise_tile('#f2e2b0', ['#e8d8a4', '#faecc0', '#dccb94', '#fff6d4'], 28), TEX_DIR, 'sand.png'))
    made.append(save(noise_tile('#a8a49e', ['#9a968f', '#b6b2ac', '#8c8882', '#c4c0ba'], 29), TEX_DIR, 'gravel.png'))
    made.append(save(noise_tile('#8fb86a', ['#82ab5c', '#9cc878', '#749c50', '#aad888'], 30), TEX_DIR, 'mossy.png'))
    made.append(save(noise_tile('#f8fcff', ['#eef4fa', '#ffffff', '#e2eaf2', '#ffffff'], 31), TEX_DIR, 'snow.png'))

    # --- Bàn chế tạo: viền gỗ đậm trên nền sáng ---
    ct = noise_tile('#c99d5f', ['#bd9155', '#d4a86a'], 32, density=0.4)
    c = ct.load()
    for i in range(TILE):
        c[i, 0] = hexc('#8a6a3c')
        c[i, TILE - 1] = hexc('#8a6a3c')
        c[0, i] = hexc('#8a6a3c')
        c[TILE - 1, i] = hexc('#8a6a3c')
    for i in range(2, 14):
        c[i, 7] = hexc('#a8814c')
        c[7, i] = hexc('#a8814c')
    made.append(save(ct, TEX_DIR, 'crafting.png'))

    # --- Huyền bí: đá phép thuật & bảng rune cho khu kỹ năng ---
    made.append(save(noise_tile('#2a1c46', ['#33245a', '#221640', '#3d2c6a', '#1a1030'], 33, density=0.85), TEX_DIR, 'arcane.png'))
    rune = noise_tile('#241a3e', ['#2c2148', '#1e1636', '#332a52'], 34, density=0.6)
    r = rune.load()
    for (x, y) in [(4, 3), (5, 3), (6, 3), (5, 4), (5, 5), (5, 6), (4, 7), (6, 7),
                   (10, 4), (11, 4), (12, 4), (11, 5), (11, 6), (10, 7), (12, 7),
                   (7, 10), (8, 10), (9, 10), (8, 11), (8, 12)]:
        r[x, y] = hexc('#8a6ad0')
    made.append(save(rune, TEX_DIR, 'rune.png'))
    return made


# ---------------------------------------------------------------- icons
def blank(size=ICON):
    return Image.new('RGBA', (size, size), (0, 0, 0, 0))


def draw(img, rows, palette, ox=0, oy=0):
    """rows: list[str] với mỗi ký tự là 1 pixel, '.' = trong suốt."""
    px = img.load()
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch == '.' or ch not in palette:
                continue
            X, Y = ox + x, oy + y
            if 0 <= X < img.width and 0 <= Y < img.height:
                px[X, Y] = palette[ch]
    return img


def outline(img, color=(0, 0, 0, 190)):
    """Thêm viền tối 1px quanh vùng có alpha để icon nổi trên mọi nền."""
    src = img.load()
    w, h = img.size
    out = img.copy()
    dst = out.load()
    for y in range(h):
        for x in range(w):
            if src[x, y][3] != 0:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and src[nx, ny][3] > 40:
                    dst[x, y] = color
                    break
    return out


def icon(name, rows, palette, do_outline=True):
    img = blank()
    draw(img, rows, palette)
    if do_outline:
        img = outline(img)
    return save(img, ICO_DIR, name + '.png')


ICONS = {
    'play': (['................',
              '...GG...........',
              '...GGGG.........',
              '...GGGGGG.......',
              '...GGGGGGGG.....',
              '...GGGGGGGGGG...',
              '...GGGGGGGGGGG..',
              '...GGGGGGGGGGG..',
              '...GGGGGGGGGG...',
              '...GGGGGGGG.....',
              '...GGGGGG.......',
              '...GGGG.........',
              '...GG...........',
              '................',
              '................',
              '................'], {'G': '#5fd35f'}),

    'restart': (['................',
                 '.....AAAAA......',
                 '...AA.....AA....',
                 '..A.........A...',
                 '.A...........A..',
                 '.A...........A..',
                 'A.............A.',
                 'A.............A.',
                 'A.............A.',
                 '.A...........A..',
                 '.A...........A..',
                 '..A.........A...',
                 '...AA.....AA....',
                 '.....AAAAA......',
                 '................',
                 '................'], {'A': '#7fc4ff'}),

    'stop': (['................',
              '................',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '..RRRRRRRRRRRR..',
              '................',
              '................',
              '................'], {'R': '#e04b4b'}),

    'plus': (['................',
              '................',
              '......GGGG......',
              '......GGGG......',
              '......GGGG......',
              '..GGGGGGGGGGGG..',
              '..GGGGGGGGGGGG..',
              '..GGGGGGGGGGGG..',
              '..GGGGGGGGGGGG..',
              '......GGGG......',
              '......GGGG......',
              '......GGGG......',
              '................',
              '................',
              '................',
              '................'], {'G': '#8ee06a'}),

    'trash': (['................',
               '.....WWWWWW.....',
               '...WWWWWWWWWW...',
               '................',
               '..WWWWWWWWWWWW..',
               '..W..W..W..W.W..',
               '..W..W..W..W.W..',
               '..W..W..W..W.W..',
               '..W..W..W..W.W..',
               '..W..W..W..W.W..',
               '..W..W..W..W.W..',
               '..WWWWWWWWWWWW..',
               '...WWWWWWWWWW...',
               '................',
               '................',
               '................'], {'W': '#c9d3c4'}),

    'save': (['................',
              '..BBBBBBBBBBBB..',
              '..BBWWWWWWWWBB..',
              '..BBWBBBBBBWBB..',
              '..BBWBBBBBBWBB..',
              '..BBWBBBBBBWBB..',
              '..BBWWWWWWWWBB..',
              '..BBBBBBBBBBBB..',
              '..BBBBBBBBBBBB..',
              '..BBWWWWWWWWBB..',
              '..BBWBBBBBBWBB..',
              '..BBWBBBBBBWBB..',
              '..BBWWWWWWWWBB..',
              '..BBBBBBBBBBBB..',
              '................',
              '................'], {'B': '#4a7fd4', 'W': '#e8eef7'}),

    'download': (['................',
                  '......GGGG......',
                  '......GGGG......',
                  '......GGGG......',
                  '......GGGG......',
                  '..GGGGGGGGGGGG..',
                  '...GGGGGGGGGG...',
                  '....GGGGGGGG....',
                  '.....GGGGGG.....',
                  '......GGGG......',
                  '.......GG.......',
                  '................',
                  '..GGGGGGGGGGGG..',
                  '..GGGGGGGGGGGG..',
                  '................',
                  '................'], {'G': '#8ee06a'}),

    'expand': (['................',
                '..AA........AA..',
                '..AAA......AAA..',
                '..AAAA....AAAA..',
                '..AA.AA..AA.AA..',
                '..AA..AAAA..AA..',
                '..AA...AA...AA..',
                '..AA...AA...AA..',
                '..AA..AAAA..AA..',
                '..AA.AA..AA.AA..',
                '..AAAA....AAAA..',
                '..AAA......AAA..',
                '..AA........AA..',
                '................',
                '................',
                '................'], {'A': '#c9d3c4'}),

    'clear': (['................',
               '..RR........RR..',
               '..RRR......RRR..',
               '...RRR....RRR...',
               '....RRR..RRR....',
               '.....RRRRRR.....',
               '......RRRR......',
               '......RRRR......',
               '.....RRRRRR.....',
               '....RRR..RRR....',
               '...RRR....RRR...',
               '..RRR......RRR..',
               '..RR........RR..',
               '................',
               '................',
               '................'], {'R': '#e06a6a'}),

    'sword': (['................',
               '............DD..',
               '...........DDD..',
               '..........DDD...',
               '.........DDD....',
               '........DDD.....',
               '.......DDD......',
               '......DDD.......',
               '.....DDD........',
               '..G.DDD.........',
               '..GGDD..........',
               '..GGG...........',
               '.BGGG...........',
               'BBBG............',
               '.BB.............',
               '................'], {'D': '#5fe0d8', 'G': '#c9a233', 'B': '#8a6a3c'}),

    'pickaxe': (['................',
                 '...SSSSSSSSSS...',
                 '..SSSSSSSSSSSS..',
                 '..SS..SSSS..SS..',
                 '......SSSS......',
                 '.......BB.......',
                 '.......BB.......',
                 '......BB........',
                 '......BB........',
                 '.....BB.........',
                 '.....BB.........',
                 '....BB..........',
                 '....BB..........',
                 '...BB...........',
                 '................',
                 '................'], {'S': '#b8c4cc', 'B': '#8a6a3c'}),

    'chest': (['................',
               '..OOOOOOOOOOOO..',
               '..OWWWWWWWWWWO..',
               '..OWWWWWWWWWWO..',
               '..OOOOOOOOOOOO..',
               '..OWWWWWWWWWWO..',
               '..OWWWWGGWWWWO..',
               '..OWWWWGGWWWWO..',
               '..OWWWWGGWWWWO..',
               '..OWWWWWWWWWWO..',
               '..OWWWWWWWWWWO..',
               '..OWWWWWWWWWWO..',
               '..OOOOOOOOOOOO..',
               '................',
               '................',
               '................'], {'O': '#6b4f2a', 'W': '#b08b52', 'G': '#e8c34a'}),

    'heart': (['................',
               '..RRRR....RRRR..',
               '.RRRRRR..RRRRRR.',
               'RRRRRRRRRRRRRRRR',
               'RRRRRRRRRRRRRRRR',
               'RRRRRRRRRRRRRRRR',
               'RRRRRRRRRRRRRRRR',
               '.RRRRRRRRRRRRRR.',
               '..RRRRRRRRRRRR..',
               '...RRRRRRRRRR...',
               '....RRRRRRRR....',
               '.....RRRRRR.....',
               '......RRRR......',
               '.......RR.......',
               '................',
               '................'], {'R': '#e04b4b'}),

    'food': (['................',
              '.......MMMM.....',
              '......MMMMMM....',
              '.....MMMMMMMM...',
              '.....MMMMMMMM...',
              '.....MMMMMMMM...',
              '......MMMMMM....',
              '.......MMMM.....',
              '.......BB.......',
              '......BB........',
              '.....BB.........',
              '....BB..........',
              '...BB...........',
              '..BB............',
              '................',
              '................'], {'M': '#c98a4b', 'B': '#e8e0d0'}),

    'signal': (['................',
                '................',
                '....GGGGGGGG....',
                '..GG........GG..',
                '.G............G.',
                '................',
                '.....GGGGGG.....',
                '...GG......GG...',
                '................',
                '......GGGG......',
                '.....G....G.....',
                '................',
                '.......GG.......',
                '.......GG.......',
                '................',
                '................'], {'G': '#8ee06a'}),

    'scroll': (['................',
                '..PPPPPPPPPPPP..',
                '.PWWWWWWWWWWWWP.',
                '.PWWWWWWWWWWWWP.',
                '.PWWTTTTTTTWWWP.',
                '.PWWWWWWWWWWWWP.',
                '.PWWTTTTTTWWWWP.',
                '.PWWWWWWWWWWWWP.',
                '.PWWTTTTTTTWWWP.',
                '.PWWWWWWWWWWWWP.',
                '.PWWTTTTWWWWWWP.',
                '.PWWWWWWWWWWWWP.',
                '..PPPPPPPPPPPP..',
                '................',
                '................',
                '................'], {'P': '#8a6a3c', 'W': '#f0e6cf', 'T': '#9a8a6a'}),

    'bolt': (['................',
              '........YYYY....',
              '.......YYYY.....',
              '......YYYY......',
              '.....YYYY.......',
              '....YYYYYYYY....',
              '...YYYYYYYY.....',
              '.......YYYY.....',
              '......YYYY......',
              '.....YYYY.......',
              '....YYYY........',
              '...YYY..........',
              '..YY............',
              '................',
              '................',
              '................'], {'Y': '#ffd94a'}),

    'eye': (['................',
             '................',
             '.....WWWWWW.....',
             '...WW......WW...',
             '..W...BBBB...W..',
             '.W...BBBBBB...W.',
             '.W...BBBBBB...W.',
             '.W...BBBBBB...W.',
             '..W...BBBB...W..',
             '...WW......WW...',
             '.....WWWWWW.....',
             '................',
             '................',
             '................',
             '................',
             '................'], {'W': '#e8eef7', 'B': '#3a6ea8'}),

    'eye-off': (['................',
                 '................',
                 '.....WWWWWW.....',
                 '...WW......WW...',
                 '..W...BBBB...W..',
                 '.W...BBBBBB...W.',
                 '.W...BBBBBB...W.',
                 '.W...BBBBBB...W.',
                 '..W...BBBB...W..',
                 '...WW......WW...',
                 '.....WWWWWW.....',
                 '................',
                 '..RR........RR..',
                 '...RRR....RRR...',
                 '.....RRRRRR.....',
                 '................'], {'W': '#8a97a8', 'B': '#2a4a70', 'R': '#e04b4b'}),

    'key': (['................',
             '...YYYY.........',
             '..YY..YY........',
             '..YY..YY........',
             '...YYYY.........',
             '....YY..........',
             '....YY..........',
             '....YYY.........',
             '....YY..........',
             '....YYY.........',
             '....YY..........',
             '....YYY.........',
             '....YY..........',
             '................',
             '................',
             '................'], {'Y': '#e8c34a'}),

    'close': (['................',
               '..WW........WW..',
               '..WWW......WWW..',
               '...WWW....WWW...',
               '....WWW..WWW....',
               '.....WWWWWW.....',
               '......WWWW......',
               '......WWWW......',
               '.....WWWWWW.....',
               '....WWW..WWW....',
               '...WWW....WWW...',
               '..WWW......WWW..',
               '..WW........WW..',
               '................',
               '................',
               '................'], {'W': '#e8eef7'}),

    'hourglass': (['................',
                   '..GGGGGGGGGGGG..',
                   '..GYYYYYYYYYYG..',
                   '...GYYYYYYYYG...',
                   '....GYYYYYYG....',
                   '.....GYYYYG.....',
                   '......GYYG......',
                   '.......GG.......',
                   '......G..G......',
                   '.....G.YY.G.....',
                   '....G.YYYY.G....',
                   '...G.YYYYYY.G...',
                   '..GYYYYYYYYYYG..',
                   '..GGGGGGGGGGGG..',
                   '................',
                   '................'], {'G': '#c9a233', 'Y': '#f5e6a8'}),

    'globe': (['................',
               '.....BBBBBB.....',
               '...BBGGGGBBBB...',
               '..BGGGGGGBBBBB..',
               '.BGGGGGGGBBBBBB.',
               '.BGGGGBBBBBBBBB.',
               'BGGGGBBBBBBBBBBB',
               'BGGGBBBBBBBBBBBB',
               'BGGGBBBBBBBBBBBB',
               'BGGGGBBBBBBBBBBB',
               '.BGGGGBBBBBBBBB.',
               '.BGGGGGGBBBBBB..',
               '..BGGGGGGBBBB...',
               '...BBBBBBBBB....',
               '.....BBBBBB.....',
               '................'], {'B': '#3a7cc4', 'G': '#6aa84f'}),

    'crown': (['................',
               '................',
               '..Y..Y....Y..Y..',
               '..YY.YY..YY.YY..',
               '..YYYYYYYYYYYY..',
               '..YYYYYYYYYYYY..',
               '..YYRYYYYYYRYY..',
               '..YYYYYYYYYYYY..',
               '..YYYYYYYYYYYY..',
               '..YYYYYYYYYYYY..',
               '..GGGGGGGGGGGG..',
               '................',
               '................',
               '................',
               '................',
               '................'], {'Y': '#e8c34a', 'R': '#e04b4b', 'G': '#c9a233'}),

    'gamepad': (['................',
                 '................',
                 '..GGGGGGGGGGGG..',
                 '.GGGGGGGGGGGGGG.',
                 'GGGWWGGGGGGRRGGG',
                 'GGGWGGGGGGGRRGGG',
                 'GGGWWGGGGGGRRGGG',
                 'GGGGGGGGGGGGGGGG',
                 'GGGGGGGGGGGGGGGG',
                 '.GGGGGGGGGGGGGG.',
                 '..GGGGGGGGGGGG..',
                 '...GG......GG...',
                 '................',
                 '................',
                 '................',
                 '................'], {'G': '#5a6a7a', 'W': '#e8eef7', 'R': '#e04b4b'}),

    'apple': (['................',
               '.......GG.......',
               '......GG........',
               '.....RRRRRR.....',
               '....RRRRRRRR....',
               '...RRRRRRRRRR...',
               '...RRRRRRRRRR...',
               '...RRRRRRRRRR...',
               '...RRRRRRRRRR...',
               '....RRRRRRRR....',
               '.....RRRRRR.....',
               '......RRRR......',
               '................',
               '................',
               '................',
               '................'], {'R': '#d43a3a', 'G': '#5fa84f'}),

    'gear': (['................',
              '.....SS..SS.....',
              '.....SSSSSS.....',
              '...SSSSSSSSSS...',
              '..SSSS....SSSS..',
              '..SSS......SSS..',
              'SSSS........SSSS',
              'SSSS........SSSS',
              '..SSS......SSS..',
              '..SSSS....SSSS..',
              '...SSSSSSSSSS...',
              '.....SSSSSS.....',
              '.....SS..SS.....',
              '................',
              '................',
              '................'], {'S': '#b8c4cc'}),

    'shield': (['................',
                '..SSSSSSSSSSSS..',
                '..SBBBBBBBBBBS..',
                '..SBBBBBBBBBBS..',
                '..SBBBBBBBBBBS..',
                '..SBBBBBBBBBBS..',
                '..SBBBBBBBBBBS..',
                '...SBBBBBBBBS...',
                '...SBBBBBBBBS...',
                '....SBBBBBBS....',
                '.....SBBBBS.....',
                '......SBBS......',
                '.......SS.......',
                '................',
                '................',
                '................'], {'S': '#c9a233', 'B': '#3a6ea8'}),

    'book': (['................',
              '..PPPPPPPPPPPP..',
              '..PBBBBBBBBBBP..',
              '..PBBBBBBBBBBP..',
              '..PBBYYYYYYBBP..',
              '..PBBBBBBBBBBP..',
              '..PBBYYYYBBBBP..',
              '..PBBBBBBBBBBP..',
              '..PBBYYYYYYBBP..',
              '..PBBBBBBBBBBP..',
              '..PBBBBBBBBBBP..',
              '..PPPPPPPPPPPP..',
              '................',
              '................',
              '................',
              '................'], {'P': '#8a2a8a', 'B': '#c9a8e8', 'Y': '#ffe680'}),

    'search': (['................',
                '....WWWWWW......',
                '...W......W.....',
                '..W........W....',
                '..W........W....',
                '..W........W....',
                '..W........W....',
                '...W......W.....',
                '....WWWWWW......',
                '.........WW.....',
                '..........WW....',
                '...........WW...',
                '............WW..',
                '.............WW.',
                '................',
                '................'], {'W': '#c9d3c4'}),

    'home': (['................',
              '.......RR.......',
              '......RRRR......',
              '.....RRRRRR.....',
              '....RRRRRRRR....',
              '...RRRRRRRRRR...',
              '..RRRRRRRRRRRR..',
              '.RRRRRRRRRRRRRR.',
              '...WWWWWWWWWW...',
              '...WWWWWWWWWW...',
              '...WWWDDDDWWW...',
              '...WWWDDDDWWW...',
              '...WWWDDDDWWW...',
              '...WWWWWWWWWW...',
              '................',
              '................'], {'R': '#c0503a', 'W': '#d8cbb0', 'D': '#6b4f2a'}),

    'sit': (['................',
             '...WWWWWWWWWW...',
             '...WWWWWWWWWW...',
             '...WWWWWWWWWW...',
             '...WWWWWWWWWW...',
             '...WWWWWWWWWW...',
             '...WWWWWWWWWW...',
             '...WWWWWWWWWW...',
             '...WW......WW...',
             '...WW......WW...',
             '...WW......WW...',
             '...WW......WW...',
             '................',
             '................',
             '................',
             '................'], {'W': '#b08b52'}),

    'send': (['................',
              '..WWWWWWWWWWWW..',
              '..WWWWWWWWWWW...',
              '..WWWWWWWWWW....',
              '..WWWWWWWWW.....',
              '..WWWWWWWW......',
              '..WWWWWWW.......',
              '..WWWWWW........',
              '..WWWWW.........',
              '..WWWW..........',
              '..WWW...........',
              '..WW............',
              '..W.............',
              '................',
              '................',
              '................'], {'W': '#e8eef7'}),

    'chat': (['................',
              '..WWWWWWWWWWWW..',
              '..WWWWWWWWWWWW..',
              '..WWDDWWDDWWWW..',
              '..WWDDWWDDWWWW..',
              '..WWWWWWWWWWWW..',
              '..WWDDDDDDWWWW..',
              '..WWWWWWWWWWWW..',
              '..WWWWWWWWWWWW..',
              '...WWWWWWWWWW...',
              '....WWWWWW......',
              '.....WWW........',
              '......W.........',
              '................',
              '................',
              '................'], {'W': '#e8eef7', 'D': '#3a4a5a'}),

    'farm': (['................',
              '...SSSSSSSS.....',
              '..SSSSSSSSSS....',
              '..SS......SS....',
              '..........SS....',
              '.........BB.....',
              '........BB......',
              '.......BB.......',
              '......BB........',
              '.....BB.........',
              '....BB..........',
              '...BB...........',
              '..BB............',
              '................',
              '................',
              '................'], {'S': '#b8c4cc', 'B': '#8a6a3c'}),

    'rpg': (['................',
             '..DD........SS..',
             '..DDD......SSS..',
             '...DDD....SSS...',
             '....DDD..SSS....',
             '.....DDDDDD.....',
             '......DDDD......',
             '.....DDDDDD.....',
             '....DDD..DDD....',
             '...DDD....DDD...',
             '..DDD......DDD..',
             '..DD........DD..',
             '................',
             '................',
             '................',
             '................'], {'D': '#5fe0d8', 'S': '#c9a233'}),

    'target': (['................',
                '......RRRR......',
                '.....R....R.....',
                '....R..RR..R....',
                '...R..R..R..R...',
                '...R.R....R.R...',
                '...R.R....R.R...',
                '...R..R..R..R...',
                '....R..RR..R....',
                '.....R....R.....',
                '......RRRR......',
                '................',
                '................',
                '................',
                '................',
                '................'], {'R': '#e06a6a'}),

    'logout': (['................',
                '..WWWWWWWW......',
                '..WBBBBBBW......',
                '..WBBBBBBW..AA..',
                '..WBBBBBBW.AAA..',
                '..WBBBBBBWAAAA..',
                '..WBBBBBBW.AAA..',
                '..WBBBBBBW..AA..',
                '..WBBBBBBW......',
                '..WBBBBBBW......',
                '..WWWWWWWW......',
                '................',
                '................',
                '................',
                '................',
                '................'], {'W': '#8a6a3c', 'B': '#3a4a5a', 'A': '#e06a6a'}),

    'bot': (['................',
             '.....SSSSSS.....',
             '....SSSSSSSS....',
             '....SFFFFFFS....',
             '....SFDFFDFS....',
             '....SFFFFFFS....',
             '....SSFFFFSS....',
             '.....GGGGGG.....',
             '....GGGGGGGG....',
             '...GGGGGGGGGG...',
             '...GGGGGGGGGG...',
             '...GGGGGGGGGG...',
             '....GG....GG....',
             '....GG....GG....',
             '................',
             '................'], {'S': '#6b4f2a', 'F': '#e8b98a', 'D': '#2a2a2a', 'G': '#4a7fd4'}),

    'all': (['................',
             '...SSSS..SSSS...',
             '..SFFFFSSFFFFS..',
             '..SFDFFSSFDFFS..',
             '..SFFFFSSFFFFS..',
             '...GGGG..GGGG...',
             '..GGGGGGGGGGGG..',
             '..GGGGGGGGGGGG..',
             '..GGGGGGGGGGGG..',
             '...GGGG..GGGG...',
             '...GGGG..GGGG...',
             '................',
             '................',
             '................',
             '................',
             '................'], {'S': '#6b4f2a', 'F': '#e8b98a', 'D': '#2a2a2a', 'G': '#4a7fd4'}),

    'check': (['................',
               '................',
               '............GG..',
               '...........GGG..',
               '..........GGG...',
               '.........GGG....',
               '..GG....GGG.....',
               '..GGG..GGG......',
               '...GGGGGG.......',
               '....GGGG........',
               '.....GG.........',
               '................',
               '................',
               '................',
               '................',
               '................'], {'G': '#8ee06a'}),

    'warning': (['................',
                 '.......YY.......',
                 '......YYYY......',
                 '......YDDY......',
                 '.....YYDDYY.....',
                 '.....YYDDYY.....',
                 '....YYYDDYYY....',
                 '....YYYDDYYY....',
                 '...YYYYDDYYYY...',
                 '...YYYYYYYYYY...',
                 '..YYYYYDDYYYYY..',
                 '..YYYYYDDYYYYY..',
                 '.YYYYYYYYYYYYYY.',
                 '................',
                 '................',
                 '................'], {'Y': '#ffd94a', 'D': '#3a2a10'}),

    'info': (['................',
              '.....BBBBBB.....',
              '...BBBBBBBBBB...',
              '..BBBBWWWWBBBB..',
              '..BBBBWWWWBBBB..',
              '..BBBBBBBBBBBB..',
              '..BBBBWWWWBBBB..',
              '..BBBBWWWWBBBB..',
              '..BBBBWWWWBBBB..',
              '..BBBBWWWWBBBB..',
              '...BBBBBBBBBB...',
              '.....BBBBBB.....',
              '................',
              '................',
              '................',
              '................'], {'B': '#3a7cc4', 'W': '#e8eef7'}),

    # --- Kỹ năng: 4 rune phép + vòng xoay chu kỳ ---
    'skill-1': (['................',
                 '.......AA.......',
                 '......AAAA......',
                 '.....AA..AA.....',
                 '....AA....AA....',
                 '...AA......AA...',
                 '..AAAAAAAAAAAA..',
                 '..AA........AA..',
                 '..AA........AA..',
                 '..AA........AA..',
                 '..AA........AA..',
                 '..AAAAAAAAAAAA..',
                 '................',
                 '................',
                 '................',
                 '................'], {'A': '#b48ae0'}),

    'skill-2': (['................',
                 '......AAAA......',
                 '.....AAAAAA.....',
                 '....AA....AA....',
                 '...AA......AA...',
                 '..AA........AA..',
                 '..AA........AA..',
                 '..AA........AA..',
                 '..AA........AA..',
                 '...AA......AA...',
                 '....AA....AA....',
                 '.....AAAAAA.....',
                 '......AAAA......',
                 '................',
                 '................',
                 '................'], {'A': '#8a6ad0'}),

    'skill-3': (['................',
                 '.......AA.......',
                 '......AAAA......',
                 '.....AAAAAA.....',
                 '....AA.AA.AA....',
                 '...AA..AA..AA...',
                 '..AA...AA...AA..',
                 '..AA...AA...AA..',
                 '..AA...AA...AA..',
                 '...AA..AA..AA...',
                 '....AA.AA.AA....',
                 '.....AAAAAA.....',
                 '......AAAA......',
                 '.......AA.......',
                 '................',
                 '................'], {'A': '#6a4aa0'}),

    'skill-4': (['................',
                 '..AA........AA..',
                 '..AAA......AAA..',
                 '..AAAA....AAAA..',
                 '..AAAAA..AAAAA..',
                 '..AA.AAAAAA.AA..',
                 '..AA..AAAA..AA..',
                 '..AA...AA...AA..',
                 '..AA...AA...AA..',
                 '..AA..AAAA..AA..',
                 '..AA.AAAAAA.AA..',
                 '..AAAAA..AAAAA..',
                 '..AAAA....AAAA..',
                 '..AAA......AAA..',
                 '..AA........AA..',
                 '................'], {'A': '#cba0f4'}),

    'cycle': (['................',
               '....AAAAAA......',
               '...AA....AA.....',
               '..AA......AA....',
               '..AA.......A....',
               '..AA............',
               '..AA............',
               '..AA............',
               '..AA............',
               '..AA.......A....',
               '..AA......AA....',
               '...AA....AA.....',
               '....AAAAAA......',
               '................',
               '................',
               '................'], {'A': '#6fe0d8'}),
}


def make_icons():
    made = []
    for name, (rows, palette) in ICONS.items():
        pal = {k: hexc(v) for k, v in palette.items()}
        made.append(icon(name, rows, pal))
    return made


def make_logo():
    """Logo 512x512 kiểu khối đất Minecraft có chữ D pixel."""
    size = 512
    img = Image.new('RGBA', (size, size), hexc('#101820'))
    px = img.load()
    rnd = random.Random(99)
    for y in range(size):
        for x in range(size):
            px[x, y] = hexc(rnd.choice(['#1a2430', '#16202a', '#1e2a36']))
    cell = 32
    for gy in range(4, 12):
        for gx in range(4, 12):
            base = '#6aa84f' if gy < 6 else '#866043'
            variants = ['#5f9c46', '#77b559', '#548c3d'] if gy < 6 else ['#7a5639', '#8f6a4a', '#6f4e33']
            for y in range(gy * cell, (gy + 1) * cell):
                for x in range(gx * cell, (gx + 1) * cell):
                    px[x, y] = hexc(rnd.choice(variants) if rnd.random() < 0.6 else base)
    for i in range(4 * cell, 12 * cell):
        px[i, 4 * cell] = hexc('#3a2a1b')
        px[i, 12 * cell - 1] = hexc('#3a2a1b')
        px[4 * cell, i] = hexc('#3a2a1b')
        px[12 * cell - 1, i] = hexc('#3a2a1b')
    letter = [
        '..YYYYYYY...',
        '..YYYYYYYY..',
        '..YYYYYYYYY.',
        '..YYYY.YYYY.',
        '..YYYY..YYY.',
        '..YYYY..YYY.',
        '..YYYY..YYY.',
        '..YYYY.YYYY.',
        '..YYYYYYYYY.',
        '..YYYYYYYY..',
        '..YYYYYYY...',
    ]
    scale = 16
    ox = (size - len(letter[0]) * scale) // 2
    oy = (size - len(letter) * scale) // 2
    for y, row in enumerate(letter):
        for x, ch in enumerate(row):
            if ch != 'Y':
                continue
            for dy in range(scale):
                for dx in range(scale):
                    X, Y = ox + x * scale + dx, oy + y * scale + dy
                    if 0 <= X < size and 0 <= Y < size:
                        px[X, Y] = hexc('#e8c34a')
    return img


def main():
    tex = make_textures()
    ico = make_icons()
    logo = make_logo()
    logo.save(os.path.join(ROOT, 'public', 'icon-512.png'), 'PNG', optimize=True)
    logo.resize((192, 192), Image.NEAREST).save(os.path.join(ROOT, 'public', 'icon-192.png'), 'PNG', optimize=True)
    print(f'textures: {len(tex)}')
    print(f'icons: {len(ico)}')
    print('logo: icon-192.png, icon-512.png')


if __name__ == '__main__':
    main()
