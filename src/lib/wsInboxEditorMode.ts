/** The rich editor is a staff write surface. Deep links stay in the exact-contact Inbox. */
export function canUseFullWsEditor(role: string, loading: boolean): boolean {
  return !loading && (role === 'Admin' || role === 'Operator');
}

export function shouldShowFullWsEditor(
  role: string, loading: boolean, ready: boolean,
  query: { editor?: unknown; contactId?: unknown; channel?: unknown },
): boolean {
  return canUseFullWsEditor(role, loading) && ready && query.editor === 'full'
    && query.contactId === undefined && query.channel === undefined;
}
