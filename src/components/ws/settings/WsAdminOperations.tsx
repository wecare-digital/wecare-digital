import Link from 'next/link';
import dynamic from 'next/dynamic';
import {useRouter} from 'next/router';
import {resolveWsAdminTool, type WsAdminSection} from '../../../lib/wsPlatformAccess';

const Rules = dynamic(() => import('../../workspace/messaging/Automation'), {ssr:false});
const Schedules = dynamic(() => import('../../workspace/messaging/Scheduled'), {ssr:false});
const Knowledge = dynamic(() => import('../../workspace/messaging/DocsScraper'), {ssr:false});
const BlogManager = dynamic(() => import('../../workspace/seo/BlogManager'), {ssr:false});
const SeoTools = dynamic(() => import('../../workspace/seo/Tools'), {ssr:false});
const SeoPages = dynamic(() => import('../../workspace/seo/PagesManager'), {ssr:false});
const Links = dynamic(() => import('../../workspace/messaging/Links'), {ssr:false});

const TOOLS = {
  automation: [{id:'rules',label:'Rules'},{id:'schedules',label:'Schedules'},{id:'knowledge',label:'Knowledge'}],
  content: [{id:'blog',label:'Blog'},{id:'seo-tools',label:'SEO tools'},{id:'seo-pages',label:'SEO pages'},{id:'links',label:'Short links'}],
} as const;

/** Mounted only inside the Admin-gated WS Settings section. Existing panels
 * retain their own backend APIs, confirmations and authorization. */
export default function WsAdminOperations({section,user,signOut}:{section:WsAdminSection;user?:unknown;signOut?:()=>void}) {
  const router=useRouter();
  const tool=resolveWsAdminTool(section,router.query.tool);
  return <section aria-label={section==='automation'?'Automation':'Content'}>
    <nav className="ws-admin-tools" aria-label={section==='automation'?'Automation tools':'Content tools'}>
      {TOOLS[section].map(item=><Link key={item.id} aria-current={tool===item.id?'page':undefined} href={{pathname:'/ws/settings',query:{view:section,tool:item.id}}}>{item.label}</Link>)}
    </nav>
    {tool==='rules' && <Rules embedded user={user} signOut={signOut}/>}
    {tool==='schedules' && <Schedules embedded user={user} signOut={signOut}/>}
    {tool==='knowledge' && <Knowledge embedded user={user} signOut={signOut}/>}
    {tool==='blog' && <BlogManager embedded user={user} signOut={signOut}/>}
    {tool==='seo-tools' && <SeoTools embedded user={user} signOut={signOut}/>}
    {tool==='seo-pages' && <SeoPages embedded user={user} signOut={signOut}/>}
    {tool==='links' && <Links embedded user={user} signOut={signOut}/>}
    <style jsx>{`
      .ws-admin-tools{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px}
      .ws-admin-tools :global(a){display:inline-flex;align-items:center;min-height:44px;padding:8px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text-muted);text-decoration:none}
      .ws-admin-tools :global(a[aria-current="page"]){background:var(--public-action-secondary-fill);color:var(--text-primary);font-weight:700}
      .ws-admin-tools :global(a:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
    `}</style>
  </section>;
}
