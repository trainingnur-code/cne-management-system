import { formatChartDate } from '../../services/reportExports';

import { explorerMetrics, chartPartition, type ChartLevel, type ExplorerDataset, type ExplorerDimension, type ExplorerRow, type ExplorerScope } from '../../services/reportSnapshot';

import { type Period, groupLabel, targetMetricIds, typeLabel } from './reportShared';
export type ChartMethod='auto'|'horizontal'|'vertical'|'grouped'|'stacked'|'pie'|'donut'|'line'|'area'|'histogram'|'scatter';
export const chartMethods:Record<ChartMethod,string>={auto:'Automatic',horizontal:'Horizontal bar chart',vertical:'Vertical bar chart',grouped:'Grouped bar chart',stacked:'Stacked bar chart',pie:'Pie chart',donut:'Donut chart',line:'Line chart',area:'Area chart',histogram:'Histogram',scatter:'Scatter plot'};
export const palette=['#087E80','#385CA1','#B26A21','#5C7D40','#8E5688','#56747B','#9C3952','#0F766E','#6D28D9','#A16207','#0369A1','#475569'];
export const shareIds=new Set(['attendance','internal','external','unknown','hours','duration','engagements','tests','scored','unscored','internalTeaching','externalTeaching','teaching','cnes']);
export const chartDefault={method:'auto' as ChartMethod,limit:'20',sort:'report',sortMetric:'',colorMode:'single',color:'#087E80',labels:'value',xTitle:true,yTitle:true,xTicks:true,yTicks:true,grid:true,legend:true,hideZero:false,hideEmpty:true,interval:'',time:'auto',scale:'auto'};
export type ChartSettings=typeof chartDefault;
export function chartIntegerTicks(max:number,integer:boolean):{max:number;ticks:number[]}{
 const top=Math.max(1,max);if(!integer)return {max:top,ticks:[0,.25,.5,.75,1].map(t=>t*top)};
 const step=Math.max(1,Math.ceil(top/4));const ceiling=Math.ceil(top/step)*step;return {max:ceiling,ticks:Array.from({length:ceiling/step+1},(_,i)=>i*step)};
}
export const chartDisplayLabel=(r:ExplorerRow,level:ChartLevel,secondary?:ExplorerDimension)=>r.labels.map((v,i)=>(i===0?level:secondary)==='type'?typeLabel(v):i===0?formatChartDate(v,level):v).join(' / ');
export type DashboardChartConfig={id:string;title:string;mode:'follow'|'custom';dataset:ExplorerDataset;primary:ExplorerDimension;secondary:ExplorerDimension|'';metrics:string[];chosen?:string[];settings:ChartSettings;inherit:boolean;filters:Record<string,string[]>;from:string;to:string;interaction:string;moduleAssignedOnly?:boolean;participantType?:string[]|null;source?:string[]|null;includeZero?:boolean};
export const chartSlot=(id:string):DashboardChartConfig=>({id,title:'',mode:'follow',dataset:'activity',primary:'month',secondary:'',metrics:['cnes','attendance'],settings:{...chartDefault},inherit:true,filters:{},from:'',to:'',interaction:'details'});
export const dashDimensions:ExplorerDimension[]=['type','category','area','topic','mode','module'];
export const numericChartIds=(d:ExplorerDataset)=>Object.keys(explorerMetrics).filter(id=>!targetMetricIds.has(id)&&explorerMetrics[id].datasets.includes(d)&&explorerMetrics[id].unit!=='text');
export const dashboardStorage='cne-report-dashboard-v3';
const safeTypeFilters=new Set(['CENTRAL','UNSCHEDULED_CENTRAL','WARD_LEVEL','UNSCHEDULED_WARD_LEVEL','DEPARTMENTAL','EXTERNAL_ONSITE','EXTERNAL_OFFSITE']);
const safeCategoryFilters=new Set(['Common','Area-specific','External','Unclassified']);
export function safeDashboardFilters(value:unknown):Record<string,string[]>{const result:Record<string,string[]>={};if(value&&typeof value==='object')for(const [key,allowed] of [['type',safeTypeFilters],['category',safeCategoryFilters]] as const){const list=(value as Record<string,unknown>)[key];if(Array.isArray(list)&&list.every(v=>typeof v==='string'&&allowed.has(v)))result[key]=[...new Set(list as string[])];}return result;}
// Persist preferences only; never persist data, session IDs, named participant filters or drill scopes.
const safeLayoutTitles=new Set(['CNE Visual Dashboard','Monthly Training Dashboard','Institutional CNE Performance','Ward Training Dashboard','Kayakalp Dashboard','Learning Outcome Dashboard','Monthly CNE sessions','Monthly participants','CNE category distribution','Top 5 training areas','Participant-hours','Teaching hours','Module sessions','Module attendance','Kayakalp monthly trend','Post-test completions','Valid scores','Completion rate']);
export const safeLayoutTitle=(title:string,fallback='')=>safeLayoutTitles.has(title)?title:fallback;
export function dashboardPreferences(charts:DashboardChartConfig[],count:number,layout:string,title:string,saveCustomTitles=false){return {version:1,count,layout,saveCustomTitles,title:saveCustomTitles?title.slice(0,100):safeLayoutTitle(title,'CNE Visual Dashboard'),charts:charts.map(c=>({id:c.id,title:saveCustomTitles?c.title.slice(0,100):safeLayoutTitle(c.title),mode:c.mode,dataset:c.dataset,primary:c.primary,secondary:c.secondary,metrics:c.metrics,chosen:c.chosen,settings:c.settings,inherit:c.inherit,interaction:c.interaction==='drill'?'drill':'details',filters:safeDashboardFilters(c.filters),from:'',to:'',moduleAssignedOnly:!!c.moduleAssignedOnly,participantType:c.participantType?.filter(v=>['INTERNAL','EXTERNAL','UNKNOWN'].includes(v))??null,source:null,includeZero:!!c.includeZero}))};}
export function dashboardPreset(name:string):DashboardChartConfig[]{
 const make=(id:number,title:string,dataset:ExplorerDataset,primary:ExplorerDimension,metric:string,method:ChartMethod,limit='all'):DashboardChartConfig=>({...chartSlot('preset-'+id),title,mode:'custom',dataset,primary,metrics:[metric],settings:{...chartDefault,method,limit,sort:primary==='month'?'report':'desc'}});
 if(name==='Kayakalp Dashboard')return [make(1,'Module sessions','activity','module','cnes','horizontal'),make(2,'Module attendance','activity','module','attendance','horizontal'),{...make(3,'Kayakalp monthly trend','activity','month','cnes','line'),moduleAssignedOnly:true}];
 if(name==='Learning Outcome Dashboard')return [make(1,'Post-test completions','activity','month','tests','line'),make(2,'Valid scores','activity','type','scored','horizontal'),make(3,'Completion rate','activity','month','completion','line')];
 const cards=[make(1,'Monthly CNE sessions','activity','month','cnes','line'),make(2,'Monthly participants','activity','month','attendance','vertical'),make(3,'CNE category distribution','activity','category','cnes','donut'),make(4,'Top 5 training areas','activity','area','cnes','horizontal','5')];
 if(name==='Ward Training Dashboard')return cards.map(c=>({...c,filters:{type:['WARD_LEVEL','UNSCHEDULED_WARD_LEVEL']}}));
 if(name==='Institutional CNE Performance')return [...cards,make(5,'Participant-hours','activity','month','hours','line'),make(6,'Teaching hours','resources','resourceType','teaching','horizontal')];return cards;
}

