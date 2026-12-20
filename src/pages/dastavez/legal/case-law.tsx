import PageShell from '../../../components/public/PageShell';
import RotatingHero from '../../../components/RotatingHero';
import ReferenceBrowser from '../../../components/dastavez/ReferenceBrowser';
import {homeHeroWords} from '../../../lib/publicHeroRotation';

export default function Page(){
  return <PageShell title="Case Law" canonical="/dastavez/legal/case-law/" description="Search selected Supreme Court judgments by citation, party or subject.">
    <RotatingHero compact badgeLabel="Dastavez" frame="Case Law" decorativeRotation ariaLabel="Case Law"
      words={homeHeroWords(['Judgments','Courts','Citations','Decisions'])} sub="Search selected case notes. Read the original judgment before relying on a summary.">
      <section style={{maxWidth:760,width:'100%',lineHeight:1.55,paddingBottom:48}}>
        <ReferenceBrowser slug="case-law"/>
      </section>
    </RotatingHero>
  </PageShell>;
}
