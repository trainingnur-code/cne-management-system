import {LegacyPopup} from './common/LegacyPopup';
import { CneButton, CneCard, CneInput, CneSelect, CneSpinner, CneStatusBadge, CneTableShell, CneToolbar } from './common/CneUi';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, Edit2, Loader2, PlusCircle, Search, X } from 'lucide-react';
import { KayakalpModule, SessionUser } from '../types';
import { ApiService } from '../services/api';
import { useToast } from './Toast';

/** Admin-only master editor. IDs are immutable; used CNE values are historical snapshots. */
export const AdminKayakalpModules: React.FC<{user: SessionUser}> = ({user}) => {
  const {success,error} = useToast();
  const [items,setItems] = useState<KayakalpModule[]>([]);
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const busy = useRef(false);
  const [query,setQuery] = useState('');
  const [newName,setNewName] = useState('');
  const [editor,setEditor] = useState<KayakalpModule | null>(null);
  const [draft,setDraft] = useState({name:'',status:'ACTIVE' as 'ACTIVE'|'INACTIVE',displayOrder:1});

  const load = async () => {
    setLoading(true);
    try {
      const res=await ApiService.getKayakalpModules();
      if (res.success && Array.isArray(res.data)) setItems(res.data);
      else error(res.message || 'Unable to load Kayakalp modules. Run Admin Verify Sheets first.');
    } catch(e:any) { error(e?.message || 'Unable to load Kayakalp modules.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [user.employeeId]);
  const filtered=useMemo(() => items.filter(m=>`${m.name} ${m.id}`.toLowerCase().includes(query.trim().toLowerCase())),[items,query]);

  const add = async (e:React.FormEvent) => {
    e.preventDefault();if(busy.current||editor||!newName.trim())return;
    busy.current=true;setSaving(true);
    try {
      const res=await ApiService.addKayakalpModule(newName.trim());
      if(!res.success){error(res.message || 'Unable to add module.');return;}
      setNewName('');success('Kayakalp module added.');
      if(Array.isArray(res.data))setItems(res.data);else await load();
    }catch(e:any){error(e?.message || 'Unable to add module.');}
    finally{busy.current=false;setSaving(false);}
  };
  const save = async (e:React.FormEvent) => {
    e.preventDefault();if(!editor||busy.current||!draft.name.trim())return;
    busy.current=true;setSaving(true);
    try {
      const res=await ApiService.updateKayakalpModule(editor.id,draft.name.trim(),draft.status,draft.displayOrder);
      if(!res.success){error(res.message || 'Unable to update module.');return;}
      success('Module updated. Historical CNE records retain their original classification.');setEditor(null);
      if(Array.isArray(res.data))setItems(res.data);else await load();
    }catch(e:any){error(e?.message || 'Unable to update module.');}
    finally{busy.current=false;setSaving(false);}
  };
  const beginEdit=(m:KayakalpModule)=>{setEditor(m);setDraft({name:m.name,status:m.status,displayOrder:m.displayOrder});};
  return (
    <div className="space-y-3 pb-10">
      <CneToolbar className="cne-page-heading flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-100 p-4">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-teal-700"/>
          <div><h2 className="text-base font-bold text-slate-900">Kayakalp Training Modules</h2>
            <p className="text-xs text-slate-600">Manage dropdown choices. Inactive modules remain in historical CNE records.</p></div>
        </div>
        <CneStatusBadge className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-teal-800">{items.length} modules</CneStatusBadge>
      </CneToolbar>
      <form onSubmit={add} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <label htmlFor="new-kayakalp-module" className="sr-only">New Kayakalp module name</label>
        <CneInput id="new-kayakalp-module" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs" disabled={saving} value={newName}
          onChange={e=>setNewName(e.target.value)} placeholder="New Kayakalp module name" maxLength={120}/>
        <CneButton type="submit" disabled={saving||!!editor||!newName.trim()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-purple-700 px-3 py-2 text-xs font-bold text-white hover:bg-purple-800 disabled:opacity-50">
          <CneSpinner className={`h-4 w-4 ${saving&&!editor?'animate-spin':'hidden'}`}/>{(!saving||editor)&&<PlusCircle className="h-4 w-4"/>} {saving&&!editor?'Adding…':'Add Module'}
        </CneButton>
      </form>
      <CneCard className="rounded-xl border border-slate-200 bg-white p-3">
        <label className="relative block max-w-sm"><span className="sr-only">Search modules</span>
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400"/>
          <CneInput value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search modules…"
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs"/>
        </label>
      </CneCard>
      {loading ? <div role="status" className="p-5 text-sm text-slate-500"><CneSpinner className="mr-2 inline h-4 w-4 animate-spin"/> Loading modules…</div> : (
        <CneCard className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <CneTableShell className="cne-table-scroll max-h-[65dvh] overflow-auto overscroll-contain" role="region" aria-label="Kayakalp training modules" tabIndex={0}><table className="w-full min-w-[530px] text-left text-xs">
            <thead><tr>{['Module','Order','Status','Action'].map(h=><th key={h} className="sticky top-0 z-10 border-b border-teal-100 bg-teal-50 px-3 py-3 font-bold text-slate-700">{h}</th>)}</tr></thead>
            <tbody>{filtered.map(m=><tr key={m.id} className="border-b border-slate-100 hover:bg-teal-50/30">
              <td className="px-3 py-2 font-medium text-slate-900">{m.name}</td>
              <td className="px-3 py-2 text-slate-600">{m.displayOrder}</td>
              <td className="px-3 py-2"><span className={m.status==='ACTIVE'?'text-emerald-700':'text-slate-500'}>{m.status}</span></td>
              <td className="px-3 py-2"><CneButton type="button" disabled={saving} onClick={()=>{if(!busy.current)beginEdit(m);}} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-teal-800 hover:bg-teal-50"><Edit2 className="h-3.5 w-3.5"/> Edit</CneButton></td>
            </tr>)}</tbody>
          </table></CneTableShell>
          {!filtered.length && <p className="p-5 text-center text-sm text-slate-500">No matching modules.</p>}
        </CneCard>
      )}
      {editor && <LegacyPopup label="Edit Kayakalp module" onRequestClose={()=>{if(!busy.current)setEditor(null);}} canClose={!saving} className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
        <form onSubmit={save} className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
          <div className="flex items-center justify-between"><h3 className="font-bold text-slate-900">Edit Kayakalp Module</h3><button data-cne-popup-close type="button" disabled={saving} onClick={()=>{if(!busy.current)setEditor(null);}} aria-label="Close"><X className="h-4 w-4"/></button></div>
          <div className="space-y-1"><label htmlFor="edit-kayakalp-name" className="text-xs font-semibold">Name</label><CneInput id="edit-kayakalp-name" required maxLength={120} disabled={saving || editor.id === 'KAYA_011'} value={draft.name} onChange={e=>setDraft(p=>({...p,name:e.target.value}))} className="w-full rounded-lg border border-slate-300 p-2.5 text-xs"/></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><label htmlFor="edit-kayakalp-status" className="text-xs font-semibold">Status</label><CneSelect id="edit-kayakalp-status" disabled={saving} value={draft.status} onChange={e=>setDraft(p=>({...p,status:e.target.value as 'ACTIVE'|'INACTIVE'}))} className="w-full rounded-lg border border-slate-300 p-2.5 text-xs"><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></CneSelect></div>
            <div className="space-y-1"><label htmlFor="edit-kayakalp-order" className="text-xs font-semibold">Display order</label><CneInput id="edit-kayakalp-order" type="number" min="1" max="100000" disabled={saving} value={draft.displayOrder} onChange={e=>setDraft(p=>({...p,displayOrder:Number(e.target.value)}))} className="w-full rounded-lg border border-slate-300 p-2.5 text-xs"/></div>
          </div>
          <p className="text-[11px] text-slate-500">Module ID {editor.id} stays unchanged. Previously saved CNE module names are preserved. {editor.id === 'KAYA_011' ? 'The reserved Others option cannot be renamed.' : ''}</p>
          <div className="flex justify-end gap-2"><CneButton type="button" disabled={saving} onClick={()=>{if(!busy.current)setEditor(null);}} className="rounded-lg border px-3 py-2 text-xs">Cancel</CneButton><CneButton type="submit" disabled={saving} className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><span>{saving?<CneSpinner className="h-4 w-4 animate-spin"/>:<Check className="h-4 w-4"/>}</span> {saving?'Saving…':'Save'}</CneButton></div>
        </form>
      </LegacyPopup>}
    </div>
  );
};
