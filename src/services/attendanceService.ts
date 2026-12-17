import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { ensureValidSession } from '../lib/authSession';
import { formatNigerianDate } from './materialsService';
import { AuthService } from './authService';

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'half_day' | 'excused';

export const ALL_ATTENDANCE_STATUSES: AttendanceStatus[] = [
  'present',
  'absent',
  'late',
  'half_day',
  'excused',
];

export const ATTENDANCE_STATUS_CONFIG: Record<
  AttendanceStatus,
  { label: string; badgeClasses: string; dotClasses: string }
> = {
  present: {
    label: 'Present',
    badgeClasses: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClasses: 'bg-[#18b892]',
  },
  late: {
    label: 'Late',
    badgeClasses: 'bg-amber-50 text-amber-700 border-amber-200',
    dotClasses: 'bg-amber-500',
  },
  half_day: {
    label: 'Half Day',
    badgeClasses: 'bg-sky-50 text-sky-700 border-sky-200',
    dotClasses: 'bg-sky-500',
  },
  excused: {
    label: 'Excused',
    badgeClasses: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    dotClasses: 'bg-indigo-500',
  },
  absent: {
    label: 'Absent',
    badgeClasses: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClasses: 'bg-rose-500',
  },
};

export interface AttendanceRecordItem {
  id: string;
  attendance_date: string;
  status: AttendanceStatus;
  recorded_by: string | null;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
  updated_at: string | null;
  project_id: string;
  workforce_member_id: string;
  clock_in_time: string | null;
  clock_out_time: string | null;
  is_clocked_out: boolean;
  projects?: {
    id: string;
    name: string;
    project_code: string;
  } | null;
  workforce_members?: {
    id: string;
    workforce_code: string;
    trade: string;
    status: string;
    profiles?: {
      id: string;
      display_name: string | null;
      first_name: string | null;
      last_name: string | null;
      avatar_url: string | null;
      email?: string | null;
    } | null;
  } | null;
}

export interface AttendanceSummaryMetrics {
  totalExpected: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  halfDayCount: number;
  excusedCount: number;
  currentlyOnSiteCount: number;
  clockedOutCount: number;
}

export interface AttendanceFilterParams {
  date?: string;
  startDate?: string;
  endDate?: string;
  projectId?: string;
  projectIds?: string[];
  workforceMemberId?: string;
  status?: string;
  search?: string;
}

/**
 * Returns today's ISO date string (YYYY-MM-DD) in West Africa Time / Nigerian local context
 */
export function getNigerianTodayIso(): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
      return formatted;
    }
  } catch {
    // Fallback to browser local date
  }
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Formats time from ISO timestamp
 */
export function formatTimeFromIso(iso: string | null | undefined): string {
  if (!iso) return '--:--';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '--:--';
    return d.toLocaleTimeString('en-NG', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '--:--';
  }
}

export class AttendanceService {
  /**
   * Authoritative project authorization check for attendance management.
   */
  private static async isProjectAuthorizedForUser(userId: string, projectId: string): Promise<boolean> {
    try {
      const { session } = await ensureValidSession();
      if (!session?.user || session.user.id !== userId || !projectId) return false;
      const { data, error } = await supabase.rpc('auth_is_assigned_to_project', {
        p_project_id: projectId,
        p_user_id: session.user.id,
      });
      if (error) return false;
      return data === true;
    } catch {
      return false;
    }
  }

  /**
   * Transforms raw attendance database row
   */

    /**
   * Transforms raw attendance database row with derived clock-in and clock-out times
   */
  private static transformRow(row: any): AttendanceRecordItem {
    const clockInAt = row.clock_in_at || row.actual_resumption_at || null;
    const clockOutAt = row.clock_out_at || null;
    return {
      id: row.id,
      attendance_date: row.attendance_date,
      status: row.status as AttendanceStatus,
      recorded_by: row.recorded_by,
      latitude: row.latitude != null ? Number(row.latitude) : null,
      longitude: row.longitude != null ? Number(row.longitude) : null,
      created_at: row.created_at,
      updated_at: row.updated_at,
      project_id: row.project_id,
      workforce_member_id: row.workforce_member_id,
      clock_in_time: clockInAt,
      clock_out_time: clockOutAt,
      is_clocked_out: Boolean(clockOutAt),
      projects: row.projects || null,
      workforce_members: row.workforce_members || null,
    };
  }

  /**
   * Fetches today's attendance records
   */

