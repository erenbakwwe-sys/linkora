import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../common/services/database.service.js';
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

  async listCampaigns(tenantId: string): Promise<CampaignDto[]> {
    const freeAgents = this.agentStateService.getFreeAgentCount(tenantId);
    const list: CampaignDto[] = [];

    for (const c of memoryCampaigns.values()) {
      if (c.tenantId === tenantId) {
        const pacing = calculatePacingLines({
          dialingMode: c.dialingMode,
          freeAgents,
          totalAgents: 10,
          historicalAnswerRate: 0.25,
          pacingTempo: c.pacingTempo,
          maxAbandonRatePercent: c.maxAbandonRate,
        });

        list.push({
          ...c,
          freeAgents,
          pacing,
        });
      }
    }

    return list;
  }

  async getCampaign(tenantId: string, id: string): Promise<CampaignDto> {
    const c = memoryCampaigns.get(id);
    if (!c || c.tenantId !== tenantId) {
      throw new NotFoundException(`Kampagne ${id} nicht gefunden`);
    }

    const freeAgents = this.agentStateService.getFreeAgentCount(tenantId);
    const pacing = calculatePacingLines({
      dialingMode: c.dialingMode,
      freeAgents,
      totalAgents: 10,
      historicalAnswerRate: 0.25,
      pacingTempo: c.pacingTempo,
      maxAbandonRatePercent: c.maxAbandonRate,
    });

    return {
      ...c,
      freeAgents,
      pacing,
    };
  }

  /**
   * Update live pacing Tempo slider (1-10) with instant effect.
   */
  async updateTempo(tenantId: string, id: string, tempo: number): Promise<CampaignDto> {
    const c = memoryCampaigns.get(id);
    if (!c || c.tenantId !== tenantId) {
      throw new NotFoundException(`Kampagne ${id} nicht gefunden`);
    }

    const clampedTempo = Math.max(1, Math.min(10, tempo));
    c.pacingTempo = clampedTempo;

    try {
      await this.db.query(
        `UPDATE campaigns SET pacing_tempo = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
        [clampedTempo, id, tenantId]
      );
    } catch {
      // Memory fallback
    }

    return this.getCampaign(tenantId, id);
  }

  /**
   * Toggle campaign status: ACTIVE, PAUSED, STOPPED.
   */
  async updateStatus(tenantId: string, id: string, status: 'ACTIVE' | 'PAUSED' | 'STOPPED'): Promise<CampaignDto> {
    const c = memoryCampaigns.get(id);
    if (!c || c.tenantId !== tenantId) {
      throw new NotFoundException(`Kampagne ${id} nicht gefunden`);
    }

    c.status = status;
    try {
      await this.db.query(
        `UPDATE campaigns SET status = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
        [status, id, tenantId]
      );
    } catch {
      // Memory fallback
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
