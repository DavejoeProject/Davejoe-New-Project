import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, CalendarClock, CheckCircle2, FileText, Loader2, MessageCircle, Send, ShieldCheck } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { ClientProjectPublication, ClientProjectPublicationResponse, ClientProjectPublicationService, ClientPublicationResponseType } from '../../../services/clientProjectPublicationService';
import { PortalCommonContext, PortalNavSection } from './portalTypes';

interface Props { ctx: PortalCommonContext }
const SECTION_LABELS: Record<string,string> = {
  overview:'Project overview', work_packages:'Work packages', brief:'Brief & selections',
  schedule:'Schedule & updates', verified_evidence:'Project progress & site updates',
  quotations:'Quotation & contract', prework:'Pre-work inspection', progress:'Progress',
  completions:'Areas & handover', variations:'Changes & approvals',
  coordination:'RFIs & instructions', files:'Files & records', messages:'Messages & visits',
};
const ROUTES: Record<string,PortalNavSection> = {
  overview:'overview', work_packages:'work_packages', brief:'brief', schedule:'schedule',
  verified_evidence:'verified_evidence', quotations:'quotations', prework:'prework',
  progress:'progress', completions:'completions', variations:'variations',
  coordination:'coordination', files:'files', messages:'messages',
};
const fmt = (value?:string|null) => value ? new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}) : 'No due date set';

