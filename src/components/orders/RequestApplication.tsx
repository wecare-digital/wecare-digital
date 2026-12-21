import DocumentPrint from '../documents/DocumentPrint';
import Checkbox from '../../components/ui/Checkbox';
import Radio from '../ui/Radio';
import Select from '../ui/Select';
import React, { useId, useRef, useState } from 'react';
import Router from 'next/router';
import { usePaymentVerification } from '../../hooks/usePaymentVerification';
import { CHECKOUT_RECOVERY } from '../../lib/checkoutRoute';
import {
  loadRazorpaySdk,
  SINGLE_PAYMENT_WINDOW_OPTIONS,
  expireOnPaymentFailure,
} from '../../lib/razorpayCheckout';
import Button from '../ui/Button';
import CheckoutLegalLine from '../cart/CheckoutLegalLine';
import { recordLegalAcceptance } from '../../lib/legalAcceptance';

export type Field = { type: string; label: string; required: boolean; options: string[] };
export type FormSpec = { title: string; version: string; fields: Field[] };
type Quote = { tax: string; lines: { label: string; paise: number }[]; totalPaise: number; quoteId?: string; expiresAt?: number };
const money = (n: number) => (n / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
const endpoint = (process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api') + '/ecommerce/checkout';

export default function Application({
  token,
  order,
  reference,
  response,
  form,
}: {
  token: string;
  order: string;
  reference: string;
  response: string;
  form: FormSpec;
}) {
  const [answers, setAnswers] = useState<(string | boolean)[]>([]);
  const [documents, setDocuments] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);
  const [quote, setQuote] = useState<Quote>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  // True only while the visible message reports a failed action, so fields are not marked invalid by progress text.
  const [failed, setFailed] = useState(false);
  const uid = useId();
  const statusId = uid + '-status';
  const [payment, setPayment] = useState('');
  const gatewayOpen = useRef(false);
  // A pending payment is verified automatically with read-only status reads. There is no
  // manual check or resume control; a payment still unconfirmed after the window is handed to
  // the shared active-payment screen, which owns every recovery decision.
  usePaymentVerification({
    enabled: !!payment && payment !== 'received',
    context: order,
    read: async () => {
      if (busy || gatewayOpen.current) return false;
      const result = await fetch(endpoint, {
        method: 'POST', cache: 'no-store',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request-application', order, reference, response, version: form.version, op: 'status', revision, answers }),
      });
      if (!result.ok) return false;
      const data = await result.json();
      if (typeof data.state !== 'string') return false;
      setPayment(data.state);
      if (data.state !== 'received') return false;
      setMessage('Application submitted. Payment verified.');
      return true;
    },
    onWindowEnd: () => { void Router.replace(CHECKOUT_RECOVERY); },
  });
  const run = async (op: string): Promise<void> => {
    setBusy(true);
    setQuote(undefined);
    setMessage('');
    setFailed(false);
    try {
      const send = () => fetch(endpoint, {
        method: 'POST',
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request-application',
          order,
          reference,
          response,
          version: form.version,
          op,
          revision,
          expectedTotalPaise: quote?.totalPaise,
          quoteId: quote?.quoteId,
          answers,
        }),
      });
      let result = await send();
      // Paying is the explicit action beside the Terms and Privacy line. The server refuses the
      // payment before any write until the current versions are recorded, so record once through
      // the shared action and re-post once. No loop: a second refusal falls through to failure.
      if (op === 'pay' && result.status === 409 && (await result.clone().json().catch(() => null))?.status === 'LEGAL_ACCEPTANCE_REQUIRED') {
        const recorded = await recordLegalAcceptance(token, 'pay-click');
        if (recorded.kind === 'ok' && recorded.accepted) result = await send();
        else {
          // Nothing was charged: return to the payable form with the quote still shown.
          setQuote(quote);
          setFailed(true);
          setMessage(
            recorded.kind === 'expired'
              ? 'Your session has expired. Sign in again to continue. Nothing was charged.'
              : recorded.kind === 'stale'
                ? 'Our Terms were updated. Refresh the page, then pay again. Nothing was charged.'
                : 'Could not continue to payment. Please try again. Nothing was charged.',
          );
          return;
        }
      }
      if (!result.ok) throw Error();
      const data = await result.json();
      if (data.state) {
        setPayment(data.state);
        if (data.state === 'received') {
          setMessage('Application submitted. Payment verified.');
          return;
        }
        setMessage('Verifying payment. Please do not pay again.');
        const options = data.options;
        if (options && (op === 'pay' || op === 'resume')) {
          if (
            options.currency !== 'INR' ||
            options.amountPaise !== data.amountPaise ||
            (op === 'pay' && options.amountPaise !== quote?.totalPaise) ||
            !/^order_[a-zA-Z0-9]+$/.test(options.orderId) ||
            !/^rzp_(test|live)_[a-zA-Z0-9]+$/.test(options.keyId) ||
            !(await loadRazorpaySdk()) ||
            !window.Razorpay
          )
            throw Error();
          let settled = false;
          gatewayOpen.current = true;
          const gateway = new window.Razorpay({
            ...SINGLE_PAYMENT_WINDOW_OPTIONS,
            key: options.keyId,
            amount: options.amountPaise,
            currency: 'INR',
            order_id: options.orderId,
            name: 'WECARE.DIGITAL',
            description: 'Submit Application · ' + order,
            handler: async (result) => {
              if (settled || result.razorpay_order_id !== options.orderId) return;
              settled = true;
              gatewayOpen.current = false;
              try {
                await fetch(endpoint.replace(/checkout$/, 'verify-callback'), {
                  method: 'POST',
                  cache: 'no-store',
                  headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    action: 'verify',
                    razorpay_order_id: result.razorpay_order_id,
                    razorpay_payment_id: result.razorpay_payment_id,
                    razorpay_signature: result.razorpay_signature,
                  }),
                });
              } catch {
                /* Reconcile independently via the authenticated order. */
              } finally {
                await run('status');
              }
            },
            modal: {
              ondismiss: () => {
                if (!settled) {
                  settled = true;
                  gatewayOpen.current = false;
                  void run('status');
                }
              },
            },
          });
          expireOnPaymentFailure(gateway, () => {
            settled = true;
            gatewayOpen.current = false;
            void run('status');
          });
          gateway.open();
        }
        return;
      }
      setRevision(data.revision);
      if (op === 'load') { setDocuments(data.documents || {}); setQuote(data.quote || undefined); }
      if (op === 'load')
        setAnswers(
          data.answers ?? form.fields.map((f) => (['checkbox', 'consent'].includes(f.type) ? false : '')),
        );
      else {
        setQuote(data.quote);
        setMessage(
          op === 'save'
            ? 'Draft saved.'
            : 'Review the charges before paying. This quote is valid for 15 minutes.',
        );
      }
    } catch {
      setFailed(true);
      setMessage(
        'Could not confirm this action. Check the fields and reopen the form to load the latest saved version.',
      );
    } finally {
      setBusy(false);
    }
  };
  if (payment)
    return (
      <div data-public-task-frame={busy?'checking':'idle'}>
        <strong>{form.title}</strong>
        <p role="status">{message}</p>
      </div>
    );
  if (!answers.length)
    return (
      <div data-public-task-frame={busy?'checking':'idle'}>
        <Button type="button" disabled={busy} onClick={() => run('load')}>
          Submit Application · {form.title}
        </Button>
        <p role="status">{message}</p>
      </div>
    );
  return (
    <form
      data-public-task-frame={busy?'checking':'idle'}
      onSubmit={(e) => {
        e.preventDefault();
        void run('quote');
      }}
    >
      <fieldset disabled={busy}>
        <legend>{form.title}</legend>
        <p>
          {order} · {reference} · Version {form.version.slice(0, 8)}
        </p>
        <p>₹199 plus applicable charges. Review the full amount before payment.</p>
        <DocumentPrint title={form.title} category="APPLICATION WORKSHEET"
          action="Print blank questions" heading="Application questions"
          questions={form.fields.map(({label,required})=>({label,required}))}
          notice="For preparation only. Complete and submit the application online. Answers and uploaded files are excluded."/>
        {form.fields.map((f, i) => {
          const change = (v: string | boolean) => {
            setAnswers(answers.map((a, j) => (i === j ? v : a)));
            setMessage('');
            setFailed(false);
            setQuote(undefined);
          };
          const fieldId = uid + '-f' + i;
          const fieldState = {
            'aria-invalid': failed && f.required && (answers[i] === '' || answers[i] === false) ? true : undefined,
            'aria-describedby': message ? statusId : undefined,
          };
          const props = {
            id: fieldId,
            required: f.required,
            value: String(answers[i]),
            'data-public-ui': '',
            ...fieldState,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
              change(e.target.value),
          };
          if (f.type === 'radio')
            return (
              <fieldset key={i}>
                <legend>{f.label}</legend>
                {f.options.map((x) => (
                  <label key={x}>
                    <Radio
                      name={String(i)}
                      required={f.required}
                      checked={answers[i] === x}
                      onChange={() => change(x)}
                    />{' '}
                    {x}
                  </label>
                ))}
              </fieldset>
            );
          const choice = f.type === 'document' || f.type === 'select';
          if (choice)
            return (
              <div key={i} className="osf-field">
                <Select
                  id={fieldId}
                  label={f.label + (f.required ? ' *' : '')}
                  required={f.required}
                  invalid={fieldState['aria-invalid']}
                  describedBy={fieldState['aria-describedby']}
                  value={String(answers[i])}
                  onChange={change}
                  placeholder={f.type === 'document' ? 'Choose an approved Drop Docs file' : 'Choose'}
                  options={[
                    { value: '', label: f.type === 'document' ? 'Choose an approved Drop Docs file' : 'Choose' },
                    ...(f.type === 'document'
                      ? Object.entries(documents).map(([id, name]) => ({ value: id, label: name }))
                      : f.options.map((x) => ({ value: x, label: x }))),
                  ]}
                />
              </div>
            );
          if (typeof answers[i] === 'boolean' && f.type !== 'textarea')
            return (
              <div key={i} className="osf-field">
                <label>
                  {f.label}
                  {f.required ? ' *' : ''}
                  <Checkbox
                    required={f.required}
                    checked={Boolean(answers[i])}
                    onChange={(e) => change(e.target.checked)}
                    {...fieldState}
                  />
                </label>
              </div>
            );
          return (
            <div key={i} className="osf-field">
              <div data-public-integrated-field="">
                <label htmlFor={fieldId}>
                  {f.label}
                  {f.required ? ' *' : ''}
                </label>
                {f.type === 'textarea' ? (
                  <textarea {...props} maxLength={2000} />
                ) : (
                  <input {...props} type={f.type} step={f.type === 'number' ? 'any' : undefined} maxLength={250} />
                )}
              </div>
            </div>
          );
        })}
        <div className="osf-actions">
          <Button type="button" onClick={() => run('save')}>
            Save draft
          </Button>
          <Button type="submit">Review charges</Button>
          <Button
            type="button"
            onClick={() => {
              setAnswers([]);
              setMessage('');
            }}
          >
            Close
          </Button>
        </div>
        {quote && (
          <div>
            {quote.lines.map((line, i) => (
              <p key={i}>
                {line.label} · {money(line.paise)}
              </p>
            ))}
            <strong>Total {money(quote.totalPaise)}</strong> · Includes applicable GST
            {quote.expiresAt && <p>Quote expires {new Date(quote.expiresAt * 1000).toLocaleString('en-IN')}.</p>}
            <Button type="button" disabled={busy} onClick={() => run('pay')}>
              Pay {money(quote.totalPaise)} and submit
            </Button>
            <CheckoutLegalLine className="osf-copy" />
          </div>
        )}
        <p id={statusId} role={failed ? 'alert' : 'status'}>{message}</p>
      </fieldset>
    </form>
  );
}
