import React, { useState, useEffect, useCallback } from 'react';
import {
  Clock,
  LogOut,
  MapPin,
  Building,
  CheckCircle2,
  AlertCircle,
  Timer,
  RefreshCw,
  History,
  X,
  Calendar,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  AttendanceService,
  formatTimeFromIso,
  getNigerianTodayIso,
} from '../../services/attendanceService';
import {
  AssignedProjectsService,
  AssignedProjectSummary,
} from '../../services/assignedProjectsService';
import { formatNigerianDate } from '../../services/materialsService';
import { ContextualQuestionHint } from '../help/ContextualHintDock';

const PERSONAL_ATTENDANCE_EXEMPT_ROLES = new Set(['management', 'executive_director']);

interface DailyAttendanceWidgetProps {
  className?: string;
  onAttendanceChanged?: () => void;
}

export const DailyAttendanceWidget: React.FC<DailyAttendanceWidgetProps> = ({
  className = '',
  onAttendanceChanged,
}) => {
  const { user, profile, hasRole, currentRoleKey } = useAuth();
  const isLeadershipAttendanceExempt = PERSONAL_ATTENDANCE_EXEMPT_ROLES.has(currentRoleKey || '');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyRecords, setHistoryRecords] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [statusData, setStatusData] = useState<{
    hasRecord: boolean;
    attendanceId: string | null;
    clockInTime: string | null;
    clockOutTime: string | null;
    isClockedIn: boolean;
    isClockedOut: boolean;
    actualHours: number;
    projectName: string | null;
    projectId: string | null;
  }>({
    hasRecord: false,
    attendanceId: null,
    clockInTime: null,
    clockOutTime: null,
    isClockedIn: false,
    isClockedOut: false,
    actualHours: 0,
    projectName: null,
    projectId: null,
  });

  const [elapsedMinutes, setElapsedMinutes] = useState(0);
  const [assignedProjects, setAssignedProjects] = useState<AssignedProjectSummary[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');

  const fetchStatus = useCallback(async () => {
    if (!user || isLeadershipAttendanceExempt) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [res, projRes] = await Promise.all([
        AttendanceService.getUserTodayAttendanceStatus(user.id),
        AssignedProjectsService.getMyAssignedProjects(user.id),
      ]);
      setStatusData(res);
      if (res.error) setError(res.error);
      if (projRes.error) setError(projRes.error);

      const loadedProjects = projRes.projects || [];
      setAssignedProjects(loadedProjects);

      if (loadedProjects.length > 0) {
        const preferred =
          loadedProjects.find((p) => p.is_starting_today && p.can_clock_in_today) ||
          loadedProjects.find((p) => p.can_clock_in_today) ||
          loadedProjects[0];
        setSelectedProjectId((prev) =>
          prev && loadedProjects.some((p) => p.project_id === prev) ? prev : preferred.project_id
        );
      }

      if (res.isClockedIn && res.clockInTime) {
        const diffMs = Date.now() - new Date(res.clockInTime).getTime();
        setElapsedMinutes(Math.max(0, Math.floor(diffMs / 60000)));
      }
    } catch (err: any) {
      console.warn('[DailyAttendanceWidget] status error:', err);
    } finally {
      setLoading(false);
    }
  }, [user, isLeadershipAttendanceExempt]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  // Live timer tick every 30 seconds when clocked in
  useEffect(() => {
    if (!statusData.isClockedIn || !statusData.clockInTime) return;

    const interval = setInterval(() => {
      const diffMs = Date.now() - new Date(statusData.clockInTime!).getTime();
      setElapsedMinutes(Math.max(0, Math.floor(diffMs / 60000)));
    }, 30000);

    return () => clearInterval(interval);
  }, [statusData.isClockedIn, statusData.clockInTime]);

  const fetchHistory = async () => {
    if (!user) return;
    setLoadingHistory(true);
    setShowHistoryModal(true);
    try {
      const res = await AttendanceService.getUserAttendanceHistory(user.id, 20);
      setHistoryRecords(res.data);
    } catch (err: any) {
      console.warn('[DailyAttendanceWidget] history error:', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleClockIn = async () => {
    if (!user) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      // Optional geolocation
      let lat: number | undefined;
      let lng: number | undefined;

      if ('geolocation' in navigator) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              timeout: 4000,
              maximumAge: 60000,
            });
          });
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
        } catch {
          // Geolocation optional fallback
        }
      }

      const res = await AttendanceService.clockInNonLeadershipUser({
        userId: user.id,
        projectId: selectedProjectId || undefined,
        latitude: lat,
        longitude: lng,
      });

      if (!res.success) {
        setError(res.error || 'Failed to clock in.');
      } else {
        setSuccessMsg('Successfully clocked in for today!');
        await fetchStatus();
        if (onAttendanceChanged) onAttendanceChanged();
        setTimeout(() => setSuccessMsg(null), 4000);
      }
    } catch (err: any) {
      setError(err?.message || 'Error occurred while clocking in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClockOut = async () => {
    if (!user || !statusData.attendanceId) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await AttendanceService.clockOutNonLeadershipUser({
        userId: user.id,
        attendanceRecordId: statusData.attendanceId,
      });

      if (!res.success) {
        setError(res.error || 'Failed to clock out.');
      } else {
        setSuccessMsg(`Clocked out successfully. Duration recorded: ${res.actualHours} hrs.`);
        await fetchStatus();
        if (onAttendanceChanged) onAttendanceChanged();
        setTimeout(() => setSuccessMsg(null), 5000);
      }
    } catch (err: any) {
      setError(err?.message || 'Error occurred while clocking out.');
    } finally {
      setSubmitting(false);
    }
  };

  const hours = Math.floor(elapsedMinutes / 60);
  const mins = elapsedMinutes % 60;

  // Management / CEO and Executive Director oversee workforce operations; they do not clock in as project staff.
  if (isLeadershipAttendanceExempt) return null;

  return (
    <div
      className={`bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 transition-all ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* Left Side: Status & Time */}
        <div className="flex items-start gap-4 min-w-0">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 shadow-2xs ${
              statusData.isClockedIn
                ? 'bg-[#18b892] text-white shadow-[#18b892]/25'
                : statusData.isClockedOut
                ? 'bg-slate-100 text-slate-600'
                : 'bg-amber-50 text-amber-600 border border-amber-200/80'
            }`}
          >
            <Clock className="w-5 h-5 shrink-0" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Daily Attendance &amp; Shift
              </span>
              <ContextualQuestionHint
                variant="icon"
                hintId="attendance"
                title="How Daily Attendance & Shift clock-in works"
              />
              <span className="text-slate-300">&bull;</span>
              <span className="text-sm text-slate-600 font-medium">
                {formatNigerianDate(getNigerianTodayIso())}
              </span>
            </div>

            <div className="flex items-center gap-2.5 mt-1 flex-wrap">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                {statusData.isClockedIn
                  ? 'Currently on Duty'
                  : statusData.isClockedOut
                  ? 'Shift Completed for Today'
                  : 'Not Clocked In Yet'}
              </h3>

              {statusData.isClockedIn && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-[#18b892] border border-[#18b892]/30 whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-[#18b892] animate-pulse" />
                  Clocked In: {formatTimeFromIso(statusData.clockInTime)}
                </span>
              )}

              {statusData.isClockedOut && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                  <CheckCircle2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  Total: {statusData.actualHours} hrs
                </span>
              )}
            </div>

            {/* Sub-info: Project & Elapsed */}
            <div className="flex items-center gap-3.5 mt-2 text-sm text-slate-600 flex-wrap">
              {statusData.projectName && (
                <div className="flex items-center gap-1.5 truncate max-w-xs" title={statusData.projectName}>
                  <Building className="w-4 h-4 text-[#18b892] shrink-0" />
                  <span className="truncate font-medium">{statusData.projectName}</span>
                </div>
              )}

              {statusData.isClockedIn && (
                <div className="flex items-center gap-1.5 font-semibold text-slate-800 whitespace-nowrap">
                  <Timer className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="font-mono">Elapsed: {hours}h {mins}m</span>
                </div>
              )}

              {statusData.clockOutTime && (
                <div className="text-slate-500 font-mono text-xs whitespace-nowrap">
                  Out at {formatTimeFromIso(statusData.clockOutTime)}
                </div>
              )}
            </div>

            {/* A staff member must be assigned to a live project before clock-in is enabled. */}
            {!loading && !statusData.hasRecord && assignedProjects.length === 0 && (
              <div role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
                No active project is assigned to your account. Ask Administration or the Project Manager to add you to the correct project.
              </div>
            )}

            {/* Project Target Selector when not yet clocked in */}
            {!loading && !statusData.isClockedIn && !statusData.isClockedOut && assignedProjects.length > 0 && (() => {
              const activeSel = assignedProjects.find((p) => p.project_id === selectedProjectId) || assignedProjects[0];
              return (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 text-xs">
                    <Building className="w-3.5 h-3.5 text-[#18b892] shrink-0" />
                    <span className="font-semibold text-slate-600">Site:</span>
                    {assignedProjects.length === 1 ? (
                      <span className="font-bold text-slate-800">
                        [{activeSel.project_code}] {activeSel.name}
                      </span>
                    ) : (
                      <select
                        value={selectedProjectId}
                        onChange={(e) => setSelectedProjectId(e.target.value)}
                        aria-label="Select assigned project for clock-in"
                        className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 outline-none focus:border-[#18b892]"
                      >
                        {assignedProjects.map((p) => (
                          <option key={p.project_id} value={p.project_id}>
                            [{p.project_code}] {p.name}
                            {p.is_starting_today
                              ? ' (Starts Today)'
                              : p.is_upcoming && p.effective_start_date
                              ? ` (Starts ${formatNigerianDate(p.effective_start_date)})`
                              : ''}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {activeSel.is_starting_today ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Starts Today &bull; Ready
                    </span>
                  ) : activeSel.is_upcoming && activeSel.effective_start_date ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                      Starts {formatNigerianDate(activeSel.effective_start_date)}
                    </span>
                  ) : null}
                </div>
              );
            })()}
          </div>
        </div>

        {/* Right Side: Action Buttons */}
        <div className="flex items-center gap-2.5 shrink-0 self-stretch sm:self-center justify-end">
          <button
            type="button"
            onClick={fetchHistory}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            title="View personal attendance history"
          >
            <History className="w-4 h-4 shrink-0 text-slate-500" />
            <span className="hidden sm:inline">History</span>
          </button>

          {loading ? (
            <div className="flex items-center gap-2 text-sm text-slate-400 py-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#18b892]" />
              <span>Verifying shift...</span>
            </div>
          ) : !statusData.isClockedIn && !statusData.isClockedOut ? (() => {
            const activeSel = assignedProjects.find((p) => p.project_id === selectedProjectId);
            const blockedByStartDate = Boolean(activeSel && activeSel.is_upcoming);
            const blockedByAssignment = assignedProjects.length === 0;
            return (
              <button
                type="button"
                disabled={submitting || blockedByStartDate || blockedByAssignment}
                onClick={handleClockIn}
                title={
                  blockedByAssignment
                    ? 'You need an active project assignment before clocking in.'
                    : blockedByStartDate && activeSel?.effective_start_date
                    ? `Project starts on ${formatNigerianDate(activeSel.effective_start_date)}. You can clock in on that day.`
                    : 'Record today attendance clock-in'
                }
                className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-bold rounded-xl shadow-xs transition-all min-h-[44px] whitespace-nowrap ${
                  blockedByStartDate || blockedByAssignment
                    ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                    : 'bg-[#18b892] hover:bg-[#139c7b] active:scale-[0.98] text-white cursor-pointer disabled:opacity-50'
                }`}
              >
                <Clock className="w-4 h-4 shrink-0" />
                <span>
                  {submitting
                    ? 'Clocking In...'
                    : blockedByStartDate && activeSel?.effective_start_date
                    ? `Starts ${formatNigerianDate(activeSel.effective_start_date)}`
                    : blockedByAssignment
                    ? 'Project Assignment Required'
                    : 'Clock In for Today'}
                </span>
              </button>
            );
          })() : statusData.isClockedIn ? (
            <button
              type="button"
              disabled={submitting}
              onClick={handleClockOut}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-rose-600 hover:bg-rose-700 active:scale-[0.98] text-white text-sm font-bold rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50 min-h-[44px] whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{submitting ? 'Clocking Out...' : 'Clock Out of Duty'}</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-sm font-medium whitespace-nowrap">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Shift Logged</span>
            </div>
          )}
        </div>
      </div>

      {/* Messages */}
      {error && (
        <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#18b892]" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Attendance History Modal */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-2xs overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xl max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#18b892] flex items-center justify-center font-bold">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Personal Attendance Record</h3>
                  <p className="text-xs text-slate-500">Authorized shift log and hours history</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 max-h-[60vh] overflow-y-auto">
              {loadingHistory ? (
                <div className="py-12 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#18b892]" />
                  <span>Loading attendance history...</span>
                </div>
              ) : historyRecords.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                  No attendance records logged for your profile yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {historyRecords.map((rec) => (
                    <div
                      key={rec.id}
                      className="p-3 rounded-xl border border-slate-100 hover:border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">
                          {formatNigerianDate(rec.attendance_date)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Project: {rec.projects?.name || 'General Operations'}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          In: {formatTimeFromIso(rec.clock_in_at || rec.actual_resumption_at)}
                          {rec.clock_out_at && (
                            <> • Out: {formatTimeFromIso(rec.clock_out_at)}</>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-[#18b892] capitalize">
                          {rec.status}
                        </span>
                        <div className="font-mono text-[11px] font-bold text-slate-700 mt-1">
                          {rec.actual_hours ? `${rec.actual_hours} hrs` : 'Active'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 bg-slate-50/50 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
