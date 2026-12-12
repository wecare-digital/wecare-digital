/** Shop shelf copy only. Keep the complete catalogue descriptions and payment
 * metadata in their existing sources. These short, reviewed phrases are not
 * product scope, publication or checkout authority. */
export const SHOP_CARD_DESCRIPTION_MAX = 60;
const SHOP_CARD_COPY: ReadonlyMap<string,string> = new Map(Object.entries({
  "anew": "Written reflection on a personal decision",
  "atmos-mattercount": "Environmental records and free emissions tools",
  "bharat-search-economy": "Economic indicators and policy publications",
  "bharat-search-geography": "Places, population and geography of Bharat",
  "bharat-search-indices": "Market indices and official exchange disclosures",
  "bharat-search-ip": "Patents, trademarks and intellectual property",
  "bharat-search-jan-suvidha": "Public services and government portals",
  "bharat-search-registry": "Official registers and verification resources",
  "bharat-search-statistics": "Official statistics and survey data",
  "bharat-search-yojana": "Government schemes and eligibility information",
  "contribute": "Support WECARE.DIGITAL",
  "dastavez-drafting": "Business document drafting and review",
  "dastavez-legal-reference": "Legal research and official references",
  "dastavez-registration": "Registration paperwork and filing support",
  "drop-docs": "Upload documents for an existing request",
  "elsewhere-activities": "Personalised activity planning",
  "elsewhere-air": "Flight planning, excluding fares",
  "elsewhere-cruise": "Cruise planning, excluding fares",
  "elsewhere-rail": "Rail journey planning, excluding tickets",
  "elsewhere-trip": "Trip and itinerary planning",
  "elsewhere-visa": "Visa preparation and tracking",
  "expo-week": "Virtual travel fair and planning",
  "file-assist": "Case material preparation and submission",
  "get-kosh": "Planned prepaid card services",
  "grahak-os": "Customer and business workflow consultation",
  "guided-resolution": "Guided resolution and coordination",
  "hunar-kaushal": "Learning and skills development",
  "hunar-prastuti": "CV, profile and pitch deck support",
  "kiosk": "Kiosk setup for supported locations",
  "merchandise": "Partner merchandise",
  "niji-setu": "Currently unavailable",
  "niji-setu-khata": "Planned invoice creation tool",
  "niji-setu-parichay": "Planned digital profile tool",
  "paperwork": "Document preparation for resolution matters",
  "request-amendment": "Change an existing request",
  "request-pickup": "Arrange paperwork collection",
  "ritual-guru-diy-puja-kit": "Puja essentials and checklist",
  "ritual-guru-puja-guidance": "Step-by-step self-led puja guidance",
  "ritual-guru-ritva": "Traditional Panchang, astrology and Vastu guidance",
  "sehat": "Medical travel and appointment planning",
  "shipments-track": "Track your shipment",
  "submit-request": "Raise a request for an existing order",
  "udyam-bids": "Planned tender discovery",
  "vault": "Request eligible private file access",
  "vayulok": "Free air and weather insights; historical reports"
}));
const SHOP_ACTION_COPY: ReadonlyMap<string,string> = new Map(Object.entries({
  "/orders/": "View your order history",
  "/orders/#service=leave-review": "Share your experience",
  "/orders/#service=subscribe": "Manage your subscription",
  "/orders/#service=referral": "Referral enquiry"
}));

export function shopCardDescription(listing: {slug:string;href:string;blurb:string}):string {
  const authored=SHOP_CARD_COPY.get(listing.slug) || SHOP_ACTION_COPY.get(listing.href);
  if (authored) return authored;
  // Newly added menu destinations may not have editorial shelf copy yet.
  // Never clip a legal qualification or expose a long catalogue paragraph.
  const blurb=listing.blurb.trim().replace(/\s+/g,' ');
  return blurb && blurb.length<=SHOP_CARD_DESCRIPTION_MAX ? blurb : 'View details and availability';
}
