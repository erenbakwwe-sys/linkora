'use client';

import React, { useState, useEffect } from 'react';
import { HanseBookingPanel } from '@/components/hanse/HanseBookingPanel';
import { HanseSaleModal } from '@/components/hanse/HanseSaleModal';
import { AppShell } from '@/components/shell/AppShell';
import { HyperionCard, isTreppenliftLead } from '@/components/leads/HyperionCard';
import { LeadEditForm } from '@/components/leads/LeadEditForm';
import { useI18n } from '@/context/I18nContext';
import {
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Clock,
  Phone,
  Mail,
  MapPin,
  ShieldCheck,
  AlertTriangle,
  History,
  FileQuestion,
  ChevronRight,
  UserCheck,
  RotateCcw,
  ExternalLink,
  ShieldAlert,
  PhoneCall,
  Check,
  X,
  RefreshCw,
  Sun,
  Flame,
  MoveUp,
  FileCheck,
  Grid,
  Zap,
  Wind,
  HeartHandshake,
  Volume2,
  FileText,
  Building2,
  Send,
  ArrowUpRight,
  ArrowDownLeft,
  Copy,
} from 'lucide-react';

interface Lead {
  id: string;
  first_name: string;
  last_name: string;
  phone_raw: string;
  phone_e164: string;
  line_type: string;
  email: string | null;
  postal_code: string | null;
  city: string | null;
  street: string | null;
  house_number: string | null;
  status: 'NEW' | 'QC_PENDING' | 'CONFIRMED' | 'STORNO' | 'ROUTED' | 'SOLD' | 'RETURNED';
  consent_verified: boolean;
  dnc_flag: boolean;
  created_at: string;
  project_id: string;
  project_name: string;
  project_slug: string;
  project_icon: string;
  source?: string;
  notiz?: string;
  notes?: string;
  audioFileName?: string;
  partnerStatus?: string;
  partnerName?: string;
  /** VIP Call / Aroundhome result (from the delivery response and the status webhook) */
  partnerCode?: string | null;
  partnerLabel?: string | null;
  partnerReason?: string | null;
  partnerMoney?: { amount?: number; currency?: string; state?: string } | null;
  partnerVipId?: string | number | null;
  partnerDeliveryId?: string;
  commissionEur?: number;
}

interface LeadDetailData {
  lead: Lead;
  provenance: Array<{
    id: string;
    source: string;
    campaign_name?: string;
    opt_in_timestamp: string;
    ip_address?: string;
    landing_page_url?: string;
    consent_text: string;
    consent_version: string;
    consent_channel: string;
  }>;
  answers: Array<{
    question_code: string;
    question_label: string;
    value_raw: string;
  }>;
  events: Array<{
    id: string;
    event_type: string;
    created_at: string;
    payload: any;
  }>;
  canDial: {
    allowed: boolean;
    reason?: string;
    message: string;
  };
}

const QUESTION_LABELS: Record<string, string> = {
  // PV
  pvInstallLocation: 'Wo möchten Sie die Photovoltaik installieren?',
  pvRoofAge: 'Wie alt ist Ihr Dach?',
  pvRoofArea: 'Wie groß ist Ihre nutzbare Dachfläche?',
  pvRoofShape: 'Welche Dachform hat Ihr Haus?',
  pvRoofCover: 'Womit ist ihr Dach gedeckt? (Dachdeckungstyp)',
  pvIsOwner: 'Handelt es sich bei dem Interessenten um den Eigentümer/Entscheider?',
  pvInstallTime: 'Wann soll die Photovoltaik installiert werden?',
  pvFinancing: 'Welche Finanzierung kommt für Sie in Frage?',
  pvRoofOrientation: 'Wie ist Ihr Dach ausgerichtet?',
  pvPowerConsumption: 'Stromverbrauch in kWh/Jahr',
  pvBatteryStorage: 'Stromspeicher gewünscht?',
  pvAvailability: 'Erreichbarkeit?',
  // Treppenlift
  tlLiftType: 'Was für einen Lift suchen Sie?',
  tlBuildingType: 'Um welchen Gebäudetyp handelt es sich?',
  tlUserWeight: 'Welches Nutzergewicht soll der Lift befördern?',
  tlTimeFrame: 'Wann wird der Lift benötigt?',
  tlIsOwner: 'Eigentum oder Miete?',
  tlFloors: 'Wie viele Etagen müssen überwunden werden?',
  tlCareLevel: 'Liegt ein Pflegegrad vor?',
  tlStairCourse: 'Wie verläuft die Treppe?',
  tlMobility: 'Mobilität des Nutzers',
  tlStairWidth: 'Treppenbreite (in cm)',
  tlStepCount: 'Anzahl der Stufen',
  tlHeightDiff: 'Höhenunterschied (in cm)',
  tlOutdoor: 'Innen oder außen?',
  tlNutzer: 'Für wen ist der Lift?',
  tlKontaktWunsch: 'Kontaktwunsch',
  tlAvailability: 'Treppenlift · Erreichbarkeit',
  // WP
  wpCurrentSystem: 'Aktuelles Heizsystem?',
  wpHeatingAge: 'Alter der Heizung?',
  wpLivingSpace: 'Wohnfläche (in m²)?',
  wpInstallTime: 'Wann soll die Wärmepumpe installiert werden?',
  // Badsanierung
  badProjectType: 'Welches Badprojekt möchten Sie angehen?',
  badSize: 'Wie groß ist das Badezimmer?',
  badBarrierFree: 'Soll das Bad barrierefrei sein?',
  badFeatures: 'Welche Ausstattung wünschen Sie?',
  badBudget: 'Was darf der Badumbau kosten?',
  badTimeFrame: 'Wann wird der Badumbau benötigt?',
  badIsOwner: 'Sind Sie Eigentümer/Entscheider?',
  // Elektromobil / Elektrorollstuhl
  emModelType: 'Für welches Modell interessieren Sie sich?',
  emUsageArea: 'Wo soll die überwiegende Nutzung stattfinden?',
  emUserWeight: 'Für welches Gewicht muss das Modell geeignet sein?',
  emTargetPerson: 'Für wen ist das Elektromobil / der Elektrorollstuhl gedacht?',
  emHealthInsurance: 'Sind Sie gesetzlich krankenversichert?',
  emBudgetLimit: 'Wo liegt die Budgetgrenze für das Modell?',
  emWheelchairSpeed: 'Wie hoch soll die maximale Geschwindigkeit beim Elektrorollstuhl sein?',
  emWheelchairRange: 'Welche Reichweite soll der Elektrorollstuhl haben?',
  emScooterSpeed: 'Wie hoch soll die maximale Geschwindigkeit beim Elektromobil sein?',
  emScooterRange: 'Welche Reichweite soll das Elektromobil haben?',
  emTimeFrame: 'Wann wird das Elektromobil / der Elektrorollstuhl benötigt?',
};

const LEADNODES_BUYER_ID = 'buyer-leadnodes';
const PROJECT_SLUG_BY_ID: Record<string, string> = {
  'cccccccc-0000-0000-0000-000000000001': 'photovoltaik',
  'cccccccc-0000-0000-0000-000000000002': 'waermepumpe',
  'cccccccc-0000-0000-0000-000000000003': 'treppenlift',
  'cccccccc-0000-0000-0000-000000000004': 'badsanierung',
  'cccccccc-0000-0000-0000-000000000005': 'elektromobil',
};
const projectSlug = (l: any) => String(l?.project_slug || PROJECT_SLUG_BY_ID[l?.project_id] || '').toLowerCase();

