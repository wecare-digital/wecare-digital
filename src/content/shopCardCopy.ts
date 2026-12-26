/** Shop shelf copy only. Keep the complete catalogue descriptions and payment
 * metadata in their existing sources. These short, reviewed phrases are not
 * product scope, publication or checkout authority. */
export const SHOP_CARD_DESCRIPTION_MAX = 50;
const SHOP_CARD_COPY: ReadonlyMap<string,string> = new Map(Object.entries({
  "anew": "Decision reflection",
  "atmos-mattercount": "Environmental records",
  "bharat-studio": "Branding, software and AI",
  "bharat-search-economy": "Economy data and policy",
  "bharat-search-geography": "Places and population",
  "bharat-search-indices": "Markets and disclosures",
  "bharat-search-ip": "Patents and trademarks",
  "bharat-search-jan-suvidha": "Public services",
  "bharat-search-registry": "Official registers",
  "bharat-search-statistics": "Official statistics",
  "bharat-search-yojana": "Government schemes",
  "contribute": "Support WECARE.DIGITAL",
  "dastavez-registration": "Registration and filing",
  "drop-docs": "Document upload",
  "elsewhere-activities": "Activity planning",
  "elsewhere-flight": "Flight planning, no fares",
  "elsewhere-cruise": "Cruise planning, no fares",
  "elsewhere-rail": "Rail planning, no tickets",
  "elsewhere-trip": "Trip and itinerary planning",
  "elsewhere-visa": "Visa prep and tracking",
  "expo-week": "Virtual travel fair",
  "case-submission": "Case submission",
  "get-kosh": "Service fee, not stored value",
  "hilos": "Workflow consulting",
  "guided-resolution": "Guided resolution",
  "hunar-kaushal": "Skills and learning",
  "hunar-prastuti": "CVs and pitch decks",
  "kiosk": "Kiosk setup",
  "merchandise": "Partner merchandise",
  "niji-setu": "Currently unavailable",
  "niji-setu-khata": "Invoicing",
  "niji-setu-parichay": "Digital profile",
  "paperwork": "Resolution paperwork",
  "request-amendment": "Request changes",
  "request-pickup": "Paperwork pickup",
  "aastha-samagri": "Puja essentials",
  "aastha-vidhi": "Self-led puja guide",
  "aastha-panchang": "Panchang and Vastu",
  "elsewhere-arogya-yatra": "Medical travel planning",
  "shipments-track": "Shipment tracking",
  "submit-request": "Order support",
  "udyam-bids": "Tender discovery",
  "vault": "Private file access",
  "atmos-nano-climate": "Air and weather insights"
}));
const SHOP_ACTION_COPY: ReadonlyMap<string,string> = new Map(Object.entries({
  "/orders/": "View your order history",
  "/orders/#service=leave-review": "Share your experience",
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
