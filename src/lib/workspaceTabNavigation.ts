/** Horizontal, manually activated tablists. Arrow keys move focus only. */
export function workspaceTabTarget(key: string, index: number, count: number, rtl = false): number | null {
  if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1 || index < 0 || index >= count) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  const delta = (key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
  return (index + delta + count) % count;
}
