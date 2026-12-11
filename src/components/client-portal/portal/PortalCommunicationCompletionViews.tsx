import React, { useMemo, useState } from 'react';
import {
  MessageSquareWarning,
  Lock,
  Send,
  Calendar,
  Compass,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  HeartHandshake,
  FolderOpen,
  Users,
  Phone,
  Mail,
  Download,
  Star,
  Plus,
  X,
  FileText,
  Clock,
  Sparkles,
  UserCheck,
  MessageSquare,
} from 'lucide-react';
import { useOptionalChat } from '../../../context/ChatContext';
import {
  ChatClientProjectContact,
  ChatService,
  getInitials,
} from '../../../services/chatService';
import {
  ACCOUNT_TYPE_LABELS,
  AREA_RELEASE_STANDARD_LABEL,
  COMPLAINT_CATEGORIES,
  CONFIDENTIAL_EVIDENCE_BUCKET,
  ClientPortalService,
  ClientRequestComplaint,
  MediaEvidenceItem,
  PARTY_ROLE_LABELS,
  REQUEST_CATEGORIES,
  REWORK_CLASSIFICATION_LABELS,
  formatCurrency,
  formatDateTime,
  formatShortDate,
} from '../../../services/clientPortalService';
import {
  ClientPortalWorkflowService,
  ClientProjectMessage,
  ProjectRfiRecord,
  ProjectSiteInstructionRecord,
} from '../../../services/clientPortalWorkflowService';
import { AUTHORITY_LEVEL_LABELS } from '../../../services/corporateAuthorityService';
import { sanitizeClientPortalError } from '../../../lib/portalSecurity';
import {
  EvidenceMediaGallery,
  EvidenceUploader,
  StatusText,
} from '../ClientPortalShared';
import {
  PortalCommonContext,
  computeAreaStageLabel,
  computeMobilisationView,
  downloadPrintableHtmlDocument,
  escapeHtmlText,
  formatTimeInZone,
  isCommercialDeliveryModel,
} from './portalTypes';

const TIMEZONE_OPTIONS = [
  'Africa/Lagos',
  'Europe/London',
  'America/New_York',
  'America/Toronto',
  'America/Los_Angeles',
  'Asia/Dubai',
  'Europe/Berlin',
];

const CHANNEL_OPTIONS: ClientProjectMessage['channel'][] = [
  'Portal',
  'Official WhatsApp',
  'Official email',
  'Company phone',
];

