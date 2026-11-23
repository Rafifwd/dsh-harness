#!/usr/bin/env python3
"""Generate an SVG asset from a text prompt, then verify it renders.

The point is not "ask a model for SVG". It is to guarantee the file that lands
in your repo is *valid SVG that actually rasterises*. Models emit markdown
fences, stray prose, raster data URIs, and unclosed tags often enough that an
unvalidated pipeline produces broken assets silently.

Pipeline: prompt -> model -> extract SVG -> parse XML -> (optional) render PNG.
Exit 0 only when the result is valid and renderable.

Usage:
    source ~/.config/secrets/ai.env
    python3 scripts/svg-asset.py --prompt prompt.txt --out icon.svg [--png icon.png]
    python3 scripts/svg-asset.py --prompt prompt.txt --out icon.svg --model ocp/mimo-v2.6-flash --png icon.png
"""
import argparse
import json
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

GATEWAY = 'http://127.0.0.1:20128/v1/chat/completions'
DEFAULT_MODEL = 'hive/deepseek-ai/deepseek-v4.1-flash-1017'
FENCE = re.compile(r'^\s*```[a-zA-Z]*\s*\n(.*?)\n```\s*$', re.S)
SVG_START = re.compile(r'<svg\b', re.I)


def call_model(model: str, prompt: str, max_tokens: int = 2000, timeout: int = 180) -> str:
    token = os.environ.get('NINEROUTER_API_KEY', '')
    if not token:
        sys.exit('NINEROUTER_API_KEY not set; run: source ~/.config/secrets/ai.env')
    payload = json.dumps({
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": max_tokens,
    })
    result = subprocess.run(
        ['curl', '-s', '-m', str(timeout), '-X', 'POST', GATEWAY,
         '-H', 'Content-Type: application/json',
         '-H', f'Authorization: Bearer {token}', '-d', payload],
        capture_output=True, text=True, timeout=timeout + 20,
    )
    raw = result.stdout.strip()
    try:
        data = json.loads(raw.replace('data: [DONE]', '').strip().split('\n\n')[0])
    except ValueError:
        text = ''
        for line in raw.splitlines():
            if line.strip().startswith('data: '):
                try:
                    event = json.loads(line[6:])
                except ValueError:
                    continue
                for choice in event.get('choices', []):
                    text += choice.get('delta', {}).get('content', '') or ''
        return text
    if 'error' in data:
        sys.exit(f'model error: {str(data["error"])[:300]}')
    return data['choices'][0]['message'].get('content') or ''


def extract_svg(text: str) -> str:
    """Pull the SVG document out of whatever wrapper the model added."""
    if not text.strip():
        sys.exit('empty model response')
    fenced = FENCE.match(text)
    if fenced:
        text = fenced.group(1)
    start = SVG_START.search(text)
    if not start:
        sys.exit('no <svg> element in the response')
    body = text[start.start():]
    end = body.rfind('</svg>')
    if end < 0:
        sys.exit('unclosed <svg>: refusing to write a broken asset')
    body = body[:end + len('</svg>')]

    # A raster data-URI inside "SVG" is a PNG wearing a vector costume: it will
    # not scale, and it silently defeats the point of asking for SVG.
    if re.search(r'<image[^>]+href="data:image/(png|jpeg)', body, re.I):
        sys.exit('response embeds a raster image; that is not a real vector asset')
    if re.search(r'<script\b', body, re.I):
        sys.exit('response contains <script>; refusing to write executable SVG')
    return body


def notes(svg: str) -> list[str]:
    """Non-fatal observations worth surfacing before the asset is committed."""
    out = []
    if 'currentColor' in svg:
        out.append('uses currentColor: inherits the parent colour in HTML, but a '
                   'standalone render falls back to black — check both.')
    root = ET.fromstring(svg)
    if not root.get('width') or not root.get('height'):
        out.append('no width/height: fine for HTML/CSS use, some raster tools '
                   'need an explicit size.')
    if re.search(r'font-family|<text\b', svg, re.I):
        out.append('contains <text>: text is not outlined, so it depends on the '
                   'viewer having that font. Convert to paths for portability.')
    return out


def validate(svg: str) -> None:
    try:
        root = ET.fromstring(svg)
    except ET.ParseError as err:
        sys.exit(f'invalid SVG XML: {err}')
    if not root.tag.endswith('svg'):
        sys.exit(f'root element is {root.tag}, not <svg>')
    if not root.get('viewBox') and not (root.get('width') and root.get('height')):
        sys.exit('SVG has neither viewBox nor width/height: it cannot scale predictably')


def render(svg_path: str, png_path: str, width: int) -> None:
    """Rasterise for visual checking.

    Two details that quietly produce useless previews:
      * `currentColor` has no context in a standalone file, so it resolves to
        black/white; substitute a concrete colour before exporting.
      * a straight PNG export keeps an alpha channel, and many viewers composite
        it over grey, which makes a thin stroke icon look like a solid blob.
        Flatten onto white so what you see matches what you ship.
    """
    if subprocess.run(['which', 'inkscape'], capture_output=True).returncode != 0:
        print('warn: inkscape not found; skipping render verification', file=sys.stderr)
        return

    tmp = png_path + '.tmp.svg'
    try:
        markup = open(svg_path, encoding='utf-8').read()
        if 'currentColor' in markup:
            markup = markup.replace('currentColor', '#0369a1')
        with open(tmp, 'w', encoding='utf-8') as fh:
            fh.write(markup)
        result = subprocess.run(
            ['inkscape', tmp, '--export-type=png',
             f'--export-filename={png_path}', f'--export-width={width}'],
            capture_output=True, text=True, timeout=120,
        )
        if not os.path.exists(png_path) or os.path.getsize(png_path) == 0:
            sys.exit(f'render failed: {result.stderr[-300:]}')
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--prompt', required=True, help='file containing the asset brief')
    ap.add_argument('--out', required=True, help='output .svg path')
    ap.add_argument('--png', help='also render to this .png path')
    ap.add_argument('--png-width', type=int, default=512)
    ap.add_argument('--model', default=DEFAULT_MODEL)
    ap.add_argument('--max-tokens', type=int, default=2000)
    args = ap.parse_args()

    brief = open(args.prompt, encoding='utf-8').read()
    reply = call_model(args.model, brief, args.max_tokens)
    svg = extract_svg(reply)
    validate(svg)

    with open(args.out, 'w', encoding='utf-8') as fh:
        fh.write(svg)
    print(f'wrote {args.out} ({len(svg)} bytes, model={args.model})')
    for note in notes(svg):
        print(f'note: {note}')

    if args.png:
        render(args.out, args.png, args.png_width)
        print(f'rendered {args.png} ({os.path.getsize(args.png)} bytes)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
