"""Check same-host anchors and shortest paths in a static export before deployment."""
import json
import sys
from collections import deque
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, unquote
from xml.etree import ElementTree

ORIGIN = 'https://wecare.digital'


class Anchors(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = set()

    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            href = dict(attrs).get('href')
            if href:
                self.links.add(href)


def audit(root, pages):
    root = root.resolve()
    graph = {}
    failures = []
    for page in sorted(pages):
        source = root / page.strip('/') / 'index.html'
        if not source.is_file():
            failures.append(f'Missing export {page}')
            continue
        parser = Anchors()
        parser.feed(source.read_text(encoding='utf-8'))
        graph[page] = set()
        for href in sorted(parser.links):
            target = urlsplit(urljoin(ORIGIN + page, href))
            if target.hostname != 'wecare.digital':
                continue
            path = unquote(target.path)
            if path.startswith('/api/'):
                continue
            # Authenticated file delivery is served by a handler outside the export.
            if path == '/get/secure/d/public/nano-climate/historical-report-sample.html':
                continue
            file = (root / path.lstrip('/')).resolve()
            if root not in file.parents and root != file:
                failures.append(f'Invalid destination from {page}')
                continue
            if file.is_dir():
                file = file / 'index.html'
            if not file.is_file():
                failures.append(f'Broken link {page} -> {path}')
            canonical = path.rstrip('/') + '/'
            if canonical in pages:
                graph[page].add(canonical)
    depth = {'/': 0}
    queue = deque(['/'])
    while queue:
        current = queue.popleft()
        for child in graph.get(current, ()):
            if child not in depth:
                depth[child] = depth[current] + 1
                queue.append(child)
    for page in sorted(pages):
        if page not in depth:
            failures.append(f'Unreachable {page}')
        elif depth[page] > 2:
            failures.append(f'Too deep ({depth[page]} links) {page}')
    return failures


if __name__ == '__main__':
    export = Path(sys.argv[1] if len(sys.argv) > 1 else 'out')
    sitemap = ElementTree.parse(export / 'sitemap.xml')
    routes = {urlsplit(loc.text).path for loc in sitemap.findall('.//{*}loc')}
    if '/' not in routes or '/blog/' not in routes:
        sys.exit('Missing Home or Blog in sitemap')
    guides = Path(__file__).resolve().parents[1] / 'src/content/visaProducts.json'
    routes.update(row['path'] for row in json.loads(guides.read_text(encoding='utf-8')))
    errors = audit(export, routes)
    if errors:
        sys.exit('\n'.join(errors[:30]) + f'\n{len(errors)} navigation failures')
    print(f'Checked HTML links on {len(routes)} public pages. Maximum permitted depth: 2.')
