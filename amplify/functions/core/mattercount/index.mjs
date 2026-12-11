/** Authenticated MatterCount cloud cases. Browser-only tools remain independent.
 * Runtime packages the exact shared greenLedger TypeScript sources, not a second calculator.
 * All cloud outputs remain customer estimates, not independently reviewed reports.
 */
import { createHash } from 'node:crypto';
import { DynamoDBClient, GetItemCommand, PutItemCommand, QueryCommand } from '@aws-sdk/client-dynamodb';
import { S3Client, PutObjectCommand, GetObjectCommand, GetObjectTaggingCommand } from '@aws-sdk/client-s3';
import { CognitoIdentityProviderClient, GetUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { parseImport, buildExportRecord } from '../../../../src/lib/greenLedger/exports.ts';
import { inputsHash } from '../../../../src/lib/greenLedger/engine.ts';
import { buildReport } from '../../../../src/lib/greenLedger/report.ts';
import { BLANK_EMISSIONS_CONTEXT } from '../../../../src/lib/greenLedger/emissions.ts';
import { canonicalJson } from '../../../../src/lib/greenLedger/sha256.ts';
import { rebuildRecord, MAX_RECORD_BYTES, MAX_RECORD_ATTACHMENTS } from '../../../../src/lib/mattercount/recordModel.ts';

const db = new DynamoDBClient({});
const s3 = new S3Client({});
const cognito = new CognitoIdentityProviderClient({});
const BUCKET = process.env.BUCKET;
const TABLE = process.env.TABLE;
const PREFIX = process.env.PREFIX;
const EVIDENCE = 'secure/u/mattercount/evidence/v1/';
const ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_46ULYuukt';
const CLIENT = '4avmt9n4gpmkvkdk88qbtit33o';
const API = 'zllr9lrg7j';
const ROUTE = 'POST /mattercount/v1';
const MAX_CASE = 2_000_000;
const MAX_PDF = 1_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{64}$/;
const FIELD = /^[A-Za-z0-9._-]{1,100}$/;
const STATES = new Set(['PROPOSED','MANUAL','CONFIRMED','CONFLICT','UNABLE']);
const SCAN_TAG = 'GuardDutyMalwareScanStatus';
const hash = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
class Refusal extends Error { constructor(status, code) { super(code); this.status = status; } }
const require = (test, code='INVALID_REQUEST', status=400) => { if (!test) throw new Refusal(status,code); };
const text = (value,max) => { require(typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)); return value; };
const date = value => { require(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value))); return value; };
const id = value => { require(typeof value === 'string' && UUID4.test(value),'INVALID_ID'); return value; };
const stringAttr = value => ({ S: value });
const key = (owner, snapshot) => ({owner:stringAttr(owner),snapshot:stringAttr(snapshot)});
const keyOf = (owner, caseId, snapshotId) => key(owner,caseId+'#'+snapshotId);
const objectKey = (owner, caseId, snapshotId) => PREFIX+owner+'/'+caseId+'/versions/'+snapshotId+'.json';
const evidenceKey = (owner, caseId, snapshotId, rowId) => EVIDENCE+owner+'/'+caseId+'/'+snapshotId+'/'+hash(rowId)+'.pdf';
const evidenceIndex = (owner,caseId,snapshotId,rowId) => key(owner,'~evidence#'+caseId+'#'+snapshotId+'#'+hash(rowId));
const get = async k => (await db.send(new GetItemCommand({TableName:TABLE,Key:k,ConsistentRead:true}))).Item;
const fail = (err,name) => err?.name === name || (name==='PreconditionFailed' && err?.$metadata?.httpStatusCode===412);
const out = (status, data={}) => ({status,...data});
const summary = item => ({caseId:item.caseId.S,snapshotId:item.snapshotId.S,savedAt:item.savedAt.S,sha256:item.sha256.S,title:item.title?.S ?? 'Saved case',verification:item.verification?.S ?? 'UNVERIFIED_DRAFT'});

