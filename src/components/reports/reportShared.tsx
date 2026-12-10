import React, { useState } from 'react';

import { Loader2, RefreshCw, Info } from 'lucide-react';
import type { CNEReportPeriod } from '../../types';

import { getCneTypeLabel } from '../../utils';

import { reportNumber, type ReportFormat, type ReportCell } from '../../services/reportExports';

import { explorerDimensions, explorerMetrics, type ExplorerDataset, type ExplorerDimension } from '../../services/reportSnapshot';

export type Period = CNEReportPeriod;
export const num=reportNumber;
export const typeLabel=(t:string)=>{const label=getCneTypeLabel(t);return label&&label!=='CNE'?label:t||label;};
export const inputClass='min-w-0 rounded-md border border-teal-200 bg-white px-2 py-1.5 text-xs text-[#18343F]';
export const buttonClass='inline-flex items-center justify-center gap-1 rounded-md border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#075E63] hover:bg-teal-50 disabled:opacity-40';
export const primaryClass='inline-flex items-center justify-center gap-1 rounded-md bg-[#087E80] px-3 py-2 text-xs font-semibold text-white hover:bg-[#075E63] disabled:opacity-40';
export const qualityLabels:Record<string,string>={invalidStatus:'Invalid CNE status',missingDuration:'Completed CNEs with missing/invalid duration',invalidType:'Unknown CNE type',duplicateSessions:'Duplicate CNE IDs',duplicateAttendance:'Duplicate confirmed attendance records',unknownParticipantType:'Unclassified participant visits',internalMissingId:'Internal visits missing employee ID',invalidScore:'Completed post-tests without valid scores',missingSessionId:'Schedule rows missing CNE ID',unverifiedPostTestSessions:'Sessions with incomplete or unverified post-test question sets'};
export function Panel({title,note,children}:{title:string;note?:string;children:React.ReactNode}){
  return <section className="cne-report-panel min-w-0 rounded-lg border border-teal-200 bg-white p-3 space-y-2"><h2 className="text-sm font-bold text-[#18343F]">{title}</h2>{note&&<p className="text-xs text-slate-600">{note}</p>}{children}</section>;
}
export const overviewMetricIds=['cnes','attendance','unique','duration','hours','internalTeaching'];
export const overviewDefinitions=overviewMetricIds.map(id=>explorerMetrics[id].note);
export function Metrics({items}:{items:Array<[string,ReportCell]>}){
 const [opened,setOpened]=useState(-1);
 return <><div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">{items.map(([label,value],i)=><div key={label} className="min-w-0 rounded-lg border border-teal-200 bg-white px-3 py-2"><div className="flex items-start justify-between gap-1"><p className="text-[11px] font-medium text-slate-600">{label}</p><button className="text-[#087E80] print:hidden" aria-label={`Calculation method: ${label}`} aria-expanded={opened===i} title={overviewDefinitions[i]} onClick={()=>setOpened(opened===i?-1:i)}><Info size={14}/></button></div><p className="text-xl font-bold tabular-nums text-[#18343F]">{typeof value==='number'?num(value):value===null?num(null):value}</p>{opened===i&&<p className="text-[11px] text-slate-600 mt-1">{overviewDefinitions[i]}</p>}</div>)}</div></>;
}
export function Busy({text='Loading report…'}:{text?:string}){return <div role="status" className="flex items-center justify-center gap-2 py-5 text-sm text-[#075E63]"><Loader2 className="animate-spin" size={18}/>{text}</div>;}
export function Retry({error,onRetry}:{error:string;onRetry:()=>void}){return <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800">{error}<button className={buttonClass} onClick={onRetry}><RefreshCw size={13}/>Retry</button></div>;}
// One report table, one chart and one reusable modal. No API calls are made by this component.
export const defaultExplorerColumns:Record<ExplorerDataset,string[]>={activity:['cnes','attendance'],employees:['attendance','hours'],resources:['cnes','teaching']};
export const groupLabel=(d:ExplorerDimension)=>explorerDimensions[d];
export const explorerLabel=(id:string,dataset:ExplorerDataset)=>id==='cnes'?(dataset==='employees'?'Distinct CNEs Attended':dataset==='resources'?'Distinct CNEs Delivered':'Number of CNEs'):id==='attendance'&&dataset==='employees'?'CNEs Attended':explorerMetrics[id].label;
export const explorerPresets:Record<string,{dataset:ExplorerDataset;primary:ExplorerDimension;cols:string[];matrix?:boolean;zero?:boolean;secondary?:ExplorerDimension;types?:string[];format?:ReportFormat}>={
 'Kayakalp Report':{dataset:'activity',primary:'module',cols:['cnes','attendance']},'Attendance Analysis':{dataset:'employees',primary:'employee',cols:['attendance','hours','selected','attendedPct']},'Employee Training':{dataset:'employees',primary:'employee',cols:['attendance','hours','eligible','zero'],zero:true},'Resource Person Contribution':{dataset:'resources',primary:'resource',cols:['cnes','teaching','engagements']},'Area-wise Activity':{dataset:'activity',primary:'area',cols:['cnes','attendance']},'Post-test Outcomes':{dataset:'activity',primary:'topic',cols:['tests','scored','average','weighted','completion']},'Attendance Matrix':{dataset:'employees',primary:'employee',cols:['attendance','hours'],matrix:true},
 'Ward Wise Monthly Training Details':{dataset:'activity',primary:'month',cols:['cnes','attendance'],types:['WARD_LEVEL','UNSCHEDULED_WARD_LEVEL'],format:{title:'Ward Wise Monthly Training Details',serial:true,monthFormat:'short',headings:{'group:month':'Month & Year','metric:cnes':'No. of Sessions','metric:attendance':'No. of Participants'}}},
 'Ward-wise Training Summary':{dataset:'activity',primary:'area',cols:['cnes','attendance'],types:['WARD_LEVEL','UNSCHEDULED_WARD_LEVEL'],format:{title:'Ward-wise Training Summary',serial:true,monthFormat:'short',headings:{'group:area':'Ward / Area','metric:cnes':'No. of Sessions','metric:attendance':'No. of Participants'}}},
 'Ward-wise Monthly Breakdown':{dataset:'activity',primary:'area',secondary:'month',cols:['cnes','attendance'],types:['WARD_LEVEL','UNSCHEDULED_WARD_LEVEL'],format:{title:'Ward-wise Monthly Breakdown',serial:true,monthFormat:'short',headings:{'group:area':'Ward / Area','group:month':'Month & Year','metric:cnes':'No. of Sessions','metric:attendance':'No. of Participants'}}},
 'Central CNE Monthly Summary':{dataset:'activity',primary:'month',cols:['cnes','attendance'],types:['CENTRAL','UNSCHEDULED_CENTRAL'],format:{title:'Central CNE Monthly Summary',serial:true,monthFormat:'short',headings:{'group:month':'Month & Year','metric:cnes':'No. of Sessions','metric:attendance':'No. of Participants'}}},
 'Annual Training Summary':{dataset:'activity',primary:'year',cols:['cnes','attendance'],format:{title:'Annual Training Summary',serial:true,monthFormat:'short',headings:{'group:year':'Year','metric:cnes':'No. of Sessions','metric:attendance':'No. of Participants'}}}
};
export const categoryNote='CNE category: Common = Central and Unscheduled Central; Area-specific = Ward-level, Unscheduled Ward-level and Departmental; External = External Onsite and External Offsite. Other types are Unclassified.';
export const targetMetricIds=new Set(['target','targetAchieved','targetBelow','targetUnknown']);
