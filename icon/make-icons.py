# 사용: python3 icon/make-icons.py icon/moduaidesk.png <출력 폴더>
# 출력 폴더의 파일을 개발 소스 packages/desktop/icons/prod, icons/dev 에 복사한 뒤 앱 패치로 내보냅니다.
# (icon.icon 폴더는 Assets/icon.png 만 바꿉니다.) Pillow 와 macOS 의 iconutil 이 필요합니다.
# MoruDesk icon set from the 2048px artwork: the rounded tile cut out of its light background.
import sys, os, subprocess, shutil
from PIL import Image, ImageDraw, ImageFilter
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
W = im.size[0]
lum = im.convert("L")
# Light pixels connected to the border are background (and the soft shadow); the tile and its white "M" are not.
light = lum.point(lambda v: 255 if v >= 150 else 0)
ImageDraw.floodfill(light, (0, 0), 128)
alpha = light.point(lambda v: 0 if v == 128 else 255)
# Soften the cut edge by one pixel.
alpha = alpha.filter(ImageFilter.GaussianBlur(1.0))
tile = im.copy(); tile.putalpha(alpha)
box = alpha.point(lambda v: 255 if v > 128 else 0).getbbox()
tile = tile.crop(box)
side = max(tile.size)
print("tile box", box, "side", side)

def framed(scale):
    """The tile centred on a transparent square, taking `scale` of its width."""
    n = 1024
    t = tile.resize((round(n * scale), round(n * scale)), Image.LANCZOS)
    c = Image.new("RGBA", (n, n), (0, 0, 0, 0)); o = (n - t.size[0]) // 2
    c.alpha_composite(t, (o, o)); return c

win = framed(0.96)      # Windows and PNG sizes: the tile nearly fills the square, like the OpenCode set
mac = framed(824 / 1024)  # macOS icon grid: 824 of 1024, room for the system shadow

def save(img, size, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.resize((size, size), Image.LANCZOS).save(path)

for name, size in [("32x32.png",32),("64x64.png",64),("128x128.png",128),("128x128@2x.png",256),("icon.png",512),
                   ("Square30x30Logo.png",30),("Square44x44Logo.png",44),("Square71x71Logo.png",71),("Square89x89Logo.png",89),
                   ("Square107x107Logo.png",107),("Square142x142Logo.png",142),("Square150x150Logo.png",150),
                   ("Square284x284Logo.png",284),("Square310x310Logo.png",310),("StoreLogo.png",50)]:
    save(win, size, f"{out}/{name}")
win.resize((256,256), Image.LANCZOS).save(f"{out}/icon.ico", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(256,256)])

iconset = f"{out}/../icon.iconset"; shutil.rmtree(iconset, ignore_errors=True); os.makedirs(iconset)
for s in [16, 32, 128, 256, 512]:
    save(mac, s, f"{iconset}/icon_{s}x{s}.png"); save(mac, s*2, f"{iconset}/icon_{s}x{s}@2x.png")
subprocess.run(["iconutil", "-c", "icns", iconset, "-o", f"{out}/icon.icns"], check=True)
save(mac, 256, f"{out}/dock.png")

# Icon Composer layer: a full-bleed square that macOS masks itself. The tile without its outline ring and corners.
inset = round(side * 0.06)
core = tile.crop((inset, inset, tile.size[0] - inset, tile.size[1] - inset)).resize((1024, 1024), Image.LANCZOS)
bg = Image.new("RGBA", (1024, 1024), core.getpixel((512, 40))[:3] + (255,))
bg.alpha_composite(core)
os.makedirs(f"{out}/icon.icon/Assets", exist_ok=True)
bg.save(f"{out}/icon.icon/Assets/icon.png")
print("done")
