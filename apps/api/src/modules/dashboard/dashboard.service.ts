import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../common/services/database.service.js';
import { runAsSystem } from '../../common/services/request-context.js';
import { AgentStateService } from '../dialer/agent-state.service.js';

export interface ActiveAgentDto {
  id: string;
  name: string;
  companyName: string;
  status: 'ON_CALL' | 'WRAP_UP' | 'DIALING' | 'JOINING' | 'READY' | 'WAITING' | 'PAUSE';
  statusLabelDe: string;
  statusLabelTr: string;
  durationSeconds: number;
  durationFormatted: string;
  durationCategory: 'light' | 'medium' | 'dark';
}

@Injectable()
export class DashboardService {
  constructor(
    private db: DatabaseService,
    private agentState: AgentStateService,
  ) {}

  /**
   * Notification feed for the bell: Aroundhome/VIP Call status changes, failed
   * deliveries, QC decisions and new leads that did not come from a CSV import.
   * `since` (ISO time the user last opened the bell) drives the unread count.
   */
  async getNotifications(tenantId: string, since?: string, limit = 30) {
    const sinceDate = since && !isNaN(Date.parse(since)) ? new Date(since).toISOString() : null;
    const where = `e.tenant_id = $1
        AND (
          e.event_type IN ('AROUNDHOME_STATUS', 'AROUNDHOME_DELIVERY_FAILED', 'LEADNODES_DELIVERY_FAILED', 'LEAD_QC_APPROVED', 'LEAD_QC_REJECTED', 'PLATFORM_REVIEW', 'HANSE_COMMISSION')
          OR (e.event_type = 'LEAD_CREATED' AND l.batch_id IS NULL)
        )`;
    const [rows, unread] = await Promise.all([
      this.db.query(
        `SELECT e.id, e.lead_id, e.event_type, e.payload, e.created_at, l.first_name, l.last_name
           FROM lead_events e JOIN leads l ON l.id = e.lead_id
          WHERE ${where}
          ORDER BY e.created_at DESC
          LIMIT $2`,
        [tenantId, Math.min(Math.max(limit, 1), 100)],
      ),
      this.db.query(
        `SELECT COUNT(*)::int AS n FROM (
           SELECT 1 FROM lead_events e JOIN leads l ON l.id = e.lead_id
            WHERE ${where} AND ($2::timestamptz IS NULL OR e.created_at > $2::timestamptz)
            LIMIT 100) x`,
        [tenantId, sinceDate],
      ),
    ]);
    return {
      unread: unread.rows[0]?.n ?? 0,
      items: rows.rows.map((r: any) => describeNotification(r)),
    };
  }

  /**
   * Counters for leads handed to Aroundhome (VIP Call), by the latest partner status:
   * sold (approved/paid), storno (rejected), Rückfrage (returned) and still in review.
   */
  async getPartnerStats(tenantId: string) {
    const res = await this.db.query(
      `WITH d AS (
         SELECT lower(COALESCE(
                  extra_data->'aroundhomeDelivery'->'partner'->>'code',
                  extra_data->'aroundhomeDelivery'->'response'->'lead'->'status'->>'code', '')) AS code,
                CASE WHEN COALESCE(extra_data->'aroundhomeDelivery'->'partner'->'money'->>'amount', '') ~ '^[0-9]+(\\.[0-9]+)?$'
                     THEN (extra_data->'aroundhomeDelivery'->'partner'->'money'->>'amount')::numeric ELSE 0 END AS amount
           FROM leads
          WHERE tenant_id = $1 AND extra_data->'aroundhomeDelivery'->>'ok' = 'true')
       SELECT COUNT(*)::int AS sent,
              COUNT(*) FILTER (WHERE code IN ('approved', 'accepted', 'paid', 'sold'))::int AS sold,
              COUNT(*) FILTER (WHERE code IN ('rejected', 'qc_rejected', 'storno', 'duplicate'))::int AS storno,
              COUNT(*) FILTER (WHERE code IN ('returned', 'qc_returned'))::int AS returned,
              COALESCE(SUM(amount) FILTER (WHERE code IN ('approved', 'accepted', 'paid', 'sold')), 0)::float AS sold_eur
         FROM d`,
      [tenantId],
    );
    const r = res.rows[0] || {};
    const sent = Number(r.sent) || 0;
    const sold = Number(r.sold) || 0;
    const storno = Number(r.storno) || 0;
    const returned = Number(r.returned) || 0;
    return {
      sent,
      routed: Math.max(0, sent - sold - storno - returned),
      sold,
      storno,
      returned,
      soldEur: Math.round((Number(r.sold_eur) || 0) * 100) / 100,
    };
  }