export function chartLabelLines(label:string,maxChars:number,maxLines:number):string[]{
 const size=Math.max(4,Math.floor(maxChars)),lines:string[]=[];let rest=label.trim();
 while(rest&&lines.length<maxLines){if(rest.length<=size){lines.push(rest);rest='';break;}const cut=rest.lastIndexOf(' ',size);const end=cut>size/3?cut:size;lines.push(rest.slice(0,end));rest=rest.slice(end).trimStart();}
 if(rest&&lines.length)lines[lines.length-1]=lines[lines.length-1].slice(0,size-1).trimEnd()+'…';return lines.length?lines:[''];
}
export const chartValue=(row:ExplorerRow,id:string,target:number|null)=>{const v=explorerMetrics[id]?.value(row.scope,target);return typeof v==='number'&&Number.isFinite(v)?v:null;};
export function chartColor(settings:ChartSettings,index:number,series:number,value:number,max:number,seriesCount:number,forceDistinct=false){
 if(seriesCount>1)return series===0?settings.color:palette[(series+1)%palette.length];
 if(settings.colorMode==='multi')return palette[index%palette.length];
 if(settings.colorMode==='gradient'||forceDistinct){const alpha=forceDistinct&&settings.colorMode==='single' ? .32+.68*((index%9)+1)/9 : .32+.68*Math.max(0,Math.min(1,value/(max||1)));const hex=settings.color;const mix=(n:number)=>Math.round(255+(parseInt(hex.slice(n,n+2),16)-255)*alpha).toString(16).padStart(2,'0');return '#'+mix(1)+mix(3)+mix(5);}
 return settings.color;
}
export const textOnColor=(hex:string)=>{const v=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4));return .2126*v[0]+.7152*v[1]+.0722*v[2]>.179?'#18343F':'#FFFFFF';};
export const nextTime=(g:ChartLevel):ChartLevel|undefined=>g==='year'?'quarter':g==='quarter'?'month':g==='month'?'day':g==='day'?'session':undefined;
export const temporalLevel=(g:ChartLevel)=>['year','quarter','month','day'].includes(g);
export const consecutivePeriods=(a:string,b:string,g:ChartLevel)=>{if(g==='year')return Number(b)-Number(a)===1;if(g==='quarter')return (Number(b.slice(0,4))-Number(a.slice(0,4)))*4+Number(b.at(-1))-Number(a.at(-1))===1;if(g==='month')return (Number(b.slice(0,4))-Number(a.slice(0,4)))*12+Number(b.slice(5,7))-Number(a.slice(5,7))===1;if(g==='day')return Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z')===86400000;return false;};
export const chartLevelLabel=(g:ChartLevel)=>g==='quarter'?'Quarter':g==='day'?'Day':groupLabel(g);
export function chartBounds(period:Period|undefined,level:ChartLevel,label:string):Period|undefined{
 if(!period||!temporalLevel(level)||!/^\d{4}(?:-\d{2}(?:-\d{2})?| Q[1-4])?$/.test(label))return undefined;
 const y=Number(label.slice(0,4));let from:string,to:string;
 if(level==='year'){from=`${y}-01-01`;to=`${y}-12-31`;}
 else if(level==='quarter'){const m=(Number(label.at(-1))-1)*3+1;from=`${y}-${String(m).padStart(2,'0')}-01`;to=new Date(Date.UTC(y,m+2,0)).toISOString().slice(0,10);}
 else if(level==='month'){const m=Number(label.slice(5,7));from=label+'-01';to=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);}
 else {from=label;to=label;}
 return {...period,fromDate:from<period.fromDate?period.fromDate:from,toDate:to>period.toDate?period.toDate:to};
}

