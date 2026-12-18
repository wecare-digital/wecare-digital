/** Generated Shop publication projection from the live ProductsTable catalog fields.
 *
 * DO NOT EDIT BY HAND. Regenerate with scripts/generate_shop_listings.py, which runs the same
 * ProductsTable projection wecare-meta-catalog-sync publishes to Meta, so title, description,
 * INR price and canonical page link stay identical on both channels. Keep this file
 * as the website-side release snapshot only; the Shop is image-free, so no catalog artwork
 * ships here or on individual product/detail/service pages.
 */
export interface ShopListing {
  slug: string;
  name: string;
  blurb: string;
  /** Canonical variant SKU: never replace with a display alias in purchase requests. */
  sku?: string;
  /** Optional ProductsTable displaySku, for legacy variant identifiers. */
  displaySku?: string;
  href: string;
  formattedPrice?: string;
  /** Defaults to true. False keeps a live product and route off the horizontal /shop/ rail. */
  showOnShopShelf?: boolean;
  source: 'product' | 'catalogue';
}

export const SHOP_LISTINGS: ShopListing[] = [
  { slug:'hilos', name:'Hilos', blurb:'Customer journeys and business workflows in one operating layer. Your purchase covers one Hilos consultation; deployment, integrations and third-party platform or messaging charges are separate unless included in writing.', sku:'GOS7K4M2', href:'/hilos/', formattedPrice:'₹899.00', source:'product' },
  { slug:'atmos-nano-climate', name:'Nano Climate', blurb:'Air and weather insights for Bharat: live air quality, weather, a 96-hour forecast and recent history for a chosen location. Nano Climate is free information. Air-quality and weather data may be delayed, estimated or third-party supplied. Use official sources for safety-critical decisions.', sku:'e458f22c-bf73-42fe-8b00-9415e3561f59', displaySku:'NCL8K4M2', href:'/atmos/nano-climate/', formattedPrice:'₹299.00', source:'product' },
  { slug:'elsewhere-arogya-yatra', name:'Arogya Yatra', blurb:'Medical travel planning and appointments with qualified professionals.', sku:'BRX5N8Q3', href:'/elsewhere/arogya-yatra/', formattedPrice:'₹550.00', source:'product' },
  { slug:'elsewhere-visa', name:'Elsewhere · Visa', blurb:'Visa paperwork, preparation and tracking for a planned trip. WECARE.DIGITAL can support preparation and tracking; approval and timing remain with the relevant authority.', sku:'EVS9P4L7', href:'/elsewhere/visa/', formattedPrice:'₹899.00', source:'product' },
  { slug:'elsewhere-trip', name:'Elsewhere · Trip', blurb:'A trip planned around the people actually taking it, with practical choices shaped around the route and timing. Providers and authorities control availability, prices, conditions and entry decisions.', sku:'ETR6M3K8', href:'/elsewhere/trip/', formattedPrice:'₹899.00', source:'product' },
  { slug:'elsewhere-activities', name:'Activities', blurb:'Activities helps turn free time in an itinerary into a workable plan, with options chosen around location, timing, pace and who is travelling. Activities may be operated by independent third parties. Availability, weather, local rules, safety restrictions and operator terms remain outside WECARE.DIGITAL control and should be checked before confirmation.', sku:'467728ca-5e3e-47c2-b6ba-14e76f9b4cd6', displaySku:'ACT7Q5M3', href:'/elsewhere/activities/', formattedPrice:'₹99.00', source:'product' },
  { slug:'expo-week', name:'Expo Week', blurb:'A virtual travel fair you can walk through from home, with travel ideas and planning in one place. Destination availability, supplier offers and travel conditions can change.', sku:'EXP4Q7N5', href:'/expo-week/', formattedPrice:'₹899.00', source:'product' },
  { slug:'dastavez-drafting', name:'Dastavez · Drafting', blurb:'Structured business documents prepared from the facts and instructions you provide, with a clear review step before use. This is document-preparation support, not legal advice or representation.', sku:'DDF8K5P2', href:'/dastavez/drafting/', formattedPrice:'₹1,499.00', source:'product' },
  { slug:'dastavez-registration', name:'Dastavez · Registration', blurb:'Registration paperwork and filing steps organised end to end, from requirements through submission and status tracking. The relevant authority controls acceptance and timing.', sku:'DRG7M4Q9', href:'/dastavez/registration/', formattedPrice:'₹899.00', source:'product' },
  { slug:'dastavez-legal-reference', name:'Dastavez · Legal Reference', blurb:'Find the laws, rules, judgments and official source material behind a legal or compliance question. Legal Reference is research support, not legal advice, representation or an outcome prediction.', sku:'DLR5P8K3', href:'/dastavez/legal-reference/', formattedPrice:'₹599.00', source:'product' },
  { slug:'guided-resolution', name:'Clear Closure · Guided Resolution', blurb:'Guided online resolution for a matter that needs a structured path, with preparation and coordination around the next steps. Outcomes are not guaranteed.', sku:'CGR9N6M4', href:'/shop/guided-resolution/', formattedPrice:'₹1,999.00', source:'product' },
  { slug:'case-submission', name:'Clear Closure · Case Submission', blurb:'Prepare and submit the material a case needs in an organised, trackable way. Case Submission helps organise and submit materials; acceptance and outcomes remain with the recipient.', sku:'CCS7K3P8', href:'/shop/case-submission/', formattedPrice:'₹1,499.00', source:'product' },
  { slug:'paperwork', name:'Clear Closure · Paperwork', blurb:'Paperwork support for an active resolution matter, organised so the documents and next steps are easier to manage. This is document-preparation support, not legal advice or representation.', sku:'CPW5M9Q2', href:'/shop/paperwork/', formattedPrice:'₹899.00', source:'product' },
  { slug:'aastha-vidhi', name:'Aastha · Vidhi', blurb:'Clear step-by-step guidance for a puja you are doing yourself, including preparation, sequence and item use. Ritual practice varies by family, region and tradition.', sku:'RPG8N4K6', href:'/aastha/vidhi/', formattedPrice:'₹399.00', source:'product' },
  { slug:'aastha-samagri', name:'Aastha · Samagri', blurb:'A clearly labelled set of puja essentials for self-led worship, with a checklist and simple use guidance. Contents can vary by puja, tradition and availability.', sku:'RDK6P3M9', href:'/aastha/samagri/', formattedPrice:'₹899.00', source:'product' },
  { slug:'aastha-panchang', name:'Panchang', blurb:'Panchang brings astrology, Vastu, Panchang and ritual-calendar guidance together. Ask about timing, space, tithi, nakshatra, yoga, karana, vara and traditional observances. Dates and timings depend on location and calendar tradition. Live self-service calculations are not available yet. Guidance is traditional and interpretive, not guaranteed predictions or a substitute for professional advice.', sku:'2b1655cf-198a-438d-93b6-c57612b819b6', displaySku:'PNC6K4Q8', href:'/aastha/panchang/', formattedPrice:'₹99.00', source:'product' },
  { slug:'anew', name:'Anew', blurb:'Share a decision you’re weighing and receive a written reflection — what matters most, what’s driving it, what deserves another look. No calls; read in your own time.', sku:'ANW7Q5K2', href:'/anew/', formattedPrice:'₹599.00', source:'product' },
  { slug:'hunar-kaushal', name:'Hunar · Kaushal', blurb:'Identify the skills worth building, follow a focused learning path and turn progress into evidence you can use. Kaushal does not issue accredited qualifications or guarantee employment.', sku:'KSL9M2Q4', href:'/hunar/kaushal/', formattedPrice:'₹99.00', source:'product' },
  { slug:'hunar-prastuti', name:'Hunar · Prastuti', blurb:'Turn real experience into a clearer CV, professional profile and concise pitch deck without inventing claims. Prastuti does not guarantee interviews, jobs, funding or other outcomes.', sku:'PST7K4N2', href:'/hunar/prastuti/', formattedPrice:'₹299.00', source:'product' },
  { slug:'merchandise', name:'Partner · Merchandise', blurb:'WECARE.DIGITAL merchandise for partner use. Availability, variant details and fulfilment are those confirmed for the order.', sku:'PMD9Q3P6', href:'/shop/merchandise/', formattedPrice:'₹1,999.00', source:'product' },
  { slug:'kiosk', name:'Partner · Kiosk', blurb:'A WECARE.DIGITAL kiosk setup for a supported location. Hardware availability, installation requirements and connectivity are confirmed for the order.', sku:'PKS7K5M4', href:'/shop/kiosk/', formattedPrice:'₹26,999.00', source:'product' },
  { slug:'atmos-mattercount', name:'MatterCount', blurb:'Environmental records and sustainability support, offered as a paid service. The MatterCount tools stay free to use.', sku:'MCT7Q4K2', href:'/atmos/mattercount/', formattedPrice:'₹299.00', showOnShopShelf:false, source:'product' },
  { slug:'bharat-search-economy', name:'Bharat Search · Economy', blurb:'Find official Indian economic indicators, monetary policy and fiscal publications.', sku:'BSE7K5M3', href:'/bharat-search/economy/', formattedPrice:'₹49.00', showOnShopShelf:false, source:'product' },
  { slug:'bharat-search-geography', name:'Bharat Search · Geography', blurb:'Explore places, population, public administration, representatives, district products and tourism across Bharat.', sku:'BSG8M5Q3', href:'/bharat-search/geography/', formattedPrice:'₹49.00', showOnShopShelf:false, source:'product' },
  { slug:'bharat-search-indices', name:'Bharat Search · Indices', blurb:'Discover Indian market information, securities and exchange disclosures through authoritative sources.', sku:'BSI8K4M2', href:'/bharat-search/indices/', formattedPrice:'₹49.00', showOnShopShelf:false, source:'product' },
  { slug:'bharat-search-ip', name:'Bharat Search · IP', blurb:'Find patents, trademarks, designs and related intellectual property information at official sources.', sku:'BIP7Q4M6', href:'/bharat-search/ip/', formattedPrice:'₹49.00', showOnShopShelf:false, source:'product' },
  { slug:'bharat-search-jan-suvidha', name:'Bharat Search · Jan Suvidha', blurb:'Discover public services, government departments and official information portals across Bharat.', sku:'BSJ6Q8K4', href:'/bharat-search/jan-suvidha/', formattedPrice:'₹49.00', showOnShopShelf:false, source:'product' },
  { slug:'bharat-search-registry', name:'Bharat Search · Registry', blurb:'Find official business, professional and institutional registers and verification services.', sku:'BSR9M2K5', href:'/bharat-search/registry/', formattedPrice:'₹49.00', showOnShopShelf:false, source:'product' },
  { slug:'bharat-search-statistics', name:'Bharat Search · Statistics', blurb:'Find authoritative national, state and sectoral statistical datasets and survey resources.', sku:'BSS6K7P4', href:'/bharat-search/statistics/', formattedPrice:'₹49.00', showOnShopShelf:false, source:'product' },
  { slug:'bharat-search-yojana', name:'Bharat Search · Yojana', blurb:'Discover government schemes by topic and use official portals to check eligibility, benefits and applications.', sku:'BSY5K8Q2', href:'/bharat-search/yojana/', formattedPrice:'₹49.00', showOnShopShelf:false, source:'product' },
  { slug:'elsewhere-cruise', name:'Elsewhere · Cruise', blurb:'Cruise planning service fee; excludes fares.', sku:'ECR9Q4M6', href:'/elsewhere/cruise/', formattedPrice:'₹899.00', showOnShopShelf:false, source:'product' },
  { slug:'elsewhere-flight', name:'Elsewhere · Flight', blurb:'Flight planning service fee; excludes fares and third-party bookings.', sku:'EFL8M3Q7', href:'/elsewhere/flight/', formattedPrice:'₹899.00', showOnShopShelf:false, source:'product' },
  { slug:'elsewhere-rail', name:'Elsewhere · Rail', blurb:'Rail planning service fee; excludes tickets.', sku:'ERL5K8Q2', href:'/elsewhere/rail/', formattedPrice:'₹499.00', showOnShopShelf:false, source:'product' },
  { slug:'get-kosh', name:'GetKosh', blurb:'Service fee only, not stored value or a card balance.', sku:'GTK8M5Q2', href:'/get-kosh/', formattedPrice:'₹299.00', showOnShopShelf:false, source:'product' },
  { slug:'niji-setu-khata', name:'Niji Setu · Khata', blurb:'Invoice creation service.', sku:'NJK6Q8M3', href:'/niji-setu/khata/', formattedPrice:'₹299.00', showOnShopShelf:false, source:'product' },
  { slug:'niji-setu-parichay', name:'Niji Setu · Parichay', blurb:'Digital profile service.', sku:'NJP7M4Q2', href:'/niji-setu/parichay/', formattedPrice:'₹99.00', showOnShopShelf:false, source:'product' },
  { slug:'udyam-bids', name:'UdyamBids', blurb:'Tender discovery service.', sku:'UDB7K4Q9', href:'/udyam-bids/', formattedPrice:'₹299.00', showOnShopShelf:false, source:'product' },
  { slug:'contribute', name:'Contribute', blurb:'Contribute from WECARE.DIGITAL.', sku:'CNT5Q2M8', href:'/shop/contribute/', formattedPrice:'₹300.00', showOnShopShelf:false, source:'product' },
];

