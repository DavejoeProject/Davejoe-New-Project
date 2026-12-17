import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Eye, Loader2, MessageCircle, Send, ShieldCheck, Users, XCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  ClientProjectPublication, ClientProjectPublicationResponse, ClientProjectPublicationService, ClientPublicationSection,
  PublishableProjectItem,
} from '../../services/clientProjectPublicationService';

interface ContactOption { id: string; full_name: string; email: string }
interface WorkPackageOption { id: string; package_code: string; title: string }
interface Props {
  projectId: string; projectName?: string; actorName: string; actorUserId?: string;
  onSuccess?: (message: string) => void; onError?: (message: string) => void;
}

const formatDate = (value?: string | null): string => {
  if (!value) return 'Date pending';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
};

const destinations: Array<{value: ClientPublicationSection; label: string}> = [
  {value:'overview',label:'Project overview'}, {value:'work_packages',label:'Work packages'},
  {value:'brief',label:'Brief & selections'}, {value:'schedule',label:'Schedule & updates'},
  {value:'verified_evidence',label:'Project progress & site updates'}, {value:'quotations',label:'Quotation & contract'},
  {value:'prework',label:'Pre-work inspection'}, {value:'progress',label:'Progress'},
  {value:'completions',label:'Areas & handover'}, {value:'variations',label:'Changes & approvals'},
  {value:'coordination',label:'RFIs & instructions'}, {value:'files',label:'Files & records'},
  {value:'messages',label:'Messages & visits'},
];

