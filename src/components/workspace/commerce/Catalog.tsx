import WorkspaceSearchField from '../../../components/ui/WorkspaceSearchField';
import Select from '../../../components/ui/Select';
/**
 * Staff AWS-native product editor.
 *
 * The public shop renders a static ProductsTable snapshot. Staff edits update
 * ProductsTable, and the scheduled OIDC catalog publisher commits a new snapshot
 * to trigger an Amplify rebuild. Payment quotes always read live ProductsTable.
 *
 * ProductsTable is the only price authority; the Meta catalog is never one.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Layout from '../../../components/Layout';
import PageHeader from '../../../components/PageHeader';
import SEO from '../../../components/SEO';
import Spinner from '../../../components/ui/Spinner';
import * as api from '../../../api/client';
import { useConfirm } from '../../../contexts/ConfirmContext';
import Checkbox from '../../ui/Checkbox';
import Button from '../../ui/Button';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

interface NativeVariant {
  sku: string;
  displaySku?: string;
  label: string;
  priceMinor: number;
}
interface NativeProduct {
  id: string;
  title: string;
  slug: string;
  status: 'draft' | 'active' | 'archived';
  currency: string;
  priceMinor?: number;
  updatedAt: string;
  tagline?: string;
  descriptionHtml?: string;
  variants: NativeVariant[];
  imageRefs?: string[];
  catalogImageKey?: string;
  canonicalPath?: string;
  websiteEnabled?: boolean;
  metaEnabled?: boolean;
  categories?: string[];
}
type PriceCard = {
  productId:string; variantId:string; sku:string; name:string; availability:string;
  catalogPricePaise:number; itemSubtotalPaise:number; supplyGstPaise:number;
  delightPaise:number; expressPaise:number; convenienceFeePaise:number;
  convenienceGstPaise:number; totalPayablePaise:number;
};
type CatalogueCheck = {ok:boolean; productCount:number; variantCount:number; issues:string[]; priceCards:PriceCard[]};
type Tab = 'products';
type VariantDraft = { price: string; label: string };

const API_ROOT = (process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api')
  .replace(/\/$/, '') + '/native-catalog/products';
class NativeCatalogHttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'NativeCatalogHttpError';
    this.status = status;
  }
}
const boxStyle: React.CSSProperties = {
  background: '#fff', border: '1px solid #dfe5e4', borderRadius: 12,
  padding: 18, marginBottom: 16,
};
const fieldStyle: React.CSSProperties = {
  display: 'block', width: '100%', padding: '9px 12px', fontSize: 'var(--text-md)',
  borderRadius: 8, border: '1px solid #cbd5d1', marginTop: 5,
};
const muted: React.CSSProperties = { color: '#66746f', fontSize: 'var(--text-xs)' };
const rowStyle: React.CSSProperties = {
  padding: '11px 0', borderBottom: '1px solid #e4e9e7', display: 'flex',
  alignItems: 'center', gap: 14, flexWrap: 'wrap',
};

function formatINR(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR',
  }).format(paise / 100);
}

function parsePaise(input: string): number {
  const value = input.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) {
    throw new Error('Enter an amount in rupees with at most two decimal places.');
  }
  const parts = value.split('.');
  const minor = Number(parts[0]) * 100 + Number((parts[1] || '').padEnd(2, '0') || 0);
  if (!Number.isSafeInteger(minor) || minor < 0 || minor > 100_000_000) {
    throw new Error('Amount outside the supported price range.');
  }
  return minor;
}

async function nativeCall(
  path: string, init: RequestInit = {},
): Promise<any> {
  const response = await api.authFetch(API_ROOT + path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  let data: any = null;
  try { data = await response.json(); } catch { /* fail as an HTTP error below */ }
  if (!response.ok || !data) {
    const reason = typeof data?.error === 'string' ? data.error :
      'AWS catalog API unavailable';
    throw new NativeCatalogHttpError(
      response.status,
      reason + (response.status === 409 ? ' — Reload and review the current version.' : ''),
    );
  }
  return data;
}

