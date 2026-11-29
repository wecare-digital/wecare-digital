#!/usr/bin/env node
'use strict';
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
check(sender.includes("message.get('type') not in") &&
      sender.includes("'template'") && !sender.includes("'interactive'"),
      'Meta wire must allow approved templates and deny standalone interactive');
check(outbound.includes('UNSUPPORTED_MESSAGE_TYPE') &&
      outbound.includes("wire.get('type') in {") &&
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
check(inbound.includes('nfm_reply'), 'Incoming template Flow reply parser missing');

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
      plivoAlert.includes('notif_alerts.request_alert(') &&
      !plivoAlert.includes('boto3.client(') &&
      producer.includes('if not flag("NOTIF_ALERT_PRODUCER_ENABLED"):') &&
      producer.indexOf('if not flag("NOTIF_ALERT_PRODUCER_ENABLED"):') < producer.indexOf('client.invoke(') &&
      alerts.includes('return os.environ.get(name, "").strip().lower() == "true"') &&
      alerts.includes('if flag(f"NOTIF_ALERT_{c.upper()}_ENABLED")') &&
      alerts.includes('if not flag("NOTIF_ALERT_RCS_HEADER_APPROVED")') &&
      smsAdapter.includes('VERIFIED_FLAG = "SINCH_SMS_CONTRACT_VERIFIED"') &&
      smsAdapter.includes('if not os.environ.get(VERIFIED_FLAG, "").strip().lower() == "true":') &&
      smsAdapter.includes('return SinchSmsAdapter(transport=PushTransport())'),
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
      calling.includes("'smsOnCall': False") &&
      calling.includes("'postCallWa': False") &&
      calling.includes("'autoThumb': False"),
      'Calling SMS/follow-up auto-send must stay removed and config must report it off');
const callingUi = read('src/components/workspace/whatsapp/calling.tsx');
check(!callingUi.includes('setSmsOnCall') && !callingUi.includes('smsOnCall') &&
      !callingUi.includes('setAutoThumb') && !callingUi.includes('SMS on call'),
      'Calling UI must not offer automatic SMS or reaction switches');

const page = read('src/pages/workspace/payments/index.tsx');
const framework = read('src/components/workspace/pay/PaymentFramework.tsx');
const definitions = read('src/lib/paymentFramework.ts');
// Check the actual canonical payment console, not retired CSS selectors. The
// previous guard checked pay-flow-sections/pay-flow-work-tabs, which were removed
// when the working Collect/Vault/Contribute console was rebuilt. The new checks
// bind navigation to the section values, scoped work tabs, and actual framework
// route. Missing any one of them still blocks production.
const unified = read('src/components/workspace/pay/UnifiedPaymentWorkspace.tsx');
const customerPicker = read('src/components/workspace/pay/PaymentCustomerPicker.tsx');
check(page.includes('<UnifiedPaymentWorkspace signOut={signOut} user={user} />') &&
      !page.includes('id="payment-type"') &&
      unified.includes('id="payment-invoice-item"') && unified.includes('ITEMS.map') &&
      unified.includes('<PaymentCustomerPicker') && unified.includes('<ItemPaymentProcess') &&
      customerPicker.includes('api.searchContactsResult') &&
      !customerPicker.includes('!row.locked') &&
      page.includes('<PaymentFramework section={section} />'),
      'All29 must share one item selector, customer selector and per-item process setup');
for (const role of ['payment', 'status', 'invoice', 'access']) {
  check(definitions.includes('  ' + role + ':'), 'Payment framework template missing: ' + role);
}
check(framework.includes('OutgoingMessageContent'),
      'Framework no longer shows full message/header/button content');
// CollectOverview was deliberately retired when the canonical PayFlow workspace
// took over Collect's invoice list and totals. Keep a *functional* guard against
// stale lists and incorrect paid-state claims, but do not import deleted UI.
const collect = read('src/components/workspace/pay/PayFlow.tsx');
check(unified.includes('<PayFlow key={item.id}') &&
      collect.includes('const loadInvoices = useCallback') &&
      collect.includes('api.listInvoicesEngine( params )') &&
      collect.includes("setInvoices( statusFilter === 'active' ? rows.filter") &&
      collect.includes("paymentStatus === 'captured'") &&
      collect.includes('setCustomers([])') &&
      collect.includes('loadInvoices();'),
      'Collect must retain live invoice refresh, customer error reset, and paid-state guard');

// The old Collect overview is unmounted. Guard the actual read-only ledger.
const ledgerSource = read('src/components/workspace/pay/InvoiceRecords.tsx');
check(page.includes('<InvoiceRecords') &&
      ledgerSource.includes('request !== loadRequest.current') &&
      ledgerSource.includes('setInvoices( [] )') &&
      ledgerSource.includes('request === loadRequest.current') &&
      ledgerSource.includes('request !== logRequest.current') &&
      ledgerSource.includes('request === logRequest.current'),
      'Active invoice ledger must clear stale rows and ignore superseded responses');
const esbuild = require('esbuild');
const vm = require('node:vm');
const loadedLedger = {exports: {}};
const compiledLedger = esbuild.transformSync(ledgerSource, {
  loader: 'tsx', format: 'cjs', target: 'es2022',
}).code;
vm.runInNewContext(compiledLedger, {
  module: loadedLedger, exports: loadedLedger.exports, require: () => ({}), Intl,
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
const emptyTotals = loadedLedger.exports.invoiceTotalsByCurrency([]);
check(Object.keys(emptyTotals).length === 0, 'Empty ledger must not invent totals');
const vault = read('src/components/workspace/pay/VaultWorkbench.tsx');
check(vault.includes('deliveryRequest') && vault.includes('listRequest'),
      'Vault stale file/response identity guard missing');
const contribute = read('src/components/workspace/pay/ContributePaymentPlan.tsx');
// The rebuilt Contribute header intentionally says "Customer pays", not the
// retired "Live customer total:" text. Require a read-only server quote and
// display of its returned total, including correct loading/unavailable states.
check(contribute.includes('fetchContributionPrice()') &&
      contribute.includes('price.available ? price.breakdown : undefined') &&
      contribute.includes('Customer pays') &&
      contribute.includes('b?money(b.totalPayablePaise)') &&
      contribute.includes("'Quote unavailable'") &&
      contribute.includes('<ContributeStaffControls') && contribute.includes('price={price}'),
      'Contribute must present the server-quoted amount with safe loading states');

if (failures.length) {
  for (const issue of failures) console.error('FAIL:', issue);
  process.exit(1);
}
console.log('PASS: offline Pay & Flow, approved-template and default-off customer alert source contracts');
