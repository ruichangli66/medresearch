# -*- coding: utf-8 -*-
"""生成 MedResearch AI 桌面应用图标：青绿渐变圆角底 + 白色心电/研究折线。
输出：build/icon.ico（多尺寸）与 build/icon.png（256 预览）。
"""
from PIL import Image, ImageDraw
import math
import os

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
S = 1024  # 超采样画布


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def make_base(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    # 竖向渐变（品牌色 #2fb8a6 -> #147a6e）
    top = (47, 184, 166)
    bottom = (20, 122, 110)
    grad = Image.new("RGBA", (1, size))
    for y in range(size):
        grad.putpixel((0, y), lerp(top, bottom, y / max(1, size - 1)) + (255,))
    grad = grad.resize((size, size))

    # 圆角矩形遮罩（半径约 22%）
    radius = int(size * 0.22)
    mask = Image.new("L", (size, size), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)

    img.paste(grad, (0, 0), mask)

    # 白色心电折线（研究/生命体征意象），带圆角连接
    draw = ImageDraw.Draw(img)
    # 折线点（归一化坐标）：平线 -> 小峰 -> 主峰 -> 平线
    pts_norm = [
        (0.16, 0.56),
        (0.34, 0.56),
        (0.42, 0.40),
        (0.50, 0.66),
        (0.58, 0.30),
        (0.66, 0.56),
        (0.84, 0.56),
    ]
    pts = [(int(x * size), int(y * size)) for x, y in pts_norm]
    width = max(6, int(size * 0.055))
    # 底层柔和阴影
    shadow = [(x, y + int(size * 0.012)) for x, y in pts]
    draw.line(shadow, fill=(10, 70, 64, 90), width=width + int(size * 0.02), joint="curve")
    # 主线
    draw.line(pts, fill=(255, 255, 255, 255), width=width, joint="curve")
    # 端点圆头
    r = width // 2
    for x, y in (pts[0], pts[-1]):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, 255))

    # 右上角小加号（科研/AI 意象），白色半透明圆底
    cx, cy, cr = int(size * 0.74), int(size * 0.28), int(size * 0.105)
    draw.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], fill=(255, 255, 255, 235))
    tw = max(5, int(size * 0.028))
    hl = int(cr * 0.55)
    draw.line([cx - hl, cy, cx + hl, cy], fill=(20, 122, 110, 255), width=tw)
    draw.line([cx, cy - hl, cx, cy + hl], fill=(20, 122, 110, 255), width=tw)

    return img


def main():
    base = make_base(S)
    png_path = os.path.join(OUT_DIR, "icon.png")
    base.resize((256, 256), Image.LANCZOS).save(png_path)

    sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    ico_path = os.path.join(OUT_DIR, "icon.ico")
    # Pillow 会从 1024 主图按 sizes 自动缩放并写入多个尺寸（不要用 append_images）
    base.save(ico_path, format="ICO", sizes=sizes)
    print("生成：", png_path)
    print("生成：", ico_path)


if __name__ == "__main__":
    main()
