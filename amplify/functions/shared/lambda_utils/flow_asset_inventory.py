"""Owner-approved Meta asset inventory, mirrored in src/content/whatsappFlowAssets.json.

IDs are strings. Inventory is not a launch contract; drafts must never be routed.
Historical ids remain in the registry and legacy contracts, not this current list.
"""

WABA_ID = "2094615664435155"
CURRENT = {
    "1829483885020943": ("1-WA-WD-Flight", "PUBLISHED"),
    "1725230865948051": ("2-WA-WD-Hilos", "DRAFT"),
    "1661705088515610": ("3-WA-WD-Nano-Climate", "DRAFT"),
    "1041959601610704": ("4-WA-WD-MatterCount", "DRAFT"),
    "2299129521041728": ("5-WA-WD-Visa", "DRAFT"),
    "1205156715418088": ("6-WA-WD-Trip", "DRAFT"),
    "3808838675938631": ("7-WA-WD-Activities", "DRAFT"),
    "1171298055713692": ("8-WA-WD-Rail-PNR-Status", "DRAFT"),
    "4591440351001617": ("9-WA-WD-Rail-Live-Train-Status", "DRAFT"),
    "1170688858786857": ("10-WA-WD-Rail-Seat-Availability", "DRAFT"),
    "1256749710509578": ("11-WA-WD-Rail-Trains-Between-Stations", "DRAFT"),
    "1398954112200439": ("12-WA-WD-Rail-Train-Schedule", "DRAFT"),
    "1741800247427467": ("13-WA-WD-Rail-Train-Fare", "DRAFT"),
    "1071039882687633": ("14-WA-WD-Rail-Live-Station-Status", "DRAFT"),
    "1828457675112181": ("15-WA-WD-Rail-Coach-Position", "DRAFT"),
    "1860759518472986": ("16-WA-WD-Rail-Journey-Planner", "DRAFT"),
    "2482048469279402": ("17-WA-WD-Cruise", "DRAFT"),
    "1189834126756820": ("18-WA-WD-Arogya-Yatra", "DRAFT"),
    "1180271831598848": ("19-WA-WD-Expo-Week", "DRAFT"),
    "1965587941072172": ("20-WA-WD-Dastavez-Registration", "DRAFT"),
    "30349714747945511": ("21-WA-WD-Legal-Drafting", "DRAFT"),
    "1470084474834935": ("22-WA-WD-Legal-Case-Status", "DRAFT"),
    "1521900946525306": ("23-WA-WD-Legal-Case-Law", "DRAFT"),
    "1149399684553224": ("24-WA-WD-Legal-Sections", "DRAFT"),
    "2171245660849474": ("25-WA-WD-Legal-Legal-Dictionary", "DRAFT"),
    "1517753790264756": ("26-WA-WD-Legal-Template", "DRAFT"),
    "1194086636507812": ("27-WA-WD-Guided-Resolution", "DRAFT"),
    "1873243613879546": ("28-WA-WD-Case-Submission", "DRAFT"),
    "2644975425926624": ("29-WA-WD-Paperwork", "DRAFT"),
    "1058443793940220": ("30-WA-WD-Vidhi", "DRAFT"),
    "1510078357945428": ("31-WA-WD-Samagri", "DRAFT"),
    "29776312835332050": ("32-WA-WD-Panchang", "DRAFT"),
    "1174757352076193": ("33-WA-WD-Anew", "DRAFT"),
    "2104066696942282": ("34-WA-WD-Kaushal", "DRAFT"),
    "2257127545187979": ("35-WA-WD-Prastuti", "DRAFT"),
    "1031767099396036": ("36-WA-WD-Parichay", "DRAFT"),
    "1689885322681696": ("37-WA-WD-Khata", "DRAFT"),
    "1193004866518216": ("38-WA-WD-UdyamBids", "DRAFT"),
    "30436512262617218": ("39-WA-WD-GetKosh", "DRAFT"),
    "2687352948437295": ("40-WA-WD-Bharat-Indices", "DRAFT"),
    "1847085093105671": ("41-WA-WD-Bharat-Economy", "DRAFT"),
    "2287738818799700": ("42-WA-WD-Bharat-Jan-Suvidha", "DRAFT"),
    "1171285298972327": ("43-WA-WD-Bharat-Registry", "DRAFT"),
    "1871950597175748": ("44-WA-WD-Bharat-Yojana", "DRAFT"),
    "30209197721998206": ("45-WA-WD-Bharat-IP", "DRAFT"),
    "2180358382872832": ("46-WA-WD-Bharat-Geography", "DRAFT"),
    "1874252263608177": ("47-WA-WD-Bharat-Statistics", "DRAFT"),
    "1582975953885637": ("48-WA-WD-Submit-Request", "DRAFT"),
    "1717818846520907": ("49-WA-WD-Request-Amendment", "DRAFT"),
    "4370436156423582": ("50-WA-WD-Drop-Docs", "DRAFT"),
    "1915311352976462": ("51-WA-WD-Track-Shipping", "DRAFT"),
    "1182669684213100": ("52-WA-WD-Pickup-Request", "DRAFT"),
    "1510021217731471": ("53-WA-WD-Leave-Review", "DRAFT"),
    "1703927017928832": ("54-WA-WD-Subscribe-v2", "PUBLISHED"),
    "3760702704092437": ("55-WA-WD-Referral", "DRAFT"),
    "1753113116383428": ("56-WA-WD-Merchandise", "DRAFT"),
    "1806435764380425": ("57-WA-WD-Kiosk", "DRAFT"),
}

def is_current(flow_id: str) -> bool:
    return str(flow_id or "").strip() in CURRENT

def draft_name(flow_id: str):
    """Return the exact owner-approved draft name, not a launch entitlement."""
    entry = CURRENT.get(str(flow_id or "").strip())
    return entry[0] if entry and entry[1] == "DRAFT" else None

def is_verified_draft(flow_id, provider_flow, waba_id, app_id, *, waba_member=False) -> bool:
    """Verify a draft for editing, never for launch. A fresh WABA-edge membership
    proof is required for unassociated drafts; an explicitly foreign owner or
    application always denies editing. Associated drafts keep the strict guard.
    """
    name = draft_name(flow_id)
    if not name or str(waba_id) != WABA_ID or not app_id or not isinstance(provider_flow, dict):
        return False
    owner = provider_flow.get("whatsapp_business_account")
    app = provider_flow.get("application")
    if (str(provider_flow.get("id") or "") != str(flow_id)
            or provider_flow.get("name") != name or provider_flow.get("status") != "DRAFT"):
        return False
    if owner is not None and (not isinstance(owner, dict) or str(owner.get("id") or "") != WABA_ID):
        return False
    if app is not None:
        return (isinstance(owner, dict) and isinstance(app, dict)
                and str(app.get("id") or "") == str(app_id))
    return waba_member is True
