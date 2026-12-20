#!/usr/bin/env node
'use strict';
const { has } = require('./lib/source_match.cjs');
// Offline production source gate. Never imports handlers or invokes providers.
// Kept under scripts/ because owner retired tests/ and .github/workflows/.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const failures = [];
const check = (value, reason) => { if (!value) failures.push(reason); };

const wire = read('amplify/functions/messaging/whatsapp-business-api/handler.py');
const outbound = read('amplify/functions/messaging/outbound-whatsapp/handler.py');
const direct = read('amplify/functions/shared/lambda_utils/direct_send.py');
// Retired browser senders must stay absent from the implementations as well as
// the public barrel after the API client decomposition.
const client = [
  read('src/api/client.ts'),
  read('src/api/core.ts'),
  ...fs.readdirSync(path.join(root, 'src/api/domains'))
    .filter(name => name.endsWith('.ts'))
    .map(name => read('src/api/domains/' + name)),
].join('\n');
const inbound = read('amplify/functions/messaging/inbound-whatsapp-handler/handler.py');
const sender = wire.slice(wire.indexOf('def _send_message('), wire.indexOf('def _send_text('));
check(has(sender, "message.get('type') not in") &&
      has(sender, "'template'") && !sender.includes("'interactive'"),
      'Meta wire must allow approved templates and deny standalone interactive');
check(has(outbound, 'UNSUPPORTED_MESSAGE_TYPE') &&
      has(outbound, "wire.get('type') in {") &&
      !outbound.slice(outbound.indexOf('def _send_direct_api('),
                      outbound.indexOf('def _send_direct_api(') + 800).includes("'interactive'"),
      'Outbound wire must reject unknown and interactive message types');
for (const retired of ['_send_product_msg', '_send_flow_msg',
                       '_send_request_contact_info', '_send_contract_flow']) {
  check(!wire.includes('def ' + retired + '('), 'Removed direct builder returned: ' + retired);
}
check(!direct.includes('def build_authentication_otp_payload('),
      'Direct interactive OTP builder returned');
for (const retired of ['sendTestInteractive', 'sendTestFlow', 'sendTestProduct']) {
  check(!client.includes('export async function ' + retired + ' '),
        'Retired browser sender returned: ' + retired);
}
check(has(inbound, 'nfm_reply'), 'Incoming template Flow reply parser missing');

const plivo = read('amplify/functions/messaging/plivo-answer/handler.py');
const calling = read('amplify/functions/messaging/whatsapp-calling/handler.py');
const manifest = JSON.parse(read('config/lambda-env-manifest.json'));
const alerts = read('amplify/functions/shared/lambda_utils/notifications/alerts.py');
const smsAdapter = read('amplify/functions/shared/lambda_utils/notifications/sinch_sms.py');
const plivoAlert = plivo.slice(plivo.indexOf('def _send_post_call_sms('),
                              plivo.indexOf('def _send_post_call_sms(') + 1600);
const producer = alerts.slice(alerts.indexOf('def request_alert('),
                              alerts.indexOf('def qualifies_whatsapp_message('));
check(!plivo.includes('POST_CALL_SMS_ENABLED =') &&
      has(plivoAlert, 'notif_alerts.request_alert(') &&
      !plivoAlert.includes('boto3.client(') &&
      has(producer, 'if not flag("NOTIF_ALERT_PRODUCER_ENABLED"):') &&
      producer.indexOf('if not flag("NOTIF_ALERT_PRODUCER_ENABLED"):') < producer.indexOf('client.invoke(') &&
      has(alerts, 'return os.environ.get(name, "").strip().lower() == "true"') &&
      has(alerts, 'if flag(f"NOTIF_ALERT_{c.upper()}_ENABLED")') &&
      has(alerts, 'if not flag("NOTIF_ALERT_RCS_HEADER_APPROVED")') &&
      has(smsAdapter, 'return SinchSmsAdapter(transport=None)'),
      'Customer alerts must remain default-off, gated and fail closed; retired Plivo direct SMS must stay absent');
const alertFlags = ['NOTIF_ALERT_PRODUCER_ENABLED', 'NOTIF_ALERT_SMS_ENABLED',
                    'NOTIF_ALERT_RCS_ENABLED', 'NOTIF_ALERT_RCS_HEADER_APPROVED',
                    'NOTIF_SINCH_SERVICE_ALERTS_ENABLED', 'POST_CALL_SMS_ENABLED'];