export function chartPeriods(scope:ExplorerScope,level:ChartLevel,period?:Period):ExplorerRow[]{
 const rows=chartPartition(scope,level);if(!period||!temporalLevel(level)||scope.dataset!=='activity')return rows;
 const map=new Map(rows.map(r=>[r.labels[0],r]));const from=period.fromDate,to=period.toDate;const start=new Date(from+'T00:00:00Z'),end=new Date(to+'T00:00:00Z');if(!Number.isFinite(+start)||!Number.isFinite(+end))return rows;
 if(level!=='day')start.setUTCDate(1);if(level==='year')start.setUTCMonth(0);if(level==='quarter')start.setUTCMonth(Math.floor(start.getUTCMonth()/3)*3);
 for(let i=0;start<=end&&i<2000;i++){const iso=start.toISOString().slice(0,10),label=level==='year'?iso.slice(0,4):level==='quarter'?`${iso.slice(0,4)} Q${Math.ceil((start.getUTCMonth()+1)/3)}`:level==='month'?iso.slice(0,7):iso;if(!map.has(label))map.set(label,{key:JSON.stringify([level,label]),labels:[label],scope:{...scope,sessions:[],visits:[],people:[],teaching:[],denominator:0}});if(level==='day')start.setUTCDate(start.getUTCDate()+1);else start.setUTCMonth(start.getUTCMonth()+(level==='year'?12:level==='quarter'?3:1));}
 return [...map.values()].sort((a,b)=>a.labels[0].localeCompare(b.labels[0]));
}
