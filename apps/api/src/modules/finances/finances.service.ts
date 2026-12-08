import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { TelephonySipService } from '../telephony/telephony-sip.service.js';
import { randomInt } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { TelegramService } from '../../common/services/telegram.service.js';
import { runAsSystem, runAsTenant } from '../../common/services/request-context.js';
import { isPlatformTenant } from '../../common/security/secrets.js';

export interface CdrRecord {
  id: string;
  tenantId: string;
  agentName: string;
  calleeNumber: string;
  durationSeconds: number;
  durationFormatted: string;
  costEur: number;
  outcome: string;
  recordingUrl: string;
  timestamp: string;
}

export interface TopupRequest {
  id: string;
  tenantId: string;
  amountEur: number;
  amountTry?: number;
  referenceCode: string;
  senderName: string;
  bankName: string;
  accountHolder: string;
  iban: string;
  notes?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  approvedAt?: string;
  approvedBy?: string;
}

const isUuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/**
 * Cash, wallet balance, minute costs, bank transfer top-ups and call detail records.
 * All figures come from the database (wallets, ledger_entries, lead_sales, invoices, calls,
 * topup_requests). Without a configured database everything is empty / zero – never demo values.
 */
@Injectable()
export class FinancesService {
  private readonly logger = new Logger(FinancesService.name);

  /** Bank account for top-ups by bank transfer (real account of the platform operator). */
  public readonly bankInfo = {
    bankName: process.env.TOPUP_BANK_NAME || 'Ziraat Bankası',
    accountHolder: process.env.TOPUP_ACCOUNT_HOLDER || 'Taha Eren Bal',
    iban: process.env.TOPUP_IBAN || 'TR04 0001 0090 1071 3847 7050 01',
    ibanRaw: (process.env.TOPUP_IBAN || 'TR04 0001 0090 1071 3847 7050 01').replace(/\s/g, ''),
    currency: 'EUR / TRY',
    note: 'Lütfen havale/EFT açıklama kısmına ekrandaki referans kodunu mutlaka yazınız.',
  };

  constructor(
    private readonly db: DatabaseService,
    private readonly telegramService: TelegramService,
    @Optional() private readonly sip?: TelephonySipService,
  ) {}

  /** After money came in: switch a blocked SIP access on again (never blocks the top-up). */
  private async reopenSip(tenantId: string) {
    await this.sip?.enforce(tenantId).catch((e: any) => this.logger.warn(`SIP-Freigabe: ${e?.message}`));
  }

  private get useDb() {
    return isDatabaseConfigured();
  }

