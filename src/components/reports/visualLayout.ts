// Pure display-only preferences and chart geometry. No report data or network calls.
export const sizeModes = ['smart','width','screen','actual','custom'] as const;
export type SizeMode = typeof sizeModes[number];
export const sizeLabels: Record<SizeMode,string> = {smart:'Smart fit',width:'Fit width',screen:'Fit screen',actual:'Actual size',custom:'Custom stretch'};
export type VisualSettings = {sizeMode:SizeMode;widthPercent:number;heightPercent:number;fontPercent:number;barThickness:number;metricLayout:'auto'|'side'|'stack'};
export const visualDefaults:VisualSettings={sizeMode:'smart',widthPercent:100,heightPercent:100,fontPercent:100,barThickness:16,metricLayout:'auto'};
export const bounded=(value:unknown,min:number,max:number,fallback:number)=>typeof value==='number'&&Number.isFinite(value)?Math.round(Math.max(min,Math.min(max,value))):fallback;
export function normalizeVisual(v:Partial<VisualSettings>|undefined):VisualSettings{return {sizeMode:sizeModes.includes(v?.sizeMode as SizeMode)?v!.sizeMode!:'smart',widthPercent:bounded(v?.widthPercent,50,150,100),heightPercent:bounded(v?.heightPercent,50,200,100),fontPercent:bounded(v?.fontPercent,85,150,100),barThickness:bounded(v?.barThickness,10,36,16),metricLayout:v?.metricLayout==='side'||v?.metricLayout==='stack'?v.metricLayout:'auto'};}
export type TableVisual={font:'small'|'normal'|'large';wrap:boolean;widths:Record<string,number>};
export function normalizeTable(v:Partial<TableVisual>|undefined):TableVisual{const widths:Record<string,number>=Object.create(null);for(const [key,n] of Object.entries(v?.widths??{}).slice(0,250)){if(typeof n==='number'&&Number.isFinite(n))widths[key.slice(0,300)]=bounded(n,72,600,140);}return {font:v?.font==='small'||v?.font==='large'?v.font:'normal',wrap:v?.wrap!==false,widths};}
export type ReportVisual={split:number;presentationSize:SizeMode;table:TableVisual;pdf:'auto'|'portrait'|'landscape';png:1|2};
export function normalizeReportVisual(v:Partial<ReportVisual>|undefined):ReportVisual{return {split:bounded(v?.split,25,75,60),presentationSize:sizeModes.includes(v?.presentationSize as SizeMode)?v!.presentationSize!:'smart',table:normalizeTable(v?.table),pdf:v?.pdf==='portrait'||v?.pdf==='landscape'?v.pdf:'auto',png:v?.png===1?1:2};}
export function chartGeometry(input:{available:number;natural:number;minimum:number;heights:number[];header:number;visual:VisualSettings;availableHeight?:number;presentation?:boolean}){
 const v=normalizeVisual(input.visual),gap=16,available=Math.max(1,input.available||input.natural),requested=v.sizeMode==='actual'?input.natural:v.sizeMode==='custom'?available*v.widthPercent/100:available;
 const width=Math.ceil(Math.max(input.minimum,requested)),panelCount=Math.max(1,input.heights.length),minPanel=Math.max(480,input.minimum);
 const columns=v.metricLayout==='stack'?1:v.metricLayout==='side'?Math.min(panelCount,Math.max(1,Math.floor((width+gap)/(minPanel+gap)))):Math.min(panelCount,Math.max(1,Math.floor((width+gap)/(minPanel+gap))),2);
 const panelWidth=Math.floor((width-gap*(columns-1))/columns);
 // Do not compress below the label/mark-safe height. Screen mode scrolls instead of shrinking.
 const heights=input.heights.map(h=>Math.ceil(h));
 if(v.sizeMode==='screen'&&input.availableHeight&&heights.length<=columns){const room=input.availableHeight-input.header; if(room>0)for(let i=0;i<heights.length;i++)heights[i]=Math.max(heights[i],Math.floor(room));}
 const positions:{x:number;y:number;width:number;height:number}[]=[];let y=input.header;
 for(let i=0;i<heights.length;i+=columns){const row=heights.slice(i,i+columns),h=Math.max(...row);row.forEach((_,j)=>positions.push({x:j*(panelWidth+gap),y,width:panelWidth,height:h}));y+=h;}
 return {width,height:y,columns,positions};
}
