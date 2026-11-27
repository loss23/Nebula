"""Build website/index.html: one self-contained page with the game catalog, screenshots and pixel font inlined.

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


def data_png(path, size):
    im = Image.open(path).convert('RGB').resize(size, Image.NEAREST)
    buf = io.BytesIO()
    im.save(buf, 'PNG', optimize=True)
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


catalog = []
for meta in json.load(open(os.path.join(games_dir, 'index.json'))):
    g = json.load(open(os.path.join(games_dir, meta['id'], 'game.json')))
    phys = g.get('physics', {})
    shot = os.path.join(shots, g['id'] + '-thumb.png')
    catalog.append({
        'id': g['id'], 'title': g['title'], 'author': g['author'], 'genre': g['genre'],
        'difficulty': g.get('difficulty', 1), 'blurb': g['blurb'],
        'parts': len(g['parts']), 'checkpoints': sum(1 for p in g['parts'] if p['type'] == 'checkpoint'),
        'lowGravity': phys.get('gravity', 42) < 30, 'doubleJump': bool(phys.get('doubleJump')),
        'img': data_png(shot, (427, 240)),   # the engine's native resolution: pixels stay square
        'hero': data_png(shot, (854, 480)),
    })

font = base64.b64encode(open(os.path.join(ROOT, 'engine', 'renderer', 'fonts', 'NebulaPixel.ttf'), 'rb').read()).decode()
tpl = open(os.path.join(ROOT, 'website', 'src', 'template.html')).read()
html = tpl.replace('/*__DATA__*/[]', json.dumps(catalog)).replace('__FONT__', font)
out = os.path.join(ROOT, 'website', 'index.html')
open(out, 'w').write(html)
print('wrote', out, round(len(html) / 1024), 'KB')
