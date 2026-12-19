"""The flight search summary template is registered, so the live audits cover it."""
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "amplify" / "functions" / "shared"))
from lambda_utils import whatsapp_templates as wt  # noqa: E402


class TravelShareTemplateRegistryTest(unittest.TestCase):
    def test_registered_as_utility_url_button(self):
        template = wt.by_name("wecare_flight_search_summary_v1")
        self.assertIs(template, wt.FLIGHT_SEARCH_SUMMARY)
        self.assertEqual((template.language, template.category), ("en", "UTILITY"))
        self.assertIsNone(template.header)
        self.assertEqual(template.buttons, ("url",))
        self.assertEqual(wt.APPROVED_TEMPLATE_IDS[template.name], "1642790467072674")

    def test_not_a_post_payment_template(self):
        self.assertNotIn(wt.FLIGHT_SEARCH_SUMMARY.name, wt.POST_PAYMENT_FORBIDDEN)


if __name__ == "__main__":
    unittest.main()