export const PortalSharedItemsView: React.FC<Props> = ({ctx}) => {
  const [items,setItems] = useState<ClientProjectPublication[]>([]);
  const [responses,setResponses] = useState<ClientProjectPublicationResponse[]>([]);
  const [drafts,setDrafts] = useState<Record<string,string>>({});
  const [busyId,setBusyId] = useState<string|null>(null);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState<string|null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const rows = await ClientProjectPublicationService.getPublishedItems(ctx.bundle.project.id);
      setItems(rows);
      setResponses(await ClientProjectPublicationService.getResponses(rows.map(r=>r.id)));
    } catch(e:any) { setError(e?.message || 'Unable to load items shared with you.'); }
    finally { setLoading(false); }
  },[ctx.bundle.project.id]);

  useEffect(()=>{void load();},[load]);
  useEffect(()=>{
    const projectId = ctx.bundle.project.id;
    let timer: ReturnType<typeof setTimeout>|null = null;
    const refresh = () => { if(timer) clearTimeout(timer); timer = setTimeout(()=>void load(),250); };
    const channel = supabase.channel('shared-items-'+projectId)
      .on('postgres_changes',{event:'*',schema:'public',table:'client_project_publications',filter:`project_id=eq.${projectId}`},refresh)
      .on('postgres_changes',{event:'*',schema:'public',table:'client_project_publication_responses',filter:`project_id=eq.${projectId}`},refresh)
      .subscribe();
    return ()=>{if(timer)clearTimeout(timer);void supabase.removeChannel(channel);};
  },[ctx.bundle.project.id,load]);

  const byItem = useMemo(()=>{
    const result = new Map<string,ClientProjectPublicationResponse[]>();
    for(const response of responses){const list=result.get(response.publication_id)||[];list.push(response);result.set(response.publication_id,list);}
    return result;
  },[responses]);

  const respond = async (item:ClientProjectPublication,type:ClientPublicationResponseType,body='') => {
    if(type!=='acknowledge_receipt'&&!body.trim()) return;
    setBusyId(item.id); setError(null);
    try {
      await ClientProjectPublicationService.respond({publicationId:item.id,responseType:type,body,actorName:ctx.actorName});
      setDrafts(p=>({...p,[item.id]:''}));
      await load();
      ctx.onSuccess(type==='acknowledge_receipt'?'Receipt acknowledged.':'Your response has been added to the project minutes.');
    } catch(e:any) { setError(e?.message || 'Unable to submit your response.'); }
    finally {setBusyId(null);}
  };

  if(loading) return <div className="rounded-2xl border border-[#e5e7dd] bg-white p-12 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-[#18b892]"/></div>;

  return <div className="space-y-5">
    <div className="rounded-2xl border border-[#e5e7dd] bg-white p-5 sm:p-7">
      <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#18a984]">Client project workspace</p>
      <h1 className="mt-1 text-2xl font-semibold text-[#1d231e]">Shared With You</h1>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#646b65]">Project documents, work packages, updates and decisions that the Davejoe team has specifically shared with your contact. Add minutes, comments, acknowledge receipt or request clarification.</p>
      <div className="mt-4 flex items-center gap-2 text-xs text-[#646b65]"><FileText className="h-4 w-4"/>{items.length} shared project item(s)</div>
    </div>
    {error&&<div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</div>}
    {items.length===0?<div className="rounded-2xl border border-dashed border-[#d6d9ce] bg-white p-12 text-center"><FileText className="mx-auto h-9 w-9 text-[#a0a79d]"/><h2 className="mt-3 text-lg font-semibold text-[#1d231e]">Nothing shared yet</h2><p className="mt-1 text-sm text-[#646b65]">When the project team releases a section or document to your portal, it will appear here.</p></div>:
      <div className="space-y-4">{items.map(item=>{
        const thread=byItem.get(item.id)||[];
        const draft=drafts[item.id]||'';
        const acknowledged=thread.some(r=>r.actor_side==='client'&&r.response_type==='acknowledge_receipt');
        const destination=ROUTES[item.portal_section]||'overview';
        const busy=busyId===item.id;
        return <article key={item.id} className="overflow-hidden rounded-2xl border border-[#e5e7dd] bg-white">
          <div className="space-y-3 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-[#646b65]">
              <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[#edf2e8] px-2.5 py-1 text-[#22372a]">{SECTION_LABELS[item.portal_section]||'Project update'}</span>{item.source_reference&&<span>Ref: {item.source_reference}</span>}</div>
              {item.requires_action&&<span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800">Action requested</span>}
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0"><h2 className="text-lg font-semibold text-[#1d231e]">{item.client_facing_title}</h2><p className="mt-1 text-xs text-[#646b65]">Shared by {item.published_by_name} · {fmt(item.published_at)}</p></div>
              <button type="button" onClick={()=>ctx.onNavigate(destination)} className="shrink-0 inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d6d9ce] px-3 text-xs font-semibold text-[#22372a] hover:bg-[#f8f8f4]">Open {SECTION_LABELS[item.portal_section]||'section'} <ArrowUpRight className="h-3.5 w-3.5"/></button>
            </div>
            {item.summary&&<p className="text-sm font-medium leading-relaxed text-[#39423b]">{item.summary}</p>}
            {item.details&&<div className="whitespace-pre-wrap rounded-xl bg-[#f8f8f4] p-4 text-sm leading-relaxed text-[#4c564f]">{item.details}</div>}
            {item.requires_action&&<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ead9b9] bg-[#fffaf0] p-3.5"><p className="flex items-center gap-2 text-sm font-semibold text-[#624a26]"><CalendarClock className="h-4 w-4"/>{item.action_label}</p><span className="text-xs text-[#805b2a]">Due: {fmt(item.action_due_at)}</span></div>}
            <div className="border-t border-[#edf0e9] pt-4 space-y-3">
              <div className="flex items-center justify-between"><h3 className="inline-flex items-center gap-2 text-sm font-semibold text-[#22372a]"><MessageCircle className="h-4 w-4"/> Minutes & discussion</h3><span className="text-[11px] text-[#7a817b]">{thread.length} entries</span></div>
              {thread.length?thread.map(r=><div key={r.id} className={`rounded-xl p-3.5 ${r.actor_side==='client'?'bg-[#f0f7f4]':'bg-[#f6f6f2]'}`}><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-[#28352c]">{r.actor_name} <span className="font-normal text-[#778078]">· {r.actor_side==='client'?'Client':'Davejoe team'}</span></p><span className="text-[10px] text-[#778078]">{r.response_type.replaceAll('_',' ')} · {fmt(r.created_at)}</span></div>{r.body&&<p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#4c564f]">{r.body}</p>}</div>):<p className="text-xs text-[#7a817b]">No minutes or comments recorded yet.</p>}
              <textarea value={draft} onChange={e=>setDrafts(p=>({...p,[item.id]:e.target.value}))} rows={3} placeholder="Add a minute, comment or clarification request…" className="w-full rounded-xl border border-[#d6d9ce] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#18b892]"/>
              <div className="flex flex-wrap items-center gap-2">
                <button disabled={busy||!draft.trim()} onClick={()=>void respond(item,'minute',draft)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#22372a] px-3 text-xs font-semibold text-white disabled:opacity-40"><Send className="h-3.5 w-3.5"/> Add minute</button>
                <button disabled={busy||!draft.trim()} onClick={()=>void respond(item,'comment',draft)} className="h-9 rounded-lg border border-[#d6d9ce] px-3 text-xs font-semibold text-[#39423b] disabled:opacity-40">Comment</button>
                <button disabled={busy||!draft.trim()} onClick={()=>void respond(item,'request_clarification',draft)} className="h-9 rounded-lg border border-amber-200 px-3 text-xs font-semibold text-amber-800 disabled:opacity-40">Request clarification</button>
                {item.requires_action&&<button disabled={busy||!draft.trim()} onClick={()=>void respond(item,'submit_requested_action',draft)} className="h-9 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-40">Submit action response</button>}
                <button disabled={busy||acknowledged} onClick={()=>void respond(item,'acknowledge_receipt')} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"><CheckCircle2 className="h-3.5 w-3.5"/>{acknowledged?'Receipt acknowledged':'Acknowledge receipt'}</button>
              </div>
            </div>
          </div>
        </article>;
      })}</div>}
    <div className="flex items-start gap-2 rounded-xl border border-[#e5e7dd] bg-[#fbfbf8] p-3.5 text-xs leading-relaxed text-[#646b65]"><ShieldCheck className="h-4 w-4 shrink-0 text-[#18a984]"/> A receipt acknowledgement or comment is not a contract, quotation, specification, variation or completion approval. Use the relevant project section for any formal decision that requires your assigned authority.</div>
  </div>;
};