async function auth(event) {
  const context = event.requestContext;
  require(context?.apiId===API && context?.stage==='prod' && context?.routeKey===ROUTE && context?.http?.method==='POST','UNAUTHORIZED',401);
  const claims = context.authorizer?.jwt?.claims;
  require(claims?.iss===ISSUER && claims.client_id===CLIENT && claims.token_use==='access' && UUID.test(claims.sub ?? ''),'UNAUTHORIZED',401);
  const authorization = event.headers?.authorization ?? event.headers?.Authorization ?? '';
  require(typeof authorization==='string' && /^Bearer [A-Za-z0-9._-]+$/i.test(authorization) && authorization.length<16000,'UNAUTHORIZED',401);
  let user;
  try { user = await cognito.send(new GetUserCommand({AccessToken:authorization.slice(7)})); }
  catch (err) {
    if (['NotAuthorizedException','UserNotFoundException','InvalidParameterException'].includes(err?.name)) throw new Refusal(401,'UNAUTHORIZED');
    throw err;
  }
  require(user.UserAttributes?.find(a=>a.Name==='sub')?.Value===claims.sub,'UNAUTHORIZED',401);
  return hash(claims.sub);
}

function cleanCase(raw) {
  require(object(raw) && raw.schemaVersion==='mattercount-case/1','INVALID_CASE');
  require(Array.isArray(raw.versions) && raw.versions.length>=1 && raw.versions.length<=100,'INVALID_VERSIONS');
  require(Buffer.byteLength(JSON.stringify(raw))<=MAX_CASE,'CASE_TOO_LARGE',413);
  const title=text(raw.title,120).trim();
  require(title.length>0,'TITLE_REQUIRED');
  const siteLabel=text(raw.siteLabel,120);
  let work=0;
  const versions=raw.versions.map((v,i)=>{
    require(object(v) && v.version===i+1 && object(v.record),'INVALID_VERSION');
    const savedAt=date(v.savedAt);
    const issuedAt=v.issuedAt===''?'':date(v.issuedAt);
    require(Array.isArray(v.evidence) && v.evidence.length<=50 && object(v.confirmations) && Object.keys(v.confirmations).length<=300,'INVALID_EVIDENCE');
    const ids=new Set();
    const evidence=v.evidence.map(e=>{
      require(object(e),'INVALID_EVIDENCE');
      const rowId=text(e.id,40);
      require(rowId.length>0 && !ids.has(rowId),'INVALID_EVIDENCE');
      ids.add(rowId);
      const sha256=text(e.sha256,64);
      require(sha256===''||SHA.test(sha256),'INVALID_EVIDENCE');
      require(Number.isSafeInteger(e.sizeBytes) && e.sizeBytes>=0 && e.sizeBytes<=50*1024*1024,'INVALID_EVIDENCE');
      const fieldId=text(e.fieldId,100);
      require(fieldId===''||FIELD.test(fieldId),'INVALID_EVIDENCE');
      return {id:rowId,fileName:text(e.fileName,200),sha256,sizeBytes:e.sizeBytes,fieldId,sourceLocator:text(e.sourceLocator,200),passage:text(e.passage,1000)};
    });
    const confirmations=Object.fromEntries(Object.entries(v.confirmations).map(([k,c])=>{
      require(FIELD.test(k) && !['__proto__','constructor','prototype'].includes(k) && object(c) && STATES.has(c.state),'INVALID_CONFIRMATION');
      const evidenceId=text(c.evidenceId,40);
      require(!evidenceId||ids.has(evidenceId),'INVALID_CONFIRMATION');
      return [k,{state:c.state,evidenceId,note:text(c.note,300)}];
    }));
    const parsed=parseImport(JSON.stringify(v.record));
    require(parsed.ok,'INVALID_ASSESSMENT');
    require(v.record.inputsHash===inputsHash(parsed.input),'INPUT_HASH_MISMATCH');
    work+=parsed.input.lines.length*(2+parsed.tariffSteps.length*parsed.hoursSteps.length);
    require(work<=12000,'CASE_CALCULATION_LIMIT',413);
    const generatedAt=date(v.record.generatedAt);
    const model=buildReport(parsed.input,{generatedAt,emissionsContext:BLANK_EMISSIONS_CONTEXT,tariffSteps:parsed.tariffSteps,hoursSteps:parsed.hoursSteps});
    require(model.raw.result.errors.length===0,'INVALID_ASSESSMENT');
    return {version:i+1,savedAt,issuedAt,headline:model.headline,record:buildExportRecord(model),evidence,confirmations};
  });
  const draft={schemaVersion:'mattercount-case/1',title,siteLabel,versions};
  const bytes=Buffer.from(canonicalJson(draft));
  require(bytes.length<=MAX_CASE,'CASE_TOO_LARGE',413);
  return {draft,bytes,digest:hash(bytes)};
}

