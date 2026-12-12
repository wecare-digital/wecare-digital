import React, { useState } from 'react';
import Button from '../ui/Button';

export type Field = { type: string; label: string; required: boolean; options: string[] };
export type FormSpec = { title: string; version: string; fields: Field[] };
type Quote = { tax: string; lines: { label: string; paise: number }[]; totalPaise: number; quoteId?: string; pricingVersion?: string; expiresAt?: number };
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
  const run = async (op: string) => {
    setBusy(true);
    setQuote(undefined);
    setMessage('');
    try {
      const result = await fetch(endpoint, {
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
          answers,
        }),
      });
      if (!result.ok) throw Error();
      const data = await result.json();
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
            : data.quote
              ? 'Draft saved. Payment is unavailable. Your application has not been submitted.'
              : 'Draft saved. Pricing is pending. No payment or submission has been made.',
        );
      }
    } catch {
      setMessage(
        'Could not confirm this action. Check the fields and reopen the form to load the latest saved version.',
      );
    } finally {
      setBusy(false);
    }
  };
  if (!answers.length)
    return (
      <div>
        <Button type="button" disabled={busy} onClick={() => run('load')}>
          Submit Application · {form.title}
        </Button>
        <p role="status">{message}</p>
      </div>
    );
  return (
    <form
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
        <p>₹199 base charge plus applicable charges. Review the full amount before payment.</p>
        {form.fields.map((f, i) => {
          const change = (v: string | boolean) => {
            setAnswers(answers.map((a, j) => (i === j ? v : a)));
            setMessage('');
            setQuote(undefined);
          };
          const props = {
            required: f.required,
            value: String(answers[i]),
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
              change(e.target.value),
          };
          if (f.type === 'radio')
            return (
              <fieldset key={i}>
                <legend>{f.label}</legend>
                {f.options.map((x) => (
                  <label key={x}>
                    <input
                      type="radio"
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
          return (
            <div key={i} className="osf-field">
              <label>
                {f.label}
                {f.required ? ' *' : ''}
                {f.type === 'textarea' ? (
                  <textarea {...props} maxLength={2000} />
                ) : f.type === 'document' ? (
                  <select {...props}>
                    <option value="">Choose an approved Drop Docs file</option>
                    {Object.entries(documents).map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                ) : f.type === 'select' ? (
                  <select {...props}>
                    <option value="">Choose</option>
                    {f.options.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                ) : typeof answers[i] === 'boolean' ? (
                  <input
                    type="checkbox"
                    required={f.required}
                    checked={Boolean(answers[i])}
                    onChange={(e) => change(e.target.checked)}
                  />
                ) : (
                  <input
                    {...props}
                    type={f.type}
                    step={f.type === 'number' ? 'any' : undefined}
                    maxLength={250}
                  />
                )}
              </label>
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
            <strong>Total {money(quote.totalPaise)}</strong> · Tax {quote.tax}
            {quote.expiresAt && <p>Quote valid until {new Date(quote.expiresAt * 1000).toLocaleString('en-IN')}.</p>}
            <p role="status">Application payment is not available. No amount has been charged.</p>
          </div>
        )}
        <p role="status">{message}</p>
      </fieldset>
    </form>
  );
}