  // ---------------------------------------------------------------- Cash / income
  public async getKasaIncome(tenantId: string) {
    if (!this.useDb) {
      return { salesCount: 0, salesTotalEur: 0, averagePerSaleEur: 0, totalRealizedIncomeEur: 0, totalCommissionsPaidEur: 0, offenFälligEur: 0, naechsterMonatEur: 0, incomeEntries: [] };
    }
    const sums = await this.db.query(
      `SELECT
         COALESCE((SELECT SUM(sale_price) FROM lead_sales WHERE tenant_id = $1 AND status = 'COMPLETED' AND return_status <> 'APPROVED'), 0)::float AS realized,
         COALESCE((SELECT SUM(total_amount) FROM invoices WHERE tenant_id = $1 AND status NOT IN ('PAID', 'CANCELLED')), 0)::float AS open_due,
         COALESCE((SELECT SUM(sale_price) FROM lead_sales WHERE tenant_id = $1 AND status = 'COMPLETED'
                     AND sold_at >= date_trunc('month', NOW())), 0)::float AS next_month,
         (SELECT COUNT(*) FROM lead_sales WHERE tenant_id = $1 AND status = 'COMPLETED' AND return_status <> 'APPROVED')::int AS sale_count`,
      [tenantId],
    );
    const entries = await this.db.query(
      `SELECT s.id, s.sale_price, s.sold_at, s.status, b.name AS buyer
       FROM lead_sales s LEFT JOIN buyers b ON b.id = s.buyer_id
       WHERE s.tenant_id = $1 ORDER BY s.sold_at DESC LIMIT 100`,
      [tenantId],
    );
    // Fees Aroundhome reported via VIP Call (status webhook): approved = due in due_month, paid = received
    const vip = await this.db.query(
      `SELECT l.id, l.first_name, l.last_name, l.updated_at,
              l.extra_data->'aroundhomeDelivery'->'partner' AS p, NULL::text AS via_company
       FROM leads l
       WHERE l.tenant_id = $1
         AND l.extra_data->'aroundhomeDelivery'->'partner'->>'code' IN ('approved', 'paid')
         AND (l.extra_data->'aroundhomeDelivery'->'partner'->'money'->>'amount')::numeric > 0
       ORDER BY l.updated_at DESC`,
      [tenantId],
    );
    // The platform company also earns from company leads it forwarded with its own contract
    if (isPlatformTenant(tenantId)) {
      const forwarded = await runAsSystem(() =>
        this.db.query(
          `SELECT l.id, l.first_name, l.last_name, l.updated_at,
                  l.extra_data->'platformAroundhome'->'partner' AS p, t.name AS via_company
           FROM leads l JOIN tenants t ON t.id = l.tenant_id AND t.is_platform_customer
           WHERE l.extra_data->'platformAroundhome'->'partner'->>'code' IN ('approved', 'paid')
             AND (l.extra_data->'platformAroundhome'->'partner'->'money'->>'amount')::numeric > 0
           ORDER BY l.updated_at DESC`,
        ),
      );
      vip.rows.push(...forwarded.rows);
    }
    const nextMonth = new Date();
    nextMonth.setUTCDate(1);
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    const nextMonthKey = nextMonth.toISOString().slice(0, 7);
    let vipPaid = 0;
    let vipDue = 0;
    let vipNextMonth = 0;
    const vipEntries = vip.rows.map((row: any) => {
      const money = row.p?.money || {};
      const amount = Number(money.amount) || 0;
      const paid = money.state === 'paid' || row.p?.code === 'paid';
      if (paid) vipPaid += amount;
      else {
        vipDue += amount;
        if (money.due_month === nextMonthKey) vipNextMonth += amount;
      }
      return {
        id: row.id,
        source: `Aroundhome (VIP Call${row.via_company ? `, über ${row.via_company}` : ''}) – ${[row.first_name, row.last_name].filter(Boolean).join(' ')}`,
        amount,
        date: new Date(row.p?.updatedAt || row.updated_at).toISOString().slice(0, 10),
        status: paid ? 'PAID' : 'APPROVED',
        dueMonth: money.due_month || null,
        vipcallLeadId: row.p?.vipcallLeadId ?? null,
      };
    });

    const r = sums.rows[0] || {};
    const round = (n: number) => Math.round(n * 100) / 100;
    // Average commission per provisioned sale (Aroundhome approved/paid + completed lead sales)
    const salesCount = vipEntries.length + (Number(r.sale_count) || 0);
    const salesTotalEur = round(vipPaid + vipDue + Number(r.realized || 0));
    return {
      salesCount,
      salesTotalEur,
      averagePerSaleEur: salesCount > 0 ? round(salesTotalEur / salesCount) : 0,
      totalRealizedIncomeEur: round(Number(r.realized || 0) + vipPaid),
      totalCommissionsPaidEur: 0,
      offenFälligEur: round(Number(r.open_due || 0) + vipDue),
      naechsterMonatEur: round(Number(r.next_month || 0) + vipNextMonth),
      incomeEntries: [
        ...vipEntries,
        ...entries.rows.map((e: any) => ({
          id: e.id,
          source: `Lead-Verkauf${e.buyer ? ` (${e.buyer})` : ''}`,
          amount: Number(e.sale_price),
          date: new Date(e.sold_at).toISOString().slice(0, 10),
          status: e.status === 'COMPLETED' ? 'PAID' : e.status,
        })),
      ],
    };
  }