export default function LeadsPage() {
  const { t, locale } = useI18n();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [leadDetail, setLeadDetail] = useState<LeadDetailData | null>(null);
  const [editingLead, setEditingLead] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  // QC modal state
  const [qcAction, setQcAction] = useState<'APPROVE' | 'REJECT' | 'REQUEST_RECALL' | null>(null);
  const [qcReason, setQcReason] = useState('');
  const [submittingQc, setSubmittingQc] = useState(false);

  // Partner API State
  const [deliveringPartner, setDeliveringPartner] = useState(false);
  const [selectedBuyerId, setSelectedBuyerId] = useState('buyer-aroundhome');
  const [partnerToast, setPartnerToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [buyersList, setBuyersList] = useState<Array<{ id: string; name: string }>>([]);

  // Hanse Wasserfilter (own product): commissions and whether this is the platform company
  const [hanse, setHanse] = useState<{ platform: boolean; commission: { SELF: number; HANDOVER: number } } | null>(null);
  const [hanseBusy, setHanseBusy] = useState(false);
  const [hanseSale, setHanseSale] = useState<{ leadId: string; kind: 'outcome' | 'report' } | null>(null);
  useEffect(() => {
    fetch('/api/hanse/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setHanse(d))
      .catch(() => {});
  }, []);
  const hanseCall = async (url: string, body: any, okText: string) => {
    setHanseBusy(true);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => null);
      setPartnerToast(res.ok ? { type: 'success', message: okText } : { type: 'error', message: d?.message || `HTTP ${res.status}` });
      setTimeout(() => setPartnerToast(null), 6000);
      await fetchLeads();
      if (selectedLeadId) await openDrawer(selectedLeadId);
    } finally {
      setHanseBusy(false);
    }
  };

  // Companies on the platform send through Calendra; Calendra sets the status
  const [viaPlatform, setViaPlatform] = useState(false);
  useEffect(() => {
    fetch('/api/marketplace/delivery-mode')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setViaPlatform(!!d?.viaPlatform))
      .catch(() => {});
  }, []);

  // Projects for which a Leadnodes lead type is configured (slug -> lead type id)
  const [leadnodesTypes, setLeadnodesTypes] = useState<Record<string, number>>({});
  useEffect(() => {
    fetch('/api/marketplace/leadnodes/lead-types')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.leadTypes && setLeadnodesTypes(d.leadTypes))
      .catch(() => {});
  }, []);
  const canLeadnodes = (l: any) => !!leadnodesTypes[projectSlug(l)];
  const leadnodesSent = (l: any) => !!l?.extra_data?.leadnodesDelivery?.ok;

  useEffect(() => {
    fetch('/api/marketplace/buyers')
      .then((res) => res.json())
      .then((data) => {
        const list = Array.isArray(data) ? data : data?.buyers;
        if (Array.isArray(list)) {
          setBuyersList(list.map((b: any) => ({ id: b.id, name: b.name })));
        }
      })
      .catch(() => {});
  }, []);

  // Aroundhome (VIP Call) counters for the whole tenant, independent of the list filter
  const [partnerStats, setPartnerStats] = useState<{
    sent: number; routed: number; sold: number; storno: number; returned: number; soldEur: number;
  } | null>(null);
  const fetchPartnerStats = () =>
    fetch('/api/v1/dashboard/partner-stats', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && typeof d.sent === 'number' && setPartnerStats(d))
      .catch(() => {});

  const fetchLeads = async () => {
    setLoading(true);
    fetchPartnerStats();
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());

      // Only real leads from the server (no browser-local copies, no demo data)
      if (typeof window !== 'undefined') {
        localStorage.removeItem('linkora_custom_leads');
        localStorage.removeItem('linkora_lead_deliveries');
      }
      const all: any[] = [];
      let ok = true;
      for (let page = 1; page <= 20; page++) {
        const res = await fetch(`/api/v1/leads?${params.toString()}&limit=100&page=${page}`);
        if (!res.ok) {
          ok = page > 1;
          break;
        }
        const json = await res.json();
        all.push(...(json.data || []));
        if (page >= (json.meta?.totalPages || 1)) break;
      }
      if (ok) {
        setLeads(
          all.map((l: any) => {
            const d = l.extra_data?.aroundhomeDelivery;
            if (!d?.ok) return l;
            const p = d.partner || {};
            const first = d.response?.lead || {};
            return {
              ...l,
              partnerName: 'Aroundhome GmbH',
              partnerStatus: 'ÜBERMITTELT',
              partnerDeliveryId: d.externalId,
              partnerCode: p.code ?? first.status?.code ?? null,
              partnerLabel: p.label ?? first.status?.label ?? null,
              partnerReason: p.reason ?? (p.code ? null : first.status?.reason) ?? null,
              partnerMoney: p.money ?? first.money ?? null,
              partnerVipId: p.vipcallLeadId ?? first.lead_id ?? null,
            };
          })
        );
      } else {
        setLeads([]);
      }
    } catch {
      setLeads([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeads();
  }, [statusFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchLeads();
  };

  const openDrawer = async (leadId: string) => {
    setSelectedLeadId(leadId);
    setEditingLead(false);
    setDetailLoading(true);

    try {
      const res = await fetch(`/api/v1/leads/${leadId}`);
      if (res.ok) {
        const detail = await res.json();
        const d = detail?.lead?.extra_data?.aroundhomeDelivery;
        if (d?.ok && detail.lead && !detail.lead.partnerStatus) {
          detail.lead = { ...detail.lead, partnerName: 'Aroundhome GmbH', partnerStatus: 'ÜBERMITTELT', partnerDeliveryId: d.externalId };
        }
        setLeadDetail(detail);
      } else {
        setLeadDetail(null);
        setSelectedLeadId(null);
      }
    } catch {
      setLeadDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('lead');
    if (fromUrl) openDrawer(fromUrl);
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id) openDrawer(id);
    };
    window.addEventListener('linkora:open-lead', onOpen);
    return () => window.removeEventListener('linkora:open-lead', onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const describeErrors = (errors?: Record<string, string>) =>
    errors ? Object.values(errors).join(', ') : '';

  const handleQuickDeliver = async (lead: Lead, buyerId?: string) => {
    setDeliveringPartner(true);
    const toLeadnodes = buyerId === LEADNODES_BUYER_ID;
    const partnerName = toLeadnodes ? 'Leadnodes' : 'Aroundhome (VIP Call)';
    try {
      const res = await fetch(`/api/marketplace/${toLeadnodes ? 'leadnodes' : 'aroundhome'}/leads/${lead.id}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setPartnerToast({
          type: 'success',
          message: data.skipped
            ? `'${lead.first_name} ${lead.last_name}': ${data.message}`
            : `Lead '${lead.first_name} ${lead.last_name}' an ${partnerName} übermittelt.`,
        });
      } else {
        const detail = describeErrors(data?.errors) || data?.message || `HTTP ${res.status}`;
        setPartnerToast({ type: 'error', message: `Nicht an ${partnerName} gesendet: ${detail}` });
      }
      setTimeout(() => setPartnerToast(null), 6000);
      await fetchLeads();
      if (selectedLeadId) await openDrawer(selectedLeadId);
    } catch (err: any) {
      setPartnerToast({ type: 'error', message: `Fehler bei der Übermittlung: ${err.message || 'Unbekannt'}` });
      setTimeout(() => setPartnerToast(null), 6000);
    } finally {
      setDeliveringPartner(false);
    }
  };

  // Bulk: send all loaded partner leads that were not delivered yet, one after another
  const [bulkProgress, setBulkProgress] = useState<{ target: string; done: number; total: number; ok: number; failed: { name: string; reason: string }[] } | null>(null);

  // Leads that can still be sent to Aroundhome, oldest first (order in which they arrived)
  const pendingPartnerLeads = leads
    // Hausnotruf is not accepted by Aroundhome / VIP Call
    .filter((l: any) => l.extra_data?.partner && !l.extra_data?.aroundhomeDelivery?.ok && l.project_slug !== 'hausnotruf')
    .sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)));

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectCount, setSelectCount] = useState('');

  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const selectFirstN = () => {
    const n = Math.max(0, Math.min(pendingPartnerLeads.length, parseInt(selectCount, 10) || 0));
    setSelectedIds(new Set(pendingPartnerLeads.slice(0, n).map((l: any) => l.id)));
  };

  const selectedPending = pendingPartnerLeads.filter((l: any) => selectedIds.has(l.id));
  // Selected leads that can still go to Leadnodes (lead type configured, not sent yet) – any status,
  // including leads already sent to or approved by Aroundhome
  const selectedForLeadnodes = leads.filter((l: any) => selectedIds.has(l.id) && canLeadnodes(l) && !leadnodesSent(l));

  const handleBulkDeliver = async (target: 'aroundhome' | 'leadnodes' = 'aroundhome') => {
    const list = target === 'leadnodes' ? selectedForLeadnodes : selectedPending;
    if (list.length === 0) return;
    const targetName = target === 'leadnodes' ? 'Leadnodes' : 'Aroundhome (VIP Call)';
    if (!window.confirm(`${list.length} ausgewählte Leads jetzt an ${targetName} senden? Das kann nicht rückgängig gemacht werden.`)) return;
    const progress = { target: targetName, done: 0, total: list.length, ok: 0, failed: [] as { name: string; reason: string }[] };
    setBulkProgress({ ...progress });
    for (const lead of list) {
      try {
        const res = await fetch(`/api/marketplace/${target}/leads/${lead.id}/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.ok) progress.ok++;
        else
          progress.failed.push({
            name: `${lead.first_name} ${lead.last_name}`,
            reason: describeErrors(data?.errors) || data?.message || `HTTP ${res.status}`,
          });
      } catch (err: any) {
        progress.failed.push({ name: `${lead.first_name} ${lead.last_name}`, reason: err?.message || 'Netzwerkfehler' });
      }
      progress.done++;
      setBulkProgress({ ...progress, failed: [...progress.failed] });
    }
    setSelectedIds(new Set());
    await fetchLeads();
  };

  const handleQcSubmit = async () => {
    if (!qcAction || !selectedLeadId || !qcReason.trim()) return;
    setSubmittingQc(true);
    const newStatus = qcAction === 'APPROVE' ? 'CONFIRMED' : (qcAction === 'REJECT' ? 'STORNO' : 'QC_PENDING');

    // Update in localStorage if present
    const customRaw = typeof window !== 'undefined' ? localStorage.getItem('linkora_custom_leads') : null;
    if (customRaw) {
      const customLeads = JSON.parse(customRaw);
      const updated = customLeads.map((l: any) => l.id === selectedLeadId ? { ...l, status: newStatus } : l);
      localStorage.setItem('linkora_custom_leads', JSON.stringify(updated));
    }

    try {
      await fetch(`/api/v1/leads/${selectedLeadId}/qc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: qcAction,
          reason: qcReason.trim(),
        }),
      });
    } catch {
      //
    } finally {
      setQcAction(null);
      setQcReason('');
      setSubmittingQc(false);
      await openDrawer(selectedLeadId);
      await fetchLeads();
    }
  };

  /** Colour of the VIP Call result: green = accepted/paid, red = rejected/returned, amber = still open. */
  const partnerTone = (code?: string | null) => {
    const c = (code || '').toLowerCase();
    if (['approved', 'accepted', 'paid', 'sold'].includes(c)) return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    if (['qc_rejected', 'rejected', 'storno', 'returned', 'qc_returned'].includes(c)) return 'bg-rose-50 text-rose-700 border-rose-200';
    return 'bg-amber-50 text-amber-800 border-amber-200';
  };
  const partnerMoneyText = (m?: { amount?: number; currency?: string } | null) =>
    m && Number(m.amount) > 0 ? ` · ${Number(m.amount).toFixed(2)} ${m.currency || 'EUR'}` : '';

  const statusBadges: Record<string, { label: string; bg: string; text: string }> = {
    NEW: { label: locale === 'tr' ? 'Yeni' : 'Neu', bg: 'bg-blue-50 border-blue-200', text: 'text-blue-700' },
    QC_PENDING: { label: locale === 'tr' ? 'QC Bekliyor' : 'In QC-Prüfung', bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700' },
    CONFIRMED: { label: locale === 'tr' ? 'Onaylandı' : 'Bestätigt', bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700' },
    STORNO: { label: locale === 'tr' ? 'İptal / Storno' : 'Storno', bg: 'bg-rose-50 border-rose-200', text: 'text-rose-700' },
    ROUTED: { label: locale === 'tr' ? 'Yönlendirildi' : 'Geroutet', bg: 'bg-purple-50 border-purple-200', text: 'text-purple-700' },
    SOLD: { label: locale === 'tr' ? 'Satıldı' : 'Verkauft', bg: 'bg-teal-50 border-teal-200', text: 'text-teal-700' },
    RETURNED: { label: locale === 'tr' ? 'İade Edildi' : 'Rückläufer', bg: 'bg-slate-100 border-slate-300', text: 'text-slate-700' },
  };

  return (
    <AppShell>
      <div className="space-y-5">
        {/* Page Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
              <UserCheck className="w-6 h-6 text-sky-600" />
              <span>{locale === 'tr' ? 'Lead Müşterileri' : 'Lead-Kunden'}</span>
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {locale === 'tr'
                ? 'Gelen talepler, Werbeeinwilligung (UWG § 7) kontrolü, soru yanıtları ve QC onayı'
                : 'Verifizierte Leads, Einwilligungsnachweise, Projektfragebögen und QC-Freigabeprozess'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start">
            <button
              onClick={fetchLeads}
              className="flex items-center space-x-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-50 transition shadow-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-sky-600' : ''}`} />
              <span>{locale === 'tr' ? 'Yenile' : 'Aktualisieren'}</span>
            </button>
          </div>
        </div>

        {partnerStats && partnerStats.sent > 0 && (
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
              {locale === 'tr' ? `Aroundhome'a gönderilen: ${partnerStats.sent}` : `An Aroundhome gesendet: ${partnerStats.sent}`}
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { key: 'routed', label: 'Geroutet', hint: locale === 'tr' ? 'VIP Call kontrolünde' : 'In Prüfung bei VIP Call', value: partnerStats.routed, cls: 'text-sky-700', bar: 'bg-sky-500' },
                { key: 'sold', label: 'Verkauft', hint: partnerStats.soldEur > 0 ? `${partnerStats.soldEur.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € ${locale === 'tr' ? 'provizyon' : 'Provision'}` : (locale === 'tr' ? 'Onaylandı / ödendi' : 'Bestätigt / bezahlt'), value: partnerStats.sold, cls: 'text-emerald-700', bar: 'bg-emerald-500' },
                { key: 'storno', label: 'Storno', hint: locale === 'tr' ? 'Reddedildi' : 'Abgelehnt', value: partnerStats.storno, cls: 'text-rose-700', bar: 'bg-rose-500' },
                { key: 'returned', label: 'Rückfrage', hint: locale === 'tr' ? 'Geri gönderildi' : 'Zurückgegeben', value: partnerStats.returned, cls: 'text-amber-700', bar: 'bg-amber-500' },
              ].map((c) => (
                <div key={c.key} className="relative overflow-hidden bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                  <span className={`absolute left-0 top-0 h-full w-1 ${c.bar}`} />
                  <div className="text-xs font-semibold text-slate-500">{c.label}</div>
                  <div className={`text-4xl font-extrabold leading-tight tabular-nums ${c.cls}`}>{c.value}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {c.hint}
                    {partnerStats.sent > 0 && <span className="text-slate-400"> · {Math.round((c.value / partnerStats.sent) * 100)} %</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {!viaPlatform && (pendingPartnerLeads.length > 0 || selectedIds.size > 0) && !bulkProgress && (
          <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 text-xs shadow-xs flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="font-semibold text-slate-800">
              {locale === 'tr'
                ? `Aroundhome'a gönderilmemiş partner lead'i: ${pendingPartnerLeads.length}`
                : `Noch nicht an Aroundhome gesendete Partner-Leads: ${pendingPartnerLeads.length}`}
              {selectedIds.size > 0 && (
                <span className="block font-normal text-slate-500 mt-0.5">
                  {locale === 'tr' ? `${selectedIds.size} lead seçili` : `${selectedIds.size} Leads ausgewählt`}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
              <label className="flex items-center gap-1.5 text-slate-600">
                <span>{locale === 'tr' ? 'Adet:' : 'Anzahl:'}</span>
                <input
                  type="number"
                  min={1}
                  max={pendingPartnerLeads.length}
                  value={selectCount}
                  onChange={(e) => setSelectCount(e.target.value)}
                  placeholder={String(pendingPartnerLeads.length)}
                  className="w-20 border border-slate-300 rounded-lg px-2 py-1.5 text-xs"
                />
              </label>
              <button
                onClick={selectFirstN}
                className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold text-slate-700 hover:bg-slate-50"
                title={locale === 'tr' ? 'En eskiden başlayarak seçer' : 'Wählt die ältesten zuerst aus'}
              >
                {locale === 'tr' ? 'İlk N tanesini seç' : 'Erste N auswählen'}
              </button>
              <button
                onClick={() => setSelectedIds(new Set(pendingPartnerLeads.map((l: any) => l.id)))}
                className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold text-slate-700 hover:bg-slate-50"
              >
                {locale === 'tr' ? 'Hepsini seç' : 'Alle auswählen'}
              </button>
              <button
                onClick={() => setSelectedIds(new Set())}
                disabled={selectedIds.size === 0}
                className="px-3 py-1.5 border border-slate-300 rounded-lg font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                {locale === 'tr' ? 'Seçimi kaldır' : 'Auswahl aufheben'}
              </button>
              <button
                onClick={() => handleBulkDeliver('aroundhome')}
                disabled={selectedPending.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg font-semibold"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {locale === 'tr'
                    ? `Seçilen ${selectedPending.length} lead'i Aroundhome'a gönder`
                    : `${selectedPending.length} ausgewählte an Aroundhome senden`}
                </span>
              </button>
              <button
                onClick={() => handleBulkDeliver('leadnodes')}
                disabled={selectedForLeadnodes.length === 0}
                title={
                  Object.keys(leadnodesTypes).length
                    ? `Leadnodes-Lead-Typen: ${Object.keys(leadnodesTypes).join(', ')}`
                    : undefined
                }
                className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg font-semibold"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {locale === 'tr'
                    ? `Seçilen ${selectedForLeadnodes.length} lead'i Leadnodes'a gönder`
                    : `${selectedForLeadnodes.length} ausgewählte an Leadnodes senden`}
                </span>
              </button>
            </div>
          </div>
        )}

        {bulkProgress && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs space-y-2 shadow-xs animate-in fade-in">
            <div className="flex items-center justify-between font-semibold text-slate-800">
              <span>
                {bulkProgress.target}: {bulkProgress.done}/{bulkProgress.total} verarbeitet · {bulkProgress.ok} gesendet
                {bulkProgress.failed.length > 0 ? ` · ${bulkProgress.failed.length} fehlgeschlagen` : ''}
              </span>
              {bulkProgress.done === bulkProgress.total && (
                <button onClick={() => setBulkProgress(null)} className="text-slate-400 hover:text-slate-700">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${(bulkProgress.done / Math.max(1, bulkProgress.total)) * 100}%` }}
              />
            </div>
            {bulkProgress.failed.length > 0 && (
              <ul className="max-h-40 overflow-y-auto text-rose-700 space-y-0.5">
                {bulkProgress.failed.map((f, i) => (
                  <li key={i}>
                    <strong>{f.name}:</strong> {f.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Pipeline Filter Tabs & Search Bar */}
        <div className="bg-white rounded-xl shadow-xs border border-slate-200/80 p-3 space-y-3">
          {/* Status Pipeline Buttons */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-2.5">
            {[
              { id: 'ALL', label: locale === 'tr' ? 'Tümü' : 'Alle' },
              { id: 'NEW', label: locale === 'tr' ? 'Neu' : 'Neu' },
              { id: 'QC_PENDING', label: locale === 'tr' ? 'In QC-Prüfung' : 'In QC-Prüfung' },
              { id: 'CONFIRMED', label: locale === 'tr' ? 'Bestätigt' : 'Bestätigt' },
              { id: 'STORNO', label: locale === 'tr' ? 'Storno' : 'Storno' },
              { id: 'ROUTED', label: locale === 'tr' ? 'Geroutet' : 'Geroutet' },
              { id: 'SOLD', label: locale === 'tr' ? 'Verkauft' : 'Verkauft' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  statusFilter === tab.id
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <form onSubmit={handleSearchSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={locale === 'tr' ? 'İsim, telefon, e-posta veya şehir ara...' : 'Name, Rufnummer, E-Mail oder Stadt suchen...'}
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:bg-white transition"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-slate-800 text-white rounded-lg text-xs font-semibold hover:bg-slate-900 transition shadow-xs"
            >
              {locale === 'tr' ? 'Ara' : 'Suchen'}
            </button>
          </form>
        </div>

        {/* Partner Dispatch Toast */}
        {partnerToast && (
          <div
            className={`p-3 rounded-xl border flex items-center justify-between text-xs font-semibold animate-in fade-in ${
              partnerToast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {partnerToast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{partnerToast.message}</span>
            </div>
            <button onClick={() => setPartnerToast(null)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Leads Data Table */}
        <div className="bg-white rounded-xl shadow-xs border border-slate-200/80 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-3 pl-4 pr-0 w-8">
                    <input
                      type="checkbox"
                      aria-label="Alle angezeigten Leads auswählen"
                      checked={leads.length > 0 && leads.every((l) => selectedIds.has(l.id))}
                      onChange={(e) => setSelectedIds(e.target.checked ? new Set(leads.map((l) => l.id)) : new Set())}
                      disabled={leads.length === 0}
                      className="w-4 h-4 accent-slate-900 cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-4">Kunde</th>
                  <th className="py-3 px-4">Projekt</th>
                  <th className="py-3 px-4">Telefon & Typ</th>
                  <th className="py-3 px-4">Standort</th>
                  <th className="py-3 px-4">Einwilligung (UWG)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Partner-Status</th>
                  <th className="py-3 px-4 text-right">Aktion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 stagger-items">
                {leads.map((lead) => {
                  const badge = statusBadges[lead.status] || statusBadges.NEW;
                  return (
                    <tr
                      key={lead.id}
                      onClick={() => openDrawer(lead.id)}
                      className="hover:bg-sky-50/40 transition cursor-pointer group"
                    >
                      <td className="py-3 pl-4 pr-0 w-8" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label="Lead auswählen"
                          checked={selectedIds.has(lead.id)}
                          onChange={() => toggleSelected(lead.id)}
                          className="w-4 h-4 accent-slate-900 cursor-pointer"
                        />
                      </td>
                      {/* Name & Mail */}
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800 group-hover:text-sky-600 transition">
                          {lead.first_name} {lead.last_name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate max-w-[180px]">
                          {lead.email || 'Keine E-Mail angegeben'}
                        </div>
                      </td>

                      {/* Project Badge */}
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-purple-50 text-purple-700 border border-purple-200">
                          {lead.project_name || 'Allgemein'}
                        </span>
                      </td>

                      {/* Phone & Line Type */}
                      <td className="py-3 px-4">
                        <div className="font-mono text-slate-700 font-medium">{lead.phone_e164}</div>
                        <span className="inline-block text-[10px] text-slate-400 uppercase tracking-wider">
                          {lead.line_type || 'UNKNOWN'}
                        </span>
                      </td>

                      {/* City / PLZ */}
                      <td className="py-3 px-4 text-slate-600">
                        {lead.postal_code || lead.city ? `${lead.postal_code || ''} ${lead.city || ''}` : '—'}
                      </td>

                      {/* Consent & DNC */}
                      <td className="py-3 px-4">
                        {lead.consent_verified ? (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <ShieldCheck className="w-3 h-3 text-emerald-600" />
                            <span>Verifiziert</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200">
                            <ShieldAlert className="w-3 h-3 text-rose-600" />
                            <span>Kein Nachweis</span>
                          </span>
                        )}
                        {lead.dnc_flag && (
                          <span className="ml-1 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-600 text-white">
                            DNC
                          </span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.bg} ${badge.text}`}
                        >
                          {badge.label}
                        </span>
                      </td>

                      {/* Partner Status Column */}
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col items-start gap-1">
                        {viaPlatform ? (
                          (() => {
                            const rv = (lead as any).extra_data?.platformReview;
                            const cls = !rv
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : rv.decision === 'STORNO'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : rv.decision === 'RETURNED'
                                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200';
                            return (
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${cls}`} title={rv?.reason || ''}>
                                Calendra: {rv ? rv.label : 'in Prüfung'}
                                {rv?.reason ? ` – ${rv.reason}` : ''}
                              </span>
                            );
                          })()
                        ) : (
                          <>
                        {lead.partnerLabel || lead.partnerCode ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${partnerTone(lead.partnerCode)}`}
                            title={lead.partnerVipId ? `VIP Call Lead-Nr. ${lead.partnerVipId}` : undefined}
                          >
                            <Send className="w-3 h-3" />
                            Aroundhome: {lead.partnerLabel || lead.partnerCode}
                            {lead.partnerReason ? ` – ${lead.partnerReason}` : ''}
                            {partnerMoneyText(lead.partnerMoney)}
                          </span>
                        ) : lead.partnerStatus === 'SOLD' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            Aroundhome: Abschluss{lead.commissionEur ? ` (${lead.commissionEur} €)` : ''}
                          </span>
                        ) : lead.partnerStatus === 'APPOINTMENT_SET' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                            <Clock className="w-3 h-3 text-blue-600" />
                            Aroundhome: Termin{lead.commissionEur ? ` (+${lead.commissionEur} €)` : ''}
                          </span>
                        ) : lead.partnerStatus === 'ÜBERMITTELT' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                            <Send className="w-3 h-3 text-sky-600" />
                            Aroundhome: Übermittelt
                          </span>
                        ) : lead.partnerStatus === 'REJECTED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            <XCircle className="w-3 h-3 text-rose-600" />
                            Aroundhome: Storno
                          </span>
                        ) : (
                          <button
                            onClick={() => handleQuickDeliver(lead)}
                            disabled={deliveringPartner}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 hover:bg-cyan-50 hover:text-cyan-800 text-slate-600 border border-slate-200 transition"
                            title="Diesen Lead direkt per REST-API an Aroundhome GmbH übermitteln"
                          >
                            <Send className="w-3 h-3" />
                            <span>An Aroundhome senden</span>
                          </button>
                        )}
                        {leadnodesSent(lead) ? (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-50 text-violet-700 border border-violet-200"
                              title={`Leadnodes Lead-Nr. ${(lead as any).extra_data.leadnodesDelivery.leadnodesLeadId ?? '–'}`}
                            >
                              <Send className="w-3 h-3" />
                              Leadnodes: Übermittelt
                            </span>
                          ) : canLeadnodes(lead) ? (
                            <button
                              onClick={() => handleQuickDeliver(lead, LEADNODES_BUYER_ID)}
                              disabled={deliveringPartner}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 hover:bg-violet-50 hover:text-violet-800 text-slate-600 border border-slate-200 transition"
                              title={(lead as any).extra_data?.leadnodesDelivery?.message || 'Photovoltaik-Lead per API an Leadnodes übermitteln'}
                            >
                              <Send className="w-3 h-3" />
                              <span>{(lead as any).extra_data?.leadnodesDelivery ? 'Leadnodes: erneut senden' : 'An Leadnodes senden'}</span>
                            </button>
                          ) : null}
                        {((lead as any).extra_data?.platformAroundhome?.ok || (lead as any).extra_data?.platformLeadnodes?.ok) && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200"
                            title="Von der Plattform (Calendra) mit deren Vertrag weitergeleitet"
                          >
                            <Send className="w-3 h-3" />
                            Über Plattform weitergeleitet
                          </span>
                        )}
                          </>
                        )}
                        </div>
                      </td>

                      {/* Action */}
                      <td className="py-3 px-4 text-right">
                        <button className="text-slate-400 group-hover:text-sky-600 p-1 rounded hover:bg-white transition">
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {leads.length === 0 && !loading && (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-400">
                      Keine Leads gefunden.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Slide-over Detail Drawer */}
      {selectedLeadId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-xs transition-opacity animate-in fade-in">
          <div className="w-full max-w-xl bg-white shadow-2xl h-full flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
              <div>
                <span className="text-[11px] text-sky-400 font-semibold uppercase tracking-wider">
                  Lead-Akte
                </span>
                <h2 className="text-lg font-bold">
                  {leadDetail ? `${leadDetail.lead.first_name} ${leadDetail.lead.last_name}` : 'Laden...'}
                </h2>
              </div>
              <button
                onClick={() => setSelectedLeadId(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs text-slate-700">
              {detailLoading || !leadDetail ? (
                <div className="py-16 text-center text-slate-400 flex flex-col items-center gap-2">
                  <RefreshCw className="w-6 h-6 animate-spin text-sky-600" />
                  <span>Lead-Details werden geladen...</span>
                </div>
              ) : (
                <>
                  {/* Dialing Eligibility Hard Check Banner */}
                  <div
                    className={`p-3.5 rounded-xl border flex items-start gap-3 ${
                      leadDetail.canDial.allowed
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    {leadDetail.canDial.allowed ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-bold text-xs uppercase tracking-wider">
                        {leadDetail.canDial.allowed ? 'Wählbereit (Compliance OK)' : 'Wahl-Sperre Aktiv (Hard Stop)'}
                      </div>
                      <p className="text-[11px] mt-0.5">{leadDetail.canDial.message}</p>
                    </div>
                  </div>

                  {editingLead && (
                    <LeadEditForm
                      lead={leadDetail.lead}
                      showTreppenlift={isTreppenliftLead(leadDetail.lead)}
                      alreadyDelivered={Boolean((leadDetail.lead as any).extra_data?.aroundhomeDelivery?.ok)}
                      onCancel={() => setEditingLead(false)}
                      onSaved={async (message) => {
                        setEditingLead(false);
                        setPartnerToast({ type: 'success', message });
                        setTimeout(() => setPartnerToast(null), 4000);
                        await openDrawer(String(leadDetail.lead.id));
                        await fetchLeads();
                      }}
                    />
                  )}

                  {/* Customer Contact Block */}
                  <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/80 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Kontaktdaten</div>
                      {!editingLead && (
                        <button
                          type="button"
                          onClick={() => setEditingLead(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-slate-300 text-slate-700 hover:bg-sky-50 hover:border-sky-300 hover:text-sky-800"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Bearbeiten
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-mono font-medium">{leadDetail.lead.phone_e164}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        <span className="truncate">{leadDetail.lead.email || '—'}</span>
                      </div>
                      <div className="flex items-center gap-2 col-span-2">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        <span>
                          {leadDetail.lead.street} {leadDetail.lead.house_number},{' '}
                          {leadDetail.lead.postal_code} {leadDetail.lead.city}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Provenance & Consent Proof Card (Mandatory UWG § 7) */}
                  <div className="bg-white rounded-xl p-4 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        <span>Einwilligungsnachweis (DSGVO / UWG)</span>
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          leadDetail.lead.consent_verified
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {leadDetail.lead.consent_verified ? 'Gültig' : 'Ungültig / Fehlt'}
                      </span>
                    </div>

                    {leadDetail.provenance.length > 0 ? (
                      leadDetail.provenance.map((p) => (
                        <div key={p.id} className="text-[11px] space-y-1.5 bg-slate-50 p-3 rounded-lg border border-slate-100">
                          <div className="flex justify-between text-slate-500">
                            <span>Quelle: <strong className="text-slate-700">{p.source}</strong></span>
                            <span>Kanal: <strong className="text-slate-700">{p.consent_channel}</strong></span>
                          </div>
                          <div className="text-slate-500">
                            Opt-In Zeitpunkt:{' '}
                            <strong className="text-slate-700">
                              {new Date(p.opt_in_timestamp).toLocaleString('de-DE')}
                            </strong>
                          </div>
                          {p.ip_address && (
                            <div className="text-slate-500">IP-Adresse: <span className="font-mono">{p.ip_address}</span></div>
                          )}
                          <div className="mt-2 text-slate-700 italic bg-white p-2 rounded border border-slate-200/60">
                            &quot;{p.consent_text}&quot;
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="text-slate-400 italic text-[11px]">
                        Kein dokumentierter Werbeeinwilligungs-Nachweis hinterlegt. Lead darf weder gewählt noch verkauft werden.
                      </div>
                    )}
                  </div>

                  {/* Questionnaire Answers */}
                  <div className="bg-white rounded-xl p-4 border border-slate-200 space-y-2">
                    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                      <FileQuestion className="w-4 h-4 text-purple-600" />
                      <span>Fragebogen-Antworten ({leadDetail.lead.project_name})</span>
                    </div>

                    <div className="space-y-1.5">
                      {leadDetail.answers.map((a, idx) => (
                        <div key={idx} className="flex justify-between items-center py-1.5 border-b border-slate-50 text-xs">
                          <span className="text-slate-500">{a.question_label}</span>
                          <span className="font-semibold text-slate-800">{a.value_raw}</span>
                        </div>
                      ))}
                      {leadDetail.answers.length === 0 && (
                        <div className="text-slate-400 italic text-[11px]">Noch keine Antworten erfasst.</div>
                      )}
                    </div>
                  </div>

                  {/* Agent Notes & Voice Recording */}
                  {(leadDetail.lead.audioFileName || leadDetail.lead.notiz || leadDetail.lead.notes) && (
                    <div className="bg-white rounded-xl p-4 border border-slate-200 space-y-3">
                      <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-blue-600" />
                        <span>Erfassungs-Details & Sprachaufnahme</span>
                      </div>

                      {leadDetail.lead.audioFileName && (
                        <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl p-3 flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-xs">
                              <Volume2 className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="text-xs font-bold text-slate-800">{leadDetail.lead.audioFileName}</div>
                              <div className="text-[10px] text-blue-700">Audio-Aufzeichnung hinterlegt (MP3/WAV)</div>
                            </div>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                            MP3 · max 50MB
                          </span>
                        </div>
                      )}

                      {(leadDetail.lead.notiz || leadDetail.lead.notes) && (
                        <div className="space-y-1">
                          <div className="text-[10px] font-semibold text-slate-400 uppercase">Agenten-Notiz</div>
                          <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-100 leading-relaxed">
                            {leadDetail.lead.notiz || leadDetail.lead.notes}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {!viaPlatform && isTreppenliftLead(leadDetail.lead) && <HyperionCard leadId={String(leadDetail.lead.id)} />}

                  {(leadDetail.lead as any).project_slug === 'hansewasserfilter' && hanse && (() => {
                    const ld: any = leadDetail.lead;
                    const h = ld.extra_data?.hanse || {};
                    const src = ld.extra_data?.hanseSource;
                    const eurTxt = (n: number) => `${Number(n || 0).toLocaleString('de-DE')} €`;
                    const btn = 'px-3 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-50';
                    return (
                      <div className="rounded-xl border-2 border-sky-300 bg-sky-50 p-4 space-y-3 text-slate-800">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-sky-800">Hanse Wasserfilter</span>
                          {h.commission && (
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${h.commission.status === 'AUSGEZAHLT' ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-800'}`}>
                              Provision {eurTxt(h.commission.amount)} · {h.commission.status === 'AUSGEZAHLT' ? 'ausgezahlt' : 'offen'}
                            </span>
                          )}
                        </div>
                        {hanse.platform ? (
                          <>
                            {src ? (
                              <p className="text-xs">
                                Übergeben von <strong>{src.company}</strong>
                                {src.handedOverAt ? ` am ${new Date(src.handedOverAt).toLocaleString('de-DE')}` : ''} – Ergebnis geht an die Firma.
                              </p>
                            ) : (
                              <p className="text-xs">Eigener Lead.</p>
                            )}
                            {h.followUpAt && (
                              <p className="text-xs text-sky-900">Nachfass-Anruf geplant: {new Date(h.followUpAt).toLocaleString('de-DE')}</p>
                            )}
                            {h.sale && (
                              <p className="text-xs text-emerald-800">
                                Verkauft: {h.sale.model} · {eurTxt(h.sale.priceGross)} brutto ·{' '}
                                {h.sale.payment === 'RATEN' ? `${h.sale.installments} Raten` : 'Einmalzahlung'}
                              </p>
                            )}
                            <HanseBookingPanel
                              leadId={String(ld.id)}
                              postalCode={ld.postal_code}
                              onChanged={(message, ok) => {
                                setPartnerToast({ type: ok ? 'success' : 'error', message });
                                setTimeout(() => setPartnerToast(null), 6000);
                              }}
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                disabled={hanseBusy}
                                className={`${btn} bg-sky-700 hover:bg-sky-600`}
                                onClick={() => {
                                  const days = window.prompt('Wasseranalyse erledigt. Nachfass-Anruf in wie vielen Tagen?', '2');
                                  if (days === null) return;
                                  hanseCall(`/api/hanse/leads/${ld.id}/outcome`, { outcome: 'ANALYSIS_DONE', followUpDays: Number(days) || 2 }, 'Rückruf für das Filterangebot angelegt.');
                                }}
                              >
                                Wasseranalyse erledigt
                              </button>
                              <button
                                disabled={hanseBusy}
                                className={`${btn} bg-emerald-600 hover:bg-emerald-500`}
                                onClick={() => setHanseSale({ leadId: String(ld.id), kind: 'outcome' })}
                              >
                                Verkauft
                              </button>
                              <button
                                disabled={hanseBusy}
                                className={`${btn} bg-rose-600 hover:bg-rose-500`}
                                onClick={() => {
                                  const note = window.prompt('Kein Interesse – Begründung (sieht die Firma):', 'Kein Interesse');
                                  if (note === null) return;
                                  hanseCall(`/api/hanse/leads/${ld.id}/outcome`, { outcome: 'NO_INTEREST', note }, 'Gespeichert.');
                                }}
                              >
                                Kein Interesse
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            {!h.mode && (
                              <p className="text-xs">Noch nicht festgelegt, wer für den Wasserfilter nachtelefoniert.</p>
                            )}
                            {h.mode === 'HANDOVER' && (
                              <p className="text-xs">
                                An Calendra übergeben{h.handedOverAt ? ` am ${new Date(h.handedOverAt).toLocaleString('de-DE')}` : ''}. Calendra macht Wasseranalyse und
                                Filterangebot – {eurTxt(hanse.commission.HANDOVER)} je Verkauf.
                              </p>
                            )}
                            {h.mode === 'SELF' && (
                              <p className="text-xs">
                                Sie rufen selbst nach – {eurTxt(hanse.commission.SELF)} je Verkauf, nach Bestätigung durch Calendra.
                                {h.saleReported && ` Verkauf gemeldet am ${new Date(h.saleReported.at).toLocaleString('de-DE')} – wartet auf Bestätigung.`}
                              </p>
                            )}
                            {!h.commission && (
                              <div className="flex flex-wrap gap-2">
                                {h.mode !== 'HANDOVER' && (
                                  <button
                                    disabled={hanseBusy}
                                    className={`${btn} bg-sky-700 hover:bg-sky-600`}
                                    onClick={() =>
                                      window.confirm(`An Calendra übergeben? Calendra ruft an, ${eurTxt(hanse.commission.HANDOVER)} je Verkauf.`) &&
                                      hanseCall(`/api/hanse/leads/${ld.id}/mode`, { mode: 'HANDOVER' }, 'An Calendra übergeben.')
                                    }
                                  >
                                    An Calendra übergeben ({eurTxt(hanse.commission.HANDOVER)})
                                  </button>
                                )}
                                {!h.mode && (
                                  <button
                                    disabled={hanseBusy}
                                    className={`${btn} bg-slate-700 hover:bg-slate-600`}
                                    onClick={() => hanseCall(`/api/hanse/leads/${ld.id}/mode`, { mode: 'SELF' }, 'Sie rufen selbst nach.')}
                                  >
                                    Selbst nachtelefonieren ({eurTxt(hanse.commission.SELF)})
                                  </button>
                                )}
                                {h.mode === 'SELF' && !h.saleReported && (
                                  <button
                                    disabled={hanseBusy}
                                    className={`${btn} bg-emerald-600 hover:bg-emerald-500`}
                                    onClick={() => setHanseSale({ leadId: String(ld.id), kind: 'report' })}
                                  >
                                    Verkauf melden
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        )}
                        {hanseSale && hanseSale.leadId === String(ld.id) && (
                          <HanseSaleModal
                            title={hanseSale.kind === 'outcome' ? 'Wasserfilter verkauft' : 'Verkauf melden'}
                            withNote={hanseSale.kind === 'report'}
                            busy={hanseBusy}
                            onCancel={() => setHanseSale(null)}
                            onSubmit={async (sale, note) => {
                              setHanseSale(null);
                              if (hanseSale.kind === 'outcome') {
                                await hanseCall(`/api/hanse/leads/${ld.id}/outcome`, { outcome: 'SOLD', sale }, 'Verkauf gespeichert.');
                              } else {
                                await hanseCall(`/api/hanse/leads/${ld.id}/sale-report`, { note, sale }, 'Verkauf gemeldet – Calendra bestätigt.');
                              }
                            }}
                          />
                        )}
                      </div>
                    );
                  })()}

                  {viaPlatform ? (
                    (() => {
                      const rv = (leadDetail.lead as any).extra_data?.platformReview;
                      return (
                        <div className="bg-slate-900 rounded-xl p-4 text-white space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-sky-300 uppercase tracking-wider">Weiterleitung über Calendra</span>
                            <span
                              className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                                !rv
                                  ? 'bg-amber-500/20 text-amber-200'
                                  : rv.decision === 'STORNO'
                                    ? 'bg-rose-500 text-white'
                                    : rv.decision === 'RETURNED'
                                      ? 'bg-amber-500 text-white'
                                      : 'bg-emerald-500 text-white'
                              }`}
                            >
                              {rv ? rv.label : 'In Prüfung bei Calendra'}
                            </span>
                          </div>
                          {rv?.reason && <p className="text-xs text-slate-200">Begründung: {rv.reason}</p>}
                          {rv?.at && <p className="text-[11px] text-slate-400">Entschieden am {new Date(rv.at).toLocaleString('de-DE')}</p>}
                          <p className="text-[11px] text-slate-400">
                            Ihre Leads gehen zuerst an Calendra. Calendra leitet sie an die Abnehmer weiter und legt den Status fest.
                          </p>
                        </div>
                      );
                    })()
                  ) : (
                    <>
                  {/* B2B Partner API Integration Card (Aroundhome GmbH / Employer Outbound & Inbound) */}
                  <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 text-white rounded-xl p-4 space-y-3.5 border border-slate-700/60 shadow-lg">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-cyan-400" />
                        <span className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider">
                          B2B Partner-API &amp; Arbeitgeber
                        </span>
                      </div>
                      {leadDetail.lead.partnerStatus ? (
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                            leadDetail.lead.partnerStatus === 'SOLD'
                              ? 'bg-emerald-500 text-white'
                              : leadDetail.lead.partnerStatus === 'APPOINTMENT_SET'
                              ? 'bg-blue-500 text-white'
                              : leadDetail.lead.partnerStatus === 'REJECTED'
                              ? 'bg-rose-500 text-white'
                              : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                          }`}
                        >
                          {leadDetail.lead.partnerStatus === 'SOLD'
                            ? `Abschluss${leadDetail.lead.commissionEur ? ` (+${leadDetail.lead.commissionEur} €)` : ''}`
                            : leadDetail.lead.partnerStatus === 'APPOINTMENT_SET'
                            ? `Termin${leadDetail.lead.commissionEur ? ` (+${leadDetail.lead.commissionEur} €)` : ''}`
                            : leadDetail.lead.partnerStatus === 'REJECTED'
                            ? 'Storno'
                            : 'Übermittelt'}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 bg-slate-800 px-2 py-0.5 rounded">
                          Noch nicht übermittelt
                        </span>
                      )}
                    </div>

                    {/* Delivery Status or Dispatch Selector */}
                    {leadDetail.lead.partnerDeliveryId ? (
                      <div className="bg-white/5 rounded-lg p-3 text-xs space-y-1.5 border border-white/10">
                        <div className="flex justify-between text-slate-300">
                          <span>Empfänger / Partner:</span>
                          <strong className="text-white">{leadDetail.lead.partnerName || 'Aroundhome GmbH'}</strong>
                        </div>
                        <div className="flex justify-between text-slate-300">
                          <span>Zustellungs-ID:</span>
                          <span className="font-mono text-cyan-300 text-[11px]">{leadDetail.lead.partnerDeliveryId}</span>
                        </div>
                        {(() => {
                          const d = (leadDetail.lead as any).extra_data?.aroundhomeDelivery || {};
                          const p = d.partner || {};
                          const first = d.response?.lead || {};
                          const label = p.label ?? first.status?.label ?? p.code ?? first.status?.code;
                          const reason = p.reason ?? (p.code ? null : first.status?.reason);
                          const vipId = p.vipcallLeadId ?? first.lead_id;
                          const money = p.money ?? first.money;
                          return (
                            <>
                              {vipId != null && (
                                <div className="flex justify-between text-slate-300">
                                  <span>VIP Call Lead-Nr.:</span>
                                  <span className="font-mono text-white">{String(vipId)}</span>
                                </div>
                              )}
                              {label && (
                                <div className="flex justify-between text-slate-300">
                                  <span>Status bei Aroundhome:</span>
                                  <strong className="text-white">{label}</strong>
                                </div>
                              )}
                              {reason && (
                                <div className="flex justify-between text-slate-300">
                                  <span>Grund:</span>
                                  <strong className="text-rose-300">{reason}</strong>
                                </div>
                              )}
                              {money && Number(money.amount) > 0 && (
                                <div className="flex justify-between text-slate-300">
                                  <span>Vergütung:</span>
                                  <strong className="text-emerald-300">{Number(money.amount).toFixed(2)} {money.currency || 'EUR'}</strong>
                                </div>
                              )}
                              {p.updatedAt && (
                                <div className="flex justify-between text-slate-400 text-[11px]">
                                  <span>Letzte Rückmeldung:</span>
                                  <span>{new Date(p.updatedAt).toLocaleString('de-DE')}</span>
                                </div>
                              )}
                            </>
                          );
                        })()}
                        {leadDetail.lead.commissionEur ? (
                          <div className="flex justify-between text-emerald-400 font-semibold pt-1 border-t border-white/10">
                            <span>Vergütete Provision:</span>
                            <span>+{leadDetail.lead.commissionEur} €</span>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <label className="text-[10px] text-slate-300 uppercase tracking-wider block">
                          Ziel-Partner für REST-API Lead-Push:
                        </label>
                        <select
                          value={selectedBuyerId}
                          onChange={(e) => setSelectedBuyerId(e.target.value)}
                          className="w-full p-2 bg-slate-800 border border-slate-700 rounded-lg text-white text-xs focus:ring-1 focus:ring-cyan-500 focus:outline-none"
                        >
                          {buyersList.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => handleQuickDeliver(leadDetail.lead, selectedBuyerId)}
                          disabled={deliveringPartner}
                          className="w-full py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-1.5 transition shadow-sm"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {deliveringPartner
                              ? 'Wird an Partner übermittelt...'
                              : 'Lead jetzt per API an Partner senden'}
                          </span>
                        </button>
                      </div>
                    )}

                  </div>

                  {(() => {
                    const ln = (leadDetail.lead as any).extra_data?.leadnodesDelivery;
                    return (
                      <div className="bg-slate-900 rounded-xl p-4 text-white space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-violet-300 uppercase tracking-wider">Leadnodes</span>
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                              ln?.ok ? 'bg-violet-500/20 text-violet-200 border border-violet-400/30' : ln ? 'bg-rose-500/20 text-rose-200' : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {ln?.ok ? 'Übermittelt' : ln ? 'Fehlgeschlagen' : 'Noch nicht übermittelt'}
                          </span>
                        </div>
                        {ln && (
                          <div className="bg-white/5 rounded-lg p-3 text-xs space-y-1.5 border border-white/10">
                            {ln.leadnodesLeadId != null && (
                              <div className="flex justify-between text-slate-300">
                                <span>Leadnodes Lead-Nr.:</span>
                                <span className="font-mono text-white">{String(ln.leadnodesLeadId)}</span>
                              </div>
                            )}
                            <div className="flex justify-between text-slate-300">
                              <span>{ln.ok ? 'Gesendet:' : 'Letzter Versuch:'}</span>
                              <span>{new Date(ln.sentAt).toLocaleString('de-DE')}</span>
                            </div>
                            {!ln.ok && ln.message && <div className="text-rose-300">{ln.message}</div>}
                          </div>
                        )}
                        {!ln?.ok && !canLeadnodes(leadDetail.lead) && (
                          <p className="text-xs text-slate-400">
                            Für das Projekt „{leadDetail.lead.project_name || projectSlug(leadDetail.lead)}“ ist noch kein Leadnodes-Lead-Typ hinterlegt.
                          </p>
                        )}
                        {!ln?.ok && canLeadnodes(leadDetail.lead) && (
                          <button
                            onClick={() => handleQuickDeliver(leadDetail.lead, LEADNODES_BUYER_ID)}
                            disabled={deliveringPartner}
                            className="w-full py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-1.5 transition shadow-sm"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{deliveringPartner ? 'Wird übermittelt…' : 'An Leadnodes senden'}</span>
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {/* QC Reviewer Action Panel */}
                  <div className="bg-slate-900 rounded-xl p-4 text-white space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-sky-400 uppercase tracking-wider">
                        QC-Prüfung & Freigabe
                      </span>
                      <span className="text-[10px] text-slate-400">Aktueller Status: {leadDetail.lead.status}</span>
                    </div>

                    {/* Action buttons */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={() => setQcAction('APPROVE')}
                        className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                          qcAction === 'APPROVE'
                            ? 'bg-emerald-500 text-white ring-2 ring-emerald-300'
                            : 'bg-slate-800 text-emerald-400 hover:bg-slate-700'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Bestätigen</span>
                      </button>

                      <button
                        onClick={() => setQcAction('REJECT')}
                        className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                          qcAction === 'REJECT'
                            ? 'bg-rose-600 text-white ring-2 ring-rose-300'
                            : 'bg-slate-800 text-rose-400 hover:bg-slate-700'
                        }`}
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Storno</span>
                      </button>

                      <button
                        onClick={() => setQcAction('REQUEST_RECALL')}
                        className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                          qcAction === 'REQUEST_RECALL'
                            ? 'bg-sky-600 text-white ring-2 ring-sky-300'
                            : 'bg-slate-800 text-sky-400 hover:bg-slate-700'
                        }`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Rückruf</span>
                      </button>
                    </div>

                    {/* Reason input when action selected */}
                    {qcAction && (
                      <div className="space-y-2 pt-2 border-t border-slate-800 animate-in fade-in">
                        <label className="text-[10px] text-slate-300 uppercase tracking-wider block">
                          Begründung (Pflichtfeld für Audit):
                        </label>
                        <textarea
                          rows={2}
                          value={qcReason}
                          onChange={(e) => setQcReason(e.target.value)}
                          placeholder="z.B. Eigentümernachweis erbracht, Gesprächsaufzeichnung positiv geprüft..."
                          className="w-full p-2 bg-slate-800 border border-slate-700 rounded-lg text-white text-xs placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                        />
                        <button
                          onClick={handleQcSubmit}
                          disabled={submittingQc || !qcReason.trim()}
                          className="w-full py-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold rounded-lg text-xs transition"
                        >
                          {submittingQc ? 'Wird gespeichert...' : 'QC-Entscheidung verbindlich speichern'}
                        </button>
                      </div>
                    )}
                  </div>
                    </>
                  )}

                  {/* Audit Timeline Events */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5" />
                      <span>Ereignis-Historie (Audit)</span>
                    </span>
                    <div className="space-y-1.5">
                      {leadDetail.events.map((ev) => (
                        <div key={ev.id} className="text-[11px] p-2.5 bg-slate-50 rounded-lg border border-slate-100 flex items-start justify-between">
                          <div>
                            <span className="font-semibold text-slate-800">{ev.event_type}</span>
                            <div className="text-slate-500 mt-0.5">{JSON.stringify(ev.payload)}</div>
                          </div>
                          <span className="text-[10px] text-slate-400 whitespace-nowrap ml-2">
                            {new Date(ev.created_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