    /**
   * Fetches today's attendance records
   */
  static async getTodayAttendance(filter?: AttendanceFilterParams): Promise<{
    records: AttendanceRecordItem[];
    metrics: AttendanceSummaryMetrics;
    error: string | null;
  }> {
    const today = getNigerianTodayIso();
    return this.getAttendanceRegister({ ...filter, date: today });
  }

  /**
   * Comprehensive attendance register query with optional filters
   */
  static async getAttendanceRegister(filter?: AttendanceFilterParams): Promise<{
    records: AttendanceRecordItem[];
    metrics: AttendanceSummaryMetrics;
    error: string | null;
  }> {
    const emptyMetrics: AttendanceSummaryMetrics = {
      totalExpected: 0,
      presentCount: 0,
      lateCount: 0,
      absentCount: 0,
      halfDayCount: 0,
      excusedCount: 0,
      currentlyOnSiteCount: 0,
      clockedOutCount: 0,
    };

    if (!isSupabaseConfigured) {
      return { records: [], metrics: emptyMetrics, error: 'Database connection is not configured.' };
    }

    try {
      await ensureValidSession();

      let query = supabase
        .from('attendance_records')
        .select(`
          id,
          attendance_date,
          status,
          recorded_by,
          latitude,
          longitude,
          created_at,
          updated_at,
          clock_in_at,
          clock_out_at,
          actual_resumption_at,
          actual_hours,
          evidence_reference,
          project_id,
          workforce_member_id,
          projects:project_id (
            id,
            name,
            project_code
          ),
          workforce_members:workforce_member_id (
            id,
            workforce_code,
            trade,
            status,
            profiles:profiles!workforce_members_profile_id_fkey (
              id,
              display_name,
              first_name,
              last_name,
              avatar_url,
              email
            )
          )
        `)
        .order('attendance_date', { ascending: false })
        .order('created_at', { ascending: false });

      if (filter?.date && filter.date.trim()) {
        query = query.eq('attendance_date', filter.date.trim());
      }
      if (filter?.startDate) {
        query = query.gte('attendance_date', filter.startDate);
      }
      if (filter?.endDate) {
        query = query.lte('attendance_date', filter.endDate);
      }
      if (filter?.projectIds && filter.projectIds.length > 0) {
        query = query.in('project_id', filter.projectIds);
      } else if (filter?.projectId && filter.projectId !== 'all') {
        query = query.eq('project_id', filter.projectId);
      }
      if (filter?.workforceMemberId && filter.workforceMemberId !== 'all') {
        query = query.eq('workforce_member_id', filter.workforceMemberId);
      }
      if (filter?.status && filter.status !== 'all') {
        query = query.eq('status', filter.status);
      }

      const { data, error } = await query;
      if (error) {
        return { records: [], metrics: emptyMetrics, error: error.message };
      }

      let records = (data || []).map(this.transformRow);

      // Search filter across worker name, code, trade, project
      if (filter?.search && filter.search.trim()) {
        const term = filter.search.trim().toLowerCase();
        records = records.filter((r) => {
          const prof = r.workforce_members?.profiles;
          const name = (
            prof?.display_name ||
            `${prof?.first_name || ''} ${prof?.last_name || ''}`
          ).toLowerCase();
          const code = (r.workforce_members?.workforce_code || '').toLowerCase();
          const trade = (r.workforce_members?.trade || '').toLowerCase();
          const projName = (r.projects?.name || '').toLowerCase();
          const projCode = (r.projects?.project_code || '').toLowerCase();

          return (
            name.includes(term) ||
            code.includes(term) ||
            trade.includes(term) ||
            projName.includes(term) ||
            projCode.includes(term)
          );
        });
      }

      // Calculate live summary metrics
      let presentCount = 0;
      let lateCount = 0;
      let absentCount = 0;
      let halfDayCount = 0;
      let excusedCount = 0;
      let clockedOutCount = 0;
      let currentlyOnSiteCount = 0;

      for (const r of records) {
        if (r.status === 'present') presentCount++;
        else if (r.status === 'late') lateCount++;
        else if (r.status === 'absent') absentCount++;
        else if (r.status === 'half_day') halfDayCount++;
        else if (r.status === 'excused') excusedCount++;

        if (r.is_clocked_out) {
          clockedOutCount++;
        } else if (r.status === 'present' || r.status === 'late') {
          currentlyOnSiteCount++;
        }
      }

      const metrics: AttendanceSummaryMetrics = {
        totalExpected: records.length,
        presentCount,
        lateCount,
        absentCount,
        halfDayCount,
        excusedCount,
        currentlyOnSiteCount,
        clockedOutCount,
      };

      return { records, metrics, error: null };
    } catch (err: any) {
      return {
        records: [],
        metrics: emptyMetrics,
        error: err instanceof Error ? err.message : 'Failed to query attendance register.',
      };
    }
  }

