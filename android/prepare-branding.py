"""Snapshot the current uploaded web branding into native build resources."""
import io
import json
import re
import sys
from pathlib import Path
from urllib.parse import urljoin
from urllib.request import urlopen
from xml.sax.saxutils import escape
from PIL import Image, ImageOps

base, output, host = sys.argv[1:]
out = Path(output)
with urlopen(base.rstrip('/') + '/api/public/manifest', timeout=30) as response:
    manifest = json.load(response)
icons = manifest.get('icons', [])
if not icons:
    raise ValueError('The current app manifest has no icon')
with urlopen(urljoin(base, icons[0]['src']), timeout=30) as response:
    image = Image.open(io.BytesIO(response.read())).convert('RGBA')
for density, size in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
    folder = out / 'res' / ('mipmap-' + density)
    folder.mkdir(parents=True, exist_ok=True)
    ImageOps.fit(image, (size, size), method=Image.Resampling.LANCZOS).save(folder / 'ic_launcher.png')
values = out / 'values'
values.mkdir(parents=True, exist_ok=True)
name = escape(manifest['name']).replace("'", "\\'").replace('"', '\\"')
(values / 'strings.xml').write_text('<resources><string name="app_name">' + name + '</string></resources>')
colors = [manifest.get('theme_color', '#000000'), manifest.get('background_color', '#000000')]
if not all(re.fullmatch(r'#[0-9a-fA-F]{6}', color) for color in colors):
    raise ValueError('Invalid manifest colors')
gen = out / 'gen' / 'app' / 'tradesim' / 'five'
gen.mkdir(parents=True, exist_ok=True)
(gen / 'BuildConfig.java').write_text('package app.tradesim.five;\nfinal class BuildConfig { static final String HOST = ' + json.dumps(host) + '; static final String THEME_COLOR = ' + json.dumps(colors[0]) + '; static final String BACKGROUND_COLOR = ' + json.dumps(colors[1]) + '; }\n')
print('Prepared current Settings icon and name for the Android launcher')