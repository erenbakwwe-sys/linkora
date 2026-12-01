import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import {
  GeminiProvider,
  ScoringEngine,
  ConversationAnalyzer,
  CalibrationEngine,
  TrAssistEngine,
  LeadScoreResult,
  OutcomeRecord,
  PrioritizedTrLead,
  ConversationTurn,
} from '@linkora/ai';

export interface QcQueueItem {
  id: string;
  tenantId: string;
  leadId: string;
  customerName: string;
  phone: string;
  city: string;
  product: string;
  reason: 'LOW_CONFIDENCE' | 'COMPLIANCE_WARNING' | 'DATA_MISMATCH';
  confidence: number;
  score: number;
  scoreBand: string;
  explanation: any;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'RE_CALL_REQUESTED';
  createdAt: string;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly provider: GeminiProvider;
  private readonly scoringEngine: ScoringEngine;
  private readonly conversationAnalyzer: ConversationAnalyzer;
  private readonly trAssistEngine: TrAssistEngine;

  // In-memory fallback stores for containerless dev
  private readonly inMemoryScores: Map<string, LeadScoreResult[]> = new Map();
  private readonly inMemoryQcQueue: QcQueueItem[] = [];
  private readonly inMemoryOutcomes: OutcomeRecord[] = [];

  constructor(private readonly db: DatabaseService) {
    // Gemini when GEMINI_API_KEY is set; otherwise scoring uses the labelled rule-based fallback
    // and the AI-only features (call brief, transcript analysis) report that they are unavailable.
    this.provider = new GeminiProvider();
    this.scoringEngine = new ScoringEngine(this.provider, { lowConfidenceThreshold: 0.65 });
    this.conversationAnalyzer = new ConversationAnalyzer(this.provider);
    this.trAssistEngine = new TrAssistEngine(this.provider);
  }

  public async scoreLead(tenantId: string, leadId: string, leadDataOverride?: Record<string, any>): Promise<LeadScoreResult> {
    // Find lead data
    let leadData = leadDataOverride;
    if (!leadData) {
      try {
        const query = await this.db.query(
          `SELECT * FROM leads WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
          [leadId, tenantId]
        );
        if (query.rows.length > 0) {
          leadData = query.rows[0];
        }
      } catch (err: any) {
        this.logger.warn(`Could not load lead from DB: ${err.message}`);
      }
    }

    if (!leadData) {
      throw new NotFoundException(`Lead ${leadId} nicht gefunden.`);
    }

    const result = await this.scoringEngine.evaluateLead(leadData, 'v1.0');

    // Save score
    const scores = this.inMemoryScores.get(leadId) || [];
    scores.unshift(result);
    this.inMemoryScores.set(leadId, scores);

    // If low confidence, route to QC Queue
    if (result.requiresHumanQc) {
      this.inMemoryQcQueue.unshift({
        id: `qc-${randomUUID()}`,
        tenantId,
        leadId,
        customerName: `${leadData.first_name || leadData.firstName || ''} ${leadData.last_name || leadData.lastName || ''}`.trim() || 'Unbekannt',
        phone: leadData.phone_e164 || leadData.phone || '',
        city: leadData.city || '',
        product: leadData.product || leadData.project_name || '',
        reason: 'LOW_CONFIDENCE',
        confidence: result.confidence,
        score: result.score0100,
        scoreBand: result.scoreBand,
        explanation: result.explanation,
        status: 'PENDING',
        createdAt: new Date().toISOString(),
      });
    }

    // Persist to DB if available
    try {
      await this.db.query(
        `INSERT INTO lead_scores (id, lead_id, tenant_id, model_id, prompt_version, inputs_hash, confidence, score_0_100, score_band, explanation, is_fallback)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          randomUUID(),
          leadId,
          tenantId,
          result.modelId,
          result.promptVersion,
          result.inputsHash,
          result.confidence,
          result.score0100,
          result.scoreBand,
          JSON.stringify(result.explanation),
          result.isFallback,
        ]
      );
    } catch {
      // Dev mode fallback
    }

    return result;
  }