async function readCase(owner,caseId,snapshotId) {
  const item=await get(keyOf(owner,caseId,snapshotId));
  require(item,'NOT_FOUND',404);
  const obj=await s3.send(new GetObjectCommand({Bucket:BUCKET,Key:objectKey(owner,caseId,snapshotId)}));
  const bytes=Buffer.from(await obj.Body.transformToByteArray());
  require(bytes.length<=MAX_CASE && hash(bytes)===item.sha256.S,'INTEGRITY_FAILURE',500);
  return {item,draft:JSON.parse(bytes.toString('utf8'))};
}

async function saveCase(owner,req) {
  const caseId=id(req.caseId), snapshotId=id(req.snapshotId);
  const {draft,bytes,digest}=cleanCase(req.draft);
  const k=keyOf(owner,caseId,snapshotId);
  let item=await get(k);
  if(item) { require(item.sha256.S===digest,'SNAPSHOT_CONFLICT',409); return out(200,summary(item)); }
  const Key=objectKey(owner,caseId,snapshotId);
  try {
    await s3.send(new PutObjectCommand({Bucket:BUCKET,Key,Body:bytes,ContentType:'application/json',ServerSideEncryption:'AES256',IfNoneMatch:'*'}));
  } catch(err) {
    if(!fail(err,'PreconditionFailed')) throw err;
    const previous=await s3.send(new GetObjectCommand({Bucket:BUCKET,Key}));
    require(hash(Buffer.from(await previous.Body.transformToByteArray()))===digest,'SNAPSHOT_CONFLICT',409);
  }
  item={...k,caseId:stringAttr(caseId),snapshotId:stringAttr(snapshotId),savedAt:stringAttr(new Date().toISOString()),sha256:stringAttr(digest),title:stringAttr(draft.title),verification:stringAttr('SERVER_RECOMPUTED')};
  try { await db.send(new PutItemCommand({TableName:TABLE,Item:item,ConditionExpression:'attribute_not_exists(#o)',ExpressionAttributeNames:{'#o':'owner'}})); }
  catch(err) {
    if(!fail(err,'ConditionalCheckFailedException')) throw err;
    item=await get(k);
    require(item?.sha256.S===digest,'SNAPSHOT_CONFLICT',409);
    return out(200,summary(item));
  }
  return out(201,summary(item));
}

async function listCases(owner,req) {
  const args={TableName:TABLE,KeyConditionExpression:'#o = :o AND #s BETWEEN :lo AND :hi',ExpressionAttributeNames:{'#o':'owner','#s':'snapshot'},ExpressionAttributeValues:{':o':stringAttr(owner),':lo':stringAttr('0'),':hi':stringAttr('g')},Limit:20,ConsistentRead:true};
  if(req.after!==undefined && req.after!==null) {
    require(typeof req.after==='string' && req.after.split('#').length===2,'INVALID_CURSOR');
    const [a,b]=req.after.split('#');
    args.ExclusiveStartKey=keyOf(owner,id(a),id(b));
  }
  const page=await db.send(new QueryCommand(args));
  return out(200,{drafts:(page.Items??[]).map(summary),after:page.LastEvaluatedKey?.snapshot.S??null});
}


const recordIndex=(owner,recordId,snapshotId)=>key(owner,'~record#'+recordId+'#'+snapshotId);
const recordKey=(owner,recordId,snapshotId)=>PREFIX+owner+'/records/'+recordId+'/versions/'+snapshotId+'.json';
const recordSummary=item=>({recordId:item.recordId.S,snapshotId:item.snapshotId.S,kind:item.kind.S,title:item.title.S,savedAt:item.savedAt.S,sha256:item.sha256.S,verification:'SERVER_REBUILT',attachmentCount:Number(item.attachmentCount.N)});

