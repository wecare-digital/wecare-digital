"""Vertex AI model discovery (read only): publisher models, project models and endpoints.

Auth: Workload Identity Federation token for the service account (no key), scope cloud-platform. The service account
holds roles/aiplatform.viewer only, so IAM is what keeps this read only; every call here is a GET. No prediction or generation call exists in this module (those are paid and need owner approval).
"""
import re
from typing import List

import ph_core as core
import ph_gapi as g

SCOPE = "https://www.googleapis.com/auth/cloud-platform"
_LOCATION = re.compile(r"[a-z]{2,20}-[a-z]{2,20}[0-9]{1,2}")
_PUB = re.compile(r"[a-z][a-z0-9\-]{1,40}")
DEFAULT_LOCATION = "us-central1"
HINTS = {403: "service account lacks Vertex AI read permission (roles/aiplatform.viewer is the intended role)"}


def _page(size, token):
    return "pageSize=%d" % size + ("&pageToken=" + token if token else "")


class VertexAdapter:
    def __init__(self, tokens, http=None):
        self.api = g.GoogleCaller(tokens, http)

    def _loc(self, args):
        return g.need_str({"l": args.get("location", DEFAULT_LOCATION)}, "l", _LOCATION, "location")

    def _get(self, what, url):
        return self.api.call(what, "GET", url, [SCOPE], hints=HINTS)

    def _project(self, args, kind):
        g.reject_unknown(args, ("location",) + tuple(g.PAGING))
        loc = self._loc(args)
        return self._get("Vertex list " + kind, "https://%s-aiplatform.googleapis.com/v1/projects/%s/locations/%s/%s?%s"
                         % (loc, g.GCP_PROJECT, loc, kind, _page(*g.paging(args))))

    def models(self, args):
        d = self._project(args, "models")
        return {"models": [{k: m.get(k) for k in ("name", "displayName", "versionId", "createTime", "supportedDeploymentResourcesTypes")}
                           for m in d.get("models", [])], "nextPageToken": d.get("nextPageToken")}

    def endpoints(self, args):
        d = self._project(args, "endpoints")
        return {"endpoints": [{"name": e.get("name"), "displayName": e.get("displayName"), "createTime": e.get("createTime"),
                               "deployedModels": len(e.get("deployedModels", []))} for e in d.get("endpoints", [])],
                "nextPageToken": d.get("nextPageToken")}

    def publisher_models(self, args):
        g.reject_unknown(args, ("publisher",) + tuple(g.PAGING))
        pub = g.need_str({"p": args.get("publisher", "google")}, "p", _PUB, "publisher")
        d = self._get("Vertex list publisher models", "https://aiplatform.googleapis.com/v1beta1/publishers/%s/models?%s&listAllVersions=false"
                      % (pub, _page(*g.paging(args))))
        return {"publisherModels": [{k: m.get(k) for k in ("name", "versionId", "launchStage", "openSourceCategory")}
                                    for m in d.get("publisherModels", [])], "nextPageToken": d.get("nextPageToken")}

    def tools(self) -> List[core.ToolSpec]:
        S, R, o = "google-vertex", core.READ, core.object_schema
        loc = {"location": {"type": "string", "pattern": _LOCATION.pattern, "description": "default us-central1"}}
        return [
            core.ToolSpec("vertex_list_publisher_models", S, "Discover Google publisher models (Gemini and others) available to Vertex AI. Read only.", R,
                          o(dict(g.PAGING, publisher={"type": "string"})), self.publisher_models),
            core.ToolSpec("vertex_list_models", S, "List models uploaded to the project in a region. Read only.", R, o(dict(g.PAGING, **loc)), self.models),
            core.ToolSpec("vertex_list_endpoints", S, "List Vertex AI endpoints of the project in a region. Read only.", R, o(dict(g.PAGING, **loc)), self.endpoints),
        ]
