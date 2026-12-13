#!/usr/bin/env python3
"""Synthetic export only; no network, browser or production dependencies."""
import tempfile
import unittest
from pathlib import Path
from audit_public_assets import audit, compare, EXTRA_ROUTES
from public_build_evidence import write_evidence

REV = 'a' * 40
CONFIG = {'pages': [{'path': '/'}, {'path': '/contact'}]}
HTML = '''<!doctype html><html><head><link rel="stylesheet" href="/_next/static/common.css"><link rel="preload" as="style" href="/_next/static/common.css"><script src="/_next/static/common.js?version=1"></script><script src="/_next/static/common.js?version=2"></script><link rel="prefetch" href="/_next/static/later.js"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?sample=private"><script id="__NEXT_DATA__" type="application/json">{"page":"/","buildId":"fixture-build-a"}</script></head></html>'''


class AuditTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / 'out'
        self.root.mkdir()
        self.evidence = Path(self.tmp.name) / 'private-build.json'
        self.put('sitemap.xml', '<urlset><url><loc>https://wecare.digital/post/example/</loc></url><url><loc>https://other.example/shop/wrong/</loc></url></urlset>')
        for route in ('/', '/contact/', '/post/example/', *EXTRA_ROUTES):
            self.put(route.lstrip('/') + 'index.html', HTML)
        self.put('_next/static/common.css', 'p{margin:0}' * 20)
        self.put('_next/static/common.js', 'console.log(1);' * 20)
        write_evidence(self.root, REV, self.evidence)

    def put(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding='utf-8')

    def report(self):
        return audit(self.root, CONFIG, REV, self.evidence)

    def test_unique_declared_assets_and_safe_external_metadata(self):
        r = self.report()
        self.assertFalse(r['issues'])
        self.assertEqual(len(r['routes']), 11)
        self.assertEqual(len(r['assets']), 2)
        self.assertEqual(r['assets']['/_next/static/common.css']['routeCount'], 11)
        self.assertEqual(r['routes'][0]['initialAssets']['javascript']['count'], 1)
        self.assertEqual(r['routes'][0]['initialAssets']['css']['count'], 1)
        self.assertEqual(r['routes'][0]['nextDataBytes'], len('{"page":"/","buildId":"fixture-build-a"}'))
        self.assertEqual(r['routes'][0]['externalOrigins'], [{'kind': 'css', 'origin': 'https://fonts.googleapis.com'}])
        self.assertEqual(r['sitemapSamples'], {'article': '/post/example/'})
        self.assertNotIn('sample=private', str(r))

    def test_comparison_detects_size_change(self):
        a = self.report()
        self.put('_next/static/common.js', 'console.log(2);' * 40)
        self.put('index.html', HTML.replace('fixture-build-a', 'fixture-build-b'))
        second = Path(self.tmp.name) / 'private-second.json'
        write_evidence(self.root, 'b' * 40, second)
        b = audit(self.root, CONFIG, 'b' * 40, second)
        delta = compare(a, b)
        self.assertEqual(delta['routes'][0]['assetDeltas']['javascript']['bytes'], 300)
        self.assertEqual(delta['routes'][0]['assetDeltas']['css']['bytes'], 0)
        self.assertEqual(delta['candidateRevision'], 'b' * 40)

    def test_revision_mismatch(self):
        with self.assertRaisesRegex(ValueError, 'revision mismatch'):
            audit(self.root, CONFIG, 'b' * 40, self.evidence)

    def test_build_mismatch(self):
        self.put('index.html', HTML.replace('fixture-build-a', 'fixture-other'))
        with self.assertRaisesRegex(ValueError, 'build identifier mismatch'):
            self.report()

    def test_private_evidence_cannot_be_published(self):
        with self.assertRaisesRegex(ValueError, 'outside the public export'):
            write_evidence(self.root, REV, self.root / 'build.json')
        self.put('revision.txt', REV)
        with self.assertRaisesRegex(ValueError, 'Public revision marker'):
            write_evidence(self.root, REV, Path(self.tmp.name) / 'blocked.json')

    def test_missing_asset(self):
        (self.root / '_next/static/common.css').unlink()
        self.assertTrue(self.report()['issues'])

    def test_missing_route(self):
        (self.root / 'contact/index.html').unlink()
        with self.assertRaises(FileNotFoundError):
            self.report()

    def test_nonindexable_customer_entry_points_are_included(self):
        routes = {route['path']: route for route in self.report()['routes']}
        for path in ('/orders/request/', '/vault/'):
            with self.subTest(path=path):
                self.assertEqual(routes[path]['initialAssets']['css']['count'], 1)
                self.assertEqual(routes[path]['initialAssets']['javascript']['count'], 1)

    def test_missing_nonindexable_customer_entry_point_fails(self):
        for route in ('orders/request/index.html', 'vault/index.html'):
            with self.subTest(route=route):
                (self.root / route).unlink()
                try:
                    with self.assertRaises(FileNotFoundError):
                        self.report()
                finally:
                    self.put(route, HTML)

    def test_symlink_escape_is_not_read(self):
        with tempfile.NamedTemporaryFile() as outside:
            file = self.root / '_next/static/common.css'
            file.unlink()
            file.symlink_to(outside.name)
            self.assertTrue(self.report()['issues'])

    def test_exact_routed_images_are_recorded_not_measured(self):
        paths = ['/get/o/stream/media/m/wecaredigital-192-v1.svg',
                 '/get/o/stream/media/m/wecaredigital.png']
        preloads = ''.join(f'<link rel="preload" as="image" href="{p}">' for p in paths)
        self.put('index.html', HTML.replace('</head>', preloads + preloads + '</head>'))
        r = self.report()
        self.assertFalse(r['issues'])
        self.assertEqual(r['routes'][0]['routedImages'], paths)
        self.assertEqual(r['routes'][0]['initialAssets']['image']['count'], 0)
        self.assertEqual(len(r['assets']), 2)
        self.assertFalse(r['routes'][1]['routedImages'])

    def test_unknown_or_noncanonical_media_still_fails(self):
        for kind, path in [
            ('image', '/get/o/stream/media/m/unknown.png'),
            ('script', '/get/o/stream/media/m/wecaredigital.png'),
            ('image', '/get/o/stream/media/m/wecaredigital.png?token=example'),
            ('image', '/get/o/stream/media/m/%77ecaredigital.png'),
        ]:
            with self.subTest(kind=kind, path=path):
                self.put('index.html', HTML.replace('</head>', f'<link rel="preload" as="{kind}" href="{path}"></head>'))
                r = self.report()
                self.assertTrue(r['issues'])
                self.assertFalse(r['routes'][0]['routedImages'])

    def test_routed_path_local_collision_is_measured(self):
        path = '/get/o/stream/media/m/wecaredigital.png'
        self.put(path.lstrip('/'), 'local image fixture')
        self.put('index.html', HTML.replace('</head>', f'<link rel="preload" as="image" href="{path}"></head>'))
        r = self.report()
        self.assertFalse(r['issues'])
        self.assertFalse(r['routes'][0]['routedImages'])
        self.assertIn(path, r['assets'])

    def test_routed_path_symlink_escape_still_fails(self):
        path = '/get/o/stream/media/m/wecaredigital.png'
        file = self.root / path.lstrip('/')
        file.parent.mkdir(parents=True)
        with tempfile.NamedTemporaryFile() as outside:
            file.symlink_to(outside.name)
            self.put('index.html', HTML.replace('</head>', f'<link rel="preload" as="image" href="{path}"></head>'))
            r = self.report()
            self.assertTrue(r['issues'])
            self.assertFalse(r['routes'][0]['routedImages'])

    def test_old_schema_baseline_refused(self):
        a = self.report()
        a['schema'] = 1
        with self.assertRaisesRegex(ValueError, 'compatible complete inventories'):
            compare(a, self.report())

    def test_incomplete_baseline_refused(self):
        a = self.report()
        a['issues'].append('missing asset')
        with self.assertRaisesRegex(ValueError, 'complete inventories'):
            compare(a, self.report())


if __name__ == '__main__':
    unittest.main()