function cleanRecord(req) {
  const title=text(req.title,120).trim();
  require(title,'TITLE_REQUIRED');
  require(object(req.record)&&Buffer.byteLength(JSON.stringify(req.record))<=MAX_RECORD_BYTES,'INVALID_RECORD',400);
  let built;
  try { built=rebuildRecord(req.record); }
  catch { throw new Refusal(400,'INVALID_RECORD'); }
  require(Array.isArray(req.attachments)&&req.attachments.length<=MAX_RECORD_ATTACHMENTS,'INVALID_EVIDENCE');
  const seen=new Set();
  const attachments=req.attachments.map(r=>{
    require(object(r),'INVALID_EVIDENCE');
    const rowId=id(r.id),fileName=text(r.fileName,200).trim(),sha256=text(r.sha256,64),reference=text(r.reference,300).trim();
    require(!seen.has(rowId)&&fileName&&/\.pdf$/i.test(fileName)&&!/[\\/]/.test(fileName)&&SHA.test(sha256)&&Number.isSafeInteger(r.sizeBytes)&&r.sizeBytes>0&&r.sizeBytes<=MAX_PDF,'INVALID_EVIDENCE');
    seen.add(rowId);
    return {id:rowId,fileName,sha256,sizeBytes:r.sizeBytes,reference};
  });
  const document={schemaVersion:'mattercount-private-record/1',title,kind:built.kind,record:built.record,attachments};
  // An exported record must remain re-importable. Do not persist an oversized rebuilt report.
  require(Buffer.byteLength(JSON.stringify(document.record))<=MAX_RECORD_BYTES,'CASE_TOO_LARGE',413);
  const bytes=Buffer.from(canonicalJson(document));
  require(bytes.length<=MAX_CASE,'CASE_TOO_LARGE',413);
  return {document,bytes,digest:hash(bytes)};
}
async function readRecord(owner,recordId,snapshotId){
  const item=await get(recordIndex(owner,recordId,snapshotId));
  require(item,'NOT_FOUND',404);
  const obj=await s3.send(new GetObjectCommand({Bucket:BUCKET,Key:recordKey(owner,recordId,snapshotId)}));
  const bytes=Buffer.from(await obj.Body.transformToByteArray());
  require(bytes.length<=MAX_CASE&&hash(bytes)===item.sha256.S,'INTEGRITY_FAILURE',500);
  return {item,document:JSON.parse(bytes.toString('utf8'))};
}
async function saveRecord(owner,req){
  const recordId=id(req.recordId),snapshotId=id(req.snapshotId);
  const {document,bytes,digest}=cleanRecord(req);
  const k=recordIndex(owner,recordId,snapshotId);
  let item=await get(k);
  if(item){require(item.sha256.S===digest,'SNAPSHOT_CONFLICT',409);return out(200,recordSummary(item));}
  const Key=recordKey(owner,recordId,snapshotId);
  try{await s3.send(new PutObjectCommand({Bucket:BUCKET,Key,Body:bytes,ContentType:'application/json',ServerSideEncryption:'AES256',IfNoneMatch:'*'}));}
  catch(err){
    if(!fail(err,'PreconditionFailed'))throw err;
    const previous=await s3.send(new GetObjectCommand({Bucket:BUCKET,Key}));
    require(hash(Buffer.from(await previous.Body.transformToByteArray()))===digest,'SNAPSHOT_CONFLICT',409);
  }
  item={...k,recordId:stringAttr(recordId),snapshotId:stringAttr(snapshotId),kind:stringAttr(document.kind),title:stringAttr(document.title),savedAt:stringAttr(new Date().toISOString()),sha256:stringAttr(digest),attachmentCount:{N:String(document.attachments.length)}};
  try{await db.send(new PutItemCommand({TableName:TABLE,Item:item,ConditionExpression:'attribute_not_exists(#o)',ExpressionAttributeNames:{'#o':'owner'}}));}
  catch(err){if(!fail(err,'ConditionalCheckFailedException'))throw err;item=await get(k);require(item?.sha256.S===digest,'SNAPSHOT_CONFLICT',409);return out(200,recordSummary(item));}
  return out(201,recordSummary(item));
}
async function listRecords(owner,req){
  const args={TableName:TABLE,KeyConditionExpression:'#o = :o AND begins_with(#s,:p)',ExpressionAttributeNames:{'#o':'owner','#s':'snapshot'},ExpressionAttributeValues:{':o':stringAttr(owner),':p':stringAttr('~record#')},Limit:20,ConsistentRead:true};
  if(req.after!==undefined&&req.after!==null){
    require(typeof req.after==='string','INVALID_CURSOR');
    const parts=req.after.split('#');
    require(parts.length===3&&parts[0]==='~record','INVALID_CURSOR');
    args.ExclusiveStartKey=recordIndex(owner,id(parts[1]),id(parts[2]));
  }
  const page=await db.send(new QueryCommand(args));
  return out(200,{records:(page.Items??[]).map(recordSummary),after:page.LastEvaluatedKey?.snapshot.S??null});
}
async function readRecordEvidenceRow(owner,req){
  const recordId=id(req.recordId),snapshotId=id(req.snapshotId),rowId=id(req.rowId);
  const {document}=await readRecord(owner,recordId,snapshotId);
  const row=document.attachments.find(r=>r.id===rowId);
  require(row&&SHA.test(row.sha256)&&row.sizeBytes>0&&row.sizeBytes<=MAX_PDF,'EVIDENCE_REFERENCE_REQUIRED',400);
  return {row,Key:EVIDENCE+owner+'/records/'+recordId+'/'+snapshotId+'/'+rowId+'.pdf',k:key(owner,'~recordEvidence#'+recordId+'#'+snapshotId+'#'+rowId)};
}

