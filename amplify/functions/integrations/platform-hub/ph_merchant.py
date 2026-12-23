"""Google Merchant Center read tools (Merchant API v1): accounts, products, account issues, product status roll-ups.

Auth: Workload Identity Federation token for the service account (no key), scope `content`. The service account must
also be a user on the Merchant Center account itself; until then Merchant API answers HTTP 404 and these tools say so.
"""
import re
from typing import List

import ph_core as core
import ph_gapi as g

SCOPE = "https://www.googleapis.com/auth/content"
HOST = "https://merchantapi.googleapis.com/"
_ACCOUNT = re.compile(r"\d{1,20}")
_FILTER = re.compile(r'[A-Za-z_]+ = "[A-Za-z_ ]{1,40}"( AND [A-Za-z_]+ = "[A-Za-z_ ]{1,40}")*')
HINTS = {404: "Merchant Center has no account visible to this service account; add wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com "
               "as a user in Merchant Center"}


def _page(size, token):
    return "pageSize=%d" % size + ("&pageToken=" + token if token else "")


def _brief_product(p):
    attrs = p.get("productAttributes") or {}
    status = p.get("productStatus") or {}
    return {"name": p.get("name"), "offerId": p.get("offerId"), "contentLanguage": p.get("contentLanguage"),
            "feedLabel": p.get("feedLabel"), "title": attrs.get("title"), "availability": attrs.get("availability"),
            "price": attrs.get("price"), "destinationStatuses": status.get("destinationStatuses"),
            "itemLevelIssues": [{k: i.get(k) for k in ("code", "severity", "resolution", "attribute", "description")}
                                for i in status.get("itemLevelIssues", [])][:10]}


class MerchantAdapter:
    def __init__(self, tokens, http=None):
        self.api = g.GoogleCaller(tokens, http)

    def _get(self, what, path):
        return self.api.call(what, "GET", HOST + path, [SCOPE], hints=HINTS)

    def accounts(self, args):
        g.reject_unknown(args, g.PAGING)
        d = self._get("Merchant list accounts", "accounts/v1/accounts?" + _page(*g.paging(args)))
        return {"accounts": [{k: a.get(k) for k in ("name", "accountId", "accountName", "adultContent", "languageCode", "testAccount")}
                             for a in d.get("accounts", [])], "nextPageToken": d.get("nextPageToken")}

    def products(self, args):
        g.reject_unknown(args, ("account_id",) + tuple(g.PAGING))
        acct = g.need_str(args, "account_id", _ACCOUNT)
        d = self._get("Merchant list products", "products/v1/accounts/%s/products?%s" % (acct, _page(*g.paging(args, 250))))
        return {"products": [_brief_product(p) for p in d.get("products", [])], "nextPageToken": d.get("nextPageToken")}

    def issues(self, args):
        g.reject_unknown(args, ("account_id",) + tuple(g.PAGING))
        acct = g.need_str(args, "account_id", _ACCOUNT)
        d = self._get("Merchant account issues", "accounts/v1/accounts/%s/issues?%s" % (acct, _page(*g.paging(args))))
        return {"accountIssues": [{k: i.get(k) for k in ("name", "title", "severity", "impactedDestinations", "detail", "documentationUri")}
                                  for i in d.get("accountIssues", [])], "nextPageToken": d.get("nextPageToken")}

    def product_status(self, args):
        g.reject_unknown(args, ("account_id", "filter") + tuple(g.PAGING))
        acct = g.need_str(args, "account_id", _ACCOUNT)
        f = g.need_str(args, "filter", _FILTER, required=False)
        path = "issueresolution/v1/accounts/%s/aggregateProductStatuses?%s" % (acct, _page(*g.paging(args, 250)))
        if f:
            from urllib.parse import quote
            path += "&filter=" + quote(f, safe="")
        d = self._get("Merchant product status", path)
        return {"aggregateProductStatuses": d.get("aggregateProductStatuses", []), "nextPageToken": d.get("nextPageToken")}

    def tools(self) -> List[core.ToolSpec]:
        S, R, o = "google-merchant", core.READ, core.object_schema
        acct = {"type": "string", "pattern": _ACCOUNT.pattern}
        return [
            core.ToolSpec("merchant_list_accounts", S, "List Merchant Center accounts visible to the service account (Merchant API v1).", R, o(dict(g.PAGING)), self.accounts),
            core.ToolSpec("merchant_list_products", S, "List products of a Merchant Center account with item-level issues (Merchant API v1).", R,
                          o(dict(g.PAGING, account_id=acct), ("account_id",)), self.products),
            core.ToolSpec("merchant_list_account_issues", S, "List account-level issues of a Merchant Center account.", R,
                          o(dict(g.PAGING, account_id=acct), ("account_id",)), self.issues),
            core.ToolSpec("merchant_product_status", S, "Aggregate product status counts and top issues by reporting context and country.", R,
                          o(dict(g.PAGING, account_id=acct, filter={"type": "string", "description": 'e.g. reportingContext = "SHOPPING_ADS" AND country = "IN"'}), ("account_id",)),
                          self.product_status),
        ]
