import React from 'react';
import RotatingHero from './RotatingHero';
import { homeHeroWords } from '../lib/publicHeroRotation';

// One common masthead for every Blog archive, topic and article.
// Article identity stays in its own reading column and in SEO metadata.
const BLOG_HERO_WORDS = homeHeroWords(['clarity', 'practice', 'meaning', 'change']);

interface BlogHeroProps {
  articleTitle?: string;
  children: React.ReactNode;
}

export default function BlogHero({articleTitle, children}: BlogHeroProps) {
  return (
    <RotatingHero
      badgeLabel="Blog"
      mobileFoundation
      frame="Notes on"
      words={ BLOG_HERO_WORDS }
      sub="Short pieces on the distinctions that change how a thing is seen — written by the people doing the work."
      ariaLabel={ articleTitle || 'WECARE.DIGITAL blog' }
      headingInContent={ articleTitle !== undefined }
    >
      { children }
    </RotatingHero>
  );
}