  public async getScoresForLead(tenantId: string, leadId: string): Promise<any[]> {
    if (!isDatabaseConfigured()) return this.inMemoryScores.get(leadId) || [];
    if (!/^[0-9a-f-]{36}$/i.test(leadId)) return [];
    const res = await this.db.query(
      `SELECT * FROM lead_scores WHERE lead_id = $1 AND tenant_id = $2 ORDER BY created_at DESC`,
      [leadId, tenantId],
    );
    return res.rows;
  }

  public async analyzeCallTranscript(turns: ConversationTurn[]) {
    try {
      return await this.conversationAnalyzer.analyze(turns);
    } catch (err: any) {
      throw new ServiceUnavailableException(err?.message || 'KI nicht verfügbar');
    }
  }

  /**
   * QC queue: real leads waiting for review (status QC_PENDING / IN_REVIEW) and leads whose
   * latest AI score has low confidence. No sample items.
   */
  public async getQcQueue(tenantId: string): Promise<QcQueueItem[]> {
    if (!isDatabaseConfigured()) return this.inMemoryQcQueue.filter((i) => i.tenantId === tenantId);
    const res = await this.db.query(
      `SELECT l.id, l.first_name, l.last_name, l.phone_e164, l.city, l.status, l.created_at, p.name AS product,
              s.confidence, s.score_0_100, s.score_band, s.explanation
       FROM leads l
       LEFT JOIN projects p ON p.id = l.project_id
       LEFT JOIN LATERAL (
         SELECT * FROM lead_scores ls WHERE ls.lead_id = l.id ORDER BY ls.created_at DESC LIMIT 1
       ) s ON true
       WHERE l.tenant_id = $1
         AND (l.status IN ('QC_PENDING', 'IN_REVIEW') OR (l.status = 'NEW' AND s.confidence < 0.65))
       ORDER BY l.created_at DESC
       LIMIT 200`,
      [tenantId],
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      tenantId,
      leadId: r.id,
      customerName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
      phone: r.phone_e164 || '',
      city: r.city || '',
      product: r.product || '',
      reason: r.confidence !== null && Number(r.confidence) < 0.65 ? 'LOW_CONFIDENCE' : 'DATA_MISMATCH',
      confidence: r.confidence !== null ? Number(r.confidence) : 0,
      score: r.score_0_100 !== null ? Number(r.score_0_100) : 0,
      scoreBand: r.score_band || '—',
      explanation: r.explanation || { summary: 'Manuelle Prüfung angefordert.', positives: [], risks: [] },
      status: 'PENDING',
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  /** QC decision on a lead: APPROVE -> CONFIRMED, REJECT -> STORNO, RE_CALL -> back to NEW. */
  public async reviewQcItem(
    tenantId: string,
    qcId: string,
    action: 'APPROVE' | 'REJECT' | 'RE_CALL',
    notes?: string,
    actorId?: string,
  ): Promise<QcQueueItem> {
    const next = action === 'APPROVE' ? 'CONFIRMED' : action === 'REJECT' ? 'STORNO' : action === 'RE_CALL' ? 'NEW' : null;
    if (!next) throw new NotFoundException('Ungültige Aktion.');
    if (!isDatabaseConfigured()) {
      const item = this.inMemoryQcQueue.find((q) => q.id === qcId && q.tenantId === tenantId);
      if (!item) throw new NotFoundException(`QC Item ${qcId} nicht gefunden.`);
      item.status = action === 'APPROVE' ? 'APPROVED' : action === 'REJECT' ? 'REJECTED' : 'RE_CALL_REQUESTED';
      return item;
    }
    const current = (await this.getQcQueue(tenantId)).find((q) => q.id === qcId);
    if (!current) throw new NotFoundException(`QC Item ${qcId} nicht gefunden.`);
    await this.db.query(`UPDATE leads SET status = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`, [next, qcId, tenantId]);
    await this.db.query(
      `INSERT INTO lead_events (id, lead_id, tenant_id, event_type, actor_type, payload)
       VALUES ($1, $2, $3, $4, 'USER', $5)`,
      [randomUUID(), qcId, tenantId, `QC_${action}`, JSON.stringify({ notes: notes || null, actorId: actorId || null })],
    ).catch(() => undefined);
    return { ...current, status: action === 'APPROVE' ? 'APPROVED' : action === 'REJECT' ? 'REJECTED' : 'RE_CALL_REQUESTED' };
  }

  /** Predicted (score band) vs. actual outcome, from real scored leads with a final status. */
  public async getCalibrationReport(tenantId?: string): Promise<any> {
    let outcomes: OutcomeRecord[] = [];
    if (isDatabaseConfigured() && tenantId) {
      const res = await this.db.query(
        `SELECT DISTINCT ON (l.id) l.id, l.status, s.score_0_100, s.score_band
         FROM leads l JOIN lead_scores s ON s.lead_id = l.id
         WHERE l.tenant_id = $1 AND l.status IN ('CONFIRMED', 'SOLD', 'ROUTED', 'STORNO', 'REJECTED', 'RETURNED')
         ORDER BY l.id, s.created_at DESC`,
        [tenantId],
      );
      outcomes = res.rows.map((r: any) => ({
        leadId: r.id,
        score: Number(r.score_0_100),
        scoreBand: r.score_band,
        outcomeType: ['CONFIRMED', 'SOLD', 'ROUTED'].includes(r.status) ? 'CONFIRMED' : 'STORNO',
      })) as OutcomeRecord[];
    }
    return CalibrationEngine.generateReport(outcomes);
  }

  private async loadLeadForTr(tenantId: string, leadId: string) {
    if (!isDatabaseConfigured() || !/^[0-9a-f-]{36}$/i.test(leadId)) return null;
    const res = await this.db.query(
      `SELECT l.*, p.name AS project_name FROM leads l LEFT JOIN projects p ON p.id = l.project_id
       WHERE l.id = $1 AND l.tenant_id = $2`,
      [leadId, tenantId],
    );
    return res.rows[0] || null;
  }

  private toTrLead(r: any) {
    const h = r.extra_data?.hyperion || {};
    return {
      id: r.id,
      first_name: r.first_name,
      last_name: r.last_name,
      city: r.city,
      projectName: r.project_name,
      phone: r.phone_e164,
      is_homeowner: h.eigentuemer ? h.eigentuemer === 'EIGENTUM' : undefined,
      besteErreichbarkeit: h.besteErreichbarkeit || undefined,
    };
  }

  public async getTrBrief(tenantId: string, leadId: string) {
    const lead = await this.loadLeadForTr(tenantId, leadId);
    if (!lead) throw new NotFoundException(`Lead ${leadId} nicht gefunden.`);
    try {
      return await this.trAssistEngine.getLeadBrief(this.toTrLead(lead));
    } catch (err: any) {
      throw new ServiceUnavailableException(err?.message || 'KI nicht verfügbar');
    }
  }

  /** Prioritized call list built from real, dialable leads. */
  public async getPrioritizedTrCallList(tenantId?: string): Promise<PrioritizedTrLead[]> {
    if (!isDatabaseConfigured() || !tenantId) return [];
    const res = await this.db.query(
      `SELECT l.*, p.name AS project_name FROM leads l LEFT JOIN projects p ON p.id = l.project_id
       WHERE l.tenant_id = $1 AND l.status = 'NEW' AND l.consent_verified = true AND l.dnc_flag = false
       ORDER BY l.created_at DESC LIMIT 100`,
      [tenantId],
    );
    if (res.rows.length === 0) return [];
    return this.trAssistEngine.prioritizeCallList(res.rows.map((r: any) => this.toTrLead(r)));
  }
}
