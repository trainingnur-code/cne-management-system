/** Session-scoped serialized RAM cache. Budgets are estimates, not JS heap limits. */
const MIB = 1024 * 1024;
const GENERAL_LIMIT = 4 * MIB;
const MAX_ENTRIES = 100;
const MAX_PROGRESS_ENTRIES = 50;
const MAX_DETAIL_ENTRIES = 20;
const REPORT_ACTIONS = new Set(['getCNEAnalytics','getWardLevelCneOutcomeReport']);
const mobile = typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent || '')));
const REPORT_LIMIT = (mobile ? 6 : 12) * MIB;
type Entry = { key:string; scope:string; action:string; params:unknown; body:string; bytes:number; retrievedAt:number; expiresAt:number };
type Pending = { action:string; scope:string; params:unknown; promise:Promise<unknown> };
const entries = new Map<string,Entry>();
// Timestamp belongs to the delivered response, not the latest entry for an action.
const responseTimes = new WeakMap<object,number>();
export function responseRetrievedAt(response:unknown):number|null {return response && typeof response==='object' ? responseTimes.get(response)??null : null;}
const inFlight = new Map<string,Pending>();
let hits=0, misses=0, joined=0, evictions=0;
let generation=0;
const bucket = (action:string) => REPORT_ACTIONS.has(action) ? 'reporting' : 'general';
const limit = (action:string) => bucket(action)==='reporting' ? REPORT_LIMIT : GENERAL_LIMIT;
const groupFor = (action:string) => action === 'getCNEActivityProgress' ? 'progress' : ['getCNEQuestionWorkspace','getCNEParticipants','getCNEQuestions','getReferenceMaterial','getCNEScheduleById','getDeletedCNEArchiveDetails','getMyCneInterestStatus'].includes(action) ? 'detail' : 'general';
// Normalize object key order only; never reorder arrays, change values or collapse identities.
function canonical(value:unknown):unknown {
  if(Array.isArray(value))return value.map(canonical);
  if(value && typeof value==='object' && typeof (value as {toJSON?:unknown}).toJSON==='function')return canonical((value as {toJSON:()=>unknown}).toJSON());
  if(value && typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical((value as Record<string,unknown>)[k])]));
  return value;
}
const keyFor=(action:string,scope:string,params:unknown)=>JSON.stringify([action,scope,canonical(params)]);
function evictExpired(now=Date.now()) { for(const [key,e] of entries)if(e.expiresAt<=now)entries.delete(key); }
function evictToBudget() {
  for(const [group,max] of [['progress',MAX_PROGRESS_ENTRIES],['detail',MAX_DETAIL_ENTRIES]] as const){
    const list=[...entries.values()].filter(e=>groupFor(e.action)===group);
    while(list.length>max){entries.delete(list.shift()!.key);evictions++;}
  }
  for(const b of ['general','reporting']){
    const list=[...entries.values()].filter(e=>bucket(e.action)===b);let bytes=list.reduce((sum,e)=>sum+e.bytes,0);
    while(list.length>MAX_ENTRIES || bytes>(b==='general'?GENERAL_LIMIT:REPORT_LIMIT)){
      const e=list.shift()!;bytes-=e.bytes;entries.delete(e.key);evictions++;
    }
  }
}
export function clearMemoryCache():void { generation++;entries.clear();inFlight.clear();hits=misses=joined=evictions=0; }
export function invalidateMemoryCache(action?:string, match?:(params:unknown,scope:string)=>boolean):void {
  if(!action){clearMemoryCache();return;}
  generation++;
  for(const [k,e] of entries)if(e.action===action&&(!match||match(e.params,e.scope)))entries.delete(k);
  for(const [k,e] of inFlight)if(e.action===action&&(!match||match(e.params,e.scope)))inFlight.delete(k);
}
export function getCacheGeneration(){return generation;}
export function invalidateMemoryKey(action:string,scope:string,params:unknown){const key=keyFor(action,scope,params);generation++;entries.delete(key);inFlight.delete(key);}
export function isMemoryResponsePending(action:string,scope:string,params:unknown={}){return inFlight.has(keyFor(action,scope,params));}
export function peekMemoryResponse<T>(action:string,scope:string,params:unknown={}):T|null {
  const key=keyFor(action,scope,params),e=entries.get(key);if(!e)return null;
  if(e.expiresAt<=Date.now()){entries.delete(key);return null;}
  entries.delete(key);entries.set(key,e);
  try{const response=JSON.parse(e.body) as T;if(response && typeof response==='object')responseTimes.set(response,e.retrievedAt);return response;}catch{entries.delete(key);return null;}
}
function store<T extends {success:boolean}>(action:string,scope:string,params:unknown,ttlMs:number,response:T,retrievedAt?:number){
  if(!response?.success||ttlMs<=0||(response as T & {message?:string}).message==='Loaded from local cache')return;
  try{const body=JSON.stringify(response),bytes=body.length*2;if(!bytes||bytes>limit(action))return;
    evictExpired();const key=keyFor(action,scope,params),now=Date.now();entries.delete(key);
    responseTimes.set(response,retrievedAt??now);entries.set(key,{key,scope,action,params:canonical(params),body,bytes,retrievedAt:retrievedAt??now,expiresAt:now+ttlMs});evictToBudget();
  }catch{/* Not serializable: do not retain. */}
}
/** Seed only when caller captured the same generation before an authoritative response. */
export function getMemorySnapshot<T>(action:string,scope:string,params:unknown={}):{response:T;retrievedAt:number;expiresAt:number}|null {
  const response=peekMemoryResponse<T>(action,scope,params),entry=entries.get(keyFor(action,scope,params));
  return response&&entry?{response,retrievedAt:entry.retrievedAt,expiresAt:entry.expiresAt}:null;
}
export function restoreMemorySnapshot<T extends {success:boolean}>(action:string,scope:string,params:unknown,response:T,source:{retrievedAt:number;expiresAt:number},revision:number){
  if(generation===revision&&!isMemoryResponsePending(action,scope,params)&&!peekMemoryResponse(action,scope,params))store(action,scope,params,source.expiresAt-Date.now(),response,source.retrievedAt);
}
export function seedMemoryResponse<T extends {success:boolean}>(action:string,scope:string,params:unknown,ttlMs:number,response:T,revision:number){
  if(generation===revision&&!isMemoryResponsePending(action,scope,params)&&!peekMemoryResponse(action,scope,params))store(action,scope,params,ttlMs,response);
}
export async function readMemoryCached<T extends {success:boolean}>(action:string,scope:string,params:unknown,ttlMs:number,loader:()=>Promise<T>):Promise<T>{
  const key=keyFor(action,scope,params),found=peekMemoryResponse<T>(action,scope,params);if(found){hits++;return found;}
  const existing=inFlight.get(key);if(existing){joined++;return existing.promise as Promise<T>;}
  misses++;
  const promise:Promise<T>=Promise.resolve().then(async()=>{const response=await loader();if(inFlight.get(key)?.promise!==promise)return {success:false,errorCode:'CACHE_INVALIDATED',message:'Data changed while loading. Retrieve again.'} as unknown as T;if(response?.success)responseTimes.set(response,Date.now());store(action,scope,params,ttlMs,response);return response;});
  inFlight.set(key,{action,scope,params:canonical(params),promise});
  try{return await promise;}finally{if(inFlight.get(key)?.promise===promise)inFlight.delete(key);}
}
export function getMemoryCacheStats(){
  evictExpired();const list=[...entries.values()];const generalBytes=list.filter(e=>bucket(e.action)==='general').reduce((s,e)=>s+e.bytes,0),reportingBytes=list.filter(e=>bucket(e.action)==='reporting').reduce((s,e)=>s+e.bytes,0);
  const datasets=[...new Set(list.map(e=>e.action))].sort().map(action=>{const rows=list.filter(e=>e.action===action);return {action,entries:rows.length,estimatedBytes:rows.reduce((s,e)=>s+e.bytes,0),retrievedAt:Math.max(...rows.map(e=>e.retrievedAt)),expiresAt:Math.min(...rows.map(e=>e.expiresAt))};});
  return {entries:list.length,estimatedBytes:generalBytes+reportingBytes,limitBytes:GENERAL_LIMIT+REPORT_LIMIT,generalBytes,reportingBytes,generalLimit:GENERAL_LIMIT,reportingLimit:REPORT_LIMIT,hits,misses,joined,evictions,requestsAvoided:hits+joined,datasets};
}
