import React, { useState, useEffect } from 'react';
import { X, FolderPlus, AlertCircle, UserCheck } from 'lucide-react';
import {
  WorkforceService,
  WorkforceMemberRecord,
  AssignableProject,
  PersonnelRecord,
} from '../../services/workforceService';

interface AssignWorkerModalProps {
  member: WorkforceMemberRecord | null;
  staffCandidate?: PersonnelRecord | null;
  isOpen: boolean;
  onClose: () => void;
  onAssigned: (message: string) => void;
}

export const AssignWorkerModal: React.FC<AssignWorkerModalProps> = ({
  member,
  staffCandidate = null,
  isOpen,
  onClose,
  onAssigned,
}) => {
  const [projects, setProjects] = useState<AssignableProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [workforceType, setWorkforceType] = useState<'' | 'permanent' | 'temporary'>('');
  const [roleOnProject, setRoleOnProject] = useState('');
  const [expectedDailyHours, setExpectedDailyHours] = useState('8');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [notes, setNotes] = useState('');

  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const needsIdentityOnboarding = Boolean(!member && staffCandidate && !staffCandidate.workforceId);
  const activeAssignedProjectIds = new Set<string>(
    (member?.assignments || staffCandidate?.assignments || [])
      .filter((a) => a.is_active)
      .map((a) => a.project_id)
  );

  useEffect(() => {
    if (!isOpen || (!member && !staffCandidate)) return;

    setStartDate(new Date().toISOString().split('T')[0]);
    setEndDate('');
    setWorkforceType('');
    setRoleOnProject(member?.trade || staffCandidate?.trade || staffCandidate?.primaryRoleName || '');
    setExpectedDailyHours('8');
    setNotes('');
    setErrorMessage(null);

    async function loadProjects() {
      setIsLoadingProjects(true);
      const res = await WorkforceService.getAssignableProjects();
      if (res.data) {
        setProjects(res.data);
        const firstAvailable = res.data.find((p) => !activeAssignedProjectIds.has(p.id)) || res.data[0];
        if (firstAvailable) {
          setSelectedProjectId(firstAvailable.id);
        }
      } else if (res.error) {
        setErrorMessage(res.error);
      }
      setIsLoadingProjects(false);
    }

    loadProjects();
  }, [isOpen, member, staffCandidate]);

  if (!isOpen || (!member && !staffCandidate)) return null;

  const prof = member?.profiles;
  const workerDisplayName = member
    ? prof?.display_name ||
      (prof?.first_name || prof?.last_name
        ? `${prof?.first_name || ''} ${prof?.last_name || ''}`.trim()
        : member.workforce_code)
    : staffCandidate?.fullName || 'Staff Member';

  const workerTradeLabel = member?.trade || staffCandidate?.primaryRoleName || staffCandidate?.trade || 'Staff';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!selectedProjectId) {
      setErrorMessage('Please select a project to assign this worker to.');
      return;
    }

    if (activeAssignedProjectIds.has(selectedProjectId)) {
      setErrorMessage('This staff member is already actively assigned to the selected project.');
      return;
    }

    if (needsIdentityOnboarding && !workforceType) {
      setErrorMessage('Choose Permanent or Temporary staff type before provisioning and assigning this account.');
      return;
    }

    const parsedHours = Number(expectedDailyHours || 8);
    if (Number.isNaN(parsedHours) || parsedHours <= 0 || parsedHours > 24) {
      setErrorMessage('Expected daily hours must be between 0.5 and 24.');
      return;
    }

    if (startDate && endDate && endDate < startDate) {
      setErrorMessage('Expected end date cannot be earlier than the start date.');
      return;
    }

    setIsSubmitting(true);

    const res = await WorkforceService.assignWorkerToProject({
      projectId: selectedProjectId,
      workforceMemberId: member?.id || staffCandidate?.workforceId || null,
      staffUserId: needsIdentityOnboarding ? staffCandidate?.profileId || null : null,
      workforceType: needsIdentityOnboarding ? (workforceType as 'permanent' | 'temporary') : undefined,
      roleOnProject: roleOnProject.trim() || null,
      expectedDailyHours: parsedHours,
      startDate: startDate || null,
      endDate: endDate || null,
      notes: notes.trim() || null,
    });

    setIsSubmitting(false);

    if (res.error) {
      setErrorMessage(res.error);
    } else {
      const assignedProj = projects.find((p) => p.id === selectedProjectId);
      onAssigned(
        `Assigned ${workerDisplayName} to ${assignedProj?.name || 'project'} successfully.`
      );
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-2xs overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xl max-w-lg w-full overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#E6F4EA] text-[#18b892] flex items-center justify-center font-bold">
              <FolderPlus className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                Assign to Project
              </h2>
              <p className="text-xs text-slate-500">
                Deploy <span className="font-semibold text-slate-800">{workerDisplayName}</span> ({workerTradeLabel})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-700 animate-in fade-in duration-150">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex-1 font-medium">{errorMessage}</div>
            </div>
          )}

          {!needsIdentityOnboarding && (member?.workforce_code || staffCandidate?.workforceCode) && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex items-center justify-between text-xs text-emerald-800">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <UserCheck className="w-4 h-4 text-[#18b892]" />
                Workforce Identity Ready ({member?.workforce_code || staffCandidate?.workforceCode})
              </span>
              <span className="font-bold">Ready</span>
            </div>
          )}

          {needsIdentityOnboarding && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-amber-900">Provision Workforce Identity</p>
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  Needs Identity
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-900/80">
                This active staff account needs a permanent or temporary Workforce Directory identity before project assignment and daily clock-in.
              </p>
              <label className="block text-xs font-semibold text-slate-700">
                Engagement Type <span className="text-rose-600">*</span>
                <select
                  required
                  value={workforceType}
                  onChange={(e) => setWorkforceType(e.target.value as '' | 'permanent' | 'temporary')}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:outline-none focus:border-[#18b892]"
                >
                  <option value="">Choose workforce type</option>
                  <option value="permanent">Permanent staff</option>
                  <option value="temporary">Temporary / contract workforce</option>
                </select>
              </label>
            </div>
          )}

          {isLoadingProjects ? (
            <div className="p-4 text-center text-xs text-slate-500">Loading available projects...</div>
          ) : projects.length === 0 ? (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
              No projects exist in the database. Please create a project first before assigning staff members.
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Select Project <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-[#18b892] cursor-pointer"
                >
                  {projects.map((p) => {
                    const alreadyAssigned = activeAssignedProjectIds.has(p.id);
                    return (
                      <option key={p.id} value={p.id} disabled={alreadyAssigned}>
                        [{p.project_code}] {p.name} ({p.status}){alreadyAssigned ? ' — Already Assigned' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Role on Project
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Lead Mason, Site Supervisor"
                    value={roleOnProject}
                    onChange={(e) => setRoleOnProject(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-[#18b892]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Expected Daily Hours
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={24}
                    step={0.5}
                    value={expectedDailyHours}
                    onChange={(e) => setExpectedDailyHours(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:border-[#18b892]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-[#18b892]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Expected End Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-[#18b892]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Assignment Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Scope of site work, deployment supervisor, or conditions..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-[#18b892] resize-none"
                />
              </div>
            </>
          )}

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting ||
                projects.length === 0 ||
                activeAssignedProjectIds.has(selectedProjectId) ||
                (needsIdentityOnboarding && !workforceType)
              }
              className="px-4 py-2 bg-[#18b892] hover:bg-[#016f4e] text-white text-xs font-bold rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                  <span>Assigning...</span>
                </>
              ) : (
                <span>{needsIdentityOnboarding ? 'Provision & Assign' : 'Confirm Assignment'}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