export const ClientProjectPublishingCenter: React.FC<Props> = ({
  projectId, projectName, actorName, onSuccess, onError,
}) => {
  const [sources,setSources] = useState<PublishableProjectItem[]>([]);
  const [published,setPublished] = useState<ClientProjectPublication[]>([]);
  const [responses,setResponses] = useState<ClientProjectPublicationResponse[]>([]);
  const [staffNotes,setStaffNotes] = useState<Record<string,string>>({});
  const [contacts,setContacts] = useState<ContactOption[]>([]);
  const [packages,setPackages] = useState<WorkPackageOption[]>([]);
  const [selected,setSelected] = useState('');
  const [workPackageId,setWorkPackageId] = useState('');
  const [section,setSection] = useState<ClientPublicationSection>('work_packages');
  const [title,setTitle] = useState('');
  const [summary,setSummary] = useState('');
  const [details,setDetails] = useState('');
  const [audience,setAudience] = useState<'all_authorized_clients'|'selected_contacts'>('all_authorized_clients');
  const [targetIds,setTargetIds] = useState<string[]>([]);
  const [requiresAction,setRequiresAction] = useState(false);
  const [actionLabel,setActionLabel] = useState('');
  const [dueAt,setDueAt] = useState('');
  const [withdrawReasons,setWithdrawReasons] = useState<Record<string,string>>({});
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState<string|null>(null);

  const selectedSource = useMemo(() => {
    const [type,id] = selected.split('::');
    return sources.find(s => s.source_type === type && s.source_record_id === id) || null;
  },[sources,selected]);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [sourceRows,publishedRows,contactResult,packageResult] = await Promise.all([
        ClientProjectPublicationService.getPublishableItems(projectId),
        ClientProjectPublicationService.getPublishedItems(projectId),
        supabase.from('client_project_access')
          .select('client_contact_id, contact:client_contacts!inner(id,full_name,email)')
          .eq('project_id',projectId).eq('is_active',true).is('revoked_at',null),
        supabase.from('project_work_packages').select('id,package_code,title')
          .eq('project_id',projectId).order('sort_order'),
      ]);
      if (contactResult.error) throw contactResult.error;
      if (packageResult.error) throw packageResult.error;
      setSources(sourceRows);
      setPublished(publishedRows);
      setResponses(await ClientProjectPublicationService.getResponses(publishedRows.map(row => row.id)));
      setContacts(Array.from(new Map((contactResult.data || []).map((row:any) => row.contact)
        .filter(Boolean).map((c:any) => [c.id,c])).values()) as ContactOption[]);
      setPackages((packageResult.data || []) as WorkPackageOption[]);
    } catch (e:any) {
      const message = e?.message || 'Unable to load the publishing centre.';
      setError(message); onError?.(message);
    } finally { setLoading(false); }
  },[projectId,onError]);

  useEffect(() => { void load(); },[load]);

  useEffect(() => {
    if (!selectedSource) return;
    // Never copy an internal source title/summary into a client-visible draft automatically.
    // Staff must author the title and summary explicitly for the intended audience.
    setTitle('');
    setSummary('');
    setSection(selectedSource.portal_section);
    setWorkPackageId(selectedSource.source_type === 'work_package' ? selectedSource.source_record_id : '');
  },[selectedSource]);

  const responsesByPublication = useMemo(() => {
    const grouped = new Map<string,ClientProjectPublicationResponse[]>();
    for (const response of responses) {
      const rows = grouped.get(response.publication_id) || [];
      rows.push(response); grouped.set(response.publication_id,rows);
    }
    return grouped;
  },[responses]);

  const addStaffMinute = async (item: ClientProjectPublication) => {
    const body = (staffNotes[item.id] || '').trim();
    if (!body) { setError('Enter a staff minute or response first.'); return; }
    setBusy(true); setError(null);
    try {
      await ClientProjectPublicationService.respond({ publicationId:item.id, responseType:'minute', body, actorName });
      setStaffNotes(previous => ({...previous,[item.id]:''}));
      await load(); onSuccess?.('Staff minute added to the shared project record.');
    } catch (e:any) { setError(e?.message || 'Unable to add this staff minute.'); }
    finally { setBusy(false); }
  };

  const publish = async () => {
    if (!selectedSource || !title.trim()) return;
    if (audience === 'selected_contacts' && targetIds.length === 0) {
      setError('Choose at least one client contact.'); return;
    }
    setBusy(true); setError(null);
    try {
      await ClientProjectPublicationService.publish({
        projectId, sourceType:selectedSource.source_type, sourceRecordId:selectedSource.source_record_id,
        workPackageId:workPackageId || null, portalSection:section, title, summary, details,
        audienceScope:audience, targetContactIds:audience === 'selected_contacts' ? targetIds : [],
        requiresAction, actionLabel, actionDueAt:dueAt ? new Date(dueAt).toISOString() : null,
        publishedByName:actorName,
      });
      setSelected(''); setTitle(''); setSummary(''); setDetails(''); setRequiresAction(false);
      setActionLabel(''); setDueAt(''); setTargetIds([]);
      await load(); onSuccess?.('Project update published to the selected client audience.');
    } catch(e:any) { setError(e?.message || 'Unable to publish this item.'); }
    finally { setBusy(false); }
  };

  const withdraw = async (row: ClientProjectPublication) => {
    setBusy(true); setError(null);
    try {
      await ClientProjectPublicationService.withdraw(row.id,withdrawReasons[row.id] || '');
      await load(); onSuccess?.('Publication withdrawn from the client portal.');
    } catch(e:any) { setError(e?.message || 'Unable to withdraw this publication.'); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="rounded-xl border border-slate-200 bg-white p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>;

  return <div className="space-y-5">
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">Client portal controls</p>
          <h3 className="mt-1 text-lg font-bold text-slate-900">Publish to client</h3>
          <p className="mt-1 text-xs text-slate-500">{projectName || 'Selected project'} · Choose the specific project item and prepare a client-facing release.</p></div>
        <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5"/> Staff publishing</span>
      </div>
      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</div>}
      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1.5 text-xs font-semibold text-slate-700">Project record
          <select value={selected} onChange={e=>setSelected(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs">
            <option value="">Select a record to publish</option>
            {sources.filter(s=>!s.already_published).map(s=><option key={s.source_type+'::'+s.source_record_id} value={s.source_type+'::'+s.source_record_id}>{s.source_type.replaceAll('_',' ')} · {s.source_reference} · {s.title}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-slate-700">Client portal destination
          <select value={section} onChange={e=>setSection(e.target.value as ClientPublicationSection)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs">
            {destinations.map(d=><option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1.5 text-xs font-semibold text-slate-700">Client-facing title
          <input value={title} onChange={e=>setTitle(e.target.value)} maxLength={180} placeholder="Clear title the client will see" className="h-10 w-full rounded-lg border border-slate-200 px-3 text-xs"/>
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-slate-700">Related work package
          <select value={workPackageId} onChange={e=>setWorkPackageId(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 px-3 text-xs">
            <option value="">No work package link</option>{packages.map(p=><option key={p.id} value={p.id}>{p.package_code} · {p.title}</option>)}
          </select>
        </label>
      </div>
      <label className="block space-y-1.5 text-xs font-semibold text-slate-700">Client-facing summary
        <textarea value={summary} onChange={e=>setSummary(e.target.value)} rows={2} maxLength={2000} placeholder="Summarise what is being shared and why it matters." className="w-full rounded-lg border border-slate-200 p-3 text-xs"/>
      </label>
      <label className="block space-y-1.5 text-xs font-semibold text-slate-700">Details / minutes
        <textarea value={details} onChange={e=>setDetails(e.target.value)} rows={4} maxLength={20000} placeholder="Add the detail, context, instructions or meeting minutes that should be visible to the client. Internal notes are not copied automatically." className="w-full rounded-lg border border-slate-200 p-3 text-xs"/>
      </label>
      <div className="rounded-lg border border-slate-200 p-3.5 space-y-3">
        <p className="flex items-center gap-2 text-xs font-semibold text-slate-800"><Users className="h-4 w-4 text-slate-500"/> Who can see this?</p>
        <select value={audience} onChange={e=>{setAudience(e.target.value as any);setTargetIds([]);}} className="h-10 w-full rounded-lg border border-slate-200 px-3 text-xs">
          <option value="all_authorized_clients">All authorized project contacts</option>
          <option value="selected_contacts">Selected contacts only</option>
        </select>
        <p className="text-[10px] leading-relaxed text-slate-500">This audience setting controls visibility of this shared publication. Original project records remain governed by their existing portal permissions and formal workflows.</p>
        {audience === 'selected_contacts' && <div className="max-h-40 overflow-y-auto space-y-2">
          {contacts.length === 0 ? <p className="text-xs text-amber-700">No active contacts are linked to this project.</p> : contacts.map(c=><label key={c.id} className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={targetIds.includes(c.id)} onChange={e=>setTargetIds(old=>e.target.checked?[...old,c.id]:old.filter(id=>id!==c.id))}/>{c.full_name} <span className="text-slate-400">{c.email}</span></label>)}
        </div>}
      </div>
      <div className="rounded-lg border border-slate-200 p-3.5 space-y-3">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-800"><input type="checkbox" checked={requiresAction} onChange={e=>setRequiresAction(e.target.checked)}/> Request an action from the client</label>
        {requiresAction && <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 text-xs font-semibold text-slate-700">Action required<input value={actionLabel} onChange={e=>setActionLabel(e.target.value)} placeholder="e.g. Confirm selected finish" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-xs"/></label>
          <label className="space-y-1 text-xs font-semibold text-slate-700">Due date<input type="datetime-local" value={dueAt} onChange={e=>setDueAt(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-xs"/></label>
        </div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[11px] leading-relaxed text-slate-500">Publishing records a client-facing snapshot. It does not approve or change the source record. Formal approvals stay in their existing workflows.</p>
        <button type="button" disabled={busy||!selectedSource||!title.trim()} onClick={()=>void publish()} className="h-10 rounded-lg bg-[#22372a] px-4 text-xs font-semibold text-white inline-flex items-center gap-2 disabled:opacity-40"><Send className="h-3.5 w-3.5"/>{busy?'Publishing…':'Publish to client portal'}</button>
      </div>
    </section>
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
      <div className="flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900">Currently shared</h3><span className="text-[11px] text-slate-500">{published.length} active publications</span></div>
      {published.length===0?<p className="py-8 text-center text-xs text-slate-500">Nothing has been published to this project yet.</p>:published.map(row=><article key={row.id} className="rounded-lg border border-slate-200 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-[10px] font-bold uppercase text-emerald-700">{row.source_type.replaceAll('_',' ')} · {row.portal_section}</p><h4 className="mt-1 text-sm font-semibold text-slate-900">{row.client_facing_title}</h4></div><span className="text-[10px] text-slate-500 flex items-center gap-1"><Eye className="h-3 w-3"/>{row.audience_scope==='all_authorized_clients'?'All authorized contacts':row.target_contact_ids.length+' selected contact(s)'}</span></div>
        {row.summary&&<p className="text-xs text-slate-600">{row.summary}</p>}
        <div className="rounded-lg bg-slate-50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2"><p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"><MessageCircle className="h-3.5 w-3.5"/> Minutes & client responses</p><span className="text-[10px] text-slate-500">{(responsesByPublication.get(row.id)||[]).length} entries</span></div>
          {(responsesByPublication.get(row.id)||[]).map(response=><div key={response.id} className="rounded-md border border-slate-200 bg-white p-2.5"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] font-semibold text-slate-800">{response.actor_name} · {response.actor_side==='client'?'Client':'Davejoe team'}</span><span className="text-[10px] text-slate-500">{response.response_type.replaceAll('_',' ')} · {formatDate(response.created_at)}</span></div>{response.body&&<p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-600">{response.body}</p>}</div>)}
          <div className="flex flex-wrap gap-2"><input value={staffNotes[row.id]||''} onChange={e=>setStaffNotes(previous=>({...previous,[row.id]:e.target.value}))} placeholder="Add a staff minute or reply to the client" className="h-8 min-w-[220px] flex-1 rounded-md border border-slate-200 bg-white px-2 text-[11px]"/><button type="button" disabled={busy||!(staffNotes[row.id]||'').trim()} onClick={()=>void addStaffMinute(row)} className="h-8 rounded-md bg-[#22372a] px-3 text-[11px] font-semibold text-white disabled:opacity-40">Add minute</button></div>
        </div>
        <div className="flex flex-wrap items-center gap-2"><input value={withdrawReasons[row.id]||''} onChange={e=>setWithdrawReasons(p=>({...p,[row.id]:e.target.value}))} placeholder="Reason for withdrawal (optional)" className="h-8 min-w-[220px] flex-1 rounded-md border border-slate-200 px-2 text-[11px]"/><button type="button" disabled={busy} onClick={()=>void withdraw(row)} className="h-8 rounded-md border border-rose-200 px-3 text-[11px] font-semibold text-rose-700 inline-flex items-center gap-1 disabled:opacity-40"><XCircle className="h-3 w-3"/> Withdraw</button></div>
      </article>)}
    </section>
  </div>;
};
