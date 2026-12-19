/** Never displace contact-scoped or explicit editor/channel navigation. */
export function shouldShowWsTasks(role: string,loading:boolean,ready:boolean,query:Record<string,unknown>): boolean {
  return ready && !loading && (role==='Admin'||role==='Operator') && query.view==='tasks' && !('contactId' in query) && !('channel' in query) && !('editor' in query);
}
