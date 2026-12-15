import type { CNEReportPeriod } from '../types';

export type ReportCell = string | number | null;
export interface ReportSection { title:string; heads:string[]; rows:ReportCell[][]; totalRow?:ReportCell[]; note?:string; repeatColumns?:number }
/** Presentation metadata only: stable column IDs and canonical month keys are not changed. */
export type ReportMonthFormat='iso'|'short'|'long';
export interface ReportFormat { title:string; serial:boolean; monthFormat:ReportMonthFormat; headings:Record<string,string> }
export const defaultReportFormat=():ReportFormat=>({title:'',serial:false,monthFormat:'iso',headings:{}});
export function formatReportMonth(value:ReportCell,format:ReportMonthFormat):ReportCell {
  if(format==='iso'||typeof value!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))return value;
  const [year,month]=value.split('-');
  const names=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const name=names[Number(month)-1];return `${format==='short'?name.slice(0,3):name} ${year}`;
}
/** Canonical keys remain unchanged; chart labels use compact Indian-English dates. */
export function formatChartDate(value:string,level?:string):string {
 const month=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(value),day=/^(\d{4})-(0[1-9]|1[0-2])-(\d{2})(.*)$/.exec(value),quarter=/^(\d{4})[- ]Q([1-4])$/.exec(value);
 if((!level||level==='month')&&month)return `${formatReportMonth(value,'short')}`.replace(/ (\d{2})(\d{2})$/,' $2');
 if((!level||level==='day'||level==='session')&&day&&(!day[4]||day[4].startsWith(' · ')))return `${day[3]} ${formatReportMonth(`${day[1]}-${day[2]}`,'short')}${day[4]}`;
 if((!level||level==='quarter')&&quarter)return `Q${quarter[2]} ${quarter[1]}`;
 return value;
}
export function formatChartDetail(section:ReportSection|null):ReportSection|null {
 if(!section)return null;const dateColumns=section.heads.map(h=>/^(Date|Start date|CNE Date|Joining date)$/i.test(h));return {...section,rows:section.rows.map(r=>r.map((v,i)=>dateColumns[i]&&typeof v==='string'?formatChartDate(v,'day'):v))};
}
export function reportPeriodLabel(period:CNEReportPeriod):string {
  const day=(v:string)=>/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(v)?`${v.slice(8,10)} ${formatReportMonth(v.slice(0,7),'short')}`:v;
  return `${day(period.fromDate)} to ${day(period.toDate)}`;
}
/** Operate on the complete sorted section, before UI pagination, so serials and exports agree. */
export function formatReportSection(section:ReportSection,keys:string[],format:ReportFormat):ReportSection {
  const heads=section.heads.map((h,i)=>format.headings[keys[i]]?.trim()||h);
  const rows=section.rows.map((r,i)=>{const cells=r.map((v,j)=>keys[j]==='group:month'?formatReportMonth(v,format.monthFormat):v);return format.serial?[i+1,...cells]:cells;});
  const totalRow=section.totalRow?(format.serial?['',...section.totalRow]:section.totalRow.slice()):undefined;
  return {...section,title:format.title.trim()||section.title,heads:format.serial?['S. no',...heads]:heads,rows,totalRow,repeatColumns:keys.filter(k=>k.startsWith('group:')).length+Number(format.serial)};
}
export const reportNumber = (value:number|null|undefined, digits=2):string => value==null?'Unavailable':value.toLocaleString('en-IN',{maximumFractionDigits:digits});
export const reportFilterDescription = (p:CNEReportPeriod):string => [
  `Period: ${p.fromDate} to ${p.toDate} (India calendar dates)`,
  `Type: ${p.cneType||'All'}; Area: ${p.area||'All'}; Teaching mode: ${p.mode||'All'}`,
  `CNE search: ${p.search||'All'}`,
].join('\n');
export function reportCsvCell(value:ReportCell):string {
  const text=String(value??'');
  const safe=typeof value==='string'&&(/^[\s\uFEFF]*[=+\-@]/.test(text)||/^[\t\r\n]/.test(text))?`'${text}`:text;
  return `"${safe.replace(/"/g,'""')}"`;
}
export function reportCsv(section:ReportSection):string {
  return [section.heads,...section.rows,...(section.totalRow?[section.totalRow]:[])].map(row=>row.map(reportCsvCell).join(',')).join('\r\n');
}
export function downloadReportCsv(section:ReportSection,period:CNEReportPeriod) {
  const url=URL.createObjectURL(new Blob(['\ufeff',reportCsv(section)],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=`CNE_${section.title.replace(/[^a-zA-Z0-9]+/g,'_')}_${period.fromDate}_${period.toDate}.csv`;
  document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
/** Excel-compatible SpreadsheetML, generated locally without an XLSX dependency. */
export function reportExcelXml(sections:ReportSection[]):string {
  const esc=(v:string)=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'');
  const cell=(v:ReportCell)=>{const number=typeof v==='number'&&Number.isFinite(v),raw=String(v??'');const safe=!number&&/^[\s\uFEFF]*[=+\-@]/.test(raw)?"'"+raw:raw;return `<Cell><Data ss:Type="${number?'Number':'String'}">${esc(safe)}</Data></Cell>`;};
  return '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'+sections.map((s,i)=>`<Worksheet ss:Name="${esc((String(i+1)+' '+s.title.replace(/[\\/:?*\[\]]/g,' ')).slice(0,31))}"><Table>${[s.heads,...s.rows,...(s.totalRow?[s.totalRow]:[])].map(r=>'<Row>'+r.map(cell).join('')+'</Row>').join('')}</Table></Worksheet>`).join('')+'</Workbook>';
}
export function downloadReportExcel(sections:ReportSection[],period:CNEReportPeriod){
 const url=URL.createObjectURL(new Blob([reportExcelXml(sections)],{type:'application/vnd.ms-excel;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=`CNE_Report_${period.fromDate}_${period.toDate}.xls`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function downloadReportPdf(title:string,sections:ReportSection[],period:CNEReportPeriod,charts:SVGSVGElement[]=[],orientation:'auto'|'portrait'|'landscape'='auto') {
  const [{jsPDF},{default:autoTable}]=await Promise.all([import('jspdf'),import('jspdf-autotable')]);
  const doc=new jsPDF({orientation:orientation==='auto'?(charts.length||sections.some(s=>s.heads.length>6)?'landscape':'portrait'):orientation,unit:'mm',format:'a4'});
  const width=doc.internal.pageSize.getWidth(),height=doc.internal.pageSize.getHeight(),margin=12;
  const safeText=(v:ReportCell)=>v==null?'Unavailable':typeof v==='number'?reportNumber(v):v;
  const generated=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(new Date());
  sections.forEach((section,index)=>{
    if(index)doc.addPage();
    let y=37;
    doc.setFont('helvetica','bold');doc.setFontSize(12);doc.setTextColor(24,52,63);
    const heading=doc.splitTextToSize(section.title,width-2*margin);doc.text(heading,margin,y);y+=heading.length*5+2;
    doc.setFont('helvetica','normal');doc.setFontSize(9);
    const notes=doc.splitTextToSize(reportFilterDescription(period),width-2*margin);
    doc.text(notes,margin,y);y+=notes.length*4+3;
    autoTable(doc,{startY:y,head:[section.heads],body:section.rows.length||section.totalRow?[...section.rows,...(section.totalRow?[section.totalRow]:[])].map(row=>row.map(safeText)):[["No matching records",...section.heads.slice(1).map(()=> '')]],
      margin:{top:36,bottom:15,left:margin,right:margin},horizontalPageBreak:section.heads.length>8,horizontalPageBreakRepeat:section.repeatColumns?Array.from({length:Math.min(section.repeatColumns,section.heads.length-1)},(_,i)=>i):0,showHead:'everyPage',rowPageBreak:'avoid',styles:{font:'helvetica',fontSize:8,cellPadding:2,overflow:'linebreak',textColor:[24,52,63]},headStyles:{fillColor:[7,94,99],textColor:255},alternateRowStyles:{fillColor:[230,241,242]}});
    if(section.note){let noteY=((doc as typeof doc & {lastAutoTable?:{finalY:number}}).lastAutoTable?.finalY??37)+5;if(noteY>height-35){doc.addPage();noteY=37;}autoTable(doc,{startY:noteY,head:[['Calculation methods and report context']],body:section.note.split('\n').filter(Boolean).map(note=>[note]),margin:{top:36,bottom:15,left:margin,right:margin},styles:{fontSize:9,cellPadding:2,overflow:'linebreak'},headStyles:{fillColor:[7,94,99]}});}
  });
  for(let i=0;i<charts.length;i++){doc.addPage();doc.setFontSize(10);doc.text(`Chart ${i+1}/${charts.length}`,margin,39);try{const image=await reportChartPng(charts[i]);const scale=Math.min((width-2*margin)/image.width,(height-61)/image.height);doc.addImage(image.data,'PNG',margin,43,image.width*scale,image.height*scale);}catch{doc.text('Chart image unavailable in this browser; report tables are complete.',margin,46);}}
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++){
    doc.setPage(page);doc.setTextColor(24,52,63);doc.setFont('helvetica','bold');doc.setFontSize(12);doc.text('ALL INDIA INSTITUTE OF MEDICAL SCIENCES, RISHIKESH',width/2,11,{align:'center'});
    doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text('Nursing Services - CNE Cell',width/2,17,{align:'center'});doc.setFont('helvetica','bold');doc.setFontSize(Math.min(10,10*(width-2*margin)/Math.max(1,doc.getTextWidth(title))));doc.text(title,width/2,23,{align:'center'});
    doc.setDrawColor(8,126,128);doc.line(margin,27,width-margin,27);doc.setFontSize(8);doc.setFont('helvetica','normal');doc.text(`${reportPeriodLabel(period)} | Generated ${generated} IST`,margin,32);
    doc.line(margin,height-11,width-margin,height-11);doc.text('System-generated report | For authorized institutional use',margin,height-6);doc.text(`Page ${page} of ${pages}`,width-margin,height-6,{align:'right'});
  }
  doc.save(`CNE_${title.replace(/[^a-zA-Z0-9]+/g,'_')}_${period.fromDate}_${period.toDate}.pdf`);
}

/** Presentation-only pagination; do not change source rows or totals. */
export function reportPrintSections(sections:ReportSection[],repeatColumns=1,maxColumns=8):ReportSection[]{
 return sections.flatMap(s=>{const repeat=Math.max(1,Math.min(repeatColumns,maxColumns-1,s.heads.length));if(s.heads.length<=maxColumns)return [s];const count=Math.ceil((s.heads.length-repeat)/(maxColumns-repeat));return Array.from({length:count},(_,i)=>{const indices=[...Array.from({length:repeat},(_,j)=>j),...Array.from({length:Math.min(maxColumns-repeat,s.heads.length-repeat-i*(maxColumns-repeat))},(_,j)=>repeat+i*(maxColumns-repeat)+j)];const pick=<T,>(r:T[])=>indices.map(k=>r[k]);return {...s,title:`${s.title} — columns ${i+1}/${count}`,heads:pick(s.heads),rows:s.rows.map(pick),totalRow:s.totalRow?pick(s.totalRow):undefined};});});
}
export type ReportChartTile={x:number;y:number;width:number;height:number};
/** Tile oversized SVGs rather than shrink an entire large staff chart onto one page. */
export function reportChartTileBounds(width:number,height:number,maxWidth=960,maxHeight=600):ReportChartTile[]{
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||!Number.isFinite(maxWidth)||!Number.isFinite(maxHeight)||maxWidth<=60||maxHeight<=48)return [];
 const starts=(n:number,limit:number,overlap:number)=>{const out=[0];while(out[out.length-1]+limit<n)out.push(Math.min(n-limit,out[out.length-1]+limit-overlap));return out;};
 return starts(height,maxHeight,48).flatMap(y=>starts(width,maxWidth,60).map(x=>({x,y,width:Math.min(maxWidth,width-x),height:Math.min(maxHeight,height-y)})));
}
function cloneChartTiles(rootSelector?:string,orientation:'auto'|'portrait'|'landscape'='auto'):SVGSVGElement[]{
 if(!rootSelector)return [];
 const root=document.querySelector(rootSelector);if(!root)return [];
 const result:SVGSVGElement[]=[];
 root.querySelectorAll<SVGSVGElement>('.cne-chart-scroll svg').forEach(svg=>{const vb=svg.getAttribute('viewBox')?.trim().split(/\s+/).map(Number);if(!vb||vb.length!==4)return;for(const tile of reportChartTileBounds(vb[2],vb[3],orientation==='portrait'?640:960,orientation==='portrait'?860:600)){const clone=svg.cloneNode(true) as SVGSVGElement;clone.setAttribute('xmlns','http://www.w3.org/2000/svg');clone.setAttribute('viewBox',`${tile.x+vb[0]} ${tile.y+vb[1]} ${tile.width} ${tile.height}`);clone.setAttribute('width',String(tile.width));clone.setAttribute('height',String(tile.height));clone.setAttribute('style','display:block;max-width:100%;height:auto;overflow:hidden');clone.setAttribute('preserveAspectRatio','xMinYMin meet');clone.setAttribute('overflow','hidden');result.push(clone);}});
 return result;
}
export const dashboardChartTiles=cloneChartTiles;
/** Compose the complete visible dashboard (not a screenshot of its scroll viewport). */
export async function exportDashboardPng(rootSelector:string,title:string,period:CNEReportPeriod,retrieved:string,resolution:1|2=1):Promise<boolean>{
 const root=document.querySelector(rootSelector);if(!root)throw Error('Dashboard unavailable.');
 const charts=Array.from(root.querySelectorAll<SVGSVGElement>('.cne-chart-scroll svg')).slice(0,6).map(svg=>{const vb=svg.getAttribute('viewBox')?.trim().split(/\s+/).map(Number);if(!vb||vb.length!==4||!vb.every(Number.isFinite)||vb[2]<=0||vb[3]<=0)throw Error('Invalid chart dimensions.');return {svg,w:vb[2],h:vb[3]};});
 if(!charts.length)throw Error('No visible charts to export.');
 const requested=Number(root.querySelector('.cne-dashboard-grid')?.getAttribute('data-columns'));const columns=Math.min(charts.length,[1,2,3].includes(requested)?requested:charts.length===1?1:charts.length===2||charts.length===4?2:3),gap=24,cardWidth=Math.max(900,Math.min(1800,Math.max(...charts.map(c=>c.w)))),header=124;
 const heights=Array.from({length:Math.ceil(charts.length/columns)},(_,row)=>Math.max(...charts.slice(row*columns,(row+1)*columns).map(c=>cardWidth*c.h/c.w)));
 const width=columns*cardWidth+(columns+1)*gap,height=header+heights.reduce((n,h)=>n+h+gap,gap);
 const scale=Math.min(resolution,8192/Math.max(width,height),Math.sqrt(24000000/(width*height)));if(scale<.15)throw Error('Dashboard too large for a readable PNG. Reduce Top N or use Dashboard PDF.');
 const canvas=document.createElement('canvas');canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable.');ctx.scale(scale,scale);ctx.fillStyle='#E5EFF1';ctx.fillRect(0,0,width,height);ctx.fillStyle='#18343F';ctx.textAlign='center';ctx.font='bold 25px Arial';ctx.fillText('ALL INDIA INSTITUTE OF MEDICAL SCIENCES, RISHIKESH',width/2,30,width-2*gap);ctx.font='bold 23px Arial';ctx.fillText(title||'CNE Visual Dashboard',width/2,65,width-2*gap);ctx.font='17px Arial';ctx.fillText(`${reportPeriodLabel(period)} | Last retrieved: ${retrieved||'Unavailable'}`,width/2,96,width-2*gap);
 for(let i=0;i<charts.length;i++){const c=charts[i],row=Math.floor(i/columns),x=gap+(i%columns)*(cardWidth+gap),y=header+gap+heights.slice(0,row).reduce((n,h)=>n+h+gap,0);const copy=c.svg.cloneNode(true) as SVGSVGElement;copy.setAttribute('xmlns','http://www.w3.org/2000/svg');copy.setAttribute('width',String(c.w));copy.setAttribute('height',String(c.h));copy.removeAttribute('style');const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml;charset=utf-8'}));try{const img=new Image();img.src=url;await img.decode();ctx.drawImage(img,x,y,cardWidth,cardWidth*c.h/c.w);}finally{URL.revokeObjectURL(url);}}
 const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG creation failed.')),'image/png'));const url=URL.createObjectURL(blob);const a=document.createElement('a');a.download='CNE-dashboard.png';a.href=url;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);return scale<resolution;
}
async function reportChartPng(svg:SVGSVGElement):Promise<{data:string;width:number;height:number}>{
 const width=Number(svg.getAttribute('width')),height=Number(svg.getAttribute('height'));
 const copy=svg.cloneNode(true) as SVGSVGElement;copy.removeAttribute('style');
 const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml;charset=utf-8'}));
 try{const image=new Image();image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=Math.ceil(width*2);canvas.height=Math.ceil(height*2);const ctx=canvas.getContext('2d');if(!ctx)throw Error('Chart canvas unavailable.');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);return {data:canvas.toDataURL('image/png'),width,height};}finally{URL.revokeObjectURL(url);}
}
/** A standalone, scroll-free print document. All sheet data is inserted as text, never HTML. */
export async function openReportPrint(title:string,sections:ReportSection[],period:CNEReportPeriod,options:{retrieved?:string;chartRoot?:string;repeatColumns?:number;orientation?:'auto'|'portrait'|'landscape'}={}){
 const charts=cloneChartTiles(options.chartRoot,options.orientation),parts=reportPrintSections(sections,options.repeatColumns),retrieved=options.retrieved||'Unavailable';
 const fallback=()=>downloadReportPdf(title,parts.map(s=>({...s,note:[s.note,`Last retrieved: ${retrieved}`].filter(Boolean).join('\n')})),period,charts,options.orientation);
 let popup:Window|null=null;
 try{popup=window.open('','_blank');}catch{/* blocked preview */}
 if(!popup||popup.closed){await fallback();return;}
 try{
  popup.opener=null;const doc=popup.document;doc.title=title;doc.documentElement.lang='en';doc.body.replaceChildren();
  const add=(parent:Node,tag:string,text?:string)=>{const el=doc.createElement(tag);if(text!==undefined)el.textContent=text;parent.appendChild(el);return el;};
  add(doc.head,'style',`@page{size:A4 ${options.orientation==='portrait'?'portrait':'landscape'};margin:12mm}*{box-sizing:border-box}body{font:11px Arial,sans-serif;color:#18343f;margin:20px;background:white}h1,h2,p{margin:0 0 8px}h1{font-size:19px}h2{font-size:14px;margin-top:16px}header{text-align:center;border-bottom:2px solid #087e80;padding:10px}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:8px 0}th,td{border:1px solid #cad8de;padding:5px;overflow-wrap:anywhere;vertical-align:top}th,tfoot{background:#c9e5e6;font-weight:bold}tbody tr:nth-child(even){background:#f2f7f8}thead{display:table-header-group}tfoot{display:table-row-group}tr{break-inside:avoid}pre{white-space:pre-wrap;font:inherit;overflow-wrap:anywhere}button{padding:8px 14px;margin:4px;cursor:pointer}svg{display:block;max-width:100%;height:auto}figure{margin:10px 0;break-inside:avoid;break-before:page}figcaption{margin-bottom:6px}.toolbar{position:sticky;top:0;background:#eaf1f4;padding:8px;border:1px solid #cad8de}.report-section{break-inside:auto}.report-section+.report-section{break-before:page}@media print{body{margin:0}.toolbar{display:none!important}th,tfoot,svg{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`);
  const toolbar=add(doc.body,'div');toolbar.className='toolbar';const printButton=add(toolbar,'button','Print report');const pdfButton=add(toolbar,'button','Download PDF');const closeButton=add(toolbar,'button','Close');const status=add(toolbar,'span',' If the browser does not open a print dialog, use Download PDF.');status.setAttribute('role','status');
  const pdf=async()=>{if((pdfButton as HTMLButtonElement).disabled)return;(pdfButton as HTMLButtonElement).disabled=true;try{await fallback();status.textContent='PDF prepared. Check your downloads.';}catch{status.textContent='Unable to create PDF. Return to the report and use its PDF export.';}finally{(pdfButton as HTMLButtonElement).disabled=false;}};
  const print=()=>{const button=printButton as HTMLButtonElement;if(button.disabled||(pdfButton as HTMLButtonElement).disabled)return;button.disabled=true;try{popup!.focus();popup!.print();}catch{status.textContent='Print blocked. Use Download PDF.';}finally{button.disabled=false;}};
  printButton.addEventListener('click',print);pdfButton.addEventListener('click',()=>void pdf());closeButton.addEventListener('click',()=>popup!.close());
  const header=add(doc.body,'header');add(header,'h1','ALL INDIA INSTITUTE OF MEDICAL SCIENCES, RISHIKESH');add(header,'p','Nursing Services — CNE Cell');add(header,'h2',title);add(header,'p',reportPeriodLabel(period));
  add(doc.body,'pre',`${reportFilterDescription(period)}\nLast retrieved: ${retrieved}\nGenerated: ${new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'medium'}).format(new Date())} IST`);
  for(const s of parts){const section=add(doc.body,'section');section.className='report-section';add(section,'h2',s.title);const table=add(section,'table'),head=add(table,'thead'),tr=add(head,'tr');s.heads.forEach(h=>add(tr,'th',h));const body=add(table,'tbody');const row=(parent:Node,values:ReportCell[])=>{const r=add(parent,'tr');values.forEach(v=>add(r,'td',v==null?'Unavailable':typeof v==='number'?reportNumber(v):v));};s.rows.forEach(r=>row(body,r));if(!s.rows.length)row(body,['No matching records',...s.heads.slice(1).map(()=> '')]);if(s.totalRow)row(add(table,'tfoot'),s.totalRow);if(s.note){add(section,'h2','Calculation methods and report context');add(section,'pre',s.note);}}
  charts.forEach((svg,i)=>{const figure=add(doc.body,'figure');add(figure,'figcaption',`Chart${charts.length>1?` — panel ${i+1}/${charts.length} (overlapping tiles preserve readable labels)`:''}`);figure.appendChild(doc.importNode(svg,true));});
  add(doc.body,'p','System-generated report | For authorized institutional use');
  // Keep the explicit Print and PDF buttons available even if an embedded browser silently blocks print().
  print();
 }catch{try{popup.close();}catch{/* ignored */}await fallback();}
}
