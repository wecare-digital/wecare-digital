/** Owner-approved Meta asset inventory; this is not launch authorization. */
import assets from '../content/whatsappFlowAssets.json';

const currentById = new Map( assets.current.map( row => [ row.flowId, row ] ) );
export const approvedFlowAsset = ( flowId: string ) => currentById.get( String( flowId || '' ).trim() );
export const approvedFlowAssets = assets.current;
export const approvedFlowCount = assets.current.length;
export const approvedFlowOrder = ( flowId: string ) => approvedFlowAsset( flowId )?.number ?? Number.MAX_SAFE_INTEGER;
