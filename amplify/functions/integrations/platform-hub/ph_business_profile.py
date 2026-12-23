"""Google Business Profile read tools: accounts, locations, reviews.

Auth: Workload Identity Federation token (scope business.manage; Google offers no read-only scope). Only GET calls exist
here. Live status: the project's Business Profile API quota is 0, so Google answers HTTP 429 RESOURCE_EXHAUSTED until the
access request is approved; the tools report that rather than hide it.
"""
import re
from typing import List

import ph_core as core
import ph_gapi as g

SCOPE = "https://www.googleapis.com/auth/business.manage"
_ID = re.compile(r"\d{1,24}")
_ORDER = re.compile(r"(updateTime|rating)( desc)?")
LOCATION_FIELDS = "name,title,storeCode,websiteUri,phoneNumbers,categories,storefrontAddress,metadata"
HINTS = {429: "Business Profile API quota is 0 for this project until Google approves the API access request (owner form)"}


def _page(size, token, key="pageSize"):
    return "%s=%d" % (key, size) + ("&pageToken=" + token if token else "")


class BusinessProfileAdapter:
    def __init__(self, tokens, http=None):
        self.api = g.GoogleCaller(tokens, http)

    def _get(self, what, url):
        return self.api.call(what, "GET", url, [SCOPE], hints=HINTS)

    def accounts(self, args):
        g.reject_unknown(args, g.PAGING)
        d = self._get("Business Profile list accounts",
                      "https://mybusinessaccountmanagement.googleapis.com/v1/accounts?" + _page(*g.paging(args)))
        return {"accounts": [{k: a.get(k) for k in ("name", "accountName", "type", "role", "verificationState")}
                             for a in d.get("accounts", [])], "nextPageToken": d.get("nextPageToken")}

    def locations(self, args):
        g.reject_unknown(args, ("account_id",) + tuple(g.PAGING))
        acct = g.need_str(args, "account_id", _ID)
        d = self._get("Business Profile list locations",
                      "https://mybusinessbusinessinformation.googleapis.com/v1/accounts/%s/locations?readMask=%s&%s"
                      % (acct, LOCATION_FIELDS, _page(*g.paging(args, 100))))
        return {"locations": d.get("locations", []), "nextPageToken": d.get("nextPageToken")}

    def reviews(self, args):
        g.reject_unknown(args, ("account_id", "location_id", "order_by") + tuple(g.PAGING))
        acct, loc = g.need_str(args, "account_id", _ID), g.need_str(args, "location_id", _ID)
        order = g.need_str(args, "order_by", _ORDER, required=False)
        url = "https://mybusiness.googleapis.com/v4/accounts/%s/locations/%s/reviews?%s" % (acct, loc, _page(*g.paging(args, 50)))
        if order:
            url += "&orderBy=" + order.replace(" ", "%20")
        d = self._get("Business Profile list reviews", url)
        return {"reviews": [{"name": r.get("name"), "starRating": r.get("starRating"), "comment": r.get("comment"),
                             "createTime": r.get("createTime"), "updateTime": r.get("updateTime"),
                             "hasReply": bool(r.get("reviewReply"))} for r in d.get("reviews", [])],
                "averageRating": d.get("averageRating"), "totalReviewCount": d.get("totalReviewCount"),
                "nextPageToken": d.get("nextPageToken")}

    def tools(self) -> List[core.ToolSpec]:
        S, R, o = "google-business-profile", core.READ, core.object_schema
        i = {"type": "string", "pattern": _ID.pattern}
        return [
            core.ToolSpec("gbp_list_accounts", S, "List Business Profile accounts.", R, o(dict(g.PAGING)), self.accounts),
            core.ToolSpec("gbp_list_locations", S, "List locations of a Business Profile account.", R, o(dict(g.PAGING, account_id=i), ("account_id",)), self.locations),
            core.ToolSpec("gbp_list_reviews", S, "List reviews of a location (read only; replies are not exposed).", R,
                          o(dict(g.PAGING, account_id=i, location_id=i, order_by={"type": "string", "enum": ["updateTime", "updateTime desc", "rating", "rating desc"]}),
                            ("account_id", "location_id")), self.reviews),
        ]