async function readEvidenceRow(owner,req) {
  const caseId=id(req.caseId),snapshotId=id(req.snapshotId),rowId=text(req.rowId,40);
  const {draft,item}=await readCase(owner,caseId,snapshotId);
  require(item.verification?.S==='SERVER_RECOMPUTED','UNVERIFIED_CASE',409);
  const row=draft.versions.at(-1)?.evidence?.find(e=>e.id===rowId);
  require(row && SHA.test(row.sha256) && row.sizeBytes>0 && row.sizeBytes<=MAX_PDF,'EVIDENCE_REFERENCE_REQUIRED',400);
  return {caseId,snapshotId,rowId,row,Key:evidenceKey(owner,caseId,snapshotId,rowId),k:evidenceIndex(owner,caseId,snapshotId,rowId)};
}

async function scanStatus(Key) {
  try {
    const tags=await s3.send(new GetObjectTaggingCommand({Bucket:BUCKET,Key}));
    const state=tags.TagSet?.find(t=>t.Key===SCAN_TAG)?.Value;
    return state==='NO_THREATS_FOUND'?'CLEAN':state?'BLOCKED':'PENDING';
  } catch(err) { if (['NoSuchKey','NotFound'].includes(err?.name)||err?.$metadata?.httpStatusCode===404) return 'NOT_UPLOADED'; throw err; }
}

async function evidenceOperation(owner,req,resolveRow=readEvidenceRow) {
  const {row,Key,k}=await resolveRow(owner,req);
  if(req.operation==='uploadEvidence') {
    const b64=req.pdf;
    require(typeof b64==='string' && b64.length<=Math.ceil(MAX_PDF/3)*4 && /^[A-Za-z0-9+/]*={0,2}$/.test(b64),'INVALID_PDF');
    const bytes=Buffer.from(b64,'base64');
    require(bytes.length===row.sizeBytes && bytes.length<=MAX_PDF && bytes.subarray(0,5).toString()==='%PDF-' && hash(bytes)===row.sha256,'PDF_MUST_MATCH_EVIDENCE');
    const reservation={...k,sha256:stringAttr(row.sha256)};
    try { await db.send(new PutItemCommand({TableName:TABLE,Item:reservation,ConditionExpression:'attribute_not_exists(#o)',ExpressionAttributeNames:{'#o':'owner'}})); }
    catch(err) {
      if(!fail(err,'ConditionalCheckFailedException')) throw err;
      require((await get(k))?.sha256.S===row.sha256,'EVIDENCE_CONFLICT',409);
    }
    try { await s3.send(new PutObjectCommand({Bucket:BUCKET,Key,Body:bytes,ContentType:'application/pdf',ServerSideEncryption:'AES256',IfNoneMatch:'*'})); }
    catch(err) { if(!fail(err,'PreconditionFailed')) throw err; }
    return out(202,{scan:'PENDING'});
  }
  const reservation=await get(k);
  if(!reservation) return out(200,{scan:'NOT_UPLOADED'});
  require(reservation.sha256.S===row.sha256,'INTEGRITY_FAILURE',500);
  const scan=await scanStatus(Key);
  if(req.operation==='evidenceStatus') return out(200,{scan});
  require(scan==='CLEAN','EVIDENCE_NOT_CLEAN',409);
  const file=await s3.send(new GetObjectCommand({Bucket:BUCKET,Key}));
  const bytes=Buffer.from(await file.Body.transformToByteArray());
  require(bytes.length===row.sizeBytes && hash(bytes)===row.sha256,'INTEGRITY_FAILURE',500);
  return out(200,{scan:'CLEAN',fileName:row.fileName,pdf:bytes.toString('base64')});
}