  /**
   * Clock in a worker (operational supervisor or worker self-clock)
   * Enforces project authorization, duplicate prevention, and authentic geolocation capture.
   */
  static async clockInWorker(params: {
    projectId: string;
    workforceMemberId: string;
    status?: AttendanceStatus;
    latitude?: number;
    longitude?: number;
  }): Promise<{ data: AttendanceRecordItem | null; error: string | null }> {
    if (!isSupabaseConfigured) return { data: null, error: 'Database is not configured.' };
    try {
      const { session } = await ensureValidSession();
      if (!session?.user) return { data: null, error: 'User session is not authenticated.' };
      if (!params.projectId) return { data: null, error: 'Choose a project first.' };
      if (!params.workforceMemberId) return { data: null, error: 'Choose a worker first.' };

      const hasGps = params.latitude != null && params.longitude != null
        && Number.isFinite(params.latitude) && Number.isFinite(params.longitude)
        && params.latitude >= -90 && params.latitude <= 90
        && params.longitude >= -180 && params.longitude <= 180;

      const { data, error } = await supabase.rpc('clock_in_workforce_member', {
        p_project_id: params.projectId,
        p_workforce_member_id: params.workforceMemberId,
        p_status: params.status || 'present',
        p_latitude: hasGps ? params.latitude : null,
        p_longitude: hasGps ? params.longitude : null,
      });

      if (error) return { data: null, error: error.message };
      const attendanceId = (data as any)?.attendance_id || (data as any)?.id;
      if (!attendanceId) return { data: null, error: 'Attendance was recorded but the server did not return its record ID. Refresh the register.' };
      return this.getAttendanceById(attendanceId);
    } catch (err: any) {
      return { data: null, error: err instanceof Error ? err.message : 'Failed to clock in worker.' };
    }
  }

  /**
   * Clock out worker: uses the server clock and project-scoped supervisor authorization.
   */

    /**
   * Clock out worker: records departure timestamp and calculates actual hours worked.
   * Rejects invalid or negative work durations and unassigned project mutations.
   */
  static async clockOutWorker(attendanceRecordId: string): Promise<{ success: boolean; error: string | null }> {
    if (!isSupabaseConfigured) return { success: false, error: 'Database is not configured.' };
    if (!attendanceRecordId) return { success: false, error: 'Attendance record ID is required.' };

    try {
      const { session } = await ensureValidSession();
      if (!session?.user) return { success: false, error: 'User session is not authenticated.' };
      const { data, error } = await supabase.rpc('clock_out_attendance', {
        p_attendance_record_id: attendanceRecordId,
      });
      if (error) return { success: false, error: error.message };
      return { success: Boolean((data as any)?.success), error: (data as any)?.success ? null : 'The server could not confirm the clock-out.' };
    } catch (err: any) {
      return { success: false, error: err instanceof Error ? err.message : 'Failed to clock out worker.' };
    }
  }

  /**
   * Manual attendance record
   */