  // ---------------------------------------------------------------- Wallet / minute costs
  public async getBalanceCosts(tenantId: string) {
    let balance = 0;
    let creditLimit = 0;
    let minuteCost = 0.04;
    let threshold = 10;
    const usage = { secToday: 0, costToday: 0, secMonth: 0, costMonth: 0 };

    if (this.useDb) {
      const w = await this.db.query(
        `SELECT w.balance, w.credit_limit, t.minute_rate_eur, t.low_balance_threshold_eur
         FROM tenants t LEFT JOIN wallets w ON w.tenant_id = t.id WHERE t.id = $1`,
        [tenantId],
      );
      const row = w.rows[0] || {};
      balance = Number(row.balance || 0);
      creditLimit = Number(row.credit_limit || 0);
      minuteCost = Number(row.minute_rate_eur ?? 0.04);
      threshold = Number(row.low_balance_threshold_eur ?? 10);
      const u = await this.db.query(
        `SELECT
           COALESCE(SUM(billable_seconds) FILTER (WHERE start_time >= date_trunc('day', NOW())), 0)::int AS sec_today,
           COALESCE(SUM(cost_eur) FILTER (WHERE start_time >= date_trunc('day', NOW())), 0)::float AS cost_today,
           COALESCE(SUM(billable_seconds) FILTER (WHERE start_time >= date_trunc('month', NOW())), 0)::int AS sec_month,
           COALESCE(SUM(cost_eur) FILTER (WHERE start_time >= date_trunc('month', NOW())), 0)::float AS cost_month
         FROM calls WHERE tenant_id = $1`,
        [tenantId],
      );
      const x = u.rows[0] || {};
      usage.secToday = x.sec_today || 0;
      usage.costToday = Number(x.cost_today || 0);
      usage.secMonth = x.sec_month || 0;
      usage.costMonth = Number(x.cost_month || 0);
    }

    const isLowBalance = balance <= threshold;
    return {
      balanceEur: balance,
      creditLimitEur: creditLimit,
      availableCreditEur: balance + creditLimit,
      perMinuteCostEur: minuteCost,
      lowBalanceThresholdEur: threshold,
      isLowBalance,
      warningMessage: isLowBalance ? `Guthaben niedrig: ${balance.toFixed(2)} € — vor Anrufabbruch aufladen.` : null,
      usageStats: {
        dialedMinutesToday: Math.round(usage.secToday / 60),
        costTodayEur: Number(usage.costToday.toFixed(2)),
        dialedMinutesThisMonth: Math.round(usage.secMonth / 60),
        costThisMonthEur: Number(usage.costMonth.toFixed(2)),
      },
    };
  }

  /** Credits the wallet and writes an immutable ledger entry. */
  private async creditWallet(tenantId: string, amount: number, reference: { type: string; id: string | null; key: string; description: string }) {
    const w = await this.db.query(
      `UPDATE wallets SET balance = balance + $2, updated_at = NOW() WHERE tenant_id = $1 RETURNING id, balance`,
      [tenantId, amount],
    );
    if (!w.rows[0]) throw new NotFoundException('Kein Guthabenkonto für diese Firma gefunden.');
    await this.db.query(
      `INSERT INTO ledger_entries (tenant_id, wallet_id, tx_type, amount, balance_after, reference_type, reference_id, idempotency_key, description)
       VALUES ($1, $2, 'TOPUP', $3, $4, $5, $6, $7, $8)`,
      [tenantId, w.rows[0].id, amount, w.rows[0].balance, reference.type, reference.id, reference.key, reference.description],
    );
    return Number(w.rows[0].balance);
  }

