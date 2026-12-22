'use client';

import { useMemo, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { Bed as BedIcon, Building2, Check, CheckCircle2, Loader2, Pencil, Plus, Sparkles, Stethoscope, User, Wrench, X } from 'lucide-react';
import { toast } from 'sonner';
import { Card, Button, Input } from '@/components/ui/base';
import { PageHeader, EmptyState, Skeleton } from '@/components/ui/page';
import { Can } from '@/components/auth/can';
import { P } from '@/lib/rbac/permissions';
import { apiErrorMessage } from '@/lib/api/error-message';
import { useWards, useWardOccupancy, useCreateWard, useCreateBed, useSetBedStatus, useSetBedIsolationPrecaution, useRenameBed } from '@/hooks/useInpatient';
import { useSetBedEquipment } from '@/hooks/useAssets';
import { EquipmentPickerModal } from '@/components/assets/equipment-picker-modal';
import type { BedOccupancy, BedStatus, IsolationPrecaution, WardType } from '@/lib/api/inpatient';

const ISOLATION_LABELS: Record<IsolationPrecaution, string> = {
  none: 'None',
  contact: 'Contact',
  droplet: 'Droplet',
  airborne: 'Airborne',
};

const WARD_TYPE_OPTIONS: { value: WardType | ''; label: string; suggestedCode: string }[] = [
  { value: '', label: '— (unclassified)', suggestedCode: '' },
  { value: 'general', label: 'General', suggestedCode: 'BED_DAY_GENERAL' },
  { value: 'private', label: 'Private', suggestedCode: 'BED_DAY_PRIVATE' },
  { value: 'semi_private', label: 'Semi-Private', suggestedCode: 'BED_DAY_SEMI_PRIVATE' },
  { value: 'isolation', label: 'Isolation', suggestedCode: 'BED_DAY_ISOLATION' },
  { value: 'icu', label: 'ICU', suggestedCode: 'BED_DAY_ICU' },
];

const BED_STATUS_CONFIG: Record<BedStatus, { label: string; icon: typeof CheckCircle2; cls: string }> = {
  available: { label: 'Available', icon: CheckCircle2, cls: 'border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400' },
  occupied: { label: 'Occupied', icon: User, cls: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400' },
  cleaning: { label: 'Cleaning', icon: Sparkles, cls: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  out_of_service: { label: 'Out of Service', icon: Wrench, cls: 'border-gray-500/40 bg-gray-500/10 text-gray-600 dark:text-gray-400' },
};

function BedTile({ row }: { row: BedOccupancy }) {
  const router = useRouter();
  const params = useParams();
  const orgSlug = params?.orgSlug as string;
  const cfg = BED_STATUS_CONFIG[row.bed.status];
  const Icon = cfg.icon;
  const setStatus = useSetBedStatus();
  const setIsolation = useSetBedIsolationPrecaution();
  const setEquipment = useSetBedEquipment();
  const renameBed = useRenameBed();
  const [equipmentOpen, setEquipmentOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [bedNumberDraft, setBedNumberDraft] = useState(row.bed.bed_number);
  const equipmentCount = row.bed.equipment_asset_ids?.length ?? 0;

  const handleIsolationChange = async (value: IsolationPrecaution) => {
    try {
      await setIsolation.mutateAsync({ bedId: row.bed.id, isolationPrecaution: value });
    } catch (e) {
      toast.error(await apiErrorMessage(e, 'Failed to update isolation precaution'));
    }
  };

  const handleRename = async () => {
    const trimmed = bedNumberDraft.trim();
    if (!trimmed) {
      toast.error('Bed number is required');
      return;
    }
    if (trimmed === row.bed.bed_number) {
      setRenaming(false);
      return;
    }
    try {
      await renameBed.mutateAsync({ bedId: row.bed.id, data: { bed_number: trimmed } });
      toast.success('Bed renamed');
      setRenaming(false);
    } catch (e) {
      toast.error(await apiErrorMessage(e, 'Failed to rename bed'));
    }
  };

  const handleCycle = async () => {
    // Housekeeping cycle only — occupied beds are never touched here (Admit/Discharge own that).
    if (row.bed.status === 'occupied') {
      if (row.admission) router.push(`/${orgSlug}/admissions/${row.admission.id}`);
      return;
    }
    const next: BedStatus = row.bed.status === 'cleaning' ? 'available' : 'cleaning';
    try {
      await setStatus.mutateAsync({ bedId: row.bed.id, status: next });
    } catch (e) {
      toast.error(await apiErrorMessage(e, 'Failed to update bed status'));
    }
  };

  return (
    <div className={`relative rounded-xl border p-3 transition-colors ${cfg.cls}`}>
      <button
        type="button"
        onClick={handleCycle}
        disabled={row.bed.status === 'out_of_service' || setStatus.isPending}
        className="w-full text-left hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-70"
        title={row.bed.status === 'occupied' ? 'View admission' : 'Click to cycle housekeeping status'}
      >
        <div className="flex items-center justify-between gap-2 pr-14">
          <span className="font-bold text-sm">{row.bed.bed_number}</span>
          <Icon className="h-4 w-4 shrink-0" />
        </div>
        <p className="text-xs font-medium mt-1">{cfg.label}</p>
        {row.admission && (
          <p className="text-xs mt-1 truncate opacity-90">
            {row.patient_name ?? 'Patient'} {row.patient_mrn ? `· ${row.patient_mrn}` : ''}
          </p>
        )}
        {equipmentCount > 0 && <p className="text-xs mt-1 opacity-75">{equipmentCount} equipment linked</p>}
        {row.bed.isolation_precaution !== 'none' && (
          <p className="text-xs mt-1 font-bold uppercase tracking-wide">⚠ {ISOLATION_LABELS[row.bed.isolation_precaution]}</p>
        )}
      </button>
      {renaming && (
        <div className="mt-2 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <input
            autoFocus
            value={bedNumberDraft}
            onChange={(e) => setBedNumberDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleRename();
              if (e.key === 'Escape') setRenaming(false);
            }}
            placeholder="Bed number"
            className="flex-1 min-w-0 text-xs bg-black/5 dark:bg-white/5 border border-current/20 rounded-lg py-1 px-1.5 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleRename}
            disabled={renameBed.isPending}
            className="h-6 w-6 shrink-0 rounded-lg flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
            title="Save"
          >
            {renameBed.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setRenaming(false)}
            disabled={renameBed.isPending}
            className="h-6 w-6 shrink-0 rounded-lg flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
            title="Cancel"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {row.bed.status === 'occupied' && (
        <Can permission={P.INPATIENT_CHANGE}>
          <select
            value={row.bed.isolation_precaution}
            onChange={(e) => {
              e.stopPropagation();
              handleIsolationChange(e.target.value as IsolationPrecaution);
            }}
            onClick={(e) => e.stopPropagation()}
            disabled={setIsolation.isPending}
            className="mt-2 w-full text-[11px] bg-black/5 dark:bg-white/5 border border-current/20 rounded-lg py-1 px-1.5 focus:outline-none"
            title="Isolation precaution"
          >
            {(Object.keys(ISOLATION_LABELS) as IsolationPrecaution[]).map((v) => (
              <option key={v} value={v}>{ISOLATION_LABELS[v]}</option>
            ))}
          </select>
        </Can>
      )}
      <div className="absolute top-2 right-2 flex items-center gap-1">
        <Can permission={P.INPATIENT_MANAGE}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setBedNumberDraft(row.bed.bed_number);
              setRenaming(true);
            }}
            className="h-6 w-6 rounded-lg flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
            title="Rename bed"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </Can>
        <Can permission={P.INPATIENT_MANAGE}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setEquipmentOpen(true);
            }}
            className="h-6 w-6 rounded-lg flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
            title="Linked equipment"
          >
            <Stethoscope className="h-3.5 w-3.5" />
          </button>
        </Can>
      </div>
      {equipmentOpen && (
        <EquipmentPickerModal
          title={`Bed ${row.bed.bed_number}`}
          currentAssetIds={row.bed.equipment_asset_ids ?? []}
          onSave={(assetIds) => setEquipment.mutateAsync({ bedId: row.bed.id, assetIds })}
          onClose={() => setEquipmentOpen(false)}
        />
      )}
    </div>
  );
}

function NewWardModal({ onClose }: { onClose: () => void }) {
  const createWard = useCreateWard();
  const [name, setName] = useState('');
  const [wardType, setWardType] = useState<WardType | ''>('');
  const [capacity, setCapacity] = useState('');
  const [billableItemCode, setBillableItemCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);

  // Suggests (never forces) a default billable_item_code from the selected ward type — the
  // tenant can always override it, and once they've typed their own value this stops overwriting
  // it. billable_item_code still prices the ward on its own; ward_type is classification only.
  const handleWardTypeChange = (value: WardType | '') => {
    setWardType(value);
    if (!codeTouched) {
      setBillableItemCode(WARD_TYPE_OPTIONS.find((o) => o.value === value)?.suggestedCode ?? '');
    }
  };

  const handleSubmit = async () => {
    if (!name.trim()) {
      toast.error('Ward name is required');
      return;
    }
    try {
      await createWard.mutateAsync({
        name: name.trim(),
        ward_type: wardType || undefined,
        capacity: capacity ? Number(capacity) : undefined,
        billable_item_code: billableItemCode.trim() || undefined,
      });
      toast.success('Ward created');
      onClose();
    } catch (e) {
      toast.error(await apiErrorMessage(e, 'Failed to create ward'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card rounded-2xl border border-border w-full max-w-sm shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h3 className="font-bold text-base">New Ward</h3>
          <button onClick={onClose} className="h-9 w-9 rounded-xl flex items-center justify-center hover:bg-accent">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1 block">
              Ward Name <span className="text-destructive">*</span>
            </label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. General Ward" />
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1 block">Ward Type</label>
            <select
              value={wardType}
              onChange={(e) => handleWardTypeChange(e.target.value as WardType | '')}
              className="w-full bg-background border border-border rounded-xl py-2 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              {WARD_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground mt-1">Classification only — for grouping/filtering. Doesn&rsquo;t replace the billing code below.</p>
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1 block">Billing Code (department=inpatient)</label>
            <Input
              value={billableItemCode}
              onChange={(e) => {
                setCodeTouched(true);
                setBillableItemCode(e.target.value);
              }}
              placeholder="e.g. BED_DAY_GENERAL"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1 block">Capacity (informational)</label>
            <Input type="number" min={0} value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="e.g. 10" />
          </div>
        </div>
        <div className="flex gap-3 px-6 pb-6">
          <Button variant="outline" className="flex-1" onClick={onClose} disabled={createWard.isPending}>
            Cancel
          </Button>
          <Button className="flex-1 gap-2" onClick={handleSubmit} disabled={createWard.isPending}>
            {createWard.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Create Ward
          </Button>
        </div>
      </div>
    </div>
  );
}

function NewBedModal({ wardId, onClose }: { wardId: string; onClose: () => void }) {
  const createBed = useCreateBed();
  const [bedNumber, setBedNumber] = useState('');

  const handleSubmit = async () => {
    if (!bedNumber.trim()) {
      toast.error('Bed number is required');
      return;
    }
    try {
      await createBed.mutateAsync({ wardId, data: { bed_number: bedNumber.trim() } });
      toast.success('Bed added');
      onClose();
    } catch (e) {
      toast.error(await apiErrorMessage(e, 'Failed to add bed'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card rounded-2xl border border-border w-full max-w-sm shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h3 className="font-bold text-base">New Bed</h3>
          <button onClick={onClose} className="h-9 w-9 rounded-xl flex items-center justify-center hover:bg-accent">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1 block">
              Bed Number <span className="text-destructive">*</span>
            </label>
            <Input value={bedNumber} onChange={(e) => setBedNumber(e.target.value)} placeholder="e.g. GW-03" />
          </div>
        </div>
        <div className="flex gap-3 px-6 pb-6">
          <Button variant="outline" className="flex-1" onClick={onClose} disabled={createBed.isPending}>
            Cancel
          </Button>
          <Button className="flex-1 gap-2" onClick={handleSubmit} disabled={createBed.isPending}>
            {createBed.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Add Bed
          </Button>
        </div>
      </div>
    </div>
  );
}

function WardCard({ wardId, name }: { wardId: string; name: string }) {
  const { data, isLoading } = useWardOccupancy(wardId);
  const [addBedOpen, setAddBedOpen] = useState(false);
  const beds = data?.beds ?? [];
  const occupied = beds.filter((b) => b.bed.status === 'occupied').length;

  return (
    <Card>
      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
        <div>
          <h3 className="font-bold text-sm">{name}</h3>
          <p className="text-xs text-muted-foreground">
            {occupied}/{beds.length} beds occupied
          </p>
        </div>
        <Can permission={P.INPATIENT_MANAGE}>
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setAddBedOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Bed
          </Button>
        </Can>
      </div>
      <div className="p-4">
        {isLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : beds.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">No beds in this ward yet</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {beds.map((row) => (
              <BedTile key={row.bed.id} row={row} />
            ))}
          </div>
        )}
      </div>
      {addBedOpen && <NewBedModal wardId={wardId} onClose={() => setAddBedOpen(false)} />}
    </Card>
  );
}

export default function WardsPage() {
  const { data: wards, isLoading } = useWards();
  const [newWardOpen, setNewWardOpen] = useState(false);

  const rows = useMemo(() => wards ?? [], [wards]);

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader
        title="Ward Occupancy"
        subtitle="Live bed status by ward. Click an available/cleaning bed to cycle housekeeping status, or an occupied bed to view its admission."
        icon={<Building2 className="h-5 w-5" />}
        actions={
          <Can permission={P.INPATIENT_MANAGE}>
            <Button className="gap-2" onClick={() => setNewWardOpen(true)}>
              <Plus className="h-4 w-4" />
              New Ward
            </Button>
          </Can>
        }
      />

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-48 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<BedIcon className="h-10 w-10" />}
            title="No wards configured"
            description="Create a ward and add beds before admitting patients."
            action={
              <Can permission={P.INPATIENT_MANAGE}>
                <Button className="gap-2" onClick={() => setNewWardOpen(true)}>
                  <Plus className="h-4 w-4" />
                  New Ward
                </Button>
              </Can>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {rows.map((w) => (
            <WardCard key={w.id} wardId={w.id} name={w.name} />
          ))}
        </div>
      )}

      {newWardOpen && <NewWardModal onClose={() => setNewWardOpen(false)} />}
    </div>
  );
}
