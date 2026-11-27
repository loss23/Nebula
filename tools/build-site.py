"""Build website/index.html: one self-contained page with the game catalog, screenshots and the
engine's renderer + avatar code inlined (the site draws characters with the same engine).

Usage: python3 tools/build-site.py   (run tools/shoot.mjs first to refresh screenshots)
"""
import base64
import io
import json
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
games_dir = os.path.join(ROOT, 'engine', 'games')
shots = os.path.join(ROOT, 'shots')
js = os.path.join(ROOT, 'engine', 'renderer', 'js')

CONFIG = {
    'windowsDownload': 'https://github.com/loss23/Nebula/raw/refs/heads/main/NebulaPlayer-Setup-0.1.0.exe',
}


def data_img(path, size, quality=None):
    im = Image.open(path).convert('RGB').resize(size, Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=quality or 82, optimize=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()


catalog = []
for meta in json.load(open(os.path.join(games_dir, 'index.json'))):
    g = json.load(open(os.path.join(games_dir, meta['id'], 'game.json')))
    phys = g.get('physics', {})
    shot = os.path.join(shots, g['id'] + '-thumb.png')
    catalog.append({
        'id': g['id'], 'title': g['title'], 'author': g['author'], 'genre': g['genre'],
        'difficulty': g.get('difficulty', 1), 'blurb': g['blurb'], 'mode': g.get('mode', 'race'), 'goal': g.get('goal'),
        'checkpoints': sum(1 for p in g['parts'] if p['type'] == 'checkpoint'),
        'doubleJump': bool(phys.get('doubleJump')),
        'img': data_img(shot, (384, 216)),
        'hero': data_img(shot, (960, 540), 85),
    })

engine = '\n'.join(open(os.path.join(js, f)).read() for f in ['math.js', 'items.js', 'gfx.js', 'avatar.js'])
engine = engine.replace('</script', '<\\/script')
tpl = open(os.path.join(ROOT, 'website', 'src', 'template.html')).read()
html = (tpl.replace('/*__GAMES__*/[]', json.dumps(catalog))
           .replace('/*__CONFIG__*/{}', json.dumps(CONFIG))
           .replace('/*__ENGINE__*/', engine))
out = os.path.join(ROOT, 'website', 'index.html')
open(out, 'w').write(html)
print('wrote', out, round(len(html) / 1024), 'KB')
