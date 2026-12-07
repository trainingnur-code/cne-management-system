import type { ExplorerDataset, ExplorerDimension, ExplorerRow } from '../../services/reportSnapshot';
const canonicalTypes=new Set(['CENTRAL','UNSCHEDULED_CENTRAL','WARD_LEVEL','UNSCHEDULED_WARD_LEVEL','DEPARTMENTAL','EXTERNAL_ONSITE','EXTERNAL_OFFSITE','Unclassified','UNKNOWN','Unknown']);
const canonicalCategories=new Set(['Common','Area-specific','External','Unclassified']);
export function isAudienceSafeChart(dataset:ExplorerDataset,primary:ExplorerDimension,secondary:ExplorerDimension|undefined,time:string,rows:ExplorerRow[],reviewedLabels=false):boolean {
 if(dataset!=='activity'||time==='session'||primary==='session'||secondary==='session')return false;
 if(reviewedLabels)return true;
 const safe=(d:ExplorerDimension,v:string)=>d==='year'?/^\d{4}$/.test(v):d==='month'?/^\d{4}-\d{2}$/.test(v):d==='type'?canonicalTypes.has(v):d==='category'?canonicalCategories.has(v):false;
 // Free-text area/topic/module/mode labels can contain staff names, so opt-in is required.
 return ['year','month','type','category'].includes(primary)&&(!secondary||['year','month','type','category'].includes(secondary))&&rows.every(r=>safe(primary,r.labels[0])&&(!secondary||safe(secondary,r.labels[1])));
}
