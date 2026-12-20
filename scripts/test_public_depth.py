import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from check_public_depth import audit


class PublicDepth(unittest.TestCase):
    def test_export(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            pages = {'/', '/blog/', '/post/a/', '/post/b/'}
            for path in pages:
                dest = root / path.strip('/')
                dest.mkdir(parents=True, exist_ok=True)
                (dest / 'index.html').write_text('')
            (root / 'index.html').write_text('<a href="/blog/">Read</a>')
            (root / 'blog/index.html').write_text('<a href="../post/a/?x=1">A</a>')
            (root / 'post/a/index.html').write_text('<a href="/post/b/">B</a>')
            self.assertIn('Too deep (3 links) /post/b/', audit(root, pages))
            (root / 'blog/index.html').write_text('<a href="/missing/">404</a>')
            errors = audit(root, pages)
            self.assertIn('Unreachable /post/b/', errors)
            self.assertIn('Broken link /blog/ -> /missing/', errors)
            (root / 'blog/index.html').write_text(
                '<a href="/post/a/#start">A</a><a href="https://wecare.digital/post/b/">B</a>')
            self.assertEqual([], audit(root, pages))


if __name__ == '__main__':
    unittest.main()
