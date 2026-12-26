# Home full mockup: type check

Measured with Playwright. Live = `next dev` Home (`/`) at 390 and 1280. Today and Changed = `mockups/prs/home-full.html` frame (390 phone frame; 1280 desktop frame in a 1440 window, so it is not scaled). Format: `font-size/weight/line-height/letter-spacing`. Colour is compared too. A row is ok when Today and Changed are within 1px of live (and weight, letter-spacing, colour are equal), or when Changed differs only by an approved change (named in the last column). Card name is also compared with live `/shop/` (20px/700/24px/-0.25px at both widths).

## 390px

| role | live | Today mock | Changed mock | ok? |
| --- | --- | --- | --- | --- |
| hero h1 | 40.17px/600/44.19/-1.6068px | 40.17px/600/44.19/-1.6068px | 40.17px/600/44.19/-1.6068px | ok |
| pill | 40.17px/600/44.19/-1.6068px | 40.17px/600/44.19/-1.6068px | 40.17px/600/44.19/-1.6068px | ok |
| hero sub | 22px/400/30.8/-0.125px | 22px/400/30.8/-0.125px | 22px/400/30.8/-0.125px | ok |
| eyebrow | 16px/600/20.8/normal | 16px/600/20.8/normal | 16px/600/20.8/normal | ok |
| section h2 | 32px/700/34.56/-1.2px | 32px/700/34.56/-1.2px | 32px/700/34.56/-1.2px | ok |
| lead | 22px/400/30.8/-0.125px | 22px/400/30.8/-0.125px | 22px/400/30.8/-0.125px | ok |
| right title (Our services) | 22px/700/27.5/normal | 22px/700/27.5/normal | 22px/700/27.5/normal | ok |
| card name | 20px/700/24/-0.25px | 20px/700/24/-0.25px | 20px/700/24/-0.25px | ok |
| card tag | 16px/400/20.8/-0.125px | 16px/400/20.8/-0.125px | - | ok (Changed hides the description, HS1) |
| terminal text | 16px/400/24/normal | 16px/400/24/normal | 16px/400/24/normal | ok |
| terminal height | 607.7px | 607.7px | 726px | ok, approved HC2 726px |
| intro title | 32px/700/34.56/-1.2px | 32px/700/34.56/-1.2px | 32px/700/34.56/-1.2px | ok |
| intro lead | 22px/400/30.8/-0.125px | 22px/400/30.8/-0.125px | 22px/400/30.8/-0.125px | ok |
| notice title | 32px/700/34.56/-1.2px | 32px/700/34.56/-1.2px | 32px/700/34.56/-1.2px | ok |
| notice lead | 22px/400/30.8/-0.125px | 22px/400/30.8/-0.125px | 22px/400/30.8/-0.125px | ok |
| point title | 24.18px/700/30.71/-0.25px | 24.18px/700/30.71/-0.25px | 26px/700/33.02/-0.25px | ok, approved HN1 26px |
| point body | 22px/400/30.8/-0.125px | 22px/400/30.8/-0.125px | 24px/400/32.4/-0.125px | ok, approved HN1 24px, line-height 1.35 |
| closing eyebrow | 16px/700/24.8/1.7px | 16px/700/24/1.7px | 16px/700/24/1.7px | ok |
| closing title | 32px/700/34.56/-1.2px | 32px/700/34.56/-1.2px | 32px/700/34.56/-1.2px | ok |
| closing lead | 22px/400/33.44/-0.125px | 22px/400/33.44/-0.125px | 22px/400/33.44/-0.125px | ok |
| closing point | 18px/400/26.1/-0.125px | 18px/400/26.1/-0.125px | 18px/400/26.1/-0.125px | ok |
| closing CTA | 18px/600/24.3/normal | 18px/600/24.3/normal | 18px/600/24.3/normal | ok |
| stay connected | 19px/700/23.75/normal | 19px/700/23.75/normal | 19px/700/23.75/normal | ok |
| footer tagline | 18px/400/27/normal | 18px/400/27/normal | 18px/400/27/normal | ok |
| card padding/radius/edge | pad 14px, radius 13px, border 1px rgb(248, 212, 119) (shop: pad 14px, radius 13px, border 1px rgb(248, 212, 119)) | pad 14px, radius 13px, border 1px rgb(248, 212, 119) | pad 14px, radius 13px, border 1px rgb(248, 212, 119) | ok |

