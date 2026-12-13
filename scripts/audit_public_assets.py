#!/usr/bin/env python3
"""Offline performance inventory for a revision-pinned public Next export.

Measures unique HTML-declared static assets, not network transfers or executed
JavaScript. Gzip sizes are deterministic estimates, not CDN response sizes.
Never fetch URLs, run application code, or read authenticated customer data.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree
from public_build_evidence import verify_evidence

ORIGIN = 'https://wecare.digital'
SCHEMA = 2
# Exact, public brand-image paths served by the existing Amplify /get/ rewrite.
# Confirmed in the media origin; this offline audit does not test delivery.
ROUTED_IMAGES = frozenset({
    '/get/o/stream/media/m/wecaredigital-192-v1.svg',
    '/get/o/stream/media/m/wecaredigital.png',
})
EXTRA_ROUTES = ('/get-kosh/', '/udyam-bids/', '/auth/', '/checkout/',
                '/checkout/status/', '/checkout/success/',
                '/orders/request/', '/vault/')
KINDS = ('javascript', 'css', 'font', 'image', 'other')
SHA = re.compile(r'[0-9a-f]{40}\Z')


def route_path(path):
    if not isinstance(path, str) or not re.fullmatch(r'/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-]*', path):
        raise ValueError('Invalid public route: ' + str(path))
    return path.rstrip('/') + '/'


def within(root, name):
    decoded = unquote(name)
    if not decoded.startswith('/') or '\\' in decoded or '\x00' in decoded or any(p in ('.', '..') for p in decoded.split('/')):
        raise ValueError('Unsafe static export path')
    target = (root / decoded.lstrip('/')).resolve(strict=True)
    if not target.is_relative_to(root) or not target.is_file():
        raise ValueError('Static file is missing or escapes export')
    return target


def size_of(data):
    return {'bytes': len(data), 'gzipBytes': len(gzip.compress(data, compresslevel=9, mtime=0))}


class InitialHTML(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.refs = []
        self.next_data = []
        self.in_next_data = False
        self.next_count = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'script':
            self.in_next_data = a.get('id') == '__NEXT_DATA__'
            if self.in_next_data:
                self.next_count += 1
            if a.get('src'):
                self.refs.append(('javascript', a['src']))
        if tag == 'link' and a.get('href'):
            rel = set((a.get('rel') or '').lower().split())
            kind = None
            if 'stylesheet' in rel:
                kind = 'css'
            elif 'modulepreload' in rel:
                kind = 'javascript'
            elif 'preload' in rel:
                kind = {'script': 'javascript', 'style': 'css', 'font': 'font', 'image': 'image'}.get(a.get('as'), 'other')
            if kind:
                self.refs.append((kind, a['href']))

    def handle_data(self, data):
        if self.in_next_data:
            self.next_data.append(data)

    def handle_endtag(self, tag):
        if tag == 'script':
            self.in_next_data = False


def inventory(root, config):
    routes = list(dict.fromkeys([route_path(p['path']) for p in config['pages']] + list(EXTRA_ROUTES)))
    samples = {}
    sitemap = ElementTree.parse(within(root, '/sitemap.xml'))
    for node in sitemap.iter():
        if node.tag.rsplit('}', 1)[-1] != 'loc' or not node.text:
            continue
        u = urlsplit(node.text.strip())
        if (u.scheme, u.netloc) != ('https', 'wecare.digital') or u.query or u.fragment:
            continue
        try:
            path = route_path(u.path)
        except ValueError:
            continue
        for kind, pattern in [('article', r'/post/[^/]+/'), ('shopDetail', r'/shop/(?!page/)[^/]+/'),
                              ('blogPage', r'/blog/page/[1-9][0-9]*/'), ('shopPage', r'/shop/page/[1-9][0-9]*/')]:
            if re.fullmatch(pattern, path):
                samples.setdefault(kind, path)
    return list(dict.fromkeys(routes + list(samples.values()))), samples


def audit(root, config, expected, evidence_file):
    root = Path(root).resolve(strict=True)
    if not SHA.fullmatch(expected or ''):
        raise ValueError('Expected a full PUBLIC_QA_REVISION SHA')
    evidence = verify_evidence(root, expected, evidence_file)
    revision = evidence['revision']
    routes, samples = inventory(root, config)
    assets, usage, results, issues = {}, Counter(), [], []
    for route in routes:
        html = within(root, route + 'index.html').read_bytes()
        parser = InitialHTML()
        parser.feed(html.decode('utf-8'))
        parser.close()
        if parser.next_count != 1:
            issues.append(f'{route}: expected one __NEXT_DATA__ block, found {parser.next_count}')
        refs, external, routed, skipped = {}, set(), set(), 0
        for kind, ref in parser.refs:
            u = urlsplit(urljoin(ORIGIN + route, ref))
            if u.scheme not in ('http', 'https'):
                skipped += 1
                continue
            if (u.scheme, u.netloc) != ('https', 'wecare.digital'):
                # Deliberately omit URLs, paths, queries and credentials from evidence.
                external.add((kind, u.scheme + '://' + (u.hostname or '') + (':' + str(u.port) if u.port else '')))
                continue
            # Only exact canonical image paths, never a broad /get/ exemption.
            # A local collision (including a symlink) still needs static validation.
            local = root / u.path.lstrip('/')
            if (kind == 'image' and u.path in ROUTED_IMAGES and not u.query and not u.fragment
                    and not local.exists() and not local.is_symlink()
                    and local.resolve().is_relative_to(root)):
                routed.add(u.path)
                continue
            try:
                file = within(root, u.path)
            except (OSError, ValueError):
                issues.append(f'{route}: missing or unsafe local {kind} reference ({u.path})')
                continue
            key = '/' + file.relative_to(root).as_posix()
            if key in refs and refs[key] != kind:
                issues.append(f'{route}: conflicting asset types for {key}')
            refs[key] = kind
            if key not in assets:
                data = file.read_bytes()
                assets[key] = {'kind': kind, **size_of(data), 'sha256': hashlib.sha256(data).hexdigest()}
            elif assets[key]['kind'] != kind:
                issues.append(f'{route}: inconsistent asset type across routes for {key}')
        usage.update(refs.keys())
        totals = {kind: {'count': 0, 'bytes': 0, 'gzipBytes': 0} for kind in KINDS}
        for key, kind in refs.items():
            totals[kind]['count'] += 1
            for field in ('bytes', 'gzipBytes'):
                totals[kind][field] += assets[key][field]
        results.append({'path': route, 'html': size_of(html),
                        'nextDataBytes': len(''.join(parser.next_data).encode('utf-8')),
                        'initialAssets': totals, 'references': sorted(refs),
                        'externalOrigins': [{'kind': k, 'origin': o} for k, o in sorted(external)],
                        'routedImages': sorted(routed), 'nonHttpReferences': skipped})
    if verify_evidence(root, expected, evidence_file) != evidence:
        raise ValueError('Export evidence changed during measurement')
    return {'schema': SCHEMA, 'revision': revision, 'routes': results, 'sitemapSamples': samples,
            'missingSamples': [k for k in ('article', 'shopDetail', 'blogPage', 'shopPage') if k not in samples],
            'assets': {p: {**a, 'routeCount': usage[p]} for p, a in sorted(assets.items())},
            'issues': issues, 'limitations': ['HTML-declared script, stylesheet and preload references only; no runtime chunk, lazy image or font download inventory.',
                'Gzip estimates use each file separately; not CDN transfer, browser cache or network timing.',
                'External origins are listed but never requested. Public routes and representative sitemap templates only.',
                'Known routed images are listed separately; availability, headers and transfer sizes require live verification.']}


def compare(before, after):
    if before.get('schema') != SCHEMA or after.get('schema') != SCHEMA or before.get('issues') or after.get('issues'):
        raise ValueError('Compare only compatible complete inventories without asset errors')
    left = {r['path']: r for r in before['routes']}
    right = {r['path']: r for r in after['routes']}
    deltas = []
    for path in sorted(left.keys() & right.keys()):
        a, b = left[path], right[path]
        deltas.append({'path': path, 'htmlBytes': b['html']['bytes'] - a['html']['bytes'],
                       'nextDataBytes': b['nextDataBytes'] - a['nextDataBytes'],
                       'assetDeltas': {k: {f: b['initialAssets'][k][f] - a['initialAssets'][k][f] for f in ('count', 'bytes', 'gzipBytes')} for k in KINDS}})
    return {'baselineRevision': before['revision'], 'candidateRevision': after['revision'],
            'addedRoutes': sorted(right.keys() - left.keys()), 'removedRoutes': sorted(left.keys() - right.keys()), 'routes': deltas}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--export-dir', default='out')
    parser.add_argument('--revision', required=True)
    parser.add_argument('--evidence', required=True, help='Private build evidence outside the export')
    parser.add_argument('--output', required=True, help='New JSON evidence path outside the export')
    parser.add_argument('--baseline', help='Previous audit JSON; optional comparison')
    args = parser.parse_args()
    root = Path(args.export_dir).resolve()
    output = Path(args.output).resolve()
    if output.is_relative_to(root):
        parser.error('Evidence must remain outside the export')
    config = json.loads((Path(__file__).resolve().parents[1] / 'config/public-pages.json').read_text(encoding='utf-8'))
    report = audit(root, config, args.revision, args.evidence)
    if args.baseline:
        report['comparison'] = compare(json.loads(Path(args.baseline).read_text(encoding='utf-8')), report)
    with output.open('x', encoding='utf-8') as f:
        json.dump(report, f, indent=2)
        f.write('\n')
    print(f"Public asset audit: {report['revision']} | {len(report['routes'])} routes | {len(report['assets'])} unique assets | {len(report['issues'])} issues | {output}")
    return 1 if report['issues'] else 0


if __name__ == '__main__':
    raise SystemExit(main())
