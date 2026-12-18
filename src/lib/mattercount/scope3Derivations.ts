// Bounded activity-quantity derivation helpers; not substitutes for category-specific factor review.
import * as D from './decimal.ts';
export const ACTIVITY_DERIVATIONS=[
 {id:'freight',categories:[4,9],label:'Freight mass-distance',a:'Freight mass (tonne)',b:'Distance (km)',unit:'tonne-km',formula:'multiply'},
 {id:'passenger',categories:[6,7],label:'Passenger-distance',a:'One-way distance (km)',b:'Passenger journeys (count)',unit:'passenger-km',formula:'multiply'},
 {id:'treatment',categories:[5,12],label:'Material sent to one treatment route',a:'Material mass (kg)',b:'Share to this route (%)',unit:'kg',formula:'share'},
 {id:'sold-use',categories:[11],label:'Lifetime electricity use of products sold',a:'Units sold (count)',b:'Lifetime electricity per unit (kWh)',unit:'kWh',formula:'multiply'},
 {id:'sold-processing',categories:[10],label:'Processing energy of sold intermediates',a:'Units sold (count)',b:'Processing electricity per unit (kWh)',unit:'kWh',formula:'multiply'},
 {id:'fuel-share',categories:[3],label:'Documented energy share',a:'Energy activity (kWh)',b:'Documented allocated share (%)',unit:'kWh',formula:'share'},
] as const;
export type DerivationId=typeof ACTIVITY_DERIVATIONS[number]['id'];
export function deriveScope3Quantity(category:number,id:string,left:string,right:string){
 const method=ACTIVITY_DERIVATIONS.find(m=>m.id===id&&(m.categories as readonly number[]).includes(category));
 if(!method)throw Error('This derivation is not available for this category.');
 const decimal=(s:string)=>{if(!D.isDecimalText(s)||D.isNegative(D.parseDecimal(s)))throw Error('Use non-negative plain decimal inputs.');return D.parseDecimal(s);};
 const a=decimal(left),b=decimal(right);
 if(method.formula==='share'&&D.compare(b,D.fromInteger(100))>0)throw Error('A share must be between 0 and 100 percent.');
 const value=D.toString(D.mul(D.mul(a,b),method.formula==='share'?D.parseDecimal('0.01'):D.ONE));
 if(!D.isDecimalText(value))throw Error('Derived activity quantity is too precise or large. Enter a documented rounded quantity instead.');
 const trace=method.label+': '+D.toString(a)+' x '+D.toString(b)+(method.formula==='share'?' / 100':'')+' = '+value+' '+method.unit+'.';
 return {value,unit:method.unit,trace};
}
