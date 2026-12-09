#!/usr/bin/env python3
"""Provider-free Chromium geometry check using the actual shared and local CSS.

This exercises the forecast and search cascade in isolated DOM fixtures; it is
not a live-site or full React integration test. No API requests or credentials.
"""
import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return (ROOT / path).read_text()


def style(path):
    matches = re.findall(r"<style jsx(?: global)?>\{\x60([\s\S]*?)\x60\}</style>", read(path))
    # VayuLokLive also carries one global block for parts rendered by shared components.
    assert 1 <= len(matches) <= 2, f"Unexpected style block count in {path}"
    return "\n".join(matches)


def selected(source, predicate):
    result = "\n".join(line for line in source.splitlines() if predicate(line.strip()))
    assert result.strip(), "Expected production CSS rules"
    return result


def fixture_css():
    timeline = style("src/components/VayuLokReferenceTimeline.tsx")
    live = style("src/components/VayuLokLive.tsx")
    compare = style("src/components/VayuLokCompare.tsx")
    forecast = selected(timeline, lambda line: ".nc-v13-forecast-layout" in line or
                        line.startswith((".nc-v13-selected-forecast{", ".nc-v13-forecast-rail-card{")))
    live = selected(live, lambda line: ".vl-live-search-field input" in line or
                    line.startswith(".vl-live-search-field{"))
    # Reproduce the extra per-component styled-jsx classes on the two local
    # selector families. Without these the original comparison rule may pass
    # in a raw, unscoped stylesheet even though the compiled rule overrides it.
    live = live.replace(".vl-live-connected-workspace[data-v13-mode] .vl-live-search-field input",
                        ".vl-live-connected-workspace.fixture-live[data-v13-mode] .vl-live-search-field.fixture-live input.fixture-live")
    live = live.replace(".vl-live-search-field input", ".vl-live-search-field.fixture-live input.fixture-live")
    compare = selected(compare, lambda line: ".nc-compare-search-field input" in line)
    compare = compare.replace(".nc-compare-search-field input",
                              ".nc-compare-search-field.fixture-compare input.fixture-compare")
    tokens = re.search(r":root\s*\{[^}]+\}", read("src/styles/tokens.css"))
    assert tokens, "Missing shared token declarations"
    return "\n".join((tokens.group(), read("src/styles/public-interactions.css"), forecast, live, compare))


def field(name, comparison=False):
    classes = "nc-compare-search-field fixture-compare" if comparison else "vl-live-search-field fixture-live"
    if name.startswith("world"):
        classes += " vl-live-world-search"
    scope = "fixture-compare" if comparison else "fixture-live"
    world = name.startswith("world")
    label_text = {"world-from": "From", "world-to": "To"}.get(name, "Search city or PIN code")
    label = f'<span data-public-field-label-row=""><span data-public-field-label="">{label_text}</span></span>'
    selection = ' data-public-selected-placeholder=""' if world else ''
    placeholder = "Kolkata" if world else "Search city or PIN code"
    return (f'<div class="{classes}" data-public-search-field="compact">' + label +
            f'<input class="{scope}" type="search" aria-label="{name}" value="Kolkata" placeholder="{placeholder}"{selection}>'
            '<button class="public-search-clear" type="button">Clear</button>'
            '<button class="voice-search-mic" type="button">Mic</button></div>')


def frame_document(css, direction):
    modes = []
    for mode in ("air", "weather"):
        modes.append(f'<section class="vl-live-connected-workspace fixture-live" data-v13-mode="{mode}">'
                     + field("primary") + field("world-from") + field("world-to")
                     + field("comparison", comparison=True)
                     + '<div class="nc-v13-forecast-layout"><article class="nc-v13-selected-forecast">'
                     '<strong>24</strong><p>Selected forecast</p></article>'
                     '<div class="nc-v13-forecast-rail-card">Forecast rail</div></div></section>')
    return (f'<!doctype html><html dir="{direction}"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1">'
            '<style>html,body{margin:0;overflow:hidden}body{font:16px Arial,sans-serif;padding:12px;box-sizing:border-box}'
            'section{margin-bottom:12px}.fixture-live[data-v13-mode]{display:block}'
            + css + '</style></head><body class="vl-page">' + "".join(modes) + '</body></html>')