## 1280px

| role | live | Today mock | Changed mock | ok? |
| --- | --- | --- | --- | --- |
| hero h1 | 55.04px/600/57.24/-2.2016px | 55.04px/600/57.24/-2.2016px | 55.04px/600/57.24/-2.2016px | ok |
| pill | 55.04px/600/57.24/-2.2016px | 55.04px/600/57.24/-2.2016px | 55.04px/600/57.24/-2.2016px | ok |
| hero sub | 20px/400/28/-0.125px | 20px/400/28/-0.125px | 20px/400/28/-0.125px | ok |
| eyebrow | 14px/600/18.2/normal | 14px/600/18.2/normal | 16px/600/20.8/normal | ok, approved HE1 16px |
| section h2 | 40px/700/43.2/-1.2px | 40px/700/43.2/-1.2px | 40px/700/43.2/-1.2px | ok |
| lead | 20px/400/28/-0.125px | 20px/400/28/-0.125px | 20px/400/28/-0.125px | ok |
| right title (Our services) | 22px/700/27.5/normal | 22px/700/27.5/normal | 22px/700/27.5/normal | ok |
| card name | 20px/700/24/-0.25px | 20px/700/24/-0.25px | 22px/700/26.4/-0.25px | ok, approved HS1 22px (shop card title is 20px, --public-card-size 22px) |
| card tag | 16px/400/20.8/-0.125px | 16px/400/20.8/-0.125px | - | ok (Changed hides the description, HS1) |
| terminal text | 16px/400/25.6/normal | 16px/400/25.6/normal | 16px/400/25.6/normal | ok |
| terminal height | 650px | 650px | 650px | ok |
| intro title | 40px/700/43.2/-1.2px | 40px/700/43.2/-1.2px | 40px/700/43.2/-1.2px | ok |
| intro lead | 20px/400/28/-0.125px | 20px/400/28/-0.125px | 20px/400/28/-0.125px | ok |
| notice title | 40px/700/43.2/-1.2px | 40px/700/43.2/-1.2px | 40px/700/43.2/-1.2px | ok |
| notice lead | 20px/400/28/-0.125px | 20px/400/28/-0.125px | 20px/400/28/-0.125px | ok |
| point title | 24px/700/30.48/-0.25px | 24px/700/30.48/-0.25px | 26px/700/33.02/-0.25px | ok, approved HN1 26px |
| point body | 20px/400/28/-0.125px | 20px/400/28/-0.125px | 22px/400/29.7/-0.125px | ok, approved HN1 22px, line-height 1.35 |
| closing eyebrow | 16px/700/24.8/1.7px | 16px/700/24/1.7px | 16px/700/24/1.7px | ok |
| closing title | 40px/700/43.2/-1.2px | 40px/700/43.2/-1.2px | 40px/700/43.2/-1.2px | ok |
| closing lead | 20px/400/30.4/-0.125px | 20px/400/30.4/-0.125px | 20px/400/30.4/-0.125px | ok |
| closing point | 18px/400/26.1/-0.125px | 18px/400/26.1/-0.125px | 18px/400/26.1/-0.125px | ok |
| closing CTA | 17px/600/22.95/normal | 17px/600/22.95/normal | 17px/600/22.95/normal | ok |
| stay connected | 17px/700/17/normal | 17px/700/17/normal | 17px/700/17/normal | ok |
| footer tagline | 16px/400/25.6/normal | 16px/400/25.6/normal | 16px/400/25.6/normal | ok |
| card padding/radius/edge | pad 14px, radius 13px, border 1px rgb(248, 212, 119) (shop: pad 14px, radius 13px, border 1px rgb(248, 212, 119)) | pad 14px, radius 13px, border 1px rgb(248, 212, 119) | pad 14px, radius 13px, border 1px rgb(248, 212, 119) | ok |

HN1 spacing (Changed, approved): gap between points 24px at 390 (28px live), 18px at 1280 (unchanged); title to body 6px; card padding 14px block; at 1280 the column is centred beside the code panel.

Section spacing (padding and margins of `.home-hero`, `.home-everything`, `.home-flow`, `.cb`, `.ft-footer`) is identical in live, Today and Changed (checked with the same script); only heights differ where the approved copy or card layout changes them.
