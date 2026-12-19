export type WsPlatformView = 'settings' | 'architecture' | 'lambda-inventory' | 'code-repo';
export function resolveWsPlatformView(raw: string | string[] | undefined): WsPlatformView {
  return raw === 'architecture' || raw === 'lambda-inventory' || raw === 'code-repo' ? raw : 'settings';
}
export function canAccessWsPlatform(role: string, loading: boolean): boolean {
  return !loading && role === 'Admin';
}