CHECK = """
const results = [];
function check(frame, scenario) {
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  const fail = (message) => { throw new Error(message); };
  if (win.innerWidth !== scenario.width) fail('incorrect fixture viewport ' + win.innerWidth);
  let fields = 0, grids = 0;
  for (const grid of doc.querySelectorAll('.nc-v13-forecast-layout')) {
    const s = win.getComputedStyle(grid);
    const a = grid.children[0].getBoundingClientRect(), b = grid.children[1].getBoundingClientRect();
    if (s.display !== 'grid') fail('forecast missing grid');
    const columns = s.gridTemplateColumns.split(/\\s+/).length;
    if (scenario.width > 640) {
      if (columns !== 2 || Math.abs(a.top - b.top) > 1 ||
          !(a.right <= b.left || b.right <= a.left)) fail('desktop forecast must be side by side');
    } else {
      if (columns !== 1 || b.top < a.bottom + 1 || Math.abs(a.left - b.left) > 1)
        fail('mobile forecast must stack with a gap');
    }
    grids++;
  }
  for (const parent of doc.querySelectorAll('[data-public-search-field]')) {
    const input = parent.querySelector('input');
    if (!input) fail('missing search input');
    if (parent.hasAttribute('data-public-search-icon') || parent.querySelector('.public-search-icon'))
      fail(input.getAttribute('aria-label') + ': leading search icon must be absent');
    const pad = parseFloat(win.getComputedStyle(input).paddingInlineStart);
    if (pad !== 10)
      fail(input.getAttribute('aria-label') + ': unexpected leading padding (' + pad + ')');
    const radii = [parent,input,...parent.querySelectorAll('button.public-search-clear,button.voice-search-mic')].map(node=>win.getComputedStyle(node).borderRadius);
    const integrated = true;
    const expected = ['13px', '10px', '50%', '50%'];
    const label = parent.querySelector('[data-public-field-label]');
    if (!label) fail('missing integrated label');
    if (input.hasAttribute('data-public-selected-placeholder')) {
      const side = input.getAttribute('aria-label');
      if (label.textContent !== (side === 'world-from' ? 'From' : 'To')) fail(side + ': wrong default label');
      input.value = '';
      if (win.getComputedStyle(input,'::placeholder').opacity !== '1') fail(side + ': selected city hidden at rest');
      input.value = 'Kolkata';
    }
    if (radii.some((radius,index)=>radius!==expected[index])) fail(input.getAttribute('aria-label') + ': V4 search frame and circular accessories (' + radii.join(', ') + ')');
    const frameRect = parent.getBoundingClientRect();
    const controlRects = [input,...parent.querySelectorAll('button')].map(node=>node.getBoundingClientRect());
    if (controlRects.some(rect=>rect.width<=0||rect.left<frameRect.left-1||rect.right>frameRect.right+1||rect.top<frameRect.top-1||rect.bottom>frameRect.bottom+1)) fail(input.getAttribute('aria-label') + ': controls must stay inside the field');
    if (integrated) {
      const labelRect=parent.querySelector('[data-public-field-label-row]').getBoundingClientRect();
      if (labelRect.bottom>controlRects[0].top+1) fail(input.getAttribute('aria-label') + ': label overlaps input');
    }
    fields++;
  }
  if (fields !== 8 || grids !== 2) fail('fixture did not exercise both modes and all searches');
  return {fields, grids};
}
const scenarios = SCENARIOS;
for (const scenario of scenarios) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'display:block;border:0;width:' + scenario.width + 'px;height:1600px';
  frame.onload = () => {
    if (frame.dataset.checked) return;
    frame.dataset.checked = 'true';
    try { results.push({...scenario, document: undefined, ...check(frame, scenario), status: 'pass'}); }
    catch (e) { results.push({...scenario, document: undefined, status: 'fail', error: String(e)}); }
    if (results.length === scenarios.length)
      document.getElementById('result').textContent = JSON.stringify(results);
  };
  frame.srcdoc = scenario.document;
  document.body.appendChild(frame);
}
"""


def main():
    chrome = os.environ.get("CHROME_BIN") or next(
        (path for name in ("google-chrome", "chromium", "chromium-browser") if (path := shutil.which(name))), None)
    if not chrome:
        raise SystemExit("Install Chromium or set CHROME_BIN; this gate must not silently skip")
    css = fixture_css()
    matrix = [(1440, "ltr"), (900, "ltr"), (640, "ltr"), (390, "ltr"),
              (280, "ltr"), (390, "rtl"), (280, "rtl")]
    scenarios = [{"width": width, "direction": direction, "document": frame_document(css, direction)}
                 for width, direction in matrix]
    # Prevent an embedded closing script tag from ending the outer script.
    script = CHECK.replace("SCENARIOS", json.dumps(scenarios).replace("</", "<\\/"))
    document = '<!doctype html><meta charset="utf-8"><pre id="result">PENDING</pre><script>' + script + '</script>'
    with tempfile.TemporaryDirectory(prefix="wecare-climate-geometry-") as tmp:
        target = Path(tmp) / "fixture.html"
        target.write_text(document)
        args = [chrome, "--headless", "--disable-gpu", "--disable-background-networking",
                "--disable-sync", "--no-first-run", "--no-default-browser-check",
                "--virtual-time-budget=12000", "--dump-dom", "--user-data-dir=" + str(Path(tmp) / "profile")]
        if hasattr(os, "geteuid") and os.geteuid() == 0:
            # Root-only local container support, for this generated offline fixture.
            args.append("--no-sandbox")
        result = subprocess.run(args + [target.as_uri()], text=True, capture_output=True, timeout=60, check=True)
    report = re.search(r'<pre id="result">([^<]+)</pre>', result.stdout)
    if not report or report.group(1) == "PENDING":
        raise SystemExit("Chromium geometry checks did not complete")
    rows = json.loads(html.unescape(report.group(1)))
    print(json.dumps(rows, indent=2))
    if len(rows) != len(matrix) or any(row["status"] != "pass" for row in rows):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
