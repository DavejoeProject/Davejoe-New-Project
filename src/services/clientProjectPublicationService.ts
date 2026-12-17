import { supabase } from '../lib/supabase';

export type ClientPublicationSourceType =
  | 'project_overview' | 'project_task' | 'work_package' | 'progress_update'
  | 'specification' | 'prework_inspection' | 'area_completion' | 'quotation'
  | 'variation' | 'rfi' | 'site_instruction' | 'weekly_summary';

export type ClientPublicationSection =
  | 'overview' | 'work_packages' | 'brief' | 'schedule' | 'verified_evidence'
  | 'quotations' | 'prework' | 'progress' | 'completions' | 'variations'
  | 'coordination' | 'files' | 'messages';

export type ClientPublicationAudience = 'all_authorized_clients' | 'selected_contacts';
export type ClientPublicationResponseType =
  | 'minute' | 'comment' | 'acknowledge_receipt' | 'request_clarification'
  | 'submit_requested_action' | 'staff_reply';

export interface PublishableProjectItem {
  source_type: ClientPublicationSourceType;
  source_record_id: string;
  source_reference: string;
  title: string;
  summary: string;
  portal_section: ClientPublicationSection;
  source_status: string;
  client_visible: boolean;
  already_published: boolean;
}

export interface ClientProjectPublication {
  id: string;
  project_id: string;
  client_id: string;
  work_package_id: string | null;
  source_type: ClientPublicationSourceType;
  source_record_id: string;
  portal_section: ClientPublicationSection;
  source_reference: string | null;
  client_facing_title: string;
  summary: string;
  details: string;
  attachments: Array<Record<string, unknown>>;
  audience_scope: ClientPublicationAudience;
  target_contact_ids: string[];
  requires_action: boolean;
  action_label: string | null;
  action_due_at: string | null;
  publication_status: 'published' | 'withdrawn';
  published_by: string | null;
  published_by_name: string;
  published_at: string;
  withdrawn_at: string | null;
  withdrawn_reason: string | null;
}

export interface ClientProjectPublicationResponse {
  id: string;
  publication_id: string;
  project_id: string;
  client_id: string;
  response_type: ClientPublicationResponseType;
  actor_side: 'client' | 'staff';
  actor_user_id: string | null;
  actor_contact_id: string | null;
  actor_name: string;
  body: string;
  attachments: Array<Record<string, unknown>>;
  created_at: string;
}

export const ClientProjectPublicationService = {
  async getPublishableItems(projectId: string): Promise<PublishableProjectItem[]> {
    const { data, error } = await supabase.rpc('get_client_publishable_project_items', { p_project_id: projectId });
    if (error) throw new Error(error.message || 'Unable to load project records for publication.');
    return (data || []) as PublishableProjectItem[];
  },
  async getPublishedItems(projectId: string): Promise<ClientProjectPublication[]> {
    const { data, error } = await supabase.from('client_project_publications')
      .select('*').eq('project_id', projectId).eq('publication_status', 'published')
      .order('published_at', { ascending: false });
    if (error) throw new Error(error.message || 'Unable to load shared project updates.');
    return (data || []) as ClientProjectPublication[];
  },
  async getResponses(publicationIds: string[]): Promise<ClientProjectPublicationResponse[]> {
    if (!publicationIds.length) return [];
    const { data, error } = await supabase.from('client_project_publication_responses')
      .select('*').in('publication_id', publicationIds).order('created_at', { ascending: true });
    if (error) throw new Error(error.message || 'Unable to load project minutes and comments.');
    return (data || []) as ClientProjectPublicationResponse[];
  },
  async publishItem(input: {
    projectId: string; sourceType: ClientPublicationSourceType; sourceRecordId: string;
    workPackageId?: string | null; portalSection: ClientPublicationSection; title: string;
    summary?: string; details?: string; audienceScope?: ClientPublicationAudience;
    targetContactIds?: string[]; requiresAction?: boolean; actionLabel?: string | null;
    actionDueAt?: string | null; publishedByName: string;
  }): Promise<ClientProjectPublication> {
    return this.publish({
      projectId: input.projectId, sourceType: input.sourceType, sourceRecordId: input.sourceRecordId,
      workPackageId: input.workPackageId, portalSection: input.portalSection, title: input.title,
      summary: input.summary, details: input.details, audienceScope: input.audienceScope,
      targetContactIds: input.targetContactIds, requiresAction: input.requiresAction,
      actionLabel: input.actionLabel, actionDueAt: input.actionDueAt, publishedByName: input.publishedByName,
    });
  },
  async withdrawItem(publicationId: string, reason: string): Promise<ClientProjectPublication> {
    return this.withdraw(publicationId, reason);
  },
  async publish(input: {
    projectId: string; sourceType: ClientPublicationSourceType; sourceRecordId: string;
    workPackageId?: string | null; portalSection: ClientPublicationSection; title: string;
    summary: string; details: string; audienceScope: ClientPublicationAudience;
    targetContactIds: string[]; requiresAction: boolean; actionLabel?: string | null;
    actionDueAt?: string | null; publishedByName: string;
  }): Promise<ClientProjectPublication> {
    const { data, error } = await supabase.rpc('publish_client_project_item', {
      p_project_id: input.projectId, p_source_type: input.sourceType,
      p_source_record_id: input.sourceRecordId, p_work_package_id: input.workPackageId || null,
      p_portal_section: input.portalSection, p_client_facing_title: input.title.trim(),
      p_summary: input.summary.trim(), p_details: input.details.trim(), p_attachments: [],
      p_audience_scope: input.audienceScope, p_target_contact_ids: input.targetContactIds,
      p_requires_action: input.requiresAction, p_action_label: input.actionLabel || null,
      p_action_due_at: input.actionDueAt || null, p_published_by_name: input.publishedByName,
    });
    if (error) throw new Error(error.message || 'Unable to publish this project update.');
    return data as ClientProjectPublication;
  },
  async withdraw(publicationId: string, reason: string): Promise<ClientProjectPublication> {
    const { data, error } = await supabase.rpc('withdraw_client_project_publication', {
      p_publication_id: publicationId, p_reason: reason.trim() || null,
    });
    if (error) throw new Error(error.message || 'Unable to withdraw this publication.');
    return data as ClientProjectPublication;
  },
  async respond(input: {
    publicationId: string; responseType: ClientPublicationResponseType; body?: string; actorName?: string;
  }): Promise<ClientProjectPublicationResponse> {
    const { data, error } = await supabase.rpc('respond_to_client_project_publication', {
      p_publication_id: input.publicationId, p_response_type: input.responseType,
      p_body: input.body || '', p_attachments: [], p_actor_name: input.actorName || null,
    });
    if (error) throw new Error(error.message || 'Unable to record this project response.');
    return data as ClientProjectPublicationResponse;
  },
};
