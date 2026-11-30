#!/usr/bin/env python3
"""Check or regenerate the public website's read-only Flow question inventory.
Source assets remain unchanged; dynamic expressions and payloads are data, not executable.
"""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "amplify/functions/messaging/whatsapp-business-api/flows/published"
DEST = ROOT / "src/lib/websiteFlowForms.json"
SOURCES = {
    "submit-request": [
        "submit-request",
        "993516553092471"
    ],
    "request-amendment": [
        "request-amendment",
        "2408621596338289"
    ],
    "drop-docs": [
        "f003-drop-docs",
        "39581903361452878"
    ],
    "shipments-track": [
        "shipments",
        "1804165164183485"
    ],
    "request-pickup": [
        "request-pickup",
        "2988393421499259"
    ],
    "leave-review": [
        "f002-leave-review",
        "993862443003108"
    ],
    "subscribe": [
        "subscribe",
        "2413873616105042"
    ]
}
FIELD_TYPES = {"TextInput", "TextArea", "Dropdown", "RadioButtonsGroup", "DocumentPicker", "DatePicker"}

def walk(value):
    if isinstance(value, list):
        for child in value:
            yield from walk(child)
    elif isinstance(value, dict):
        if value.get("type") == "Image":
            return
        yield value
        for key, child in value.items():
            if key != "__example__":
                yield from walk(child)

def project_field(node):
    out = {"type": node["type"], "name": node["name"], "label": node["label"],
           "required": node.get("required") is True or node.get("min-uploaded-documents", 0) > 0}
    limit = node.get("max-length") or node.get("max-chars")
    if limit:
        out["maxLength"] = limit
    for source, target in (
        ("helper-text", "helperText"), ("description", "description"), ("data-source", "options"),
        ("min-uploaded-documents", "minFiles"), ("max-uploaded-documents", "maxFiles"),
        ("max-file-size-kb", "maxFileSizeKb"), ("allowed-mime-types", "allowedMimeTypes"),
        ("input-type", "inputType"),
    ):
        if node.get(source):
            out[target] = node[source]
    return out

def inventory():
    result = {}
    for key, (filename, flow_id) in SOURCES.items():
        path = SOURCE / (filename + ".json")
        source = json.loads(path.read_text(encoding="utf-8"))
        screens = []
        for screen in source["screens"]:
            nodes = list(walk(screen["layout"]))
            screens.append({
                "id": screen["id"], "title": screen["title"],
                "copy": [{"type": n["type"], "text": n["text"]} for n in nodes
                         if str(n.get("type", "")).startswith("Text")
                         and n["type"] not in {"TextInput", "TextArea"} and isinstance(n.get("text"), str)],
                "fields": [project_field(n) for n in nodes if n.get("type") in FIELD_TYPES],
                "footer": [{"label": n["label"], "action": n["on-click-action"]}
                           for n in nodes if n.get("type") == "Footer"],
            })
        result[key] = {"source": path.relative_to(ROOT).as_posix(), "flowId": flow_id,
                       "version": source["version"], "screens": screens}
    return result

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    result = inventory()
    if args.write:
        DEST.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    elif json.loads(DEST.read_text(encoding="utf-8")) != result:
        raise SystemExit("Website Flow question inventory differs from source. Review the original asset, then regenerate with --write.")
    print(f"Verified {len(result)} published Flow source snapshots.")
