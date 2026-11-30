import { Injectable } from '@nestjs/common';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';

const hm = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
};

/**
 * Agent statistics and talk-time report computed from the calls, agent_status_log and
 * lead_scores tables (current month). Empty when there is no data – no demo figures.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly db: DatabaseService) {}

  public async getUserStats(tenantId: string) {
    if (!isDatabaseConfigured()) return [];
    const res = await this.db.query(
      `SELECT u.id AS agent_id,
              COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name)) AS name,
              COALESCE(u.team, '—') AS team,
              COUNT(c.id)::int AS dialed,
              COUNT(c.id) FILTER (WHERE c.answer_time IS NOT NULL)::int AS answered,
              COUNT(c.id) FILTER (WHERE w.counts_as_conversion)::int AS conversions,
              COALESCE(SUM(c.duration_seconds), 0)::int AS talk_seconds
       FROM users u
       LEFT JOIN calls c ON c.agent_id = u.id AND c.tenant_id = u.tenant_id AND c.start_time >= date_trunc('month', NOW())
       LEFT JOIN wrapup_codes w ON w.id = c.wrapup_code_id
       WHERE u.tenant_id = $1 AND u.is_active = true
       GROUP BY u.id
       HAVING COUNT(c.id) > 0
       ORDER BY conversions DESC, dialed DESC`,
      [tenantId],
    );
    return res.rows.map((r: any) => ({
      agentId: r.agent_id,
      name: r.name,
      team: r.team,
      callsDialed: r.dialed,
      callsAnswered: r.answered,
      contactRatePercent: r.dialed ? Number(((r.answered / r.dialed) * 100).toFixed(1)) : 0,
      conversions: r.conversions,
      conversionRatePercent: r.answered ? Number(((r.conversions / r.answered) * 100).toFixed(1)) : 0,
      totalTalkTimeFormatted: hm(r.talk_seconds),
      avgTalkTimeSeconds: r.answered ? Math.round(r.talk_seconds / r.answered) : 0,
      aiQualityScore: null,
    }));
  }

  public async getTalkTimeReport(tenantId: string) {
    const empty = {
      summary: { totalTalkTimeHours: 0, totalWrapTimeHours: 0, totalPauseTimeHours: 0, avgHoldTimeSeconds: 0 },
      agents: [] as any[],
    };
    if (!isDatabaseConfigured()) return empty;

    const res = await this.db.query(
      `WITH talk AS (
         SELECT agent_id, COALESCE(SUM(duration_seconds), 0)::int AS talk, COUNT(*)::int AS calls
         FROM calls WHERE tenant_id = $1 AND start_time >= date_trunc('month', NOW()) GROUP BY agent_id
       ), states AS (
         SELECT user_id,
                COALESCE(SUM(duration_seconds) FILTER (WHERE status = 'WRAP_UP'), 0)::int AS wrap,
                COALESCE(SUM(duration_seconds) FILTER (WHERE status = 'PAUSE'), 0)::int AS pause
         FROM agent_status_log WHERE tenant_id = $1 AND started_at >= date_trunc('month', NOW()) GROUP BY user_id
       )
       SELECT u.id, COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name)) AS name,
              COALESCE(t.talk, 0) AS talk, COALESCE(t.calls, 0) AS calls,
              COALESCE(s.wrap, 0) AS wrap, COALESCE(s.pause, 0) AS pause
       FROM users u
       LEFT JOIN talk t ON t.agent_id = u.id
       LEFT JOIN states s ON s.user_id = u.id
       WHERE u.tenant_id = $1 AND (t.calls > 0 OR s.wrap > 0 OR s.pause > 0)
       ORDER BY talk DESC`,
      [tenantId],
    );
    if (res.rows.length === 0) return empty;
    const sum = (k: string) => res.rows.reduce((a: number, r: any) => a + Number(r[k] || 0), 0);
    return {
      summary: {
        totalTalkTimeHours: Number((sum('talk') / 3600).toFixed(2)),
        totalWrapTimeHours: Number((sum('wrap') / 3600).toFixed(2)),
        totalPauseTimeHours: Number((sum('pause') / 3600).toFixed(2)),
        avgHoldTimeSeconds: 0,
      },
      agents: res.rows.map((r: any) => ({
        name: r.name,
        talkTimeMinutes: Math.round(r.talk / 60),
        wrapTimeMinutes: Math.round(r.wrap / 60),
        pauseTimeMinutes: Math.round(r.pause / 60),
        callsHandled: r.calls,
        scorecardGrade: null,
        complianceScorePercent: null,
      })),
    };
  }
}
