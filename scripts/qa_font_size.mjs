// Compare computed font sizes in the same units, respecting the browser's root size.
export function tokenFontSize(page, token) {
  return page.evaluate(name => {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;font-size:var(' + name + ') !important';
    document.body.append(probe);
    try {
      if (!getComputedStyle(document.documentElement).getPropertyValue(name).trim()) throw new Error('Missing ' + name);
      return getComputedStyle(probe).fontSize;
    } finally {
      probe.remove();
    }
  }, token);
}
