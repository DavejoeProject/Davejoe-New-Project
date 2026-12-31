import React, { useMemo, useState } from 'react';
import { CheckCircle2, ImagePlus, Loader2, Palette, ShieldCheck } from 'lucide-react';
import {
  ClientPortalService,
  MediaEvidenceItem,
  ProjectPortalBundle,
} from '../../services/clientPortalService';
import { EvidenceMediaGallery, EvidenceUploader, StatusText } from './ClientPortalShared';

interface ClientProjectDesignApprovalPanelProps {
  bundle: ProjectPortalBundle;
  actorUserId?: string;
  actorName: string;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

export const ClientProjectDesignApprovalPanel: React.FC<ClientProjectDesignApprovalPanelProps> = ({
  bundle,
  actorUserId,
  actorName,
  onRefresh,
  onSuccess,
  onError,
}) => {
  const [areaLabel, setAreaLabel] = useState('');
  const [workPackageId, setWorkPackageId] = useState('');
  const [workCategory, setWorkCategory] = useState('');
  const [product, setProduct] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [colourName, setColourName] = useState('');
  const [colourCode, setColourCode] = useState('');
  const [finishType, setFinishType] = useState('');
  const [sampleReference, setSampleReference] = useState('');
  const [surfacePreparation, setSurfacePreparation] = useState('');
  const [coats, setCoats] = useState('');
  const [notes, setNotes] = useState('');
  const [attachments, setAttachments] = useState<MediaEvidenceItem[]>([]);
  const [saving, setSaving] = useState(false);

  const reviewItems = useMemo(
    () => bundle.specifications.filter((item) => ['submitted', 'awaiting_approval', 'approved', 'rejected'].includes(item.status))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [bundle.specifications],
  );

  const resetForm = () => {
    setAreaLabel('');
    setWorkPackageId('');
    setWorkCategory('');
    setProduct('');
    setManufacturer('');
    setColourName('');
    setColourCode('');
    setFinishType('');
    setSampleReference('');
    setSurfacePreparation('');
    setCoats('');
    setNotes('');
    setAttachments([]);
  };

  const submitForClientReview = async (event: React.FormEvent) => {
    event.preventDefault();
    const images = attachments.filter((item) => item.mime_type?.startsWith('image/'));
    if (!areaLabel.trim() || !workCategory.trim() || !product.trim()) {
      onError('Enter the project area, select the work category and provide the proposed product or finish.');
      return;
    }
    if (images.length === 0) {
      onError('Attach at least one image of the proposed material, colour, finish or sample for client vetting.');
      return;
    }
    if (workPackageId && !bundle.workPackages.some((item) => item.id === workPackageId)) {
      onError('The selected work package does not belong to this project.');
      return;
    }

    setSaving(true);
    try {
      await ClientPortalService.createSpecification({
        project_id: bundle.project.id,
        work_package_id: workPackageId || null,
        area_label: areaLabel.trim(),
        work_category: workCategory.trim(),
        material_product: product.trim(),
        manufacturer: manufacturer.trim() || undefined,
        colour_name: colourName.trim() || undefined,
        colour_code: colourCode.trim() || undefined,
        finish_type: finishType.trim() || undefined,
        surface_preparation: surfacePreparation.trim() || undefined,
        number_of_coats: coats.trim() ? Number(coats) : null,
        approved_sample_ref: sampleReference.trim() || undefined,
        technical_notes: notes.trim() || undefined,
        attachments,
        status: 'awaiting_approval',
        prepared_by: actorUserId || null,
        prepared_by_name: actorName,
      });
      resetForm();
      await onRefresh();
      onSuccess('Images and specification saved against this project and sent to its authorized client contacts for vetting.');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Unable to submit this design for client review.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3">
        <ImagePlus className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
        <div>
          <h3 className="text-sm font-bold text-slate-900">Project design & image approval</h3>
          <p className="mt-1 text-xs leading-5 text-slate-600">
            Upload the proposed product, colour, finish or sample images here. They are stored in the private project evidence bucket and attached to this project specification. Authorized client contacts with specification approval permission can review the images and approve or reject the submission in their Client Portal.
          </p>
          <p className="mt-1 text-[11px] font-semibold text-emerald-800">
            Project: {bundle.project.project_code} · {bundle.project.name}
          </p>
        </div>
      </div>

      <form onSubmit={submitForClientReview} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-emerald-700" />
          <h4 className="text-sm font-bold text-slate-900">New client vetting submission</h4>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-slate-700">
            Area / room / zone *
            <input required value={areaLabel} onChange={(e) => setAreaLabel(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 font-normal" placeholder="e.g. Main lounge wall" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Link work package
            <select value={workPackageId} onChange={(e) => setWorkPackageId(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 bg-white font-normal">
              <option value="">Project-wide / not assigned to a package</option>
              {bundle.workPackages.map((item) => (
                <option key={item.id} value={item.id}>{item.package_code} · {item.title}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Work category
            <select required value={workCategory} onChange={(e) => setWorkCategory(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 bg-white font-normal">
              <option value="">Select work category…</option>
              <option>Painting & Interior Finishes</option>
              <option>Flooring & Tiling</option>
              <option>Ceiling & Wall Systems</option>
              <option>Joinery & Furniture</option>
              <option>Lighting & Fixtures</option>
              <option>Other Project Specification</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Proposed product / material *
            <input required value={product} onChange={(e) => setProduct(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 font-normal" placeholder="Product or finish to approve" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Manufacturer / brand
            <input value={manufacturer} onChange={(e) => setManufacturer(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 font-normal" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Colour name
            <input value={colourName} onChange={(e) => setColourName(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 font-normal" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Manufacturer colour / SKU code
            <input value={colourCode} onChange={(e) => setColourCode(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 font-normal" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Finish type
            <input value={finishType} onChange={(e) => setFinishType(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 font-normal" placeholder="Matt, satin, textured..." />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Physical sample reference
            <input value={sampleReference} onChange={(e) => setSampleReference(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 font-normal" placeholder="Sample board / physical sample ID" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Surface preparation
            <input value={surfacePreparation} onChange={(e) => setSurfacePreparation(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 font-normal" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Proposed coat count
            <input type="number" min={1} max={20} step={1} value={coats}
              onChange={(e) => setCoats(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg border border-slate-200 font-normal" placeholder="Enter specified coats" />
          </label>
        </div>

        <label className="block text-xs font-semibold text-slate-700">
          Client-facing technical note / decision requested
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)}
            className="mt-1 w-full p-3 rounded-lg border border-slate-200 font-normal"
            placeholder="Explain what the client is being asked to vet. Do not enter confidential internal notes here." />
        </label>

        <EvidenceUploader
          projectId={bundle.project.id}
          category="client-specification-review"
          uploadedByName={actorName}
          items={attachments}
          onChange={setAttachments}
          label="Upload proposed sample / colour / material images"
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">
            Images required · Stored against this project · Not visible outside authorized project access
          </p>
          <button type="submit" disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            Send to client for vetting
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h4 className="text-sm font-bold text-slate-900">Project specifications & submitted images</h4>
          <p className="mt-1 text-xs text-slate-500">These records belong to the selected project. Drafts remain internal; submitted and awaiting-approval records are shared to authorized project clients through the Client Portal.</p>
        </div>
        {reviewItems.length === 0 ? (
          <p className="text-xs text-slate-500">No client-facing specification submissions have been created for this project.</p>
        ) : reviewItems.map((item) => (
          <article key={item.id} className="rounded-lg border border-slate-200 p-4 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-mono text-[10px] text-slate-500">{item.spec_code} · v{item.version_number} · {item.area_label}</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">{item.material_product}{item.colour_name ? ` · ${item.colour_name}` : ''}</p>
                <p className="text-[11px] text-slate-500">{[item.manufacturer,item.finish_type,item.colour_code].filter(Boolean).join(' · ')}</p>
              </div>
              <StatusText label={item.status.replace(/_/g,' ')} tone={item.status==='approved'?'emerald':item.status==='rejected'?'rose':'amber'} />
            </div>
            <EvidenceMediaGallery items={item.attachments || []} emptyText="No image attachments recorded for this specification." />
            {item.approval_comments && <p className="text-xs text-slate-600">Client decision: {item.approval_comments}</p>}
          </article>
        ))}
      </div>
    </div>
  );
};
