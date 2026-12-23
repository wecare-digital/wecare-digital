/** Save text the page already holds. Nothing is uploaded, cached or stored. */
export function downloadText(name: string, mime: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = name.replace(/[^A-Za-z0-9._-]/g, '_'); a.click();
  URL.revokeObjectURL(url);
}
