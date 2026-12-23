export type WsPlatformView = 'settings' | 'architecture' | 'lambda-inventory' | 'code-repo' | 'automation' | 'content' | 'ai-approvals';
export function resolveWsPlatformView(raw: string | string[] | undefined): WsPlatformView {
  return raw === 'architecture' || raw === 'lambda-inventory' || raw === 'code-repo' || raw === 'automation' || raw === 'content' || raw === 'ai-approvals' ? raw : 'settings';
}
export function canAccessWsPlatform(role: string, loading: boolean): boolean {
  return !loading && role === 'Admin';
}

export type WsAdminSection = 'automation' | 'content';
export function resolveWsAdminTool(section: WsAdminSection, raw: string | string[] | undefined): string {
  if(section==='automation') return raw==='schedules'||raw==='knowledge'?raw:'rules';
  return raw==='seo-tools'||raw==='seo-pages'||raw==='links'?raw:'blog';
}
