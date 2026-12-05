import type { CNEReportPeriod } from '../types';

export type ReportCell = string | number | null;
export interface ReportSection { title:string; heads:string[]; rows:ReportCell[][]; totalRow?:ReportCell[]; note?:string }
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
 const url=URL.createObjectURL(new Blob([reportExcelXml(sections)],{type:'application/vnd.ms-excel;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=`CNE_Attendance_${period.fromDate}_${period.toDate}.xls`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function downloadReportPdf(title:string,sections:ReportSection[],period:CNEReportPeriod) {
  const [{jsPDF},{default:autoTable}]=await Promise.all([import('jspdf'),import('jspdf-autotable')]);
  const doc=new jsPDF({orientation:sections.some(s=>s.heads.length>6)?'landscape':'portrait',unit:'mm',format:'a4'});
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
      margin:{top:36,bottom:15,left:margin,right:margin},horizontalPageBreak:section.heads.length>8,horizontalPageBreakRepeat:0,showHead:'everyPage',rowPageBreak:'avoid',styles:{font:'helvetica',fontSize:8,cellPadding:2,overflow:'linebreak',textColor:[24,52,63]},headStyles:{fillColor:[7,94,99],textColor:255},alternateRowStyles:{fillColor:[230,241,242]}});
    if(section.note){let noteY=((doc as typeof doc & {lastAutoTable?:{finalY:number}}).lastAutoTable?.finalY??37)+5;if(noteY>height-35){doc.addPage();noteY=37;}autoTable(doc,{startY:noteY,head:[['Calculation methods and report context']],body:section.note.split('\n').filter(Boolean).map(note=>[note]),margin:{top:36,bottom:15,left:margin,right:margin},styles:{fontSize:9,cellPadding:2,overflow:'linebreak'},headStyles:{fillColor:[7,94,99]}});}
  });
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++){
    doc.setPage(page);doc.setTextColor(24,52,63);doc.setFont('helvetica','bold');doc.setFontSize(12);doc.text('ALL INDIA INSTITUTE OF MEDICAL SCIENCES, RISHIKESH',width/2,11,{align:'center'});
    doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text('Nursing Services - CNE Cell',width/2,17,{align:'center'});doc.setFont('helvetica','bold');doc.text(title,width/2,23,{align:'center'});
    doc.setDrawColor(8,126,128);doc.line(margin,27,width-margin,27);doc.setFontSize(8);doc.setFont('helvetica','normal');doc.text(`${period.fromDate} to ${period.toDate} | Generated ${generated} IST`,margin,32);
    doc.line(margin,height-11,width-margin,height-11);doc.text('System-generated report | For authorized institutional use',margin,height-6);doc.text(`Page ${page} of ${pages}`,width-margin,height-6,{align:'right'});
  }
  doc.save(`CNE_${title.replace(/[^a-zA-Z0-9]+/g,'_')}_${period.fromDate}_${period.toDate}.pdf`);
}
