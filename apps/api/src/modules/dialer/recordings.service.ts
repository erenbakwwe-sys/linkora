import { Injectable } from '@nestjs/common';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';

export interface CallRecordingDto {
  id: string;
  callId: string;
  customerName: string;
  calleeNumber: string;
  agentName: string;
  projectName: string;
  durationSeconds: number;
  durationFormatted: string;
  channelsCount: number;
  recordedAt: string;
  audioUrl: string;
  qualityScore: number;
  diarizedTranscript: Array<{
    speaker: 'AGENT' | 'CUSTOMER';
    text: string;
    timestamp: string;
  }>;
}

const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

/** Call recordings from the call_recordings table (no sample recordings). */
@Injectable()
export class RecordingsService {
  constructor(private readonly db: DatabaseService) {}

  private async query(tenantId: string, id?: string): Promise<CallRecordingDto[]> {
    if (!isDatabaseConfigured()) return [];
    const res = await this.db.query(
      `SELECT r.id, r.call_id, r.s3_bucket, r.s3_key, r.duration_seconds, r.created_at,
              c.callee_number, l.first_name, l.last_name, p.name AS project_name,
              COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name)) AS agent_name,
              r.channels_count,
              (SELECT t.diarization FROM transcripts t WHERE t.call_id = r.call_id LIMIT 1) AS segments,
              (SELECT t.quality_score FROM transcripts t WHERE t.call_id = r.call_id LIMIT 1) AS quality_score
       FROM call_recordings r
       JOIN calls c ON c.id = r.call_id
       LEFT JOIN leads l ON l.id = c.lead_id
       LEFT JOIN projects p ON p.id = l.project_id
       LEFT JOIN users u ON u.id = c.agent_id
       WHERE r.tenant_id = $1 ${id ? 'AND r.id = $2' : ''}
       ORDER BY r.created_at DESC LIMIT 500`,
      id ? [tenantId, id] : [tenantId],
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      callId: r.call_id,
      customerName: `${r.first_name || ''} ${r.last_name || ''}`.trim() || r.callee_number,
      calleeNumber: r.callee_number,
      agentName: r.agent_name || '—',
      projectName: r.project_name || '—',
      durationSeconds: r.duration_seconds,
      durationFormatted: mmss(r.duration_seconds || 0),
      channelsCount: r.channels_count,
      recordedAt: new Date(r.created_at).toISOString(),
      audioUrl: `${r.s3_bucket}/${r.s3_key}`,
      qualityScore: r.quality_score !== null ? Number(r.quality_score) : (null as any),
      diarizedTranscript: Array.isArray(r.segments) ? r.segments : [],
    }));
  }

  async listRecordings(tenantId: string): Promise<CallRecordingDto[]> {
    return this.query(tenantId);
  }

  async getRecording(tenantId: string, id: string): Promise<CallRecordingDto | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    return (await this.query(tenantId, id))[0] || null;
  }
}
