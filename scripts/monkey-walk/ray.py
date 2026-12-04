# Casts vertical rays through monkey_temple.glb in headless Chromium (three.js) and dumps the hit columns.
# Serve the repo root first (e.g. `python3 -m http.server 8765`) so ray.html and /public/models/ are reachable.
import json
from playwright.sync_api import sync_playwright
CELL, R = 1.0, 100
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page()
    pg.goto('http://localhost:8765/scripts/monkey-walk/ray.html'); pg.wait_for_function('window.ready===true', timeout=120000)
    info = pg.evaluate('window.info'); N = int(2 * R / CELL); cols = []
    for r0 in range(0, N, 10):
        cols.extend(pg.evaluate(f'window.cast({-R},{-R + r0 * CELL},{R},{-R + (r0 + 10) * CELL},{CELL})'))
    json.dump({'info': info, 'N': N, 'R': R, 'CELL': CELL, 'cols': cols}, open('scripts/monkey-walk/cols.json', 'w'))
    b.close()