    /**
   * Manual attendance record (for setting specific status, e.g. Absent, Excused, Half-Day)
   */
  static async recordAttendance(params: {
    projectId: string;
    workforceMemberId: string;
    attendanceDate: string;
    status: AttendanceStatus;
    latitude?: number;
    longitude?: number;
  }): Promise<{ data: AttendanceRecordItem | null; error: string | null }> {
    if (!isSupabaseConfigured) {
      return { data: null, error: 'Database is not configured.' };
    }

    try {
      const { session } = await ensureValidSession();
      if (!session?.user) {
        return { data: null, error: 'User session is not authenticated.' };
      }

      if (!params.projectId) return { data: null, error: 'Project is required.' };
      if (!params.workforceMemberId) return { data: null, error: 'Workforce member is required.' };
      if (!params.attendanceDate) return { data: null, error: 'Attendance date is required.' };

      // Authoritative project authorization check
      const isAuthorized = await this.isProjectAuthorizedForUser(session.user.id, params.projectId);
      if (!isAuthorized) {
        return { data: null, error: 'Access Denied: You are not an assigned supervisor for this project.' };
      }

      const dateStr = params.attendanceDate.trim();

      // Check existing record
      const { data: existing } = await supabase
        .from('attendance_records')
        .select('id')
        .eq('workforce_member_id', params.workforceMemberId)
        .eq('project_id', params.projectId)
        .eq('attendance_date', dateStr)
        .maybeSingle();

      if (existing) {
        // Update existing record
        const { data: updated, error: updErr } = await supabase
          .from('attendance_records')
          .update({
            status: params.status,
            recorded_by: session.user.id,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existing.id)
          .select(`
            id,
            attendance_date,
            status,
            recorded_by,
            latitude,
            longitude,
            created_at,
            updated_at,
            project_id,
            workforce_member_id,
            projects:project_id ( id, name, project_code ),
            workforce_members:workforce_member_id (
              id,
              workforce_code,
              trade,
              status,
              profiles:profiles!workforce_members_profile_id_fkey ( id, display_name, first_name, last_name )
            )
          `)
          .single();

        if (updErr) return { data: null, error: updErr.message };
        return { data: this.transformRow(updated), error: null };
      }

      // Insert new
      const hasGps =
        params.latitude != null &&
        !isNaN(params.latitude) &&
        params.longitude != null &&
        !isNaN(params.longitude) &&
        (params.latitude !== 0 || params.longitude !== 0);

      const payload: any = {
        project_id: params.projectId,
        workforce_member_id: params.workforceMemberId,
        attendance_date: dateStr,
        status: params.status,
        expected_hours: 8,
        evidence_type: hasGps ? 'gps' : 'manual',
        evidence_reference: 'manual_register_recorded',
        recorded_by: session.user.id,
      };

      if (hasGps) {
        payload.latitude = params.latitude;
        payload.longitude = params.longitude;
      }

      const { data: inserted, error: insErr } = await supabase
        .from('attendance_records')
        .insert(payload)
        .select(`
          id,
          attendance_date,
          status,
          recorded_by,
          latitude,
          longitude,
          created_at,
          updated_at,
          clock_in_at,
          clock_out_at,
          actual_resumption_at,
          actual_hours,
          evidence_reference,
          project_id,
          workforce_member_id,
          projects:project_id ( id, name, project_code ),
          workforce_members:workforce_member_id (
            id,
            workforce_code,
            trade,
            status,
            profiles:profiles!workforce_members_profile_id_fkey ( id, display_name, first_name, last_name )
          )
        `)
        .single();

      if (insErr) return { data: null, error: insErr.message };
      return { data: this.transformRow(inserted), error: null };
    } catch (err: any) {
      return {
        data: null,
        error: err instanceof Error ? err.message : 'Failed to record attendance.',
      };
    }
  }

  /**
   * Fetches single attendance record by ID
   */
  static async getAttendanceById(id: string): Promise<{ data: AttendanceRecordItem | null; error: string | null }> {
    if (!isSupabaseConfigured) {
      return { data: null, error: 'Database is not configured.' };
    }

    try {
      await ensureValidSession();
      const { data, error } = await supabase
        .from('attendance_records')
        .select(`
          id,
          attendance_date,
          status,
          recorded_by,
          latitude,
          longitude,
          created_at,
          updated_at,
          project_id,
          workforce_member_id,
          projects:project_id ( id, name, project_code ),
          workforce_members:workforce_member_id (
            id,
            workforce_code,
            trade,
            status,
            phone,
            emergency_contact_name,
            emergency_contact_phone,
            profiles:profiles!workforce_members_profile_id_fkey (
              id,
              display_name,
              first_name,
              last_name,
              avatar_url,
              email
            )
          )
        `)
        .eq('id', id)
        .single();

      if (error) return { data: null, error: error.message };
      return { data: this.transformRow(data), error: null };
    } catch (err: any) {
      return { data: null, error: err instanceof Error ? err.message : 'Failed to fetch attendance details.' };
    }
  }

  /**
   * Universal resolution of today's attendance status for any non-leadership user
   */
  static async getUserTodayAttendanceStatus(userId: string): Promise<{
    hasRecord: boolean;
    attendanceId: string | null;
    status: AttendanceStatus | 'not_recorded';
    clockInTime: string | null;
    clockOutTime: string | null;
    isClockedIn: boolean;
    isClockedOut: boolean;
    actualHours: number;
    projectName: string | null;
    projectId: string | null;
    error: string | null;
  }> {
    const fallback = {
      hasRecord: false,
      attendanceId: null,
      status: 'not_recorded' as const,
      clockInTime: null,
      clockOutTime: null,
      isClockedIn: false,
      isClockedOut: false,
      actualHours: 0,
      projectName: null,
      projectId: null,
      error: null,
    };
    if (!isSupabaseConfigured || !userId) return fallback;

    try {
      const { session } = await ensureValidSession();
      if (!session?.user || session.user.id !== userId) {
        return { ...fallback, error: 'Attendance status can only be read for the signed-in user.' };
      }
      const today = getNigerianTodayIso();
      const { data: workforceRows, error: workforceError } = await supabase
        .from('workforce_members')
        .select('id')
        .eq('profile_id', session.user.id);
      if (workforceError) return { ...fallback, error: workforceError.message };

      const workforceIds = (workforceRows || []).map((row: any) => row.id);
      let query = supabase
        .from('attendance_records')
        .select(`
          id, attendance_date, status, created_at, updated_at, actual_hours,
          clock_in_at, clock_out_at, actual_resumption_at, project_id,
          projects:project_id(id, name)
        `)
        .eq('attendance_date', today);

      if (workforceIds.length > 0) {
        query = query.in('workforce_member_id', workforceIds);
      } else {
        query = query.eq('recorded_by', session.user.id);
      }

      const { data, error } = await query.order('created_at', { ascending: false }).limit(1);
      if (error) return { ...fallback, error: error.message };
      const record = data?.[0];
      if (!record) return fallback;

      const clockInTime = (record as any).clock_in_at || (record as any).actual_resumption_at || null;
      const clockOutTime = (record as any).clock_out_at || null;
      const actualHours = Number((record as any).actual_hours) || 0;
      const isClockedOut = Boolean(clockOutTime);

      return {
        hasRecord: true,
        attendanceId: record.id,
        status: (record.status as AttendanceStatus) || 'present',
        clockInTime,
        clockOutTime,
        isClockedIn: Boolean(clockInTime) && !isClockedOut,
        isClockedOut,
        actualHours,
        projectName: (record as any).projects?.name || 'Project Operation',
        projectId: record.project_id || null,
        error: null,
      };
    } catch (err: any) {
      console.warn('[AttendanceService] getUserTodayAttendanceStatus warning:', err);
      return { ...fallback, error: err instanceof Error ? err.message : 'Failed to load attendance status.' };
    }
  }

  /**
   * Resolves or dynamically ensures a workforce_members identity
   */

    /**
   * Resolves or dynamically ensures a workforce_members identity for any corporate or field user.
   * Covers all 9 enterprise and operational roles:
   * Management/CEO, Executive Director, Admin, Site Supervisor, Technical QC,
   * Procurement & Logistics, Accounts & Finance, Artisan, Social Media Manager.
   */
  static async resolveOrCreateStaffIdentity(
    userId: string,
    _profile: any,
    _assignedSlugs: string[] = []
  ): Promise<string | null> {
    if (!isSupabaseConfigured || !userId) return null;
    try {
      const { session } = await ensureValidSession();
      if (!session?.user || session.user.id !== userId) return null;
      const { data, error } = await supabase.rpc('ensure_user_workforce_member', {
        p_user_id: session.user.id,
      });
      if (error) {
        console.error('[AttendanceService] Workforce identity resolution failed:', error.message);
        return null;
      }
      return typeof data === 'string' ? data : null;
    } catch (err) {
      console.error('[AttendanceService] Workforce identity resolution failed:', err);
      return null;
    }
  }

  /**
   * Universal Clock-In for ALL Active Authorized Staff Roles:
   */

    /**
   * Universal Clock-In for ALL Active Authorized Staff Roles:
   * Site Supervisor, Technical QC, Procurement & Logistics, Accounts & Finance,
   * Artisan, Social Media Manager, Admin, Management / CEO, and Executive Director.
   *
   * Enforces project start-date readiness: assigned staff can clock in on or after
   * the project/assignment start date (Africa/Lagos), not before it begins.
   */
  static async clockInNonLeadershipUser(params: {
    userId: string;
    projectId?: string;
    latitude?: number;
    longitude?: number;
  }): Promise<{ success: boolean; data?: any; error: string | null }> {
    if (!isSupabaseConfigured) return { success: false, error: 'Database is not configured.' };

    try {
      const { session } = await ensureValidSession();
      if (!session?.user) return { success: false, error: 'User is not authenticated.' };
      if (params.userId !== session.user.id) {
        return { success: false, error: 'You can only clock in for your own staff account.' };
      }

      const hasGps = params.latitude != null && params.longitude != null
        && Number.isFinite(params.latitude) && Number.isFinite(params.longitude)
        && params.latitude >= -90 && params.latitude <= 90
        && params.longitude >= -180 && params.longitude <= 180;

      const { data, error } = await supabase.rpc('clock_in_to_project', {
        p_project_id: params.projectId || null,
        p_latitude: hasGps ? params.latitude : null,
        p_longitude: hasGps ? params.longitude : null,
      });
      if (error) return { success: false, error: error.message };
      if (!(data as any)?.success) return { success: false, error: 'The server did not confirm your clock-in.' };
      return { success: true, data, error: null };
    } catch (err: any) {
      return { success: false, error: err instanceof Error ? err.message : 'Failed to record clock-in.' };
    }
  }

  /**
   * Universal Clock-Out for Non-Leadership Roles
   */

    /**
   * Universal Clock-Out for Non-Leadership Roles
   */
  static async clockOutNonLeadershipUser(params: {
    userId: string;
    attendanceRecordId?: string;
  }): Promise<{ success: boolean; actualHours: number; error: string | null }> {
    if (!isSupabaseConfigured) return { success: false, actualHours: 0, error: 'Database is not configured.' };

    try {
      const { session } = await ensureValidSession();
      if (!session?.user) return { success: false, actualHours: 0, error: 'User is not authenticated.' };
      if (params.userId !== session.user.id) {
        return { success: false, actualHours: 0, error: 'You can only clock out your own staff account.' };
      }

      let recordId = params.attendanceRecordId;
      if (!recordId) {
        const status = await this.getUserTodayAttendanceStatus(session.user.id);
        if (status.error) return { success: false, actualHours: 0, error: status.error };
        if (!status.hasRecord || !status.attendanceId) {
          return { success: false, actualHours: 0, error: 'No active clock-in session found for today.' };
        }
        if (status.isClockedOut) {
          return { success: false, actualHours: status.actualHours, error: 'You are already clocked out for today.' };
        }
        recordId = status.attendanceId;
      }

      const { data, error } = await supabase.rpc('clock_out_attendance', {
        p_attendance_record_id: recordId,
      });
      if (error) return { success: false, actualHours: 0, error: error.message };
      return {
        success: Boolean((data as any)?.success),
        actualHours: Number((data as any)?.actual_hours) || 0,
        error: (data as any)?.success ? null : 'The server could not confirm the clock-out.',
      };
    } catch (err: any) {
      return { success: false, actualHours: 0, error: err instanceof Error ? err.message : 'Failed to process clock-out.' };
    }
  }

  /**
   * Universal Clock-In alias for all authorized staff roles
   */

    /**
   * Universal Clock-In alias for all authorized staff roles
   */
  static async clockInStaffUser(params: {
    userId: string;
    projectId?: string;
    latitude?: number;
    longitude?: number;
  }) {
    return AttendanceService.clockInNonLeadershipUser(params);
  }

  /**
   * Universal Clock-Out alias for all authorized staff roles
   */
  static async clockOutStaffUser(params: {
    userId: string;
    attendanceRecordId?: string;
  }) {
    return AttendanceService.clockOutNonLeadershipUser(params);
  }

  /**
   * Retrieves personal attendance history for any of the 9 roles
   */
  static async getUserAttendanceHistory(
    userId: string,
    limit: number = 30
  ): Promise<{ data: any[]; error: string | null }> {
    if (!isSupabaseConfigured || !userId) return { data: [], error: null };

    try {
      await ensureValidSession();

      // Find ALL linked workforce member ids (multi-row safe)
      const { data: wfMembers } = await supabase
        .from('workforce_members')
        .select('id')
        .eq('profile_id', userId);

      const memberIds = (wfMembers || []).map((w: any) => w.id);

      let query = supabase
        .from('attendance_records')
        .select(`
          id,
          attendance_date,
          status,
          created_at,
          updated_at,
          actual_hours,
          project_id,
          projects:project_id(id, name, project_code)
        `);

      if (memberIds.length > 0) {
        query = query.or(`workforce_member_id.in.(${memberIds.join(',')}),recorded_by.eq.${userId}`);
      } else {
        query = query.eq('recorded_by', userId);
      }

      const { data, error } = await query
        .order('attendance_date', { ascending: false })
        .limit(limit);

      if (error) {
        return { data: [], error: error.message };
      }

      return { data: data || [], error: null };
    } catch (err: any) {
      return { data: [], error: err?.message || 'Failed to retrieve attendance history.' };
    }
  }
}

