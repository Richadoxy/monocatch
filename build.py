"""Refresh the checked-in, static GitHub Pages files with Python and esbuild 0.25.12.

Edit the HTML outside the two generated blocks, or edit the CSS / JS sources.
Run this script after changes. No build tools are needed on the server.
"""
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
import os
import re
import subprocess

os.chdir(Path(__file__).resolve().parent)
esbuild = os.environ.get('ESBUILD', 'esbuild')


def compile_asset(*args, source=None):
    return subprocess.run(
        [esbuild, '--minify', '--target=es2020', '--charset=utf8', *args],
        input=source, capture_output=False, stdout=subprocess.PIPE,
        check=True, text=True,
    ).stdout.strip()


def update_block(page, tag, content):
    if '</' + tag in content.lower():
        raise ValueError(f'Invalid inline {tag} block')
    html, count = re.subn(f'<{tag}>.*?</{tag}>',
                          lambda _: f'<{tag}>{content}</{tag}>', page,
                          count=1, flags=re.S)
    if count != 1:
        raise ValueError(f'Missing {tag} block')
    return html


def build():
    scene = compile_asset('viewer/viewer.js', '--bundle', '--format=esm',
                          '--legal-comments=inline')
    # The library embeds unminified GLSL strings with trailing indentation.
    scene = '\n'.join(line.rstrip() for line in scene.split('\n'))
    Path('viewer/scene.min.js').write_text(scene + '\n')
    revision = sha256(scene.encode()).hexdigest()[:12]

    entry = """import {createViewer as createProjection} from './viewer/flat.js'
import replayCatalog from './viewer/catalog.json'
import {createViewer as createFastViewer} from './viewer/fast.js'
import quickIcons from './viewer/lite/icons.json'
import {decodeRuns,decodeThrow} from './viewer/runs.js'
import {decodeReplay} from './viewer/mesh.js'
"""
    lite = Path('viewer/lite')
    robot = (lite / 'robot.pack').read_bytes()
    (lite / 'start.pack').write_bytes(
        (4 + len(robot)).to_bytes(4, 'little') + robot + (lite / 'A01.mco').read_bytes())
    # Start playback from the page itself, even while WebGL streams in.
    packet = Path('viewer/throws/A01-3.mct').read_bytes()
    entry += "const firstThrow='" + b64encode(packet).decode() + "'\n"
    entry += '\n;\n'.join(Path(p).read_text() for p in [
        'app.js', 'method.js', 'height.js', 'replay.js'
    ])
    entry = entry.replace('./viewer/scene.min.js', './viewer/scene.min.js?v=' + revision)
    script = compile_asset('--bundle', '--format=iife', '--external:./viewer/scene.min.js*',
                           source=entry)
    page = Path('index.html')
    html = update_block(page.read_text(), 'style', compile_asset('site.css'))
    page.write_text(update_block(html, 'script', script))


if __name__ == '__main__':
    build()