  /** New leads of the companies on the platform (for the platform operator's bell). */
  async getCustomerLeadNotifications(since?: string, limit = 20) {
    const sinceDate = since && !isNaN(Date.parse(since)) ? new Date(since).toISOString() : null;
    return runAsSystem(async () => {
      const where = `t.is_platform_customer = true`;
      const [rows, unread] = await Promise.all([
        this.db.query(
          `SELECT l.id, l.first_name, l.last_name, l.created_at, t.name AS tenant_name, p.name AS project_name
             FROM leads l JOIN tenants t ON t.id = l.tenant_id LEFT JOIN projects p ON p.id = l.project_id
            WHERE ${where} ORDER BY l.created_at DESC LIMIT $1`,
          [limit],
        ),
        this.db.query(
          `SELECT COUNT(*)::int AS n FROM (SELECT 1 FROM leads l JOIN tenants t ON t.id = l.tenant_id
            WHERE ${where} AND ($1::timestamptz IS NULL OR l.created_at > $1::timestamptz) LIMIT 100) x`,
          [sinceDate],
        ),
      ]);
      const reports = await this.db.query(
        `SELECT e.id, e.lead_id, e.created_at, l.first_name, l.last_name, t.name AS tenant_name
           FROM lead_events e JOIN leads l ON l.id = e.lead_id JOIN tenants t ON t.id = e.tenant_id
          WHERE e.event_type = 'HANSE_SALE_REPORTED' AND t.is_platform_customer = true
            AND ($1::timestamptz IS NULL OR e.created_at > $1::timestamptz - interval '30 days')
          ORDER BY e.created_at DESC LIMIT 20`,
        [sinceDate],
      );
      const reportItems = reports.rows.map((r: any) => ({
        id: `hansesale-${r.id}`,
        leadId: r.lead_id,
        type: 'HANSE_SALE_REPORTED',
        tone: 'warning' as const,
        title: `Verkauf gemeldet · ${r.tenant_name}`,
        body: `${[r.first_name, r.last_name].filter(Boolean).join(' ')} · Hanse Wasserfilter – bitte bestätigen`,
        createdAt: new Date(r.created_at).toISOString(),
        href: `/platform-leads?lead=${r.lead_id}`,
      }));
      const newReports = sinceDate ? reportItems.filter((i: any) => i.createdAt > sinceDate).length : reportItems.length;
      return {
        unread: (unread.rows[0]?.n ?? 0) + newReports,
        items: [...reportItems, ...rows.rows.map((r: any) => ({
          id: `firmlead-${r.id}`,
          leadId: r.id,
          type: 'COMPANY_LEAD',
          tone: 'info' as const,
          title: `Neuer Lead · ${r.tenant_name}`,
          body: `${[r.first_name, r.last_name].filter(Boolean).join(' ')}${r.project_name ? ` · ${r.project_name}` : ''}`,
          createdAt: new Date(r.created_at).toISOString(),
          href: `/platform-leads?lead=${r.id}`,
        }))].sort((a: any, b: any) => b.createdAt.localeCompare(a.createdAt)),
      };
    });
  }

  /** Real figures from the database (no demo defaults). */
  async getStats(tenantId: string) {
    const leads = await this.db.query(
      `SELECT
         COUNT(*) FILTER (WHERE created_at >= date_trunc('month', NOW()))::int AS leads_this_month,
         COUNT(*) FILTER (WHERE status IN ('QC_PENDING', 'IN_REVIEW'))::int AS in_qc,
         COUNT(*) FILTER (WHERE status IN ('CONFIRMED', 'SOLD', 'ROUTED') AND updated_at >= date_trunc('month', NOW()))::int AS confirmed_month,
         COUNT(*) FILTER (WHERE status IN ('STORNO', 'REJECTED', 'RETURNED') AND updated_at >= date_trunc('month', NOW()))::int AS storno_month,
         COUNT(*) FILTER (WHERE status = 'NEW' AND consent_verified = true AND dnc_flag = false)::int AS ready_to_call
       FROM leads WHERE tenant_id = $1`,
      [tenantId],
    );
    const money = await this.db.query(
      `SELECT
         COALESCE((SELECT SUM(total_amount) FROM invoices WHERE tenant_id = $1 AND status NOT IN ('PAID', 'CANCELLED')), 0)::float AS open_due,
         COALESCE((SELECT SUM(sale_price) FROM lead_sales WHERE tenant_id = $1 AND status = 'COMPLETED'
                     AND sold_at >= date_trunc('month', NOW())), 0)::float AS next_month`,
      [tenantId],
    );
    const l = leads.rows[0] || {};
    const m = money.rows[0] || {};
    const agents = this.agentState.getActiveAgents(tenantId);

    return {
      kpi: {
        leadsThisMonth: l.leads_this_month || 0,
        inQc: l.in_qc || 0,
        confirmedMonth: l.confirmed_month || 0,
        stornoMonth: l.storno_month || 0,
        openDueEur: Number(m.open_due || 0),
        nextMonthEur: Number(m.next_month || 0),
      },
      liveDialer: {
        readyToCall: l.ready_to_call || 0,
        customersBeingCalled: agents.filter((a) => a.status === 'ON_CALL' || a.status === 'DIALING').length,
        agentsOnline: agents.length,
        agentsJoining: agents.filter((a) => a.status === 'JOINING').length,
        dialingManually: agents.filter((a) => a.status === 'DIALING').length,
      },
    };
  }

