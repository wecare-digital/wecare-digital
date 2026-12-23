# Microsoft setup

Verify each step against Microsoft's current docs before relying on it; this part is not built or tested.

1. **Developer token** (Microsoft Advertising): Developer Portal, sign in as the super admin of the ad
   account. Store with the OAuth values below.
2. **Entra app registration** (portal.azure.com > Entra ID > App registrations > New):
   name `wecare-platform-hub`; supported accounts: *any organizational directory and personal Microsoft
   accounts* if the ad account is a personal Microsoft account, otherwise single tenant; redirect URI
   (Web) `https://wecare.digital/api/integrations/microsoft/oauth/callback` (route not built yet);
   create a client secret with a 6 month expiry. Scope requested: `https://ads.microsoft.com/msads.manage offline_access`.
3. **Consent once** as the ad-account user with the authorization-code flow plus PKCE, then store:
   `wecare/microsoft/ads` = `{developer_token, client_id, client_secret, refresh_token, customer_id, account_id}`.
   Microsoft Advertising has no workload-identity or service-principal option, so this one credential is
   long-lived by necessity. Rotate the client secret before expiry and re-consent if the refresh token lapses.
4. **UET**: create the tag in Microsoft Advertising > Conversion tracking > UET tags. Deploy it through GTM
   with the Microsoft Advertising Universal Event Tracking template (the hub's GTM adapter can create it
   paused, with approval). Add conversion goals for the Razorpay `purchase` event.
5. **Bing Webmaster API key**: Bing Webmaster Tools > Settings > API access. Already present in
   `wecare/bing/api` and probed successfully.
6. **IndexNow**: generate a key (8-128 hex characters), host it at `https://wecare.digital/<key>.txt`
   containing the key, submit URLs to `https://api.indexnow.org/indexnow`.
7. Budget, bid and campaign-status tools must use risk `budget` (approval required) when written.