check(Object.values(manifest.functions).every(env =>
      alertFlags.every(flag => env[flag] === undefined || env[flag] === 'false')),
      'Recorded deployment manifest must not silently enable customer alerts or retired post-call SMS');
// Automatic customer replies were removed. The calling Lambda must not auto-send
// SMS, WhatsApp text or reactions after a call, and the config API must report
// them as permanently off. Settings cannot re-enable them.
check(!calling.includes('def _sms_sender_registered(') &&
      !calling.includes('SMS_SENDER_NOT_REGISTERED') &&
      !calling.includes("sms_on_call = body.get('smsOnCall')") &&
      !/def _send_(post_call|call_sms|auto)/.test(calling) &&
      has(calling, "'smsOnCall': False") &&
      has(calling, "'postCallWa': False") &&
      has(calling, "'autoThumb': False"),
      'Calling SMS/follow-up auto-send must stay removed and config must report it off');
const callingUi = read('src/components/workspace/whatsapp/calling.tsx');
check(!callingUi.includes('setSmsOnCall') && !callingUi.includes('smsOnCall') &&
      !callingUi.includes('setAutoThumb') && !callingUi.includes('SMS on call'),
      'Calling UI must not offer automatic SMS or reaction switches');

const page = read('src/panels/workspace/payments/index.tsx');
const framework = read('src/components/workspace/pay/PaymentFramework.tsx');
const definitions = read('src/lib/paymentFramework.ts');
// Check the actual canonical payment console, not retired CSS selectors. The
// previous guard checked pay-flow-sections/pay-flow-work-tabs, which were removed
// when the working Collect/Vault/Contribute console was rebuilt. The new checks
// bind navigation to the section values, scoped work tabs, and actual framework
// route. Missing any one of them still blocks production.
const unified = read('src/components/workspace/pay/UnifiedPaymentWorkspace.tsx');
const customerPicker = read('src/components/workspace/pay/PaymentCustomerPicker.tsx');
check(has(page, '<UnifiedPaymentWorkspace signOut={signOut} user={user} />') &&
      !page.includes('id="payment-type"') &&
      has(unified, 'id="payment-invoice-item"') && has(unified, 'ITEMS.map') &&
      has(unified, '<PaymentCustomerPicker') && has(unified, '<ItemPaymentProcess') &&
      has(customerPicker, 'api.searchContactsResult') &&
      !customerPicker.includes('!row.locked') &&
      has(page, '<PaymentFramework section={section} />'),
      'All29 must share one item selector, customer selector and per-item process setup');
for (const role of ['payment', 'status', 'invoice', 'access']) {
  check(has(definitions, '  ' + role + ':'), 'Payment framework template missing: ' + role);
}
check(has(framework, 'OutgoingMessageContent'),
      'Framework no longer shows full message/header/button content');
// CollectOverview was deliberately retired when the canonical PayFlow workspace
// took over Collect's invoice list and totals. Keep a *functional* guard against
// stale lists and incorrect paid-state claims, but do not import deleted UI.
const collect = read('src/components/workspace/pay/PayFlow.tsx');
check(has(unified, '<PayFlow key={item.id}') &&
      has(collect, 'const loadInvoices = useCallback') &&
      has(collect, 'api.listInvoicesEngine( params )') &&
      has(collect, "setInvoices( statusFilter === 'active' ? rows.filter") &&
      has(collect, "paymentStatus === 'captured'") &&
      has(collect, 'setCustomers([])') &&
      has(collect, 'loadInvoices();'),
      'Collect must retain live invoice refresh, customer error reset, and paid-state guard');

// The old Collect overview is unmounted. Guard the actual read-only ledger.
const ledgerSource = read('src/components/workspace/pay/InvoiceRecords.tsx');
check(has(page, '<InvoiceRecords') &&
      has(ledgerSource, 'request !== loadRequest.current') &&
      has(ledgerSource, 'setInvoices( [] )') &&
      has(ledgerSource, 'request === loadRequest.current') &&
      has(ledgerSource, 'request !== logRequest.current') &&
      has(ledgerSource, 'request === logRequest.current'),
      'Active invoice ledger must clear stale rows and ignore superseded responses');
