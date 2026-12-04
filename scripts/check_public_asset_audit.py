#!/usr/bin/env python3
"""Synthetic export only; no network, browser or production dependencies."""
import tempfile
import unittest
from pathlib import Path
from audit_public_assets import audit, compare, EXTRA_ROUTES

REV = 'a' * 40
CONFIG = {'pages': [{'path': '/'}, {'path': '/contact'}]}
HTML = '''<!doctype html><html><head><link rel="stylesheet" href="/_next/static/common.css"><link rel="preload" as="style" href="/_next/static/common.css"><script src="/_next/static/common.js?version=1"></script><script src="/_next/static/common.js?version=2"></script><link rel="prefetch" href="/_next/static/later.js"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?sample=private"><script id="__NEXT_DATA__" type="application/json">{"page":"/"}</script></head></html>'''


class AuditTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.put('revision.txt', REV + '\n')
        self.put('sitemap.xml', '<urlset><url><loc>https://wecare.digital/post/example/</loc></url><url><loc>https://other.example/shop/wrong/</loc></url></urlset>')
        for route in ('/', '/contact/', '/post/example/', *EXTRA_ROUTES):
            self.put(route.lstrip('/') + 'index.html', HTML)
        self.put('_next/static/common.css', 'p{margin:0}' * 20)
        self.put('_next/static/common.js', 'console.log(1);' * 20)

    def put(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding='utf-8')

    def report(self):
        return audit(self.root, CONFIG, REV)

    def test_unique_declared_assets_and_safe_external_metadata(self):
        r = self.report()
        self.assertFalse(r['issues'])
        self.assertEqual(len(r['routes']), 9)
        self.assertEqual(len(r['assets']), 2)
        self.assertEqual(r['assets']['/_next/static/common.css']['routeCount'], 9)
        self.assertEqual(r['routes'][0]['initialAssets']['javascript']['count'], 1)
        self.assertEqual(r['routes'][0]['initialAssets']['css']['count'], 1)
        self.assertEqual(r['routes'][0]['nextDataBytes'], len('{"page":"/"}'))
        self.assertEqual(r['routes'][0]['externalOrigins'], [{'kind': 'css', 'origin': 'https://fonts.googleapis.com'}])
        self.assertEqual(r['sitemapSamples'], {'article': '/post/example/'})
        self.assertNotIn('sample=private', str(r))

    def test_comparison_detects_size_change(self):
        a = self.report()
        self.put('_next/static/common.js', 'console.log(2);' * 40)
        self.put('revision.txt', 'b' * 40)
        b = audit(self.root, CONFIG, 'b' * 40)
        delta = compare(a, b)
        self.assertEqual(delta['routes'][0]['assetDeltas']['javascript']['bytes'], 300)
        self.assertEqual(delta['routes'][0]['assetDeltas']['css']['bytes'], 0)
        self.assertEqual(delta['candidateRevision'], 'b' * 40)

    def test_revision_mismatch(self):
        with self.assertRaisesRegex(ValueError, 'revision mismatch'):
            audit(self.root, CONFIG, 'b' * 40)

    def test_missing_asset(self):
        (self.root / '_next/static/common.css').unlink()
        self.assertTrue(self.report()['issues'])

    def test_missing_route(self):
        (self.root / 'contact/index.html').unlink()
        with self.assertRaises(FileNotFoundError):
            self.report()

    def test_symlink_escape_is_not_read(self):
        with tempfile.NamedTemporaryFile() as outside:
            file = self.root / '_next/static/common.css'
            file.unlink()
            file.symlink_to(outside.name)
            self.assertTrue(self.report()['issues'])

    def test_incomplete_baseline_refused(self):
        a = self.report()
        a['issues'].append('missing asset')
        with self.assertRaisesRegex(ValueError, 'complete inventories'):
            compare(a, self.report())


if __name__ == '__main__':
    unittest.main()
