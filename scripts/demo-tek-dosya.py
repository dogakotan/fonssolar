"""dist-demo'yu tek HTML dosyasına gömer: python3 scripts/demo-tek-dosya.py cikti.html"""
import base64
import re
import sys
from pathlib import Path

src = Path(__file__).resolve().parent.parent / 'dist-demo'
html, js, css = ((src / n).read_text(encoding='utf8') for n in ('index.html', 'app.js', 'style.css'))
logo = 'data:image/jpeg;base64,' + base64.b64encode((src / 'images/fons-logo.jpeg').read_bytes()).decode()
js = js.replace('images/fons-logo.jpeg', logo).replace('</script', '<\\/script').replace('<!--', '<\\!--')
css = re.sub(r'url\([^)]*solar-bg[^)]*\)', 'none', css)
html = re.sub(r'<script type="module"[^>]*></script>', '', html)
html = re.sub(r'<link rel="stylesheet"[^>]*>', lambda _: f'<style>{css}</style>', html)
html = html.replace('</body>', f'<script type="module">{js}</script></body>')
Path(sys.argv[1]).write_text(html, encoding='utf8')
