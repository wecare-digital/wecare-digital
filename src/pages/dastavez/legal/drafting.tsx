import Link from 'next/link';
import {useState} from 'react';
import PageShell from '../../../components/public/PageShell';
import RotatingHero from '../../../components/RotatingHero';
import Button from '../../../components/ui/Button';
import {homeHeroWords} from '../../../lib/publicHeroRotation';

const outlines=[
  ['Generate draft','Agreement outline','[Party A] and [Party B] agree to [scope]. Each party will complete [obligations] by [date].','Confirm the full names, consideration, deadlines and the procedure for changing the agreement.'],
  ['Draft a response','Response outline','I received [notice] on [date]. My response to [point] is [position], based on [record]. I request [next step].','Check the deadline, address each point separately and identify supporting documents.'],
  ['Summarise documents','Summary outline','[Document] records [purpose]. The principal obligations are [terms]. The next deadline is [date].','Check each point against its page number. List unresolved issues separately.'],
];
export default function Page(){
  const [index,set]=useState(0);
  const [,heading,text,check]=outlines[index];
  return <PageShell title="Drafting" canonical="/dastavez/legal/drafting/" description="Plan a draft, response or document summary.">
    <RotatingHero compact badgeLabel="Dastavez" frame="Drafting" decorativeRotation ariaLabel="Drafting"
      words={homeHeroWords(['Drafts','Replies','Summaries','Clauses'])} sub="Choose a starting outline. Replace the placeholders in your own document.">
      <section style={{maxWidth:760,width:'100%',lineHeight:1.6,paddingBottom:48}}>
        <div style={{display:'flex',flexWrap:'wrap',gap:8}}>{outlines.map(([label],i)=><Button size="sm" key={label} variant={i===index?'primary':'secondary'} aria-pressed={i===index} onClick={()=>set(i)}>{i?label:'Draft a document'}</Button>)}</div>
        <div aria-live="polite"><h2 style={{marginBlock:20}}>{heading}</h2><p>{text}</p><h3 style={{marginBlock:16}}>Before you use it</h3><p>{check}</p></div>
        <p style={{marginBlock:18}}>These examples are for planning. Personalised generation and uploads are unavailable.</p>
        <Link href="/dastavez/legal/templates/">Browse templates</Link>
      </section>
    </RotatingHero>
  </PageShell>;
}
