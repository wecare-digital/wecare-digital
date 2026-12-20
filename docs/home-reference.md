# Home visual reference

Use the deployed Home route as the visual baseline for public service pages. The Visa directory shows the same system with catalogue filtering. Workspace views share the tokens and controls while retaining their own navigation and access rules.

## Layout and type

- Use the shared header, menu, cart, support controls and footer. Respect the existing safe-area gutters, 16 px on phones and 24 px on larger screens.
- Use Inter from the shared font stack. Read hero, body and supporting type from the public tokens. Keep the real heading in the HTML. Let long names wrap, including with larger text or right-to-left reading direction.
- Home pairs the hero with four service links from 1040 px. At 768–1039 px the links form one row below search. Below 768 px use two columns, falling back to one below 350 px or when the layout is confined to one fold pane.
- Preserve a logical reading order from heading to search, links, service explanation and contact. Keep page-specific content and actions relevant to each destination.

## Controls and colour

Use the shared forest ink #1A3A2A and lime action colour #D1F470. Pull the four card fills and accents from PUBLIC_SHELF_CARD_PALETTE. Keep the icon, short title, 36 × 3 px accent, description and action together in a single link. Let the action settle at the bottom without a fixed card height. Give keyboard focus and pointer hover visible cues. A label must convey the action independently of colour.

Use PublicSearchLabel and PublicSearchAccessories inside the standard field. Keep explicit accessible names, visible result feedback, keyboard clearing, voice entry and focus return. Search the existing menu catalogue for public destinations. Leave authenticated customer actions in their existing menu flow. Keep the initial links available without JavaScript.

## Release checks

Build the static export, then run scripts/verify_home_reference.mjs against a local server using PUBLIC_QA_BASE. The test covers links, metadata, keyboard interaction, narrow and large displays and automated accessibility. Run the shared design, navigation and Home motion suites too. Check the final Home URL and each featured destination on the published build.
