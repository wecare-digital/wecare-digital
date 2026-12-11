import React from 'react';
import Button from '../ui/Button';
import Select from '../ui/Select';
import {ACTIVITY_DERIVATIONS,deriveScope3Quantity} from '../../lib/greenLedger/scope3Derivations';
export default function Scope3QuantityHelper({category,id,onApply}:{category:number;id:string;onApply:(v:{value:string;unit:string;trace:string})=>void}){
 const methods=ACTIVITY_DERIVATIONS.filter(m=>(m.categories as readonly number[]).includes(category));
 const [methodId,setMethodId]=React.useState('');
 const [a,setA]=React.useState(''),[b,setB]=React.useState(''),[error,setError]=React.useState('');
 const method=methods.find(m=>m.id===methodId);
 if(!methods.length)return null;
 const field=(name:string,label:string,value:string,set:(s:string)=>void)=><div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor={id+name} className="gl-label">{label}</label><input id={id+name} type="text" inputMode="decimal" className="gl-input" data-public-form-field="" maxLength={40} value={value} onChange={e=>{set(e.target.value);setError('');}}/></div></div>;
 return <details className="gl-fieldset"><summary>Derive activity quantity (optional)</summary>
 <p className="gl-hint">Calculate an activity quantity only. Confirm the boundary, units, source and assumptions before choosing a compatible reviewed factor. No emission is inferred.</p>
 <div className="gl-grid"><div className="gl-field"><label className="gl-label" htmlFor={id+'-method'}>Quantity method</label><Select id={id+'-method'} ariaLabel="Quantity method" value={methodId} options={[{value:'',label:'Choose method'},...methods.map(m=>({value:m.id,label:m.label}))]} onChange={v=>{setMethodId(v);setA('');setB('');setError('');}}/></div>
 {method&&<>{field('-a',method.a,a,setA)}{field('-b',method.b,b,setB)}</>}</div>
 {method&&<Button type="button" variant="secondary" onClick={()=>{try{const v=deriveScope3Quantity(category,method.id,a,b);onApply(v);setError('');}catch(e){setError(e instanceof Error?e.message:'Quantity derivation failed.');}}}>Use derived quantity</Button>}
 {error&&<p role="alert">{error}</p>}</details>;
}
