import React from 'react';
import { OMIT_GOOGLE_ATTRIBUTION } from '../lib/googleAttributionPresentation';

/** Standard Google credits are the default. The owner-approved exemption hides every credit, including the Google-supplied JP/KR Weathernews lines. */
export default function NanoClimateAttribution( { type, regionCode, omitGoogle = OMIT_GOOGLE_ATTRIBUTION }: { type: 'air' | 'weather'; regionCode?: string; omitGoogle?: boolean } ) {
  const region = regionCode?.toUpperCase();
  const regionalWeatherCredit = type === 'weather' && ( region === 'JP' || region === 'KR' );
  if ( omitGoogle ) return null;
  return (
    <div className="vl-credit" translate="no" data-wc-no-translate="true">
      { !omitGoogle && <><span className="vl-credit-maps">Google Maps</span>
      <span>{ type === 'air' ? 'Source: Includes air quality data from Google' : 'Source: Includes weather data from Google.' }</span></> }
      { type === 'weather' && region === 'JP' && <span lang="ja">気象データ提供：株式会社ウェザーニューズ</span> }
      { type === 'weather' && region === 'KR' && <span lang="ko">날씨 정보 제공: 웨더뉴스</span> }
      <style jsx>{`
        .vl-credit{display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline;min-width:0;max-width:100%;margin:8px 0 0;color:#5e5e5e;font-family:Roboto,Arial,sans-serif;font-size:max(12px,var(--public-phone-text-floor));font-style:normal;font-weight:400;line-height:1.4;letter-spacing:normal;overflow-wrap:break-word}
        .vl-credit-maps{white-space:nowrap;flex:0 0 auto}
        .vl-credit>span:not(.vl-credit-maps){min-width:0;max-width:100%}
      `}</style>
    </div>
  );
}
