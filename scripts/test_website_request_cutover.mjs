import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {WHATSAPP_ONLY_REQUESTS,isWhatsAppOnlyRequest,needsLegacyPaymentRecovery} from '../src/lib/websiteRequestCutover.ts';
const read=p=>fs.readFileSync(p,'utf8');
test('eight removed forms, four eligible legacy recovery paths',()=>{
 assert.deepEqual([...WHATSAPP_ONLY_REQUESTS],['submit-request','request-amendment','drop-docs','shipments-track','request-pickup','leave-review','subscribe','referral']);
 for(const x of WHATSAPP_ONLY_REQUESTS) assert.equal(isWhatsAppOnlyRequest(x),true);
 assert.deepEqual(WHATSAPP_ONLY_REQUESTS.filter(needsLegacyPaymentRecovery),['submit-request','request-amendment','drop-docs','request-pickup']);
 for(const x of ['vault','review-pay','invoice','receipts','customer-information','submit-application','view-response','contribute']) assert.equal(isWhatsAppOnlyRequest(x),false);
});
test('retired pages use existing 404 and are not crawlable',()=>{
 const routes=JSON.parse(read('config/public-pages.json')).pages.map(p=>p.path);
 const sitemap=read('scripts/generate-sitemap.js');
 for(const slug of WHATSAPP_ONLY_REQUESTS) for(const route of ['/'+slug,'/shop/'+slug,'/orders/'+slug]) {
  assert.ok(!routes.includes(route)); assert.ok(!sitemap.includes("'"+route+"'"));
 }
 assert.ok(!routes.includes('/orders/request'));
 assert.match(read('src/components/orders/RetiredRequestNotFound.tsx'),/pages\/404/);
 assert.match(read('src/pages/orders/request.tsx'),/return <RetiredRequestNotFound \/>/);
});
test('recovery cannot start new website requests',()=>{
 const p=read('src/components/orders/SubmitRequestJourney.tsx');
 const d=read('src/components/orders/DropDocsUploadJourney.tsx');
 assert.ok(p.includes('if ( recoveryOnly || quoting.current'));
 assert.ok(p.includes('if ( recoveryOnly || ( phaseRef.current'));
 assert.ok(p.includes('canSubmitAnother={ !recoveryOnly && canSubmitAnother }'));
 assert.ok(d.includes('if ( recoveryOnly || running.current'));
 assert.ok(d.includes('if ( recoveryOnly ) { setReady( true ); return; }'));
 assert.ok(d.includes('if ( recoveryOnly && !ready )'));
 const f=read('src/components/orders/OrderServiceForm.tsx');
 assert.ok(!f.includes('WebsiteNonpaymentJourney'));
 assert.ok(!f.includes('PreviewFields'));
 assert.ok(f.includes('DropDocsUploadJourney recoveryOnly'));
});