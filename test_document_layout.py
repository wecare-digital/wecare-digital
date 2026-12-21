import unittest
from document_layout import render


class DocumentTests(unittest.TestCase):
    def test_documents(self):
        for fields in (dict(text="Attachment summary\nSample only."),
                       dict(questions=[dict(label="Question?", required=True)]),
                       dict(sections=[dict(heading="Review", lines=["First", "Second"])])):
            self.assertTrue(render(dict(title="Sample", category="Review", **fields)).startswith(b"%PDF-"))

    def test_rejections(self):
        for fields in (dict(category="Invoice", text="Sample"),
                       dict(category="Form", questions=[dict(label="Name", answer="Private")]),
                       dict(category="Report", text="Sample", sections=[])):
            with self.assertRaises(ValueError):
                render(dict(title="Sample", **fields))


if __name__ == "__main__":
    unittest.main()
