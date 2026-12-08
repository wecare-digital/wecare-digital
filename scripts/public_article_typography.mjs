// Browser-serializable: keep this function independent of Node and module closures.
export function inspectPostTypography() {
  const article = document.querySelector('article.article-shell[data-public-post-type="home"]');
  if (!article) return {issues:['Missing Home article typography marker']};
  // Read each role from a fresh element. Reusing a computed-style probe
  // can retain the previous role's values after changing custom properties.
  const role = (size,weight,leading,tracking,ink) => {
    const probe = document.createElement('span');
    probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none;';
    Object.assign(probe.style,{fontFamily:'var(--font-sans)',fontSize:'var('+size+')',fontWeight:weight.startsWith('--')?'var('+weight+')':weight,lineHeight:'var('+leading+')',letterSpacing:'var('+tracking+')',color:'var('+ink+')'});
    article.append(probe);
    try {
      const s=getComputedStyle(probe);
      return {size:parseFloat(s.fontSize),weight:s.fontWeight,leading:parseFloat(s.lineHeight),tracking:parseFloat(s.letterSpacing),ink:s.color};
    } finally { probe.remove(); }
  };
  const body=role('--public-body-size','--public-body-weight','--public-body-leading','--public-body-tracking','--public-body');
  const section=role('--public-section-size','--public-section-weight','--public-section-leading','--public-section-tracking','--public-heading');
  const feature=role('--public-feature-heading-size','--public-card-weight','--public-card-leading','--public-card-tracking','--public-heading');
  const meta=role('--public-meta-size','600','--public-body-leading','--public-body-tracking','--public-text');
  const muted=role('--public-meta-size','600','--public-body-leading','--public-body-tracking','--public-muted');
  const issues=[], measured={body,section,feature,meta};
  const close=(a,b)=>Number.isFinite(a)&&Math.abs(a-b)<.15;
  const check=(selector,expected)=>{
    const nodes=[...article.querySelectorAll(selector)];
    for(const node of nodes){
      const s=getComputedStyle(node);
      if(!s.fontFamily.toLowerCase().includes('inter')||!close(parseFloat(s.fontSize),expected.size)||s.fontWeight!==expected.weight||!close(parseFloat(s.lineHeight),expected.leading)||!close(parseFloat(s.letterSpacing),expected.tracking)||s.color!==expected.ink)
        issues.push('Home type role mismatch: '+selector+' '+JSON.stringify({size:s.fontSize,weight:s.fontWeight,leading:s.lineHeight,tracking:s.letterSpacing,ink:s.color,font:s.fontFamily}));
    }
    return nodes.length;
  };
  const paragraphs=check('.content p,.content li,.content blockquote',body);
  check('.post-title,.content h2,.post-related-title',section);
  if(article.querySelector('.post-deck'))issues.push('SEO description repeated as visible article deck');
  if(!article.querySelector('.byline-mark'))issues.push('Editorial signature missing');
  check('.post-topics h2',section);
  check('.content h3,.post-related-card h3,.post-nav-step:not(.is-off) .post-nav-name',feature);
  check('.post-nav-step.is-off .post-nav-name',{...feature,ink:muted.ink});
  check('.byline',meta);
  if(!paragraphs)issues.push('Article sample has no readable body text');
  if(location.pathname==='/post/stimulating-risk-is-inseparable-from-living/'){
    const prose=[...article.querySelectorAll('.content p')];
    const words=prose.map(p=>p.textContent||'').join(' ').trim().split(/\s+/).filter(Boolean).length;
    if(words>=140 && prose.length<2)issues.push('Reported migrated prose still has no paragraph breaks');
  }
  const palette=[['#fef3c7','#f8d477'],['#ede9fe','#d8b8f7'],['#e0f7c8','#acdf9e'],['#dbeafe','#93c5fd'],['var(--public-home-surface)','var(--public-brand-lime)']];
  const normalize=(value)=>{const sample=document.createElement('span');sample.style.color=value;article.append(sample);const color=getComputedStyle(sample).color;sample.remove();return color};
  if(!matchMedia('(forced-colors: active)').matches){
    for(const card of article.querySelectorAll('[data-post-card-slot],[data-article-card-slot]')){
      const pair=palette[Number(card.getAttribute('data-post-card-slot')??card.getAttribute('data-article-card-slot'))],style=getComputedStyle(card);
      if(!pair||style.backgroundColor!==normalize(pair[0])||style.borderTopColor!==normalize(pair[1])||style.borderTopLeftRadius!=='13px')issues.push('Reading card palette or radius mismatch');
      for(const ink of [card,...card.querySelectorAll('h2,h3,h4,h5,h6,p,li,a,span,strong,em,blockquote')])if(ink.textContent?.trim()&&getComputedStyle(ink).color!=='rgb(26, 58, 42)')issues.push('Reading card contains non-forest text');
    }
  }
  for(const group of ['[data-article-card-slot]','.post-related-card[data-post-card-slot]']){
    const slots=[...article.querySelectorAll(group)].map(card=>Number(card.getAttribute('data-article-card-slot')??card.getAttribute('data-post-card-slot')));
    if(slots.some((slot,i)=>i>0&&slot!==(slots[i-1]+1)%5))issues.push('Editorial cards must cycle through all five pairs');
  }
  if(article.querySelector('.content')?.scrollWidth>article.querySelector('.content')?.clientWidth+2)issues.push('Reading cards overflow their column');
  if(article.querySelector('.post-related-title')?.textContent?.trim()!=='Continue reading')issues.push('Continue reading heading missing');
  const rail=article.querySelector('.post-related-list');
  if(rail&&(getComputedStyle(rail).display!=='flex'||getComputedStyle(rail).flexWrap!=='nowrap'||getComputedStyle(rail).overflowX!=='auto'))issues.push('Continue reading must use the common native horizontal shelf');
  for(const node of article.querySelectorAll('.content p,.content h2,.content h3,.content h4,.content h5,.content h6,.content li')){
    const value=node.textContent?.trim()||'';
    if(!value||/^(?:(?:#{1,6}|[-+*]|\d+[.)]|>)\s*)?(?:[*_#\\\s]*)$/.test(value))issues.push('Empty Markdown marker or empty reading element');
  }
  for(const node of article.querySelectorAll('.post-nav,.post-related'))if(getComputedStyle(node).opacity!=='1')issues.push('Reading navigation must remain visible');
  const rss=article.querySelector('.rss-icon');
  if(!rss)issues.push('Article RSS link missing');
  else {const s=getComputedStyle(rss),r=rss.getBoundingClientRect();if(s.borderTopLeftRadius!=='50%'||Math.abs(r.width-r.height)>1||r.width<44||rss.getAttribute('href')!=='/blog/rss.xml')issues.push('Article RSS is not a round 44px feed action');}
  if(body.ink!=='rgb(26, 58, 42)'||section.ink!==body.ink||feature.ink!==body.ink)issues.push('Article narrative and headings must use forest green');
  const touch=matchMedia('(min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2)').matches;
  if(body.size!==(touch?22:20))issues.push('Article body does not follow Home desktop/touch scale');
  const rect=article.getBoundingClientRect(),hero=document.querySelector('.rh-hero')?.getBoundingClientRect();
  if(!hero||Math.abs((rect.left+rect.right)/2-(hero.left+hero.right)/2)>2)issues.push('Article reading column not centered in the safe content pane');
  if(rect.width>700.5||article.scrollWidth>article.clientWidth+2)issues.push('Article reading column overflow');
  if(matchMedia('(max-width:767px),(horizontal-viewport-segments:2)').matches){
    for(const nav of article.querySelectorAll('.post-nav'))if(getComputedStyle(nav).gridTemplateColumns.trim().split(/\s+/).length!==1)issues.push('Article navigation must fit one column on phone/fold pane');
  }
  return {issues,measured,rect:{left:rect.left,right:rect.right,width:rect.width}};
}
