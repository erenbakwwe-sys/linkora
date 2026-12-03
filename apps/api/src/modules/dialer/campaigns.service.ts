import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { calculatePacingLines, DialingMode, PacingResult } from '@linkora/telephony';
import { AgentStateService } from './agent-state.service.js';

export interface CampaignDto {
  id: string;
  tenantId: string;
  projectId: string;
  projectName: string;
  name: string;
  dialingMode: DialingMode;
  pacingTempo: number; // Slider 1-10
  maxAbandonRate: number; // default 3.00%
  status: 'ACTIVE' | 'PAUSED' | 'STOPPED';
  totalLeads: number;
  contactedLeads: number;
  freeAgents: number;
  pacing: PacingResult;
}

// Dialer campaigns created at runtime (no demo campaigns)
const memoryCampaigns = new Map<string, any>();

@Injectable()
export class CampaignsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly agentStateService: AgentStateService,
  ) {}

  private withPacing(tenantId: string, c: any): CampaignDto {
    const freeAgents = this.agentStateService.getFreeAgentCount(tenantId);
    const pacing = calculatePacingLines({
      dialingMode: c.dialingMode,
      freeAgents,
      totalAgents: 10,
      historicalAnswerRate: 0.25,
      pacingTempo: c.pacingTempo,
      maxAbandonRatePercent: c.maxAbandonRate,
    });
    return { ...c, freeAgents, pacing };
  }

  /** Dialer campaigns: from the database when configured, otherwise created in this process. */
  private async loadRaw(tenantId: string, id?: string): Promise<any[]> {
    if (!isDatabaseConfigured()) {
      return [...memoryCampaigns.values()].filter((c) => c.tenantId === tenantId && (!id || c.id === id));
    }
    if (id && !/^[0-9a-f-]{36}$/i.test(id)) return [];
    const res = await this.db.query(
      `SELECT c.id, c.tenant_id, c.project_id, p.name AS project_name, c.name, c.dialing_mode, c.pacing_tempo,
              c.max_abandon_rate, c.status,
              (SELECT COUNT(*)::int FROM leads l WHERE l.project_id = c.project_id AND l.tenant_id = c.tenant_id) AS total_leads,
              (SELECT COUNT(*)::int FROM leads l WHERE l.project_id = c.project_id AND l.tenant_id = c.tenant_id AND l.status <> 'NEW') AS contacted_leads
       FROM campaigns c LEFT JOIN projects p ON p.id = c.project_id
       WHERE c.tenant_id = $1 ${id ? 'AND c.id = $2' : ''}
       ORDER BY c.created_at DESC`,
      id ? [tenantId, id] : [tenantId],
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      tenantId: r.tenant_id,
      projectId: r.project_id,
      projectName: r.project_name || '',
      name: r.name,
      dialingMode: r.dialing_mode,
      pacingTempo: Number(r.pacing_tempo),
      maxAbandonRate: Number(r.max_abandon_rate),
      status: r.status,
      totalLeads: r.total_leads,
      contactedLeads: r.contacted_leads,
    }));
  }

  async listCampaigns(tenantId: string): Promise<CampaignDto[]> {
    return (await this.loadRaw(tenantId)).map((c) => this.withPacing(tenantId, c));
  }

  async getCampaign(tenantId: string, id: string): Promise<CampaignDto> {
    const [c] = await this.loadRaw(tenantId, id);
    if (!c) throw new NotFoundException(`Kampagne ${id} nicht gefunden`);
    return this.withPacing(tenantId, c);
  }

  /** Create a dialer campaign for one of the tenant's projects. */
  async createCampaign(
    tenantId: string,
    body: { name?: string; projectId?: string; dialingMode?: DialingMode; pacingTempo?: number },
  ): Promise<CampaignDto> {
    const name = String(body?.name || '').trim();
    if (!name) throw new BadRequestException('Kampagnenname ist erforderlich.');
    if (!body?.projectId) throw new BadRequestException('Projekt ist erforderlich.');
    const tempo = Math.max(1, Math.min(10, Number(body.pacingTempo) || 5));
    const mode = (body.dialingMode || 'PROGRESSIVE') as DialingMode;
    if (!isDatabaseConfigured()) {
      const id = randomUUID();
      memoryCampaigns.set(id, {
        id, tenantId, projectId: body.projectId, projectName: '', name, dialingMode: mode,
        pacingTempo: tempo, maxAbandonRate: 3, status: 'STOPPED', totalLeads: 0, contactedLeads: 0,
      });
      return this.getCampaign(tenantId, id);
    }
    const res = await this.db.query(
      `INSERT INTO campaigns (tenant_id, project_id, name, dialing_mode, pacing_tempo)
       SELECT $1, p.id, $3, $4, $5 FROM projects p WHERE p.id = $2 AND (p.tenant_id = $1 OR p.is_template)
       RETURNING id`,
      [tenantId, body.projectId, name, mode, tempo],
    );
    if (!res.rows[0]) throw new BadRequestException('Projekt nicht gefunden.');
    return this.getCampaign(tenantId, res.rows[0].id);
  }

  /**
   * Update live pacing Tempo slider (1-10) with instant effect.
   */
  async updateTempo(tenantId: string, id: string, tempo: number): Promise<CampaignDto> {
    await this.getCampaign(tenantId, id);
    const clampedTempo = Math.max(1, Math.min(10, tempo));
    if (!isDatabaseConfigured()) {
      memoryCampaigns.get(id).pacingTempo = clampedTempo;
    } else {
      await this.db.query(
        `UPDATE campaigns SET pacing_tempo = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
        [clampedTempo, id, tenantId],
      );
    }
    return this.getCampaign(tenantId, id);
  }

  /**
   * Toggle campaign status: ACTIVE, PAUSED, STOPPED.
   */
  async updateStatus(tenantId: string, id: string, status: 'ACTIVE' | 'PAUSED' | 'STOPPED'): Promise<CampaignDto> {
    if (!['ACTIVE', 'PAUSED', 'STOPPED'].includes(status)) throw new BadRequestException('Ungültiger Status.');
    await this.getCampaign(tenantId, id);
    if (!isDatabaseConfigured()) {
      memoryCampaigns.get(id).status = status;
    } else {
      await this.db.query(
        `UPDATE campaigns SET status = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
        [status, id, tenantId],
      );
    }
    return this.getCampaign(tenantId, id);
  }

  // ========================================================
  // KAMPAGNEN MANAGEMENT VIEW (Matching UI Reference)
  // ========================================================
  private managementCount = 1;

  private managementCampaigns: Array<{
    id: string;
    number: number;
    name: string;
    companyName: string;
    status: 'Offen';
    isActive: boolean;
    tempo: number;
    teams: string[];
    dataPackagesCount: number;
    contactsCount: number;
    newContactsCount: number;
    dataPackages: { id: string; name: string; count: number; createdAt: string }[];
  }> = [];

  /** Teams that actually exist (from the user accounts). */
  private async loadTeams(tenantId: string): Promise<string[]> {
    try {
      const res = await this.db.query(
        `SELECT DISTINCT team FROM users WHERE tenant_id = $1 AND team IS NOT NULL AND team <> '' AND team <> '—' ORDER BY team`,
        [tenantId],
      );
      return res.rows.map((r: any) => r.team);
    } catch {
      return [];
    }
  }

  async getManagementData(tenantId: string) {
    // Ensure array has at least managementCount items
    while (this.managementCampaigns.length < this.managementCount) {
      const num = this.managementCampaigns.length + 1;
      this.managementCampaigns.push({
        id: `camp-${num}`,
        number: num,
        name: `Kampanya ${num}`,
        companyName: '',
        status: 'Offen',
        isActive: true,
        tempo: 5,
        teams: [],
        dataPackagesCount: 0,
        contactsCount: 0,
        newContactsCount: 0,
        dataPackages: [],
      });
    }

    return {
      activeCompany: '',
      campaignCount: this.managementCount,
      campaigns: this.managementCampaigns.slice(0, this.managementCount),
      availableTeams: await this.loadTeams(tenantId),
    };
  }

  async setCampaignCount(count: number, tenantId = '') {
    const validCount = Math.max(1, Math.min(20, count || 4));
    this.managementCount = validCount;
    return this.getManagementData(tenantId);
  }

  async saveManagementCampaign(id: string, body: any) {
    const camp = this.managementCampaigns.find((c) => c.id === id);
    if (!camp) {
      throw new NotFoundException(`Kampagne ${id} nicht gefunden`);
    }

    if (body.name !== undefined) camp.name = body.name.trim();
    if (body.isActive !== undefined) camp.isActive = Boolean(body.isActive);
    if (body.tempo !== undefined) camp.tempo = Number(body.tempo) || 5;
    if (Array.isArray(body.teams)) camp.teams = body.teams;

    return camp;
  }

  async addDataPackage(id: string, name: string) {
    const camp = this.managementCampaigns.find((c) => c.id === id);
    if (!camp) {
      throw new NotFoundException(`Kampagne ${id} nicht gefunden`);
    }

    const pkgName = name?.trim() || `Paket-${camp.dataPackages.length + 1}`;
    // No invented contacts: a package starts empty until real leads are assigned to it
    const newPkg = {
      id: `pkg-${Date.now()}`,
      name: pkgName,
      count: 0,
      createdAt: new Date().toLocaleDateString('de-DE'),
    };

    camp.dataPackages.push(newPkg);
    camp.dataPackagesCount += 1;
    camp.contactsCount += newPkg.count;
    camp.newContactsCount += newPkg.count;

    return camp;
  }
}
