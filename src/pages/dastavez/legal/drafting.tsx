import Link from 'next/link';
import DraftWorkspace from '../../../components/dastavez/DraftWorkspace';
import PageShell from '../../../components/public/PageShell';
import RotatingHero from '../../../components/RotatingHero';

import {homeHeroWords} from '../../../lib/publicHeroRotation';

export default function Page(){
  return <PageShell title="Drafting" canonical="/dastavez/legal/drafting/" description="Plan a draft, response or document summary.">
    <RotatingHero compact badgeLabel="Dastavez" frame="Drafting" decorativeRotation ariaLabel="Drafting"
      words={homeHeroWords(['Drafts','Replies','Summaries','Clauses'])} sub="Review selected sources before preparing an outline or response.">
      <DraftWorkspace/>
      <Link href="/dastavez/legal/templates/">Browse templates</Link>
    </RotatingHero>
  </PageShell>;
}