  async getActiveAgents(tenantId: string, companyFilter?: string): Promise<{
    onlineCount: number;
    waitingCount: number;
    agents: ActiveAgentDto[];
  }> {
    const live = this.agentState
      .getActiveAgents(tenantId)
      .filter((a) => !companyFilter || companyFilter === 'ALL' || a.companyName === companyFilter);
    const agents: ActiveAgentDto[] = live.map((a) => ({
      id: a.agentId,
      name: a.name,
      companyName: a.companyName,
      status: a.status as ActiveAgentDto['status'],
      statusLabelDe: a.statusLabelDe,
      statusLabelTr: a.statusLabelTr,
      durationSeconds: a.durationSeconds,
      durationFormatted: a.durationFormatted,
      durationCategory: a.durationCategory,
    }));
    return {
      onlineCount: agents.length,
      waitingCount: agents.filter((a) => a.status === 'WAITING' || a.status === 'READY').length,
      agents,
    };
  }

  /** Agent rankings and the caller's own figures, computed from real leads. */
  async getLeaderboard(tenantId: string, userId?: string) {
    const ranking = async (since: string) =>
      (
        await this.db.query(
          `SELECT COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name)) AS name, COUNT(*)::int AS count
           FROM leads l
           JOIN users u ON u.id::text = l.extra_data->>'createdBy'
           WHERE l.tenant_id = $1 AND l.created_at >= ${since}
           GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
          [tenantId],
        )
      ).rows;

    const today = await ranking(`date_trunc('day', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin'`);
    const month = await ranking(`date_trunc('month', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin'`);

    let me = { total: 0, last30Days: 0, recent: [] as any[] };
    if (userId && /^[0-9a-f-]{36}$/i.test(userId)) {
      const counts = await this.db.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS last30
         FROM leads WHERE tenant_id = $1 AND extra_data->>'createdBy' = $2`,
        [tenantId, userId],
      );
      const recent = await this.db.query(
        `SELECT l.id, l.first_name, l.last_name, l.status, l.created_at, p.name AS project_name
         FROM leads l LEFT JOIN projects p ON p.id = l.project_id
         WHERE l.tenant_id = $1 AND l.extra_data->>'createdBy' = $2
         ORDER BY l.created_at DESC LIMIT 10`,
        [tenantId, userId],
      );
      me = { total: counts.rows[0]?.total || 0, last30Days: counts.rows[0]?.last30 || 0, recent: recent.rows };
    }
    return { today, month, me };
  }

  /** Live floor figures for the wallboard (today, Europe/Berlin), from the calls table. */
  async getWallboard(tenantId: string) {
    const day = `date_trunc('day', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin'`;
    const totals = await this.db.query(
      `SELECT
         COUNT(*) FILTER (WHERE c.start_time >= ${day})::int AS calls_today,
         COUNT(*) FILTER (WHERE c.start_time >= ${day} - INTERVAL '1 day' AND c.start_time < ${day})::int AS calls_yesterday,
         COUNT(*) FILTER (WHERE c.start_time >= ${day} AND w.counts_as_conversion)::int AS conversions_today,
         COUNT(*) FILTER (WHERE c.start_time >= ${day} AND c.answer_time IS NOT NULL)::int AS answered_today,
         COALESCE(SUM(c.duration_seconds) FILTER (WHERE c.start_time >= ${day}), 0)::int AS talk_today
       FROM calls c LEFT JOIN wrapup_codes w ON w.id = c.wrapup_code_id
       WHERE c.tenant_id = $1 AND c.start_time >= ${day} - INTERVAL '1 day'`,
      [tenantId],
    );
    const board = await this.db.query(
      `SELECT COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name)) AS name,
              COUNT(*) FILTER (WHERE w.counts_as_conversion)::int AS conversions,
              COUNT(*)::int AS calls,
              COALESCE(SUM(c.duration_seconds), 0)::int AS talk_seconds
       FROM calls c JOIN users u ON u.id = c.agent_id LEFT JOIN wrapup_codes w ON w.id = c.wrapup_code_id
       WHERE c.tenant_id = $1 AND c.start_time >= ${day}
       GROUP BY 1 ORDER BY conversions DESC, calls DESC LIMIT 10`,
      [tenantId],
    );
    const t = totals.rows[0] || {};
    const callsToday = t.calls_today || 0;
    const answered = t.answered_today || 0;
    return {
      callsToday,
      callsYesterday: t.calls_yesterday || 0,
      conversionsToday: t.conversions_today || 0,
      conversionRatePercent: answered ? Number(((t.conversions_today / answered) * 100).toFixed(1)) : 0,
      talkSecondsToday: t.talk_today || 0,
      avgTalkSeconds: answered ? Math.round((t.talk_today || 0) / answered) : 0,
      reachRatePercent: callsToday ? Number(((answered / callsToday) * 100).toFixed(1)) : 0,
      leaderboard: board.rows,
    };
  }
}


export interface NotificationItem {
  id: string;
  leadId: string;
  type: string;
  tone: 'success' | 'danger' | 'warning' | 'info';
  title: string;
  body: string;
  createdAt: string;
}

const STORNO_CODES = new Set(['rejected', 'qc_rejected', 'storno', 'duplicate', 'cancelled']);
const SOLD_CODES = new Set(['approved', 'accepted', 'paid', 'sold']);

export function describeNotification(r: any): NotificationItem {
  const name = [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || 'Lead';
  const p = (typeof r.payload === 'string' ? safeJson(r.payload) : r.payload) || {};
  const base = {
    id: r.id,
    leadId: r.lead_id,
    type: r.event_type,
    createdAt: new Date(r.created_at).toISOString(),
  };
  switch (r.event_type) {
    case 'AROUNDHOME_STATUS': {
      const code = String(p.code || '').toLowerCase();
      const amount = Number(p.money?.amount);
      const money = Number.isFinite(amount) && amount > 0 ? ` · ${amount.toFixed(2).replace('.', ',')} €` : '';
      const tone = SOLD_CODES.has(code) ? 'success' : STORNO_CODES.has(code) ? 'danger' : code.includes('return') ? 'warning' : 'info';
      return {
        ...base,
        tone,
        title: `Aroundhome: ${p.label || p.code || 'Statusänderung'}`,
        body: `${name}${p.reason ? ` – ${p.reason}` : ''}${money}`,
      };
    }
    case 'AROUNDHOME_DELIVERY_FAILED':
      return { ...base, tone: 'danger', title: 'Übermittlung an Aroundhome fehlgeschlagen', body: name };
    case 'PLATFORM_REVIEW': {
      const d = String(p.decision || '');
      const tone = d === 'SOLD' || d === 'CONFIRMED' ? 'success' : d === 'STORNO' ? 'danger' : d === 'RETURNED' ? 'warning' : 'info';
      return { ...base, tone, title: `Calendra: ${p.label || d}`, body: `${name}${p.reason ? ` – ${p.reason}` : ''}` };
    }
    case 'HANSE_COMMISSION': {
      const amount = Number(p.amount);
      return {
        ...base,
        tone: 'success',
        title: `Provision gebucht: ${Number.isFinite(amount) ? amount.toFixed(2).replace('.', ',') : '?'} €`,
        body: `${name} · Hanse Wasserfilter`,
      };
    }
    case 'LEADNODES_DELIVERY_FAILED':
      return { ...base, tone: 'danger', title: 'Übermittlung an Leadnodes fehlgeschlagen', body: `${name}${p.message ? ` – ${p.message}` : ''}` };
    case 'LEAD_QC_APPROVED':
      return { ...base, tone: 'success', title: 'QC bestätigt', body: name };
    case 'LEAD_QC_REJECTED':
      return { ...base, tone: 'danger', title: 'QC abgelehnt', body: name };
    default:
      return { ...base, tone: 'info', title: 'Neuer Lead', body: `${name}${p.source ? ` · ${p.source}` : ''}` };
  }
}

function safeJson(s: string) {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}