const esbuild = require('esbuild');
const vm = require('node:vm');
const loadedMoney={exports:{}};
vm.runInNewContext(esbuild.transformSync(read('src/lib/money.ts'),{loader:'ts',format:'cjs',target:'es2022'}).code,{module:loadedMoney,exports:loadedMoney.exports,Intl,Number},{timeout:4000});
check(loadedMoney.exports.formatPaiseINR(0,'INR')==='₹0.00' && loadedMoney.exports.formatPaiseINR(Number.MAX_SAFE_INTEGER+1,'INR')==='' && loadedMoney.exports.formatPaiseINR(100,'USD')==='', 'Safe integer paise and explicit INR required');
const loadedLedger = {exports: {}};
for(const [value,currency] of [[123.456,'KWD'],[123,'JPY'],[123.45,'INR']]){
 const expected=new Intl.NumberFormat('en-IN',{style:'currency',currency}).format(value);
 check(loadedMoney.exports.formatStoredMajorCurrency(value,currency)===expected,'Stored major amount preserves currency-specific precision: '+currency);
}
const compiledLedger = esbuild.transformSync(ledgerSource, {
  loader: 'tsx', format: 'cjs', target: 'es2022',
}).code;
vm.runInNewContext(compiledLedger, {
  module: loadedLedger, exports: loadedLedger.exports, require: name => name==='../../../lib/money'?loadedMoney.exports:{}, Intl,
}, {timeout: 4000});
const grouped = loadedLedger.exports.invoiceTotalsByCurrency([
  {currency: 'INR', total: 100, tax: 18, paymentStatus: 'captured'},
  {currency: 'USD', total: 20, tax: 2, paymentStatus: 'pending'},
  {currency: 'inr', total: 50, tax: 9, paymentStatus: 'paid'},
]);
check(grouped.INR?.billed === 150 && grouped.INR?.collected === 150 &&
      grouped.INR?.tax === 27 && grouped.USD?.billed === 20 &&
      grouped.USD?.collected === 0 && grouped.USD?.tax === 2,
      'Invoice ledger must keep totals and paid amounts separate by currency');
const incomplete = loadedLedger.exports.invoiceTotalsByCurrency([
  {currency:'INR', total:0, tax:0, paymentStatus:'paid'},
  {currency:'INR', total:null, tax:undefined, paymentStatus:'paid'},
  {currency:'USD', total:0, tax:0, paymentStatus:'paid'},
  {total:25, tax:5, paymentStatus:'paid'},
]);
check(incomplete.INR.billed === null && incomplete.INR.collected === null && incomplete.INR.tax === null,
      'Missing stored amounts must not be treated as zero');
check(incomplete.USD.billed === 0 && incomplete.USD.collected === 0 && incomplete.USD.tax === 0,
      'A genuine zero stays zero');
check(incomplete['Unknown currency'].billed === null, 'Missing currency must not be assumed INR');
check(loadedLedger.exports.money(undefined,'INR') === '—' &&
      loadedLedger.exports.money(0,'INR') !== '—' &&
      loadedLedger.exports.money(25,undefined) === '—', 'Money distinguishes unavailable and zero');
const emptyTotals = loadedLedger.exports.invoiceTotalsByCurrency([]);
check(Object.keys(emptyTotals).length === 0, 'Empty ledger must not invent totals');
const vault = read('src/components/workspace/pay/VaultWorkbench.tsx');
check(has(vault, 'deliveryRequest') && has(vault, 'listRequest'),
      'Vault stale file/response identity guard missing');
const contribute = read('src/components/workspace/pay/ContributePaymentPlan.tsx');
// The rebuilt Contribute header intentionally says "Customer pays", not the
// retired "Live customer total:" text. Require a read-only server quote and
// display of its returned total, including correct loading/unavailable states.
check(has(contribute, 'fetchContributionPrice()') &&
      has(contribute, 'price.available ? price.breakdown : undefined') &&
      has(contribute, 'Customer pays') &&
      has(contribute, 'b?money(b.totalPayablePaise)') &&
      has(contribute, "'Quote unavailable'") &&
      has(contribute, '<ContributeStaffControls') && has(contribute, 'price={price}'),
      'Contribute must present the server-quoted amount with safe loading states');

if (failures.length) {
  for (const issue of failures) console.error('FAIL:', issue);
  process.exit(1);
}
console.log('PASS: offline Pay & Flow, approved-template and default-off customer alert source contracts');