  public async topUpWallet(tenantId: string, amount: number, actorId?: string) {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || value > 100000) {
      throw new BadRequestException('Ungültiger Betrag.');
    }
    if (!this.useDb) throw new BadRequestException('Keine Datenbank konfiguriert.');
    await this.creditWallet(tenantId, value, {
      type: 'MANUAL_TOPUP',
      id: null,
      key: `manual-topup:${tenantId}:${Date.now()}:${randomInt(1e9)}`,
      description: `Manuelle Aufladung${actorId ? ` durch ${actorId}` : ''}`,
    });
    return this.getBalanceCosts(tenantId);
  }

  public getBankInfo() {
    return this.bankInfo;
  }

  // ---------------------------------------------------------------- Top-up requests (bank transfer)
  private mapTopup(r: any): TopupRequest {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      amountEur: Number(r.amount_eur),
      referenceCode: r.reference_code,
      senderName: r.sender_name,
      bankName: this.bankInfo.bankName,
      accountHolder: this.bankInfo.accountHolder,
      iban: this.bankInfo.iban,
      notes: r.notes || '',
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
      approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : undefined,
      approvedBy: r.approved_by_name || undefined,
    };
  }

  private async findTopup(tenantId: string, id: string) {
    if (!isUuid(id)) return null;
    const res = await this.db.query(
      `SELECT t.*, (SELECT COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name)) FROM users u WHERE u.id = t.approved_by) AS approved_by_name
       FROM topup_requests t WHERE t.id = $1 AND t.tenant_id = $2`,
      [id, tenantId],
    );
    return res.rows[0] ? this.mapTopup(res.rows[0]) : null;
  }

  public async getTopupRequests(tenantId: string): Promise<TopupRequest[]> {
    if (!this.useDb) return [];
    const res = await this.db.query(
      `SELECT t.*, (SELECT COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name)) FROM users u WHERE u.id = t.approved_by) AS approved_by_name
       FROM topup_requests t WHERE t.tenant_id = $1 ORDER BY t.created_at DESC LIMIT 200`,
      [tenantId],
    );
    return res.rows.map((r: any) => this.mapTopup(r));
  }

  public async createTopupRequest(
    tenantId: string,
    data: { amountEur: number; senderName: string; notes?: string; referenceCode?: string },
    actorId?: string,
  ): Promise<TopupRequest> {
    const amount = Number(data?.amountEur);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
      throw new BadRequestException('Bitte einen gültigen Betrag angeben.');
    }
    const senderName = String(data?.senderName || '').trim();
    if (!senderName) throw new BadRequestException('Bitte den Namen des Überweisenden angeben.');
    if (!this.useDb) throw new BadRequestException('Keine Datenbank konfiguriert.');

    const referenceCode = `REF-CAL-${randomInt(100000, 999999)}`;
    const ins = await this.db.query(
      `INSERT INTO topup_requests (tenant_id, amount_eur, reference_code, sender_name, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, amount, referenceCode, senderName.slice(0, 200), String(data?.notes || '').trim() || null, isUuid(actorId) ? actorId : null],
    );
    const request = (await this.findTopup(tenantId, ins.rows[0].id))!;

    const tgLines = [
      `💰 <b>YENİ HAVALE İLE BAKİYE YÜKLEME TALEBİ!</b>`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `👤 <b>Gönderen / Müşteri:</b> <code>${request.senderName}</code>`,
      `💵 <b>Bildirilen Tutar:</b> <b>€${request.amountEur.toFixed(2)}</b>`,
      `🏦 <b>Banka:</b> ${this.bankInfo.bankName}`,
      `💳 <b>Alıcı:</b> ${this.bankInfo.accountHolder}`,
      `📌 <b>Referans Kodu:</b> <code>${request.referenceCode}</code>`,
    ];
    if (request.notes) tgLines.push(`📝 <b>Müşteri Notu:</b> <i>"${request.notes}"</i>`);
    tgLines.push(`━━━━━━━━━━━━━━━━━━━━━━━━━`, `⏰ <b>Tarih:</b> ${new Date().toLocaleString('tr-TR')}`);
    this.telegramService.sendMessage(tgLines.join('\n')).catch(() => {});
    return request;
  }

  public async approveTopupRequest(
    tenantId: string,
    requestId: string,
    approvedBy?: string,
  ): Promise<{ success: boolean; request: TopupRequest; balance: any }> {
    if (!this.useDb) throw new NotFoundException(`Bakiye yükleme talebi (${requestId}) bulunamadı.`);
    const request = await this.findTopup(tenantId, requestId);
    if (!request) throw new NotFoundException(`Bakiye yükleme talebi (${requestId}) bulunamadı.`);
    if (request.status === 'APPROVED') {
      return { success: true, request, balance: await this.getBalanceCosts(tenantId) };
    }
    if (request.status === 'REJECTED') throw new BadRequestException('Abgelehnte Anträge können nicht genehmigt werden.');

    // Mark first (only a PENDING request can be approved) so a double click never credits twice
    const upd = await this.db.query(
      `UPDATE topup_requests SET status = 'APPROVED', approved_at = NOW(), approved_by = $3
       WHERE id = $1 AND tenant_id = $2 AND status = 'PENDING' RETURNING id`,
      [requestId, tenantId, isUuid(approvedBy) ? approvedBy : null],
    );
    if (upd.rows[0]) {
      const newBalance = await this.creditWallet(tenantId, request.amountEur, {
        type: 'TOPUP_REQUEST',
        id: requestId,
        key: `topup-request:${requestId}`,
        description: `Aufladung per Überweisung (${request.referenceCode}, ${request.senderName})`,
      });
      this.telegramService
        .sendMessage(
          [
            `✅ <b>BAKİYE YÜKLEMESİ ONAYLANDI & YÜKLENDİ!</b>`,
            `👤 <b>Müşteri:</b> <code>${request.senderName}</code>`,
            `💵 <b>Yüklenen Tutar:</b> +€${request.amountEur.toFixed(2)}`,
            `💰 <b>Yeni Bakiye:</b> €${newBalance.toFixed(2)}`,
            `📌 <b>Referans:</b> ${request.referenceCode}`,
          ].join('\n'),
        )
        .catch(() => {});
    }
    return {
      success: true,
      request: (await this.findTopup(tenantId, requestId))!,
      balance: await this.getBalanceCosts(tenantId),
    };
  }

  /** Company a top-up request belongs to (the platform decides on requests of every company). */
  public async topupTenant(requestId: string): Promise<string> {
    if (!this.useDb || !isUuid(requestId)) throw new NotFoundException('Aufladeantrag nicht gefunden.');
    const r = await runAsSystem(() => this.db.query(`SELECT tenant_id FROM topup_requests WHERE id = $1`, [requestId]));
    if (!r.rows[0]) throw new NotFoundException('Aufladeantrag nicht gefunden.');
    return r.rows[0].tenant_id;
  }

  /** Platform: requests of all companies, newest first. */
  public async allTopupRequests() {
    if (!this.useDb) return [];
    const res = await runAsSystem(() =>
      this.db.query(
        `SELECT t.*, tn.name AS company,
                (SELECT COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name)) FROM users u WHERE u.id = t.approved_by) AS approved_by_name
           FROM topup_requests t JOIN tenants tn ON tn.id = t.tenant_id ORDER BY (t.status = 'PENDING') DESC, t.created_at DESC LIMIT 300`,
      ),
    );
    return res.rows.map((r: any) => ({ ...this.mapTopup(r), company: r.company }));
  }

  /** Platform: approve or reject a request of any company. */
  public async decideTopupRequest(requestId: string, approve: boolean, approvedBy?: string) {
    const tenantId = await this.topupTenant(requestId);
    if (approve) {
      const res = await runAsTenant(tenantId, () => this.approveTopupRequest(tenantId, requestId, approvedBy));
      await this.reopenSip(tenantId);
      return res;
    }
    return runAsTenant(tenantId, () => this.rejectTopupRequest(tenantId, requestId));
  }

  /** Platform: credit a company's wallet (e.g. after a payment outside the request flow). */
  public async platformTopUp(tenantId: string, amount: number, actorId?: string) {
    if (!isUuid(tenantId)) throw new NotFoundException('Firma nicht gefunden.');
    const res = await runAsTenant(tenantId, () => this.topUpWallet(tenantId, amount, actorId));
    await this.reopenSip(tenantId);
    return res;
  }

  public async rejectTopupRequest(tenantId: string, requestId: string): Promise<TopupRequest> {
    if (!this.useDb) throw new NotFoundException(`Bakiye yükleme talebi (${requestId}) bulunamadı.`);
    const upd = await this.db.query(
      `UPDATE topup_requests SET status = 'REJECTED' WHERE id = $1 AND tenant_id = $2 AND status = 'PENDING' RETURNING id`,
      [isUuid(requestId) ? requestId : '00000000-0000-0000-0000-000000000000', tenantId],
    );
    const request = await this.findTopup(tenantId, requestId);
    if (!request) throw new NotFoundException(`Bakiye yükleme talebi (${requestId}) bulunamadı.`);
    if (!upd.rows[0] && request.status === 'APPROVED') throw new BadRequestException('Bereits genehmigt.');
    return request;
  }

  // ---------------------------------------------------------------- Call detail records
  public async getCdrList(tenantId: string): Promise<CdrRecord[]> {
    if (!this.useDb) return [];
    const res = await this.db.query(
      `SELECT c.id, c.tenant_id, c.callee_number, c.duration_seconds, c.cost_eur, c.start_time,
              COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name), '—') AS agent_name,
              COALESCE(w.code, c.amd_result, '—') AS outcome,
              (SELECT r.s3_bucket || '/' || r.s3_key FROM call_recordings r WHERE r.call_id = c.id LIMIT 1) AS recording
       FROM calls c LEFT JOIN users u ON u.id = c.agent_id LEFT JOIN wrapup_codes w ON w.id = c.wrapup_code_id
       WHERE c.tenant_id = $1 ORDER BY c.start_time DESC LIMIT 500`,
      [tenantId],
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      tenantId: r.tenant_id,
      agentName: r.agent_name,
      calleeNumber: r.callee_number,
      durationSeconds: r.duration_seconds || 0,
      durationFormatted: mmss(r.duration_seconds || 0),
      costEur: Number(r.cost_eur || 0),
      outcome: r.outcome,
      recordingUrl: r.recording || '',
      timestamp: new Date(r.start_time).toISOString(),
    }));
  }
}