const CatalogPage: React.FC<PageProps> = ({ signOut, user, embedded }) => {
  const [tab, setTab] = useState<Tab>('products');
  const [products, setProducts] = useState<NativeProduct[]>([]);
  const [catalogueCheck, setCatalogueCheck] = useState<CatalogueCheck | null>(null);
  const [selected, setSelected] = useState<NativeProduct | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const confirm = useConfirm();
  const [editTitle, setEditTitle] = useState('');
  const [editTagline, setEditTagline] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editStatus, setEditStatus] = useState<NativeProduct['status']>('draft');
  const [editCatalogImageKey, setEditCatalogImageKey] = useState('');
  const [editCanonicalPath, setEditCanonicalPath] = useState('');
  const [editWebsiteEnabled, setEditWebsiteEnabled] = useState(false);
  const [editMetaEnabled, setEditMetaEnabled] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, VariantDraft>>({});
  const [newTitle, setNewTitle] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newCatalogImageKey, setNewCatalogImageKey] = useState('');
  const [newCanonicalPath, setNewCanonicalPath] = useState('');

  const reloadProducts = useCallback(async () => {
    const data = await nativeCall('');
    if (!Array.isArray(data.products)) throw new Error('Invalid native products response');
    setProducts(data.products);
    setCatalogueCheck(data.catalogueCheck && Array.isArray(data.catalogueCheck.issues) && Array.isArray(data.catalogueCheck.priceCards) ? data.catalogueCheck : null);
    return data.products as NativeProduct[];
  }, []);

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try { await fn(); } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Request failed');
    } finally { setBusy(false); }
  }, []);

  const showProduct = useCallback((p: NativeProduct | null) => {
    setSelected(p);
    if (!p) return;
    setEditTitle(p.title);
    setEditTagline(p.tagline || '');
    setEditDescription(p.descriptionHtml || '');
    setEditStatus(p.status);
    setEditCatalogImageKey(p.catalogImageKey || '');
    setEditCanonicalPath(p.canonicalPath || ('/shop/' + p.slug + '/'));
    setEditWebsiteEnabled(p.websiteEnabled === true);
    setEditMetaEnabled(p.metaEnabled === true);
    setDrafts(Object.fromEntries((p.variants || []).map(v => [v.sku, {
      label: v.label || 'Standard',
      price: (v.priceMinor / 100).toFixed(2),
    }])));
  }, []);

  useEffect(() => {
    void run(async () => { await reloadProducts(); });
  }, [reloadProducts, run]);

  const updateProduct = () => {
    if (!selected) return;
    void run(async () => {
      const data = await nativeCall('/' + encodeURIComponent(selected.id), {
        method: 'PATCH',
        body: JSON.stringify({
          expectedUpdatedAt: selected.updatedAt,
          title: editTitle,
          tagline: editTagline,
          descriptionHtml: editDescription,
          status: editStatus,
          catalogImageKey: editCatalogImageKey,
          canonicalPath: editCanonicalPath,
          websiteEnabled: editWebsiteEnabled,
          metaEnabled: editMetaEnabled,
        }),
      });
      showProduct(data.product);
      await reloadProducts();
      setMessage('Saved to AWS ProductsTable. Website changes follow the snapshot/build. WhatsApp publication intent is saved separately; verify actual Meta items in the WhatsApp catalog builder.');
    });
  };

  const updateVariant = (v: NativeVariant) => {
    if (!selected) return;
    const draft = drafts[v.sku];
    if (!draft) return;
    void run(async () => {
      const data = await nativeCall(
        '/' + encodeURIComponent(selected.id) + '/variants/' + encodeURIComponent(v.sku), {
          method: 'PATCH',
          body: JSON.stringify({
            expectedUpdatedAt: selected.updatedAt,
            priceMinor: parsePaise(draft.price),
            label: draft.label,
          }),
        },
      );
      showProduct(data.product);
      await reloadProducts();
      setMessage('Variant price and label saved. Checkout reads AWS prices directly.');
    });
  };

  const createProduct = () => {
    void run(async () => {
      const result = await nativeCall('', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle, slug: newSlug,
          descriptionHtml: newDescription, currency: 'INR',
          ...(newCatalogImageKey.trim() ? { catalogImageKey: newCatalogImageKey.trim() } : {}),
          canonicalPath: newCanonicalPath.trim() || ('/shop/' + newSlug + '/'),
          websiteEnabled: false,
          metaEnabled: false,
          variants: [{
            label: 'Standard', priceMinor: parsePaise(newPrice),
          }],
        }),
      });
      await reloadProducts();
      showProduct(result.product);
      setNewTitle(''); setNewSlug(''); setNewPrice(''); setNewDescription('');
      setNewCatalogImageKey(''); setNewCanonicalPath('');
      setMessage('Created as a draft in AWS; it is not publicly for sale until approved.');
    });
  };

  const archive = () => {
    if (!selected) return;
    void (async () => {
      const ok = await confirm({
        title: 'Archive this product?',
        message: 'Past order references will be retained.',
        confirmText: 'Archive',
      });
      if (!ok) return;
      await run(async () => {
        const data = await nativeCall('/' + encodeURIComponent(selected.id), {
          method: 'DELETE',
          body: JSON.stringify({ expectedUpdatedAt: selected.updatedAt }),
        });
        showProduct(data.product);
        await reloadProducts();
        setMessage('Product archived in AWS; historical orders remain intact.');
      });
    })();
  };

  const filtered = products.filter(p => {
    const q = search.trim().toLowerCase();
    return !q || (p.title + ' ' + p.slug + ' ' + p.id).toLowerCase().includes(q);
  });
  const totalVariants = products.reduce((count, p) => count + (p.variants || []).length, 0);

  const body = (
      <div style={{ paddingBottom: 40 }}>
        <PageHeader
          title="Product Catalog"
          subtitle={'AWS ProductsTable — ' + products.length + ' products, ' + totalVariants + ' variants'}
          icon="store"
          actions={<Button variant="secondary" size="sm" onClick={() => void run(async () => { await reloadProducts(); })}
            disabled={busy}>Refresh AWS</Button>}
        />

        <nav aria-label="Commerce sections" style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
          {(['products'] as Tab[]).map(id => (
            <Button variant="secondary" glyph={ false } key={id} onClick={() => setTab(id)}
              aria-pressed={tab === id}
              style={{
                padding: '10px 14px', borderRadius: 8,
                border: '1px solid #bdd0c7',
                background: tab === id ? '#1b4837' : '#fff',
                color: tab === id ? '#fff' : '#1b4837',
              }}>{id === 'products' ? 'Products & variants' : 'Publishing'}</Button>
          ))}
        </nav>

        {error && <div role="alert" style={{ color: '#374151', margin: '10px 0' }}>{error}</div>}
        {message && <div role="status" style={{ color: '#176440', margin: '10px 0' }}>{message}</div>}
        {busy && <div role="status" style={{ marginBottom: 12 }}><Spinner size="sm" /> Updating...</div>}

        {tab === 'products' && (
          <div style={{ display: 'grid', gap: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 350px), 1fr))' }}>
            <section style={boxStyle} aria-label="Products">
              <h2 style={{ fontSize: 'var(--text-xl)', marginTop: 0 }}>Products</h2>
              {catalogueCheck ? <div role={catalogueCheck.ok ? 'status' : 'alert'} style={{marginBottom:12}}>
                <strong>{catalogueCheck.ok ? 'Catalogue validation passed' : 'Catalogue validation failed'}</strong>
                <p style={muted}>{catalogueCheck.productCount} products · {catalogueCheck.variantCount} variants checked against AWS</p>
                {catalogueCheck.issues.map((issue,i)=><p key={i}>{issue}</p>)}
              </div> : <p style={muted}>Backend catalogue validation is not available on this API revision yet.</p>}
              <WorkspaceSearchField label="Search products" value={search} onChange={setSearch} style={{width:"100%"}} />
              <div style={{ maxHeight: 530, overflowY: 'auto', marginTop: 12 }}>
                {filtered.map(p => (
                  <Button variant="bare" key={p.id} onClick={() => showProduct(p)}
                    style={{ ...rowStyle, width: '100%', background: selected?.id === p.id ? '#e8f3ed' : '#fff',
                      borderTop: 'none', borderLeft: 'none', borderRight: 'none', cursor: 'pointer', textAlign: 'left' }}>
                    {p.imageRefs?.[0] && <img src={p.imageRefs[0]} alt=""
                      width={48} height={48} style={{ borderRadius: 6, objectFit: 'cover' }} />}
                    <span style={{ flex: 1 }}>
                      <strong style={{ display: 'block' }}>{p.title}</strong>
                      <span style={muted}>{p.canonicalPath || '/shop/'+p.slug+'/'} · {p.status} · {(p.variants || []).length} variant(s)</span>
                      <span style={{...muted,display:'block'}}>SKU: {(p.variants || []).map(v=>v.displaySku||v.sku).join(', ')}</span>
                      <span style={{ ...muted, display: 'block' }}>Website intent: {p.websiteEnabled === true ? 'Enabled' : 'Off'} · WhatsApp intent: {p.metaEnabled === true ? 'Enabled' : 'Off'}</span>
                    </span>
                    <strong>{formatINR(p.priceMinor ?? Math.min(...p.variants.map(v => v.priceMinor)))}</strong>
                  </Button>
                ))}
                {filtered.length === 0 && <p>No matching AWS products.</p>}
              </div>
            </section>

            <section style={boxStyle} aria-label="Product editor">
              {selected ? (
                <>
                  <h2 style={{ fontSize: 'var(--text-xl)', marginTop: 0 }}>Edit {selected.title}</h2>
                  <p style={muted}>Product ID {selected.id} · Slug /{selected.slug}/ · Version {selected.updatedAt}</p>
                  <label data-public-integrated-field=""><span>Title
                    </span><input data-public-ui="" style={fieldStyle} value={editTitle}
                      onChange={e => setEditTitle(e.target.value)} />
                  </label>
                  <label data-public-integrated-field=""><span>Summary
                    </span><textarea data-public-ui="" style={{ ...fieldStyle, minHeight: 65 }} value={editTagline}
                      onChange={e => setEditTagline(e.target.value)} />
                  </label>
                  <label data-public-integrated-field=""><span>Description HTML
                    </span><textarea data-public-ui="" style={{ ...fieldStyle, minHeight: 95 }} value={editDescription}
                      onChange={e => setEditDescription(e.target.value)} />
                  </label>
                  <label data-public-integrated-field=""><span>Approved artwork S3 key
                    </span><input data-public-ui="" data-public-neutral-placeholder="" style={fieldStyle} value={editCatalogImageKey}
                      placeholder="secure/d/public/catalog-deploy/catalog/products/product-4096.png"
                      onChange={e => setEditCatalogImageKey(e.target.value)} />
                  </label>
                  {selected.imageRefs?.[0] && (
                    <img src={selected.imageRefs[0]} alt={selected.title + ' artwork preview'}
                      width={180} height={180}
                      style={{ display: 'block', marginTop: 10, borderRadius: 10, objectFit: 'cover', border: '1px solid #dfe5e4' }} />
                  )}
                  <label data-public-integrated-field=""><span>Canonical public path
                    </span><input data-public-ui="" data-public-neutral-placeholder="" style={fieldStyle} value={editCanonicalPath}
                      placeholder={'/shop/' + selected.slug + '/'}
                      onChange={e => setEditCanonicalPath(e.target.value)} />
                  </label>
                  <label>Visibility
                    <Select ariaLabel="Visibility" value={editStatus} onChange={value=>setEditStatus(value as NativeProduct['status'])}
                      options={[{value:'draft',label:'Draft'},{value:'active',label:'Active'},{value:'archived',label:'Archived'}]} />
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
                    <Checkbox checked={editWebsiteEnabled}
                      onChange={e => setEditWebsiteEnabled(e.target.checked)} />
                    Publish on website after catalog snapshot/build
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
                    <Checkbox checked={editMetaEnabled}
                      onChange={e => setEditMetaEnabled(e.target.checked)} />
                    Enable WhatsApp publication intent
                  </label>
                  <p style={muted}>Each storefront has its own publication intent. Both require Active status and approved artwork
                    under secure/d/public/catalog-deploy/catalog/products/. The WhatsApp setting does not publish or remove Meta items automatically. Check the WhatsApp catalogue separately.</p>
                  <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                    <Button variant="primary" size="sm" disabled={busy} onClick={updateProduct}>Save product</Button>
                    <Button variant="danger" size="sm" disabled={busy} onClick={archive}>Archive</Button>
                  </div>
                  <h3 style={{ marginTop: 25 }}>Variants ({selected.variants.length})</h3>
                  <p style={muted}>SKU/variant ID stays immutable to protect carts and historical orders.
                    Products are always available; quantities are not tracked.</p>
                  {selected.variants.map(v => {
                    const draft = drafts[v.sku];
                    const card = catalogueCheck?.priceCards.find(c=>c.productId===selected.id&&c.variantId===v.sku);
                    if (!draft) return null;
                    return (
                      <div style={{ ...boxStyle, background: '#f8faf8' }} key={v.sku}>
                        <div style={muted}>SKU: {v.displaySku || v.sku}</div>
                        {v.displaySku && v.displaySku!==v.sku && <div style={muted}>Canonical variant: {v.sku}</div>}
                        {card && <div style={{marginTop:10}} aria-label="Server price breakdown">
                          <strong>{card.availability==='retired'?'Historical pricing only':card.availability==='draft'?'Draft price · not payable':card.availability==='free'?'Free nonpayment action':'One-item price calculation'}</strong>
                          <dl style={{display:'grid',gridTemplateColumns:'1fr auto',gap:'5px 12px',margin:'8px 0'}}>
                            {([
                              ['Item subtotal',card.itemSubtotalPaise],['Supply GST',card.supplyGstPaise],
                              ['Delight',-card.delightPaise],['Express',card.expressPaise],
                              ['Convenience fee',card.convenienceFeePaise],['GST on convenience',card.convenienceGstPaise],
                              ['Total',card.totalPayablePaise],
                            ] as const).map(([label,value])=><React.Fragment key={label}><dt>{label}</dt><dd style={{margin:0,textAlign:'end'}}>{formatINR(value)}</dd></React.Fragment>)}
                          </dl>
                          <p style={muted}>Backend-calculated from the saved record. Checkout uses a fresh, validated server quote and eligibility checks.</p>
                        </div>}
                        <label data-public-integrated-field=""><span>Variant label
                          </span><input data-public-ui="" style={fieldStyle} value={draft.label}
                            onChange={e => setDrafts(prev => ({
                              ...prev, [v.sku]: { ...prev[v.sku], label: e.target.value },
                            }))} />
                        </label>
                        <label data-public-integrated-field=""><span>Price (INR)
                          </span><input data-public-ui="" style={fieldStyle} value={draft.price} inputMode="decimal"
                            onChange={e => setDrafts(prev => ({
                              ...prev, [v.sku]: { ...prev[v.sku], price: e.target.value },
                            }))} />
                        </label>
                        <Button variant="primary" size="sm" onClick={() => updateVariant(v)} disabled={busy}
                          style={{ marginTop: 12 }}>Save variant</Button>
                      </div>
                    );
                  })}
                  <p style={muted}>Artwork is referenced by approved S3 key. The API derives the public
                    media URL; arbitrary external image URLs are not accepted.</p>
                </>
              ) : (
                <p>Select a product to edit its AWS source record.</p>
              )}
            </section>

            <section style={boxStyle} aria-label="Create draft product">
              <h2 style={{ fontSize: 'var(--text-xl)', marginTop: 0 }}>Create draft</h2>
              <p style={muted}>New products get a unique eight-character commerce SKU and registered Express policy automatically, start as unpublished drafts, and must pass catalogue validation before publication.</p>
              <label data-public-integrated-field=""><span>Product name
                </span><input data-public-ui="" style={fieldStyle} value={newTitle}
                  onChange={e => setNewTitle(e.target.value)} />
              </label>
              <label data-public-integrated-field=""><span>URL slug
                </span><input data-public-ui="" style={fieldStyle} value={newSlug}
                  onChange={e => setNewSlug(e.target.value.toLowerCase())} />
              </label>
              <label data-public-integrated-field=""><span>Price (INR)
                </span><input data-public-ui="" style={fieldStyle} inputMode="decimal" value={newPrice}
                  onChange={e => setNewPrice(e.target.value)} />
              </label>
              <label data-public-integrated-field=""><span>Description HTML
                </span><textarea data-public-ui="" style={{ ...fieldStyle, minHeight: 90 }} value={newDescription}
                  onChange={e => setNewDescription(e.target.value)} />
              </label>
              <label data-public-integrated-field=""><span>Approved artwork S3 key (optional while draft)
                </span><input data-public-ui="" data-public-neutral-placeholder="" style={fieldStyle} value={newCatalogImageKey}
                  placeholder="secure/d/public/catalog-deploy/catalog/products/product-4096.png"
                  onChange={e => setNewCatalogImageKey(e.target.value)} />
              </label>
              <label data-public-integrated-field=""><span>Canonical path (optional)
                </span><input data-public-ui="" data-public-neutral-placeholder="" style={fieldStyle} value={newCanonicalPath}
                  placeholder={newSlug ? '/shop/' + newSlug + '/' : '/shop/product-slug/'}
                  onChange={e => setNewCanonicalPath(e.target.value)} />
              </label>
              <Button variant="primary" size="sm" style={{ marginTop: 12 }} disabled={busy} onClick={createProduct}>
                Create AWS draft
              </Button>
            </section>
          </div>
        )}


      </div>
  );

  if (embedded) return body;
  return (
    <Layout user={user} onSignOut={signOut}>
      <SEO title="Catalog" description="WECARE.DIGITAL authoritative product catalog and publishing" />
      {body}
    </Layout>
  );
};

export default CatalogPage;
