// In-memory workspace context, copied explicitly to each compatible local inventory.
import type {Boundary} from '../greenLedger/scope3.ts';
export interface MatterCountProfile {organisation:string;periodStart:string;periodEnd:string;geography:string;boundary:Boundary;boundaryNote:string}
export const emptyMatterCountProfile=():MatterCountProfile=>({organisation:'',periodStart:'',periodEnd:'',geography:'',boundary:'',boundaryNote:''});
export const hasMatterCountProfile=(p:MatterCountProfile|undefined):p is MatterCountProfile=>!!p&&Object.values(p).some(v=>v.trim()!=='');