async function dispatch(owner,req) {
  require(object(req),'INVALID_REQUEST');
  switch(req.operation) {
    case 'saveRecord': return saveRecord(owner,req);
    case 'listRecords': return listRecords(owner,req);
    case 'getRecord': { const {item,document}=await readRecord(owner,id(req.recordId),id(req.snapshotId)); return out(200,{...recordSummary(item),document}); }
    case 'uploadRecordEvidence': return evidenceOperation(owner,{...req,operation:'uploadEvidence'},readRecordEvidenceRow);
    case 'recordEvidenceStatus': return evidenceOperation(owner,{...req,operation:'evidenceStatus'},readRecordEvidenceRow);
    case 'downloadRecordEvidence': return evidenceOperation(owner,{...req,operation:'downloadEvidence'},readRecordEvidenceRow);
    case 'saveDraft': return saveCase(owner,req);
    case 'listDrafts': return listCases(owner,req);
    case 'getDraft': { const {item,draft}=await readCase(owner,id(req.caseId),id(req.snapshotId)); return out(200,{...summary(item),draft}); }
    case 'uploadEvidence': case 'evidenceStatus': case 'downloadEvidence': return evidenceOperation(owner,req);
    default: throw new Refusal(400,'UNKNOWN_OPERATION');
  }
}

function http(result) { return {statusCode:result.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(result)}; }
export async function handler(event) {
  const isHttp=Boolean(event?.requestContext || event?.headers || event?.rawPath);
  try {
    if(!isHttp) {
      // Direct IAM-only operational checks use a namespace impossible for a Cognito UUID.
      if(event?.operation==='health') return out(200,{service:'mattercount',mode:'AUTHENTICATED_CASES',serverRecomputation:true,binaryUploads:true,privateRecords:true});
      require(event?.internalAcceptance===true && typeof event.ownerSub==='string' && /^mattercount-acceptance-[0-9a-f-]{36}$/.test(event.ownerSub),'INTERNAL_ONLY',403);
      if(event.request?.operation==='fixture') {
        const model=buildReport(event.request.input,{generatedAt:'2026-01-01T00:00:00.000Z',emissionsContext:BLANK_EMISSIONS_CONTEXT});
        require(model.raw.result.errors.length===0,'INVALID_FIXTURE');
        return out(200,{draft:{schemaVersion:'mattercount-case/1',title:'SYNTHETIC ACCEPTANCE ONLY',siteLabel:'Synthetic',versions:[{version:1,savedAt:'2026-01-01T00:00:00.000Z',issuedAt:'',headline:model.headline,record:buildExportRecord(model),evidence:[],confirmations:{}}]}});
      }
      return await dispatch(hash(event.ownerSub),event.request);
    }
    const owner=await auth(event);
    require(typeof event.body==='string' && !event.isBase64Encoded && Buffer.byteLength(event.body)<=2_100_000,'REQUEST_TOO_LARGE',413);
    let req; try { req=JSON.parse(event.body); } catch { throw new Refusal(400,'INVALID_JSON'); }
    return http(await dispatch(owner,req));
  } catch(err) {
    const result=err instanceof Refusal?out(err.status,{error:err.message}):out(503,{error:'SERVICE_UNAVAILABLE'});
    // Never log requests, identifiers, tokens, file names or documents.
    if(!(err instanceof Refusal)) console.warn('MatterCount operation failed',err?.name??'Error');
    return isHttp?http(result):result;
  }
}
