"""eCourts India: case-status lookup (READ only), registered as a skeleton that refuses until the contract is known.
BLOCKER (documented, not guessed): the repository holds no eCourts API contract. The only references are the secret
name `ecourts-india` (a bare key string, no endpoint, no auth scheme, no field list) and a public link to
https://services.ecourts.gov.in/ in src/components/dastavez/LegalTool.tsx. The public eCourts web services are
captcha-gated and are not a documented machine API, so no endpoint, header or parameter is invented here.
Until the owner supplies the provider's API documentation (base URL, auth scheme, request and response fields), the tool
validates its input and then answers with a clear "contract unknown" refusal. It makes no network call and reads no secret.
To finish it: set CONTRACT below from the provider documentation, implement `_lookup`, add fake-HTTP tests, then flip
`implemented` for the registry row. The tool name, schema and risk class (READ) are final.
"""
import re
from typing import Any, Dict, Optional
import ph_comms as comms
import ph_core as core
from ph_core import HubError, ToolSpec, object_schema
CONTRACT: Optional[Dict[str, Any]] = None   # None = unknown. Never fill this from memory or guesswork.
REFUSAL = ("eCourts lookup is not available: the provider API contract (base URL, authentication scheme, request and "
           "response fields) is not in this repository and has not been confirmed by the owner. No request was made.")
_CNR = re.compile(r"^[A-Z]{4}[0-9A-Z]{12}$")   # 16-character Case Number Record
class EcourtsAdapter:
    def __init__(self, contract: Optional[Dict[str, Any]] = None):
        self._contract = contract if contract is not None else CONTRACT
    def case_status(self, args):
        comms.reject_unknown(args, {"cnr"})
        cnr = args.get("cnr")
        if not isinstance(cnr, str) or not _CNR.match(cnr):
            raise HubError("cnr must be a 16-character CNR (4 letters then 12 letters or digits), upper case")
        if self._contract is None:
            raise HubError(REFUSAL)
        raise HubError("eCourts contract is set but no lookup is implemented for it yet.")
    def tools(self):
        return [ToolSpec("ecourts_case_status", "ecourts",
                         "Look up a case by CNR (READ only). Refuses with 'contract unknown' until the provider API contract is supplied.",
                         core.READ, object_schema({"cnr": {"type": "string", "pattern": "^[A-Z]{4}[0-9A-Z]{12}$"}}, ("cnr",)), self.case_status)]