// ==============================================================================
// 1. REQUESTS, COMPLAINTS & CONFIDENTIAL MANAGEMENT ESCALATIONS
// ==============================================================================
export const PortalRequestsComplaintsView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, dashboardProfile, activeAccess, userId, actorName, onRefresh, onSuccess, onError } =
    ctx;
  const cap = dashboardProfile.capabilities;

  const [filterTab, setFilterTab] = useState<'all' | 'request' | 'complaint' | 'confidential'>('all');
  const [selectedTicket, setSelectedTicket] = useState<ClientRequestComplaint | null>(null);

  const [recordKind, setRecordKind] = useState<'request' | 'complaint'>('request');
  const [category, setCategory] = useState(REQUEST_CATEGORIES[0].value);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [isConfidential, setIsConfidential] = useState(false);
  const [attachments, setAttachments] = useState<MediaEvidenceItem[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const filteredTickets = useMemo(() => {
    return bundle.requestsComplaints.filter((t) => {
      if (filterTab === 'request') return t.record_kind === 'request';
      if (filterTab === 'complaint') return t.record_kind === 'complaint' && !t.is_confidential_management;
      if (filterTab === 'confidential') return t.is_confidential_management;
      return true;
    });
  }, [bundle.requestsComplaints, filterTab]);

  const handleKindChange = (nextKind: 'request' | 'complaint') => {
    setRecordKind(nextKind);
    setCategory(nextKind === 'request' ? REQUEST_CATEGORIES[0].value : COMPLAINT_CATEGORIES[0].value);
    if (nextKind === 'request') {
      setIsConfidential(false);
      // Prevent mixing confidential vault objects into standard requests
      setAttachments((prev) => prev.filter((a) => a.bucket_id !== CONFIDENTIAL_EVIDENCE_BUCKET));
    }
  };

  const handleConfidentialToggle = (checked: boolean) => {
    setIsConfidential(checked);
    const targetBucket = checked ? CONFIDENTIAL_EVIDENCE_BUCKET : 'client-portal-evidence';
    setAttachments((prev) =>
      prev.filter((a) => (a.bucket_id || 'client-portal-evidence') === targetBucket)
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clientId = activeAccess?.client_id || bundle.project.client_id;
    if (!clientId) {
      onError('Client account link is missing on this project.');
      return;
    }
    if (!subject.trim() || !description.trim()) {
      onError('Enter both a subject and a detailed description.');
      return;
    }

    setSubmitting(true);
    try {
      const confidentialActive = recordKind === 'complaint' && isConfidential;
      const safeAttachments = attachments.filter((a) =>
        confidentialActive
          ? a.bucket_id === CONFIDENTIAL_EVIDENCE_BUCKET
          : a.bucket_id !== CONFIDENTIAL_EVIDENCE_BUCKET
      );

      await ClientPortalService.createRequestOrComplaint({
        record_kind: recordKind,
        project_id: bundle.project.id,
        client_id: clientId,
        category,
        subject,
        description,
        priority,
        attachments: safeAttachments,
        submitted_by_user_id: userId,
        submitted_by_contact_id: activeAccess?.client_contact_id || null,
        submitted_by_name: actorName,
        is_confidential_management: confidentialActive,
      });

      setSubject('');
      setDescription('');
      setPriority('normal');
      setIsConfidential(false);
      setAttachments([]);
      await onRefresh();
      onSuccess(
        confidentialActive
          ? 'Confidential management escalation submitted securely with restricted reviewer routing.'
          : `${recordKind === 'complaint' ? 'Complaint' : 'Project request'} logged cleanly.`
      );
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit request or complaint.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e]">
          Requests &amp; Complaints Centre
        </h1>
        <p className="text-sm text-[#646b65] mt-1">
          Submit project enquiries, inspection requests, or confidential escalations routed directly to Davejoe Management.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Submission Form */}
        <section className="xl:col-span-5 rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-[#1d231e] flex items-center gap-2">
            <MessageSquareWarning className="w-4 h-4 text-[#18b892]" />
            <span>Submit Request or Escalation</span>
          </h2>

          {!cap.canSubmitRequestsComplaints ? (
            <div className="rounded-[12px] border border-[#e5e7dd] bg-[#f8f8f4] p-4 text-xs text-[#4c564f]">
              Your contact designation currently provides read-only ticket visibility. Contact your account administrator if you require submission authority.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleKindChange('request')}
                  className={`h-9 rounded-[9px] text-xs font-semibold border cursor-pointer ${
                    recordKind === 'request'
                      ? 'bg-[#22372a] text-white border-[#22372a]'
                      : 'bg-white text-[#4c564f] border-[#e5e7dd]'
                  }`}
                >
                  Project Request
                </button>
                <button
                  type="button"
                  onClick={() => handleKindChange('complaint')}
                  className={`h-9 rounded-[9px] text-xs font-semibold border cursor-pointer ${
                    recordKind === 'complaint'
                      ? 'bg-[#883e35] text-white border-[#883e35]'
                      : 'bg-white text-[#4c564f] border-[#e5e7dd]'
                  }`}
                >
                  Formal Complaint
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs bg-white"
                  >
                    {(recordKind === 'request' ? REQUEST_CATEGORIES : COMPLAINT_CATEGORIES).map(
                      (opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                    Priority
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as typeof priority)}
                    className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs bg-white"
                  >
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                  Subject
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Concise summary of the request or issue..."
                  className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                  Details &amp; Location
                </label>
                <textarea
                  rows={4}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Include specific area, dates, and expected resolution..."
                  className="w-full p-3 rounded-[9px] border border-[#d6d9ce] text-xs"
                />
              </div>

              {recordKind === 'complaint' && (
                <label className="flex items-start gap-2.5 p-3 rounded-[12px] border border-[#e3c7c3] bg-[#fdf5f4] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isConfidential}
                    onChange={(e) => handleConfidentialToggle(e.target.checked)}
                    className="mt-0.5 rounded border-[#883e35] text-[#883e35]"
                  />
                  <span className="text-[11px] text-[#5e2a23] leading-relaxed">
                    <strong className="inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" /> Confidential Management Escalation:
                    </strong>{' '}
                    Routes privately to leadership and independent reviewers using the restricted{' '}
                    <span className="font-mono">confidential-case-evidence</span> vault. Site team members and any named subject are excluded.
                  </span>
                </label>
              )}

              <EvidenceUploader
                projectId={bundle.project.id}
                category={recordKind === 'complaint' && isConfidential ? 'confidential-complaint' : 'client-ticket'}
                uploadedByName={actorName}
                items={attachments}
                onChange={setAttachments}
                isConfidential={recordKind === 'complaint' && isConfidential}
                label={
                  recordKind === 'complaint' && isConfidential
                    ? 'Attach Confidential Evidence'
                    : 'Attach Supporting Photos / PDF'
                }
              />

              <button
                type="submit"
                disabled={submitting}
                className={`w-full h-10 rounded-[10px] text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                  recordKind === 'complaint' && isConfidential
                    ? 'bg-[#883e35] hover:bg-[#71322a]'
                    : 'bg-[#22372a] hover:bg-[#192a20]'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Submitting...'
                    : recordKind === 'complaint' && isConfidential
                      ? 'Submit Confidential Escalation'
                      : 'Submit Ticket'}
                </span>
              </button>
            </form>
          )}
        </section>

        {/* Register & Filter */}
        <section className="xl:col-span-7 rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-[#1d231e]">Ticket Register</h2>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All'],
                  ['request', 'Requests'],
                  ['complaint', 'Complaints'],
                  ['confidential', 'Confidential'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterTab(key)}
                  className={`px-3 py-1 rounded-[8px] text-xs font-semibold border cursor-pointer ${
                    filterTab === key
                      ? 'bg-[#22372a] text-white border-[#22372a]'
                      : 'bg-white text-[#4c564f] border-[#e5e7dd]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredTickets.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#646b65] border border-dashed border-[#e5e7dd] rounded-[12px]">
              No tickets match this filter yet.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTickets.map((t) => (
                <div
                  key={t.id}
                  onClick={() => setSelectedTicket(t)}
                  className={`p-4 rounded-[14px] border cursor-pointer transition-colors ${
                    t.is_confidential_management
                      ? 'border-[#e3c7c3] bg-[#fdf5f4]/60 hover:bg-[#fdf5f4]'
                      : 'border-[#e5e7dd] bg-[#fcfcf9] hover:bg-[#f8f8f4]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-mono text-[#646b65] flex items-center gap-1.5">
                        {t.is_confidential_management && <Lock className="w-3 h-3 text-[#883e35]" />}
                        <span>
                          {t.reference_no} · {t.record_kind.toUpperCase()} · {formatShortDate(t.created_at)}
                        </span>
                      </p>
                      <h3 className="text-sm font-bold text-[#1d231e] mt-0.5">{t.subject}</h3>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusText
                        label={t.priority.toUpperCase()}
                        tone={t.priority === 'urgent' || t.priority === 'high' ? 'rose' : 'slate'}
                      />
                      <StatusText
                        label={t.status.replace(/_/g, ' ').toUpperCase()}
                        tone={t.status === 'resolved' || t.status === 'closed' ? 'emerald' : 'amber'}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-[#4c564f] mt-1.5 line-clamp-2">{t.description}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Ticket Detail Modal */}
      {selectedTicket && (
        <div
          className="fixed inset-0 z-50 bg-[#17201a]/55 flex items-center justify-center p-4"
          onClick={() => setSelectedTicket(null)}
        >
          <div
            className="bg-white rounded-[18px] max-w-2xl w-full max-h-[88vh] overflow-y-auto p-6 space-y-4 border border-[#e5e7dd] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-[#646b65] flex items-center gap-1.5">
                  {selectedTicket.is_confidential_management && (
                    <Lock className="w-3.5 h-3.5 text-[#883e35]" />
                  )}
                  <span>
                    {selectedTicket.reference_no} · {formatDateTime(selectedTicket.created_at)}
                  </span>
                </p>
                <h3 className="font-['Playfair_Display',Georgia,serif] text-xl font-medium text-[#1d231e] mt-1">
                  {selectedTicket.subject}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTicket(null)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <StatusText
                label={selectedTicket.status.replace(/_/g, ' ').toUpperCase()}
                tone={selectedTicket.status === 'resolved' || selectedTicket.status === 'closed' ? 'emerald' : 'amber'}
              />
              {selectedTicket.is_confidential_management && (
                <StatusText label="Restricted Confidential Vault" tone="rose" />
              )}
              {selectedTicket.assigned_to_name && (
                <StatusText label={`Handler: ${selectedTicket.assigned_to_name}`} tone="slate" />
              )}
            </div>

            <div className="rounded-[12px] border border-[#e5e7dd] bg-[#f8f8f4] p-4 text-xs text-[#2f3731] whitespace-pre-line">
              {selectedTicket.description}
            </div>

            {selectedTicket.resolution_summary && (
              <div className="rounded-[12px] border border-[#c8e0d2] bg-[#f1f8f4] p-4 space-y-1">
                <p className="text-xs font-bold text-[#22372a]">Official Resolution Summary</p>
                <p className="text-xs text-[#2f3731]">{selectedTicket.resolution_summary}</p>
                {selectedTicket.resolved_by_name && (
                  <p className="text-[11px] text-[#646b65]">
                    Resolved by {selectedTicket.resolved_by_name} on {formatShortDate(selectedTicket.resolved_at)}
                  </p>
                )}
              </div>
            )}

            <EvidenceMediaGallery items={selectedTicket.attachments || []} />
          </div>
        </div>
      )}
    </div>
  );
};

// ==============================================================================
// 2. OFFICIAL COMMUNICATION LOG & VIRTUAL WALKTHROUGHS
// ==============================================================================
export const PortalMessagesVisitsView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, activeAccess, userId, actorName, clientAccount, onRefresh, onSuccess, onError } =
    ctx;

  const clientTz =
    activeAccess?.contact?.timezone || clientAccount?.timezone || 'Africa/Lagos';

  const [channel, setChannel] = useState<ClientProjectMessage['channel']>('Portal');
  const [body, setBody] = useState('');
  const [msgFiles, setMsgFiles] = useState<MediaEvidenceItem[]>([]);
  const [sendingMsg, setSendingMsg] = useState(false);

  // Walkthrough request state
  const [visitDatetime, setVisitDatetime] = useState('');
  const [visitTz, setVisitTz] = useState(clientTz);
  const [visitAgenda, setVisitAgenda] = useState('');
  const [recordingConsent, setRecordingConsent] = useState(false);
  const [submittingVisit, setSubmittingVisit] = useState(false);

  const previewIso = useMemo(() => {
    if (!visitDatetime) return null;
    const dt = new Date(visitDatetime);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }, [visitDatetime]);

  const optionalChat = useOptionalChat();
  const [liveContacts, setLiveContacts] = useState<ChatClientProjectContact[]>([]);
  const [loadingLiveContacts, setLoadingLiveContacts] = useState(false);
  const [startingLiveChatId, setStartingLiveChatId] = useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    setLoadingLiveContacts(true);
    ChatService.getClientProjectContacts(bundle.project.id).then((res) => {
      if (!active) return;
      if (!res.error) {
        setLiveContacts(res.contacts);
      }
      setLoadingLiveContacts(false);
    });
    return () => {
      active = false;
    };
  }, [bundle.project.id]);

  const handleLaunchProjectLiveChat = async (contact: ChatClientProjectContact) => {
    if (!optionalChat) return;
    setStartingLiveChatId(contact.user_id);
    const res = await optionalChat.openProjectChat(bundle.project.id, contact.user_id);
    setStartingLiveChatId(null);
    if (res.error) {
      onError(res.error);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingMsg(true);
    try {
      await ClientPortalWorkflowService.sendOfficialMessage({
        projectId: bundle.project.id,
        channel,
        body,
        roleTitle: activeAccess?.contact?.designation || PARTY_ROLE_LABELS[activeAccess?.party_role || 'owner'],
        attachments: msgFiles,
      });
      setBody('');
      setMsgFiles([]);
      await onRefresh();
      onSuccess('Message logged to official project communication register.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to send official message.'));
    } finally {
      setSendingMsg(false);
    }
  };

  const handleRequestWalkthrough = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewIso) {
      onError('Select a valid future date and time.');
      return;
    }
    setSubmittingVisit(true);
    try {
      await ClientPortalWorkflowService.requestVirtualWalkthrough({
        projectId: bundle.project.id,
        scheduledForIso: previewIso,
        timezone: visitTz,
        agenda: visitAgenda,
        recordingConsent,
      });
      setVisitDatetime('');
      setVisitAgenda('');
      setRecordingConsent(false);
      await onRefresh();
      onSuccess('Virtual walkthrough request submitted for official site confirmation.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit virtual walkthrough request.'));
    } finally {
      setSubmittingVisit(false);
    }
  };

  const handleRequestCallback = async () => {
    const clientId = activeAccess?.client_id || bundle.project.client_id;
    if (!clientId) return;
    try {
      await ClientPortalService.createRequestOrComplaint({
        record_kind: 'request',
        project_id: bundle.project.id,
        client_id: clientId,
        category: 'request_callback',
        subject: `Callback requested by ${actorName}`,
        description: `Client requested an official project callback via ${clientAccount?.preferred_channel || 'Portal'} (${clientTz}).`,
        priority: 'normal',
        submitted_by_user_id: userId,
        submitted_by_contact_id: activeAccess?.client_contact_id || null,
        submitted_by_name: actorName,
      });
      await onRefresh();
      onSuccess('Callback request logged for your Davejoe representative.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to request callback.'));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e]">
          Messages &amp; Virtual Walkthroughs
        </h1>
        <p className="text-sm text-[#646b65] mt-1">
          Official company communication history across verified channels and live diaspora/remote site walkthrough scheduling.
        </p>
      </div>

      {/* Official Representative Strip */}
      <div className="rounded-[18px] border border-[#e5e7dd] bg-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.09em] text-[#18b892]">
            Official Davejoe Interiors Contact Channel
          </p>
          <p className="text-base font-bold text-[#1d231e]">
            {bundle.project.official_contact_name || 'Davejoe Project Supervision Desk'}
          </p>
          <div className="flex flex-wrap gap-4 text-xs text-[#4c564f]">
            {bundle.project.official_contact_phone && (
              <span className="inline-flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-[#18b892]" />
                {bundle.project.official_contact_phone}
              </span>
            )}
            {bundle.project.official_contact_email && (
              <span className="inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#18b892]" />
                {bundle.project.official_contact_email}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleRequestCallback}
          className="px-4 h-9 rounded-[9px] bg-[#22372a] hover:bg-[#192a20] text-white text-xs font-semibold cursor-pointer"
        >
          Request Official Callback
        </button>
      </div>

      {/* Live Project Team & Compulsory Leadership Chat Directory */}
      <section className="rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.09em] text-[#18b892]">
              Real-Time Project Messaging
            </p>
            <h2 className="text-base font-bold text-[#1d231e] mt-0.5">
              Chat with Assigned Project Team &amp; Company Leadership
            </h2>
            <p className="text-xs text-[#646b65] mt-0.5">
              Start a real-time thread tied strictly to <strong className="text-[#1d231e]">{bundle.project.name}</strong>. Management / CEO, Executive Director, and Admin remain directly reachable alongside your assigned team.
            </p>
          </div>
          {optionalChat?.canUseChat && (
            <button
              type="button"
              onClick={() => optionalChat.openWidget()}
              className="px-3.5 h-9 rounded-[9px] border border-[#22372a] text-[#22372a] hover:bg-[#f4faf6] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#18b892]" />
              <span>Open Live Chat Inbox</span>
            </button>
          )}
        </div>

        {loadingLiveContacts ? (
          <div className="py-6 text-center text-xs text-[#646b65]">Loading project contacts...</div>
        ) : liveContacts.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[#e5e7dd] p-4 text-xs text-[#646b65]">
            Project team messaging contacts will appear once migration <span className="font-mono">20261210000004_global_live_chat_and_communication_centre.sql</span> is active and project staff are linked.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {liveContacts.map((contact) => {
              const isOnline = optionalChat?.onlineUserIds.has(contact.user_id) || false;
              const isBusy = startingLiveChatId === contact.user_id;
              return (
                <button
                  key={`${contact.project_id}-${contact.user_id}`}
                  type="button"
                  disabled={isBusy || !optionalChat?.canUseChat}
                  onClick={() => void handleLaunchProjectLiveChat(contact)}
                  className="p-3.5 rounded-[14px] border border-[#e5e7dd] hover:border-[#18b892] bg-[#fcfcf9] hover:bg-[#f4faf6] text-left flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <div className="relative shrink-0">
                    <div className="w-10 h-10 rounded-full bg-[#22372a] text-white text-xs font-bold flex items-center justify-center">
                      {getInitials(contact.full_name)}
                    </div>
                    <span
                      className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                        isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                      }`}
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-[#1d231e] truncate">{contact.full_name}</p>
                    <p className="text-[11px] font-medium text-[#149f7e] truncate">
                      {contact.is_compulsory_leadership ? contact.role_name : contact.project_role || contact.role_name}
                    </p>
                    <p className="text-[10.5px] text-[#646b65] mt-0.5">
                      {isBusy ? 'Opening chat...' : isOnline ? 'Online · Message now' : 'Offline · Send message'}
                    </p>
                  </div>
                  <MessageSquare className="w-4 h-4 text-[#18b892] shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Official Message Composer + Log */}
        <section className="xl:col-span-7 rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-5">
          <h2 className="text-base font-bold text-[#1d231e]">Official Communication Log</h2>

          <form onSubmit={handleSendMessage} className="space-y-3 rounded-[14px] border border-[#e5e7dd] bg-[#fcfcf9] p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                  Official Channel
                </label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as ClientProjectMessage['channel'])}
                  className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs bg-white"
                >
                  {CHANNEL_OPTIONS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <p className="text-[11px] text-[#646b65]">
                  Every message is timestamped and preserved as part of the project record.
                </p>
              </div>
            </div>

            <textarea
              rows={3}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write an official project note or question..."
              className="w-full p-3 rounded-[9px] border border-[#d6d9ce] bg-white text-xs"
            />

            <EvidenceUploader
              projectId={bundle.project.id}
              category="official-message"
              uploadedByName={actorName}
              items={msgFiles}
              onChange={setMsgFiles}
              label="Attach Reference File / Photo"
            />

            <button
              type="submit"
              disabled={sendingMsg}
              className="px-4 h-9 rounded-[9px] bg-[#22372a] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingMsg ? 'Logging...' : 'Send & Log Message'}</span>
            </button>
          </form>

          {extended.messages.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#646b65] border border-dashed border-[#e5e7dd] rounded-[12px]">
              No project messages logged yet.
            </div>
          ) : (
            <div className="space-y-3">
              {extended.messages.map((m) => (
                <div
                  key={m.id}
                  className={`p-4 rounded-[14px] border ${
                    m.is_official_staff_message
                      ? 'border-[#c8e0d2] bg-[#f4faf6]'
                      : 'border-[#e5e7dd] bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#1d231e]">
                      {m.sender_name}
                      {m.sender_role_title ? ` · ${m.sender_role_title}` : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      <StatusText label={m.channel} tone={m.is_official_staff_message ? 'emerald' : 'slate'} />
                      <span className="text-[#646b65]">{formatDateTime(m.created_at)}</span>
                    </div>
                  </div>
                  <p className="text-xs text-[#2f3731] mt-2 whitespace-pre-line">{m.body}</p>
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="mt-2">
                      <EvidenceMediaGallery items={m.attachments} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Virtual Walkthrough Scheduler */}
        <section className="xl:col-span-5 rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#18b892]" />
            <h2 className="text-base font-bold text-[#1d231e]">Request Virtual Site Walkthrough</h2>
          </div>

          <form onSubmit={handleRequestWalkthrough} className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                Preferred Date &amp; Time
              </label>
              <input
                type="datetime-local"
                required
                value={visitDatetime}
                onChange={(e) => setVisitDatetime(e.target.value)}
                className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                Your Timezone
              </label>
              <select
                value={visitTz}
                onChange={(e) => setVisitTz(e.target.value)}
                className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs bg-white"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            {previewIso && (
              <div className="rounded-[10px] border border-[#e5e7dd] bg-[#f8f8f4] p-3 text-[11px] space-y-1">
                <p className="font-semibold text-[#1d231e] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#18b892]" />
                  <span>Dual Timezone Confirmation</span>
                </p>
                <p className="text-[#4c564f]">
                  Site (Nigeria WAT): <strong>{formatTimeInZone(previewIso, 'Africa/Lagos')}</strong>
                </p>
                <p className="text-[#4c564f]">
                  Your Zone: <strong>{formatTimeInZone(previewIso, visitTz)}</strong>
                </p>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                Walkthrough Focus / Areas to Inspect
              </label>
              <textarea
                rows={3}
                required
                value={visitAgenda}
                onChange={(e) => setVisitAgenda(e.target.value)}
                placeholder="e.g., Inspect living room matte coat under daylight & verify wet areas..."
                className="w-full p-3 rounded-[9px] border border-[#d6d9ce] text-xs"
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-[10px] border border-[#e5e7dd] bg-[#f8f8f4] cursor-pointer">
              <input
                type="checkbox"
                checked={recordingConsent}
                onChange={(e) => setRecordingConsent(e.target.checked)}
                className="mt-0.5 rounded border-[#cdd4c4] text-[#18b892]"
              />
              <span className="text-[11px] text-[#4c564f]">
                I consent to Davejoe Interiors recording a walkthrough summary clip for the project archive (optional).
              </span>
            </label>

            <button
              type="submit"
              disabled={submittingVisit}
              className="w-full h-10 rounded-[10px] bg-[#22372a] hover:bg-[#192a20] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {submittingVisit ? 'Submitting Request...' : 'Request Walkthrough Slot'}
            </button>
          </form>

          {extended.walkthroughs.length > 0 && (
            <div className="pt-3 border-t border-[#e5e7dd] space-y-2.5">
              <p className="text-xs font-bold text-[#1d231e]">Scheduled &amp; Requested Visits</p>
              {extended.walkthroughs.map((w) => (
                <div
                  key={w.id}
                  className="p-3 rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#1d231e]">{w.visit_ref}</span>
                    <StatusText
                      label={w.status.toUpperCase()}
                      tone={w.status === 'confirmed' || w.status === 'completed' ? 'emerald' : 'amber'}
                    />
                  </div>
                  <p className="text-[#2f3731] font-medium">{w.agenda}</p>
                  <p className="text-[11px] text-[#646b65]">
                    Site: {formatTimeInZone(w.scheduled_for, 'Africa/Lagos')} · Yours:{' '}
                    {formatTimeInZone(w.scheduled_for, w.client_timezone || clientTz)}
                  </p>
                  {w.confirmation_notes && (
                    <p className="text-[11px] text-[#149f7e]">{w.confirmation_notes}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

// ==============================================================================
// 3. COORDINATION HUB — RFIs & SITE INSTRUCTIONS
// ==============================================================================
export const PortalCoordinationView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, dashboardProfile, userId, actorName, onRefresh, onSuccess, onError } = ctx;
  const cap = dashboardProfile.capabilities;

  const [answeringRfi, setAnsweringRfi] = useState<ProjectRfiRecord | null>(null);
  const [rfiResponse, setRfiResponse] = useState('');
  const [savingRfi, setSavingRfi] = useState(false);

  const [showInstructionModal, setShowInstructionModal] = useState(false);
  const [siArea, setSiArea] = useState('');
  const [siType, setSiType] = useState<ProjectSiteInstructionRecord['instruction_type']>(
    isCommercialDeliveryModel(bundle.project.project_delivery_model)
      ? 'Main-contractor instruction'
      : 'Client instruction'
  );
  const [siTitle, setSiTitle] = useState('');
  const [siBody, setSiBody] = useState('');
  const [siIssuer, setSiIssuer] = useState(actorName);
  const [siFiles, setSiFiles] = useState<MediaEvidenceItem[]>([]);
  const [savingSi, setSavingSi] = useState(false);

  const canCoordinate = !cap.isReadOnly;

  const handleSubmitRfiResponse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!answeringRfi) return;
    setSavingRfi(true);
    try {
      await ClientPortalWorkflowService.respondToRfi({
        rfiId: answeringRfi.id,
        responseNotes: rfiResponse,
        respondedByName: actorName,
        userId,
      });
      setAnsweringRfi(null);
      setRfiResponse('');
      await onRefresh();
      onSuccess(`Clarification recorded on ${answeringRfi.rfi_ref}. Commercial variations remain strictly separate.`);
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to record RFI response.'));
    } finally {
      setSavingRfi(false);
    }
  };

  const handleLogInstruction = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSi(true);
    try {
      await ClientPortalWorkflowService.logSiteInstruction({
        projectId: bundle.project.id,
        areaLabel: siArea,
        instructionType: siType,
        title: siTitle,
        body: siBody,
        issuerName: siIssuer || actorName,
        loggedByName: actorName,
        userId,
        attachments: siFiles,
      });
      setShowInstructionModal(false);
      setSiArea('');
      setSiTitle('');
      setSiBody('');
      setSiFiles([]);
      await onRefresh();
      onSuccess('Site instruction logged for Davejoe technical review.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to log site instruction.'));
    } finally {
      setSavingSi(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e]">
            RFIs &amp; Site Instructions
          </h1>
          <p className="text-sm text-[#646b65] mt-1">
            Formal technical requests for information and controlled site instructions.
          </p>
        </div>
        {canCoordinate && (
          <button
            type="button"
            onClick={() => setShowInstructionModal(true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] bg-[#22372a] hover:bg-[#192a20] text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Log Site Instruction</span>
          </button>
        )}
      </div>

      {/* Mandatory Boundary Notice */}
      <div className="rounded-[14px] border border-[#e5d5ba] bg-[#f7efe1] p-4 flex items-start gap-2.5 text-xs text-[#69481d]">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#805b2a]" />
        <p>
          <strong>Strict Governance Separation:</strong> Responding to a technical RFI or logging a site instruction never automatically creates or approves a paid variation. Any cost or schedule impact must pass through the 10-stage Variation workflow.
        </p>
      </div>

      {/* RFIs Register */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-[#1d231e] flex items-center gap-2">
          <Compass className="w-4 h-4 text-[#18b892]" />
          <span>Requests for Information (RFIs)</span>
        </h2>

        {extended.rfis.length === 0 ? (
          <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center text-xs text-[#646b65]">
            No technical RFIs logged on this project.
          </div>
        ) : (
          <div className="space-y-3">
            {extended.rfis.map((rfi) => (
              <div
                key={rfi.id}
                className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-[#646b65]">
                      {rfi.rfi_ref} · {rfi.area_label}
                      {rfi.drawing_ref ? ` · Drawing ${rfi.drawing_ref}` : ''}
                    </p>
                    <h3 className="text-base font-bold text-[#1d231e] mt-0.5">{rfi.title}</h3>
                  </div>
                  <StatusText
                    label={rfi.status.toUpperCase()}
                    tone={rfi.status === 'open' ? 'amber' : 'emerald'}
                  />
                </div>
                <p className="text-xs text-[#2f3731] whitespace-pre-line">{rfi.question}</p>
                {rfi.schedule_impact && (
                  <p className="text-[11px] text-[#805b2a]">Schedule note: {rfi.schedule_impact}</p>
                )}

                {rfi.response_notes ? (
                  <div className="rounded-[12px] border border-[#c8e0d2] bg-[#f4faf6] p-3.5 text-xs space-y-1">
                    <p className="font-bold text-[#22372a]">Recorded Clarification</p>
                    <p className="text-[#2f3731]">{rfi.response_notes}</p>
                    <p className="text-[11px] text-[#646b65]">
                      By {rfi.responded_by_name || 'Authorized Contact'} · {formatDateTime(rfi.responded_at)}
                    </p>
                  </div>
                ) : (
                  rfi.status === 'open' &&
                  canCoordinate && (
                    <button
                      type="button"
                      onClick={() => {
                        setAnsweringRfi(rfi);
                        setRfiResponse('');
                      }}
                      className="px-3.5 h-8 rounded-[8px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer"
                    >
                      Provide Technical Answer
                    </button>
                  )
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Site Instructions Register */}
      <section className="space-y-3 pt-2">
        <h2 className="text-base font-bold text-[#1d231e]">Site Instructions Register</h2>
        {extended.siteInstructions.length === 0 ? (
          <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center text-xs text-[#646b65]">
            No site instructions recorded yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {extended.siteInstructions.map((si) => (
              <div
                key={si.id}
                className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-mono text-[#646b65]">
                      {si.instruction_ref} · {si.area_label}
                    </p>
                    <h3 className="text-sm font-bold text-[#1d231e] mt-0.5">{si.title}</h3>
                  </div>
                  <StatusText
                    label={si.status.replace(/_/g, ' ').toUpperCase()}
                    tone={si.status === 'released_for_work' ? 'emerald' : 'amber'}
                  />
                </div>
                <p className="text-[11px] font-semibold text-[#18b892]">{si.instruction_type}</p>
                <p className="text-xs text-[#2f3731]">{si.body}</p>
                <p className="text-[11px] text-[#646b65]">
                  Issued by {si.issuer_name} · Logged {formatShortDate(si.created_at)}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Answer RFI Modal */}
      {answeringRfi && (
        <div
          className="fixed inset-0 z-50 bg-[#17201a]/55 flex items-center justify-center p-4"
          onClick={() => setAnsweringRfi(null)}
        >
          <form
            onSubmit={handleSubmitRfiResponse}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[18px] max-w-lg w-full p-6 space-y-4 border border-[#e5e7dd] shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-['Playfair_Display',Georgia,serif] text-xl font-medium text-[#1d231e]">
                Answer {answeringRfi.rfi_ref}
              </h3>
              <button
                type="button"
                onClick={() => setAnsweringRfi(null)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#4c564f] bg-[#f8f8f4] p-3 rounded-[10px] border border-[#e5e7dd]">
              {answeringRfi.question}
            </p>
            <textarea
              rows={4}
              required
              value={rfiResponse}
              onChange={(e) => setRfiResponse(e.target.value)}
              placeholder="Enter technical clarification (does not approve paid variations)..."
              className="w-full p-3 rounded-[9px] border border-[#d6d9ce] text-xs"
            />
            <button
              type="submit"
              disabled={savingRfi}
              className="w-full h-10 rounded-[10px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingRfi ? 'Submitting Answer...' : 'Submit Technical Clarification'}
            </button>
          </form>
        </div>
      )}

      {/* Log Site Instruction Modal */}
      {showInstructionModal && (
        <div
          className="fixed inset-0 z-50 bg-[#17201a]/55 flex items-center justify-center p-4"
          onClick={() => setShowInstructionModal(false)}
        >
          <form
            onSubmit={handleLogInstruction}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[18px] max-w-lg w-full p-6 space-y-4 border border-[#e5e7dd] shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-['Playfair_Display',Georgia,serif] text-xl font-medium text-[#1d231e]">
                Log Site Instruction
              </h3>
              <button
                type="button"
                onClick={() => setShowInstructionModal(false)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                  Instruction Type
                </label>
                <select
                  value={siType}
                  onChange={(e) =>
                    setSiType(e.target.value as ProjectSiteInstructionRecord['instruction_type'])
                  }
                  className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs bg-white"
                >
                  <option value="Client instruction">Client instruction</option>
                  <option value="Main-contractor instruction">Main-contractor instruction</option>
                  <option value="Site clarification">Site clarification</option>
                  <option value="Approved variation">Approved variation</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                  Area / Floor
                </label>
                <input
                  type="text"
                  required
                  value={siArea}
                  onChange={(e) => setSiArea(e.target.value)}
                  placeholder="e.g., Floor 2 Reception"
                  className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                Instruction Title
              </label>
              <input
                type="text"
                required
                value={siTitle}
                onChange={(e) => setSiTitle(e.target.value)}
                className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                Issued By
              </label>
              <input
                type="text"
                required
                value={siIssuer}
                onChange={(e) => setSiIssuer(e.target.value)}
                className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                Instruction Details
              </label>
              <textarea
                rows={3}
                required
                value={siBody}
                onChange={(e) => setSiBody(e.target.value)}
                className="w-full p-3 rounded-[9px] border border-[#d6d9ce] text-xs"
              />
            </div>

            <EvidenceUploader
              projectId={bundle.project.id}
              category="site-instruction"
              uploadedByName={actorName}
              items={siFiles}
              onChange={setSiFiles}
              label="Attach Marked Drawing / Reference"
            />

            <button
              type="submit"
              disabled={savingSi}
              className="w-full h-10 rounded-[10px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingSi ? 'Saving Instruction...' : 'Log Site Instruction'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

// ==============================================================================
// 4. AREA COMPLETIONS, SUBSEQUENT TRADE RELEASES, DAMAGE & CONTRACTUAL HANDOVER
// ==============================================================================
export const PortalCompletionsHandoverView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, dashboardProfile, userId, actorName, onRefresh, onSuccess, onError } = ctx;
  const cap = dashboardProfile.capabilities;
  const gov = computeMobilisationView(bundle, extended);

  const [areaComments, setAreaComments] = useState<Record<string, string>>({});
  const [damageResponses, setDamageResponses] = useState<Record<string, string>>({});
  const [handoverNotes, setHandoverNotes] = useState('');
  const [handoverConfirmed, setHandoverConfirmed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAckArea = async (completionId: string, decision: 'acknowledged' | 'rejected') => {
    setBusyId(completionId);
    try {
      await ClientPortalService.clientAcknowledgeAreaCompletion({
        completionId,
        decision,
        userId,
        acknowledgerName: actorName,
        comments: areaComments[completionId],
      });
      await onRefresh();
      onSuccess(
        decision === 'acknowledged'
          ? 'Area completion acknowledged cleanly.'
          : 'Condition concern recorded on area completion record.'
      );
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to record area completion response.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDamageResponse = async (incidentId: string) => {
    const text = (damageResponses[incidentId] || '').trim();
    if (!text) {
      onError('Enter your response note before submitting.');
      return;
    }
    setBusyId(incidentId);
    try {
      await ClientPortalService.recordExternalDamageResponse({
        incidentId,
        responseText: text,
        userId,
      });
      setDamageResponses((prev) => ({ ...prev, [incidentId]: '' }));
      await onRefresh();
      onSuccess('Response recorded on subsequent damage register.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit damage incident response.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptHandover = async () => {
    setBusyId('handover');
    try {
      await ClientPortalWorkflowService.acceptProjectHandoverPack({
        projectId: bundle.project.id,
        notes: handoverNotes,
        confirmed: handoverConfirmed,
      });
      await onRefresh();
      onSuccess('Contractual project handover pack formally accepted and signed.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to complete contractual handover sign-off.'));
    } finally {
      setBusyId(null);
    }
  };

  const canSignHandover = cap.canAcknowledgeCompletions || cap.canApproveQuotations || cap.isAuthorizedSignatory;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e]">
          Area Completions &amp; Handover Governance
        </h1>
        <p className="text-sm text-[#646b65] mt-1">
          Four strictly separated verification stages per area, subsequent trade releases, damage accountability, and contractual handover sign-off.
        </p>
      </div>

      {/* Contractual Handover Pack & Final Account Boundary Card */}
      <section className="rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.09em] text-[#18b892]">
              Project-Level Contractual Handover Pack
            </p>
            <h2 className="font-['Playfair_Display',Georgia,serif] text-xl font-medium text-[#1d231e] mt-0.5">
              Completion Pack &amp; Final Account Status
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusText
              label={`Handover Pack: ${gov.handover_pack_status.toUpperCase()}`}
              tone={
                gov.handover_pack_status === 'signed'
                  ? 'emerald'
                  : gov.handover_pack_status === 'issued'
                    ? 'amber'
                    : 'slate'
              }
            />
            {gov.final_account_status && bundle.financialSummary.permitted && (
              <StatusText
                label={`Final Account: ${gov.final_account_status.replace(/_/g, ' ').toUpperCase()}`}
                tone={gov.final_account_status === 'final_account_closed' ? 'emerald' : 'slate'}
              />
            )}
          </div>
        </div>

        <p className="text-xs text-[#4c564f]">
          <strong>Important Distinction:</strong> Releasing an area early for plumbers, electricians, or joiners (<em>Area Released for Subsequent Trades</em>) records Davejoe’s verified condition prior to handover to other trades — it does <strong>not</strong> constitute final contractual project handover or close the final financial account.
        </p>

        {gov.handover_pack_status === 'signed' ? (
          <div className="rounded-[12px] border border-[#c8e0d2] bg-[#f4faf6] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-bold text-[#22372a]">
                Formally Signed by {gov.handover_pack_signed_by_name || actorName}
              </p>
              <p className="text-[#4c564f]">
                Signed on {formatDateTime(gov.handover_pack_signed_at)}
                {gov.handover_pack_signed_notes ? ` · Notes: ${gov.handover_pack_signed_notes}` : ''}
              </p>
            </div>
            <CheckCircle2 className="w-5 h-5 text-[#18b892]" />
          </div>
        ) : gov.handover_pack_status === 'issued' ? (
          canSignHandover ? (
            <div className="rounded-[14px] border border-[#e5d5ba] bg-[#f7efe1] p-4 space-y-3">
              <p className="text-xs font-bold text-[#69481d]">
                Completion Pack Issued for Contractual Sign-Off
              </p>
              {gov.handover_pack_issued_notes && (
                <p className="text-xs text-[#69481d]">{gov.handover_pack_issued_notes}</p>
              )}
              <textarea
                rows={2}
                value={handoverNotes}
                onChange={(e) => setHandoverNotes(e.target.value)}
                placeholder="Optional handover acceptance notes..."
                className="w-full p-2.5 rounded-[9px] border border-[#e5d5ba] bg-white text-xs"
              />
              <label className="flex items-start gap-2 text-xs text-[#69481d] cursor-pointer">
                <input
                  type="checkbox"
                  checked={handoverConfirmed}
                  onChange={(e) => setHandoverConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-[#805b2a] text-[#18b892]"
                />
                <span>
                  I confirm that I am authorized to formally accept contractual project handover for{' '}
                  <strong>{bundle.project.name}</strong>.
                </span>
              </label>
              <button
                type="button"
                disabled={busyId === 'handover' || !handoverConfirmed}
                onClick={handleAcceptHandover}
                className="px-4 h-9 rounded-[9px] bg-[#22372a] hover:bg-[#192a20] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyId === 'handover' ? 'Signing Handover Pack...' : 'Sign & Accept Contractual Handover'}
              </button>
            </div>
          ) : (
            <div className="rounded-[12px] border border-[#e5e7dd] bg-[#f8f8f4] p-3 text-xs text-[#646b65]">
              Completion Pack is issued and awaiting signature by an authorized signatory.
            </div>
          )
        ) : (
          <div className="rounded-[12px] border border-[#e5e7dd] bg-[#f8f8f4] p-3 text-xs text-[#646b65]">
            Completion Pack is currently in <strong>Preparing</strong> state while verified areas and snag closures finalize.
          </div>
        )}
      </section>

      {/* Area Completion Records — 4 Strictly Separated Stages */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[#1d231e] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#18b892]" />
          <span>Area Completion Records (4-Stage Governance)</span>
        </h2>

        {bundle.areaCompletions.length === 0 ? (
          <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center text-xs text-[#646b65]">
            No area completion records published yet.
          </div>
        ) : (
          <div className="space-y-4">
            {bundle.areaCompletions.map((area) => {
              const badge = computeAreaStageLabel(area);
              const allMedia = [
                ...(area.completion_photos || []),
                ...(area.completion_videos || []),
              ];
              return (
                <div
                  key={area.id}
                  className="rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-mono text-[#646b65]">
                        {area.completion_ref} · {formatShortDate(area.completion_date)}
                      </p>
                      <h3 className="text-lg font-bold text-[#1d231e] mt-0.5">
                        {area.area_location}
                      </h3>
                      <p className="text-xs text-[#4c564f] mt-0.5">{area.work_performed}</p>
                    </div>
                    <StatusText label={badge.label} tone={badge.tone} />
                  </div>

                  {/* Strict 4-Stage Separation Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                    <div className="rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] p-3 text-xs space-y-1">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#646b65]">
                        1. Site Report
                      </p>
                      <p className="font-semibold text-[#1d231e]">
                        {area.site_supervisor_name || 'Site Supervisor'}
                      </p>
                      <p className="text-[11px] text-[#646b65]">
                        {area.quantity_completed
                          ? `${area.quantity_completed} ${area.unit_of_measure || 'units'}`
                          : formatShortDate(area.completion_date)}
                      </p>
                    </div>

                    <div className="rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] p-3 text-xs space-y-1">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#646b65]">
                        2. Technical QC Verification
                      </p>
                      <p className="font-semibold text-[#1d231e]">
                        Outcome: {area.qc_outcome.replace(/_/g, ' ').toUpperCase()}
                      </p>
                      <p className="text-[11px] text-[#646b65]">
                        {area.qc_inspector_name || 'Technical QC'} · Snags: {area.qc_snag_status.replace(/_/g, ' ')}
                      </p>
                    </div>

                    <div className="rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] p-3 text-xs space-y-1">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#646b65]">
                        3. Client Condition Ack.
                      </p>
                      <p className="font-semibold text-[#1d231e]">
                        {area.client_acknowledgement_status.replace(/_/g, ' ').toUpperCase()}
                      </p>
                      <p className="text-[11px] text-[#646b65]">
                        {area.client_acknowledged_by_name
                          ? `${area.client_acknowledged_by_name} (${formatShortDate(area.client_acknowledged_at)})`
                          : 'Awaiting client condition check'}
                      </p>
                    </div>

                    <div className="rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] p-3 text-xs space-y-1">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#646b65]">
                        4. Trade Release vs Handover
                      </p>
                      <p className="font-semibold text-[#1d231e]">
                        {area.formal_handover_occurred
                          ? 'Formally Handed Over'
                          : area.area_released
                            ? 'Released for Other Trades'
                            : 'Not Released Yet'}
                      </p>
                      <p className="text-[11px] text-[#646b65]">
                        {area.receiving_representative
                          ? `Received by ${area.receiving_representative}`
                          : area.release_label || AREA_RELEASE_STANDARD_LABEL}
                      </p>
                    </div>
                  </div>

                  {area.area_released && (
                    <div className="rounded-[12px] border border-[#c8e0d2] bg-[#f4faf6] p-3.5 text-xs space-y-1">
                      <p className="font-bold text-[#22372a]">
                        {area.release_label || AREA_RELEASE_STANDARD_LABEL}
                      </p>
                      {area.condition_at_release && (
                        <p className="text-[#2f3731]">Condition at release: {area.condition_at_release}</p>
                      )}
                      {area.protection_measures && (
                        <p className="text-[#4c564f]">Protection noted: {area.protection_measures}</p>
                      )}
                    </div>
                  )}

                  {allMedia.length > 0 && <EvidenceMediaGallery items={allMedia} />}

                  {area.client_acknowledgement_status === 'pending' && cap.canAcknowledgeCompletions && (
                    <div className="pt-3 border-t border-[#e5e7dd] space-y-2.5">
                      <input
                        type="text"
                        value={areaComments[area.id] || ''}
                        onChange={(e) =>
                          setAreaComments((prev) => ({ ...prev, [area.id]: e.target.value }))
                        }
                        placeholder="Optional condition observations before acknowledging..."
                        className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyId === area.id}
                          onClick={() => handleAckArea(area.id, 'acknowledged')}
                          className="px-4 h-9 rounded-[9px] bg-[#22372a] hover:bg-[#192a20] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Acknowledge Completed Condition
                        </button>
                        <button
                          type="button"
                          disabled={busyId === area.id}
                          onClick={() => handleAckArea(area.id, 'rejected')}
                          className="px-4 h-9 rounded-[9px] border border-[#e3c7c3] bg-[#fdf5f4] text-[#883e35] text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Flag Condition Concern
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Subsequent Damage & Rework Accountability Register */}
      <section className="space-y-4 pt-2">
        <h2 className="text-base font-bold text-[#1d231e]">
          Subsequent Damage &amp; Rework Accountability
        </h2>
        {bundle.damageIncidents.length === 0 ? (
          <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-6 text-center text-xs text-[#646b65]">
            No post-release damage incidents recorded on this project.
          </div>
        ) : (
          <div className="space-y-3">
            {bundle.damageIncidents.map((inc) => {
              const linkedCompletion = bundle.areaCompletions.find(
                (a) => a.id === inc.area_completion_id
              );
              return (
                <div
                  key={inc.id}
                  className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-mono text-[#646b65]">
                        {inc.incident_ref} · Discovered {formatShortDate(inc.discovered_date)}
                        {linkedCompletion
                          ? ` · Baseline Completion: ${linkedCompletion.completion_ref}`
                          : ''}
                      </p>
                      <h3 className="text-base font-bold text-[#1d231e] mt-0.5">
                        {inc.area_location}
                      </h3>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <StatusText
                        label={inc.liability_status.replace(/_/g, ' ').toUpperCase()}
                        tone={inc.liability_status === 'davejoe_rectification' ? 'emerald' : 'amber'}
                      />
                      <StatusText
                        label={inc.resolution_status.replace(/_/g, ' ').toUpperCase()}
                        tone={inc.resolution_status === 'resolved' || inc.resolution_status === 'closed' ? 'emerald' : 'slate'}
                      />
                    </div>
                  </div>

                  <p className="text-xs text-[#2f3731]">{inc.description}</p>
                  <p className="text-[11px] text-[#646b65]">
                    Classification:{' '}
                    <strong>
                      {REWORK_CLASSIFICATION_LABELS[inc.rework_classification] ||
                        inc.rework_classification}
                    </strong>
                    {inc.is_chargeable && bundle.financialSummary.permitted && inc.estimated_cost_impact
                      ? ` · Est. Impact: ${formatCurrency(inc.estimated_cost_impact, bundle.financialSummary.currency)}`
                      : ''}
                  </p>

                  {linkedCompletion && linkedCompletion.completion_photos?.length > 0 && (
                    <div className="rounded-[10px] border border-[#e5e7dd] bg-[#f8f8f4] p-3">
                      <p className="text-[11px] font-semibold text-[#4c564f]">
                        Baseline Condition Evidence ({linkedCompletion.completion_ref})
                      </p>
                      <EvidenceMediaGallery items={linkedCompletion.completion_photos.slice(0, 3)} />
                    </div>
                  )}

                  {inc.damage_media && inc.damage_media.length > 0 && (
                    <EvidenceMediaGallery items={inc.damage_media} />
                  )}

                  {inc.external_response ? (
                    <div className="rounded-[10px] border border-[#c8e0d2] bg-[#f4faf6] p-3 text-xs">
                      <span className="font-semibold text-[#22372a]">Your Recorded Response: </span>
                      <span>{inc.external_response}</span>
                    </div>
                  ) : (
                    cap.canRespondDamage && (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-[#e5e7dd]">
                        <input
                          type="text"
                          value={damageResponses[inc.id] || ''}
                          onChange={(e) =>
                            setDamageResponses((prev) => ({ ...prev, [inc.id]: e.target.value }))
                          }
                          placeholder="Record external response or contractor accountability note..."
                          className="flex-1 min-w-[220px] h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
                        />
                        <button
                          type="button"
                          disabled={busyId === inc.id}
                          onClick={() => handleDamageResponse(inc.id)}
                          className="px-4 h-9 rounded-[9px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Submit Response
                        </button>
                      </div>
                    )
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

// ==============================================================================
// 5. AFTERCARE, CARE GUIDE, POST-HANDOVER FEEDBACK & REFERRALS
// ==============================================================================
export const PortalAftercareCareView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, activeAccess, userId, actorName, onRefresh, onSuccess, onError } = ctx;
  const gov = computeMobilisationView(bundle, extended);
  const handoverSigned = gov.handover_pack_status === 'signed';

  // Aftercare request state
  const [acSubject, setAcSubject] = useState('');
  const [acDesc, setAcDesc] = useState('');
  const [acFiles, setAcFiles] = useState<MediaEvidenceItem[]>([]);
  const [savingAc, setSavingAc] = useState(false);

  // Feedback state — publish_consent STRICTLY unchecked by default
  const [rating, setRating] = useState(5);
  const [fbComments, setFbComments] = useState('');
  const [publishConsent, setPublishConsent] = useState(false);
  const [savingFb, setSavingFb] = useState(false);

  // Referral state
  const [refName, setRefName] = useState('');
  const [refService, setRefService] = useState('Residential Painting & Interior Finishes');
  const [refNotes, setRefNotes] = useState('');
  const [savingRef, setSavingRef] = useState(false);

  // Linked new project enquiry
  const [npName, setNpName] = useState('');
  const [npLocation, setNpLocation] = useState('');
  const [npType, setNpType] = useState('Residential Renovation');
  const [npScope, setNpScope] = useState('');
  const [savingNp, setSavingNp] = useState(false);

  const aftercareTickets = useMemo(
    () => bundle.requestsComplaints.filter((t) => t.category === 'request_aftercare'),
    [bundle.requestsComplaints]
  );

  const handleSubmitAftercare = async (e: React.FormEvent) => {
    e.preventDefault();
    const clientId = activeAccess?.client_id || bundle.project.client_id;
    if (!clientId) return;
    setSavingAc(true);
    try {
      await ClientPortalService.createRequestOrComplaint({
        record_kind: 'request',
        project_id: bundle.project.id,
        client_id: clientId,
        category: 'request_aftercare',
        subject: acSubject,
        description: acDesc,
        priority: 'normal',
        attachments: acFiles,
        submitted_by_user_id: userId,
        submitted_by_contact_id: activeAccess?.client_contact_id || null,
        submitted_by_name: actorName,
      });
      setAcSubject('');
      setAcDesc('');
      setAcFiles([]);
      await onRefresh();
      onSuccess('Aftercare support request logged cleanly.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit aftercare request.'));
    } finally {
      setSavingAc(false);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    const clientId = activeAccess?.client_id || bundle.project.client_id;
    if (!clientId) return;
    setSavingFb(true);
    try {
      await ClientPortalWorkflowService.submitPostHandoverFeedback({
        projectId: bundle.project.id,
        clientId,
        rating,
        comments: fbComments,
        publishConsent,
      });
      setFbComments('');
      setPublishConsent(false);
      await onRefresh();
      onSuccess('Thank you! Your post-handover feedback has been recorded.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit feedback.'));
    } finally {
      setSavingFb(false);
    }
  };

  const handleSubmitReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    const clientId = activeAccess?.client_id || bundle.project.client_id;
    if (!clientId) return;
    setSavingRef(true);
    try {
      await ClientPortalWorkflowService.submitReferral({
        projectId: bundle.project.id,
        clientId,
        referredName: refName,
        serviceInterest: refService,
        notes: refNotes,
        userId,
        actorName,
      });
      setRefName('');
      setRefNotes('');
      await onRefresh();
      onSuccess('Referral recorded. Thank you for recommending Davejoe Interiors.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit referral.'));
    } finally {
      setSavingRef(false);
    }
  };

  const handleNewProjectEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    const clientId = activeAccess?.client_id || bundle.project.client_id;
    if (!clientId) return;
    setSavingNp(true);
    try {
      await ClientPortalWorkflowService.submitLinkedNewProjectEnquiry({
        projectId: bundle.project.id,
        clientId,
        userId,
        contactId: activeAccess?.client_contact_id,
        actorName,
        projectName: npName,
        location: npLocation,
        projectType: npType,
        scopeSummary: npScope,
      });
      setNpName('');
      setNpLocation('');
      setNpScope('');
      await onRefresh();
      onSuccess('New project enquiry linked to your account.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit new project enquiry.'));
    } finally {
      setSavingNp(false);
    }
  };

  const handleDownloadCareGuide = () => {
    const specsHtml = bundle.specifications
      .filter((s) => s.status === 'approved')
      .map(
        (s) =>
          `<tr><td>${escapeHtmlText(s.area_label)}</td><td>${escapeHtmlText(s.material_product)}</td><td>${escapeHtmlText(s.colour_name || s.colour_code || '—')}</td><td>${escapeHtmlText(s.finish_type || '—')}</td></tr>`
      )
      .join('');

    downloadPrintableHtmlDocument(
      `${bundle.project.project_code}-care-and-maintenance-guide.html`,
      `Care & Maintenance Guide · ${bundle.project.name}`,
      `${bundle.project.project_code} · Official Davejoe Interiors Surface Care Record`,
      `<div class="box"><strong>General Surface Care Rules</strong><ul>
        <li>Allow 14 days for fresh architectural emulsions to reach full washability curing.</li>
        <li>Clean interior matte &amp; silk surfaces gently with a damp soft microfibre cloth and mild pH-neutral soap — avoid bleach or abrasive pads.</li>
        <li>Inspect silicone joints and exterior masonry seals annually after heavy rainy seasons.</li>
      </ul></div>
      <h2>Approved Finish Schedule</h2>
      <table><thead><tr><th>Area</th><th>Product</th><th>Colour</th><th>Finish</th></tr></thead><tbody>${specsHtml || '<tr><td colspan="4">Approved colour schedules will appear here once locked.</td></tr>'}</tbody></table>`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e]">
            Aftercare, Maintenance &amp; Feedback
          </h1>
          <p className="text-sm text-[#646b65] mt-1">
            Surface care specifications, snag support, voluntary post-handover feedback, and client referrals.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadCareGuide}
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#18b892]" />
          <span>Download Care &amp; Maintenance Guide</span>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Aftercare Request & History */}
        <section className="xl:col-span-6 rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-[#1d231e] flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-[#18b892]" />
            <span>Request Aftercare / Touch-Up Support</span>
          </h2>

          <form onSubmit={handleSubmitAftercare} className="space-y-3">
            <input
              type="text"
              required
              value={acSubject}
              onChange={(e) => setAcSubject(e.target.value)}
              placeholder="Area or aftercare issue..."
              className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
            />
            <textarea
              rows={3}
              required
              value={acDesc}
              onChange={(e) => setAcDesc(e.target.value)}
              placeholder="Describe the surface touch-up or post-completion support needed..."
              className="w-full p-3 rounded-[9px] border border-[#d6d9ce] text-xs"
            />
            <EvidenceUploader
              projectId={bundle.project.id}
              category="aftercare-support"
              uploadedByName={actorName}
              items={acFiles}
              onChange={setAcFiles}
              label="Attach Surface Photo"
            />
            <button
              type="submit"
              disabled={savingAc}
              className="px-4 h-9 rounded-[9px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingAc ? 'Submitting...' : 'Submit Aftercare Request'}
            </button>
          </form>

          {aftercareTickets.length > 0 && (
            <div className="pt-3 border-t border-[#e5e7dd] space-y-2">
              <p className="text-xs font-bold text-[#1d231e]">Recent Aftercare Requests</p>
              {aftercareTickets.map((t) => (
                <div key={t.id} className="p-3 rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] text-xs flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#1d231e]">{t.subject}</p>
                    <p className="text-[11px] font-mono text-[#646b65]">{t.reference_no}</p>
                  </div>
                  <StatusText label={t.status.replace(/_/g, ' ').toUpperCase()} tone={t.status === 'resolved' ? 'emerald' : 'amber'} />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Voluntary Post-Handover Feedback */}
        <section className="xl:col-span-6 rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-[#1d231e] flex items-center gap-2">
            <Star className="w-4 h-4 text-[#18b892]" />
            <span>Post-Handover Client Review</span>
          </h2>

          {!handoverSigned ? (
            <div className="rounded-[12px] border border-[#e5e7dd] bg-[#f8f8f4] p-4 text-xs text-[#646b65]">
              Post-handover client feedback unlocks once the project’s <strong>Contractual Completion Pack</strong> is formally signed.
            </div>
          ) : (
            <form onSubmit={handleSubmitFeedback} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                  Overall Experience Rating (1–5)
                </label>
                <div className="flex gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRating(n)}
                      className={`w-9 h-9 rounded-[9px] border text-xs font-bold cursor-pointer ${
                        rating >= n
                          ? 'bg-[#22372a] text-white border-[#22372a]'
                          : 'bg-white text-[#646b65] border-[#e5e7dd]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                rows={3}
                required
                value={fbComments}
                onChange={(e) => setFbComments(e.target.value)}
                placeholder="Share what worked well and where Davejoe Interiors can improve..."
                className="w-full p-3 rounded-[9px] border border-[#d6d9ce] text-xs"
              />

              <label className="flex items-start gap-2.5 p-3 rounded-[10px] border border-[#e5e7dd] bg-[#f8f8f4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishConsent}
                  onChange={(e) => setPublishConsent(e.target.checked)}
                  className="mt-0.5 rounded border-[#cdd4c4] text-[#18b892]"
                />
                <span className="text-[11px] text-[#4c564f]">
                  <strong>Optional Testimonial Consent:</strong> Yes, Davejoe Interiors may reference this review publicly. Leave unchecked to keep feedback internal only.
                </span>
              </label>

              <button
                type="submit"
                disabled={savingFb}
                className="px-4 h-9 rounded-[9px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingFb ? 'Recording...' : 'Submit Feedback'}
              </button>
            </form>
          )}

          {extended.feedback.length > 0 && (
            <div className="pt-3 border-t border-[#e5e7dd] space-y-2">
              {extended.feedback.map((f) => (
                <div key={f.id} className="p-3 rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#1d231e]">{f.rating}/5 ★ · {f.feedback_ref}</span>
                    <StatusText
                      label={f.publish_consent ? 'Public Consent Given' : 'Internal Only'}
                      tone={f.publish_consent ? 'emerald' : 'slate'}
                    />
                  </div>
                  <p className="text-[#2f3731]">{f.comments}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Referrals & Linked New Project Enquiry */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-[#1d231e] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#18b892]" />
            <span>Refer a Client or Partner</span>
          </h2>
          <form onSubmit={handleSubmitReferral} className="space-y-3">
            <input
              type="text"
              required
              value={refName}
              onChange={(e) => setRefName(e.target.value)}
              placeholder="Name or company being referred..."
              className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
            />
            <input
              type="text"
              required
              value={refService}
              onChange={(e) => setRefService(e.target.value)}
              placeholder="Service interest..."
              className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
            />
            <textarea
              rows={2}
              value={refNotes}
              onChange={(e) => setRefNotes(e.target.value)}
              placeholder="Optional introduction note or contact preference..."
              className="w-full p-2.5 rounded-[9px] border border-[#d6d9ce] text-xs"
            />
            <button
              type="submit"
              disabled={savingRef}
              className="px-4 h-9 rounded-[9px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingRef ? 'Saving...' : 'Submit Referral'}
            </button>
          </form>
        </section>

        <section className="rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-[#1d231e]">Request Another Project Quote</h2>
          <form onSubmit={handleNewProjectEnquiry} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={npName}
                onChange={(e) => setNpName(e.target.value)}
                placeholder="New project name"
                className="h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
              />
              <input
                type="text"
                required
                value={npLocation}
                onChange={(e) => setNpLocation(e.target.value)}
                placeholder="Location"
                className="h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
              />
            </div>
            <select
              value={npType}
              onChange={(e) => setNpType(e.target.value)}
              className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs bg-white"
            >
              <option value="Residential Renovation">Residential Renovation</option>
              <option value="New Build Finishing">New Build Finishing</option>
              <option value="Commercial / Corporate Fit-Out">Commercial / Corporate Fit-Out</option>
              <option value="Main-Contractor Subcontract Package">Main-Contractor Subcontract Package</option>
            </select>
            <textarea
              rows={2}
              required
              value={npScope}
              onChange={(e) => setNpScope(e.target.value)}
              placeholder="Brief scope summary..."
              className="w-full p-2.5 rounded-[9px] border border-[#d6d9ce] text-xs"
            />
            <button
              type="submit"
              disabled={savingNp}
              className="px-4 h-9 rounded-[9px] border border-[#22372a] text-[#22372a] hover:bg-[#edf2e8] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingNp ? 'Submitting...' : 'Submit Linked Enquiry'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};

// ==============================================================================
// 6. FILES & RECORDS ARCHIVE (PERMISSION-FILTERED)
// ==============================================================================
export const PortalFilesRecordsView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, dashboardProfile } = ctx;
  const cap = dashboardProfile.capabilities;

  const [typeFilter, setTypeFilter] = useState<'all' | 'commercial' | 'technical' | 'attachments'>('all');

  const records = useMemo(() => {
    const items: { id: string; group: 'commercial' | 'technical' | 'attachments'; ref: string; title: string; date: string; status: string }[] = [];

    if (cap.canViewCommercial) {
      bundle.quotations
        .filter((q) => !cap.hideSubcontractPricing || !q.is_subcontract_confidential)
        .forEach((q) => {
          items.push({
            id: `q-${q.id}`,
            group: 'commercial',
            ref: `${q.reference_no} v${q.version_number}`,
            title: q.title,
            date: q.issued_at || q.created_at,
            status: q.status.replace(/_/g, ' '),
          });
        });
    }

    bundle.specifications.forEach((s) => {
      items.push({
        id: `s-${s.id}`,
        group: 'technical',
        ref: `${s.spec_code} v${s.version_number}`,
        title: `${s.area_label} — ${s.material_product}`,
        date: s.created_at,
        status: s.status.replace(/_/g, ' '),
      });
    });

    bundle.weeklySummaries
      .filter((w) => w.status === 'released')
      .forEach((w) => {
        items.push({
          id: `w-${w.id}`,
          group: 'technical',
          ref: 'WEEKLY',
          title: w.summary_title,
          date: w.released_at || w.week_end_date,
          status: 'Released',
        });
      });

    if (cap.canViewFinancials) {
      extended.invoices.forEach((i) => {
        items.push({
          id: `inv-${i.id}`,
          group: 'commercial',
          ref: i.invoice_ref,
          title: `${i.title} (${formatCurrency(i.amount, i.currency)})`,
          date: i.created_at,
          status: i.stage_label,
        });
      });
    }

    return items.filter((i) => (typeFilter === 'all' ? true : i.group === typeFilter));
  }, [bundle, extended, cap, typeFilter]);

  const attachedMedia = useMemo(() => {
    const list: MediaEvidenceItem[] = [];
    bundle.specifications.forEach((s) => list.push(...(s.attachments || [])));
    bundle.areaCompletions.forEach((a) => {
      list.push(...(a.completion_photos || []), ...(a.completion_videos || []));
    });
    if (cap.canViewFinancials) {
      extended.payments.forEach((p) => list.push(...(p.evidence_media || [])));
    }
    return list;
  }, [bundle, extended, cap.canViewFinancials]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e]">
            Files &amp; Project Records
          </h1>
          <p className="text-sm text-[#646b65] mt-1">
            Official permission-filtered archive of technical specifications, weekly summaries, and authorized commercial records.
          </p>
        </div>
        <div className="flex gap-1.5">
          {(
            [
              ['all', 'All Records'],
              ...(cap.canViewCommercial || cap.canViewFinancials ? ([['commercial', 'Commercial']] as const) : []),
              ['technical', 'Technical'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTypeFilter(key as typeof typeFilter)}
              className={`px-3 py-1.5 rounded-[9px] text-xs font-semibold border cursor-pointer ${
                typeFilter === key
                  ? 'bg-[#22372a] text-white border-[#22372a]'
                  : 'bg-white text-[#4c564f] border-[#e5e7dd]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-[18px] border border-[#e5e7dd] bg-white overflow-hidden">
        {records.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#646b65]">No project records available under this filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f8f8f4] border-b border-[#e5e7dd] text-[10.5px] uppercase tracking-wider text-[#646b65]">
                <tr>
                  <th className="px-5 py-3">Reference</th>
                  <th className="px-5 py-3">Record Title</th>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f1ea]">
                {records.map((r) => (
                  <tr key={r.id} className="hover:bg-[#fcfcf9]">
                    <td className="px-5 py-3 font-mono font-semibold text-[#1d231e] whitespace-nowrap">
                      {r.ref}
                    </td>
                    <td className="px-5 py-3 text-[#2f3731]">{r.title}</td>
                    <td className="px-5 py-3 text-[#646b65] whitespace-nowrap">
                      {formatShortDate(r.date)}
                    </td>
                    <td className="px-5 py-3">
                      <StatusText label={r.status.toUpperCase()} tone="slate" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {attachedMedia.length > 0 && (
        <section className="rounded-[18px] border border-[#e5e7dd] bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#1d231e] flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-[#18b892]" />
            <span>Authorized Attachment Files (Signed Private Storage)</span>
          </h2>
          <EvidenceMediaGallery items={attachedMedia} />
        </section>
      )}
    </div>
  );
};

// ==============================================================================
// 7. TEAM, AUTHORITY MATRIX & COMMUNICATION PREFERENCES
// ==============================================================================
export const PortalTeamAuthorityView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const {
    bundle,
    activeAccess,
    dashboardProfile,
    effectiveAuthority,
    clientAccount,
    actorName,
    actorEmail,
    onRefresh,
    onSuccess,
    onError,
  } = ctx;
  const cap = dashboardProfile.capabilities;

  const [timezone, setTimezone] = useState(
    activeAccess?.contact?.timezone || clientAccount?.timezone || 'Africa/Lagos'
  );
  const [preferredChannel, setPreferredChannel] = useState<ClientProjectMessage['channel']>(
    (activeAccess?.contact?.preferred_channel as ClientProjectMessage['channel']) ||
      (clientAccount?.preferred_channel as ClientProjectMessage['channel']) ||
      'Portal'
  );
  const [notifyTime, setNotifyTime] = useState(
    activeAccess?.contact?.preferred_notify_time || '09:00'
  );
  const [weeklySummaryOptIn, setWeeklySummaryOptIn] = useState(
    activeAccess?.contact?.weekly_summary_opt_in !== false
  );
  const [marketingOptIn, setMarketingOptIn] = useState(
    Boolean(activeAccess?.contact?.marketing_opt_in)
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await ClientPortalWorkflowService.updateMyCommunicationPreferences({
        timezone,
        preferredChannel,
        notifyTime,
        weeklySummaryOptIn,
        marketingOptIn,
      });
      await onRefresh();
      onSuccess('Communication preferences saved.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to save communication preferences.'));
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e]">
          People, Authority &amp; Preferences
        </h1>
        <p className="text-sm text-[#646b65] mt-1">
          Your client organization profile, effective project authority limits, delegated mandates, and notification preferences.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Account & Authority Matrix */}
        <section className="xl:col-span-7 space-y-5">
          <div className="rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-3">
            <h2 className="text-base font-bold text-[#1d231e] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#18b892]" />
              <span>Account &amp; Designation Profile</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-[10px] bg-[#fcfcf9] border border-[#e5e7dd]">
                <p className="text-[11px] text-[#646b65]">Client Organization / Account</p>
                <p className="font-bold text-[#1d231e] mt-0.5">
                  {clientAccount?.company_name || clientAccount?.name || 'Registered Client'}
                </p>
                {clientAccount?.account_type && (
                  <p className="text-[11px] text-[#646b65]">
                    {ACCOUNT_TYPE_LABELS[clientAccount.account_type]}
                  </p>
                )}
              </div>
              <div className="p-3 rounded-[10px] bg-[#fcfcf9] border border-[#e5e7dd]">
                <p className="text-[11px] text-[#646b65]">Signed-In Representative</p>
                <p className="font-bold text-[#1d231e] mt-0.5">{actorName}</p>
                <p className="text-[11px] text-[#646b65]">{actorEmail}</p>
              </div>
              <div className="p-3 rounded-[10px] bg-[#fcfcf9] border border-[#e5e7dd]">
                <p className="text-[11px] text-[#646b65]">Role &amp; Authority Level</p>
                <p className="font-bold text-[#1d231e] mt-0.5">
                  {dashboardProfile.designationLabel}
                </p>
                <p className="text-[11px] text-[#646b65]">
                  Level {dashboardProfile.authorityLevel} ·{' '}
                  {AUTHORITY_LEVEL_LABELS[dashboardProfile.authorityLevel] || 'Project Access'}
                </p>
              </div>
              <div className="p-3 rounded-[10px] bg-[#fcfcf9] border border-[#e5e7dd]">
                <p className="text-[11px] text-[#646b65]">Official Davejoe Representative</p>
                <p className="font-bold text-[#1d231e] mt-0.5">
                  {bundle.project.official_contact_name || 'Davejoe Management Desk'}
                </p>
                <p className="text-[11px] text-[#646b65]">
                  {bundle.project.official_contact_phone || bundle.project.official_contact_email || 'Verified portal channel'}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-3">
            <h2 className="text-base font-bold text-[#1d231e] flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#18b892]" />
              <span>Effective Project Authority Matrix</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {(
                [
                  ['Commercial & Quotations', cap.canViewCommercial],
                  ['Approve Quotations / POs', cap.canApproveQuotations],
                  ['Approve Finish Specifications', cap.canApproveSpecifications],
                  ['Approve Variations / Scope Changes', cap.canApproveVariations],
                  ['Acknowledge Area Completions', cap.canAcknowledgeCompletions],
                  ['View Financials & Invoices', cap.canViewFinancials],
                  ['Approve Payments / Certify Claims', cap.canApprovePayments],
                  ['Submit Requests & Escalations', cap.canSubmitRequestsComplaints],
                ] as const
              ).map(([label, permitted]) => (
                <div
                  key={label}
                  className="flex items-center justify-between p-2.5 rounded-[10px] border border-[#e5e7dd] bg-[#fcfcf9]"
                >
                  <span className="text-[#2f3731] font-medium">{label}</span>
                  <StatusText label={permitted ? 'PERMITTED' : 'NO'} tone={permitted ? 'emerald' : 'slate'} />
                </div>
              ))}
            </div>

            {effectiveAuthority && effectiveAuthority.activeDelegationsReceived.length > 0 && (
              <div className="rounded-[12px] border border-[#c8e0d2] bg-[#f4faf6] p-3.5 text-xs space-y-1">
                <p className="font-bold text-[#22372a]">Active Delegations Received</p>
                {effectiveAuthority.activeDelegationsReceived.map((d) => (
                  <p key={d.id} className="text-[#2f3731]">
                    From {d.delegator?.full_name || 'Signatory'} until {formatShortDate(d.ends_at)} ·{' '}
                    {d.reason}
                  </p>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Communication Preferences */}
        <section className="xl:col-span-5 rounded-[18px] border border-[#e5e7dd] bg-white p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-[#1d231e]">Communication Preferences</h2>
          <form onSubmit={handleSavePrefs} className="space-y-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                Your Display Timezone
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs bg-white"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                Preferred Update Channel
              </label>
              <select
                value={preferredChannel}
                onChange={(e) => setPreferredChannel(e.target.value as ClientProjectMessage['channel'])}
                className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs bg-white"
              >
                {CHANNEL_OPTIONS.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#4c564f] mb-1">
                Preferred Notification Time
              </label>
              <input
                type="time"
                value={notifyTime}
                onChange={(e) => setNotifyTime(e.target.value)}
                className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-[10px] border border-[#e5e7dd] bg-[#f8f8f4] cursor-pointer">
              <input
                type="checkbox"
                checked={weeklySummaryOptIn}
                onChange={(e) => setWeeklySummaryOptIn(e.target.checked)}
                className="mt-0.5 rounded border-[#cdd4c4] text-[#18b892]"
              />
              <span className="text-[11px] text-[#4c564f]">
                Receive released Weekly Project Summaries automatically when published by management.
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-[10px] border border-[#e5e7dd] bg-[#f8f8f4] cursor-pointer">
              <input
                type="checkbox"
                checked={marketingOptIn}
                onChange={(e) => setMarketingOptIn(e.target.checked)}
                className="mt-0.5 rounded border-[#cdd4c4] text-[#18b892]"
              />
              <span className="text-[11px] text-[#4c564f]">
                Receive occasional Davejoe Interiors seasonal design &amp; finish showcases (optional).
              </span>
            </label>

            <button
              type="submit"
              disabled={savingPrefs}
              className="w-full h-10 rounded-[10px] bg-[#22372a] hover:bg-[#192a20] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingPrefs ? 'Saving Preferences...' : 'Save Communication Preferences'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};

// ==============================================================================
// 8. PROFILE & PREFERENCES QUICK MODAL
// ==============================================================================
export const PortalAccountPreferencesModal: React.FC<{
  open: boolean;
  onClose: () => void;
  ctx: PortalCommonContext;
}> = ({ open, onClose, ctx }) => {
  if (!open) return null;
  const { actorName, actorEmail, dashboardProfile, onNavigate } = ctx;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#17201a]/55 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-[18px] max-w-md w-full p-6 space-y-4 border border-[#e5e7dd] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.09em] text-[#18b892]">
              Active Portal Session
            </p>
            <h3 className="font-['Playfair_Display',Georgia,serif] text-xl font-medium text-[#1d231e] mt-0.5">
              {actorName}
            </h3>
            <p className="text-xs text-[#646b65]">{actorEmail}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-[12px] border border-[#e5e7dd] bg-[#f8f8f4] p-3.5 text-xs space-y-1">
          <p className="font-bold text-[#1d231e]">{dashboardProfile.designationLabel}</p>
          <p className="text-[#4c564f]">{dashboardProfile.subtitle}</p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate('team');
            }}
            className="flex-1 h-9 rounded-[9px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer"
          >
            Open People &amp; Preferences
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-9 rounded-[9px] border border-[#d6d9ce] text-xs font-semibold text-[#4c564f] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
