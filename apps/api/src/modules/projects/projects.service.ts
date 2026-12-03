import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { SEEDED_PRODUCTS, ProductDefinition } from '@linkora/shared';

export interface ProjectTypeItem {
  id: string;
  name: string;
  isGlobal: boolean;
}

export interface ProjectManagementData {
  activeCompany: string;
  activeProjectTypes: ProjectTypeItem[];
  availableGlobalTypes: string[];
  teamDistribution: Record<string, string[]>;
  leadStats: {
    totalLeads: number;
    companyName: string;
    items: Array<{
      name: string;
      count: number;
      percentage: number;
    }>;
  };
}

@Injectable()
export class ProjectsService {
  /** Catalogue of project types that can be activated (not data – just the offer list). */
  private availableGlobalTypes: string[] = [
    'Photovoltaik',
    'Wärmepumpe',
    'Treppenlift',
    'Badsanierung',
    'Elektromobil / Elektrorollstuhl',
    'Hausnotruf',
    'Lift',
    'Pflegebox',
    'PV-WP Termin',
  ];

  /** Team -> project ids (assignment made in the UI; teams come from the user accounts). */
  private teamDistribution: Record<string, Record<string, string[]>> = {};

  constructor(private db: DatabaseService) {}

  private slugify(name: string) {
    return (
      name
        .toLowerCase()
        .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 90) || 'projekt'
    );
  }

  /** Projects, teams and lead statistics of the tenant – all from the database. */
  async getProjectManagementData(tenantId: string): Promise<ProjectManagementData> {
    if (!isDatabaseConfigured()) {
      return { activeCompany: '', activeProjectTypes: [], availableGlobalTypes: this.availableGlobalTypes, teamDistribution: {}, leadStats: { totalLeads: 0, companyName: '', items: [] } };
    }
    const [tenant, projects, teams, stats] = await Promise.all([
      this.db.query(`SELECT name FROM tenants WHERE id = $1`, [tenantId]),
      this.db.query(`SELECT id, name FROM projects WHERE (tenant_id = $1 OR is_template) AND is_active = true ORDER BY name`, [tenantId]),
      this.db.query(
        `SELECT DISTINCT team FROM users WHERE tenant_id = $1 AND team IS NOT NULL AND team <> '' AND team <> '—' ORDER BY team`,
        [tenantId],
      ),
      this.db.query(
        `SELECT p.name, COUNT(l.id)::int AS count
         FROM leads l JOIN projects p ON p.id = l.project_id
         WHERE l.tenant_id = $1 GROUP BY p.name ORDER BY count DESC`,
        [tenantId],
      ),
    ]);
    const total = stats.rows.reduce((a: number, r: any) => a + r.count, 0);
    const assignments = this.teamDistribution[tenantId] || {};
    const teamDistribution: Record<string, string[]> = {};
    for (const r of teams.rows) teamDistribution[r.team] = assignments[r.team] || [];
    const activeNames = new Set(projects.rows.map((r: any) => r.name.toLowerCase()));
    return {
      activeCompany: tenant.rows[0]?.name || '',
      activeProjectTypes: projects.rows.map((r: any) => ({ id: r.id, name: r.name, isGlobal: this.availableGlobalTypes.includes(r.name) })),
      availableGlobalTypes: this.availableGlobalTypes.filter((n) => !activeNames.has(n.toLowerCase())),
      teamDistribution,
      leadStats: {
        totalLeads: total,
        companyName: tenant.rows[0]?.name || '',
        items: stats.rows.map((r: any) => ({
          name: r.name,
          count: r.count,
          percentage: total ? Number(((r.count / total) * 100).toFixed(1)) : 0,
        })),
      },
    };
  }

  private async createProject(tenantId: string, name: string, isGlobal: boolean): Promise<ProjectTypeItem> {
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new BadRequestException('Projektname ist erforderlich.');
    if (!isDatabaseConfigured()) throw new BadRequestException('Keine Datenbank konfiguriert.');
    let slug = this.slugify(trimmed);
    const existing = await this.db.query(`SELECT id, is_active FROM projects WHERE tenant_id = $1 AND slug = $2`, [tenantId, slug]);
    if (existing.rows[0]) {
      await this.db.query(`UPDATE projects SET is_active = true, name = $3 WHERE id = $1 AND tenant_id = $2`, [existing.rows[0].id, tenantId, trimmed]);
      return { id: existing.rows[0].id, name: trimmed, isGlobal };
    }
    const res = await this.db.query(
      `INSERT INTO projects (tenant_id, name, slug, description, icon) VALUES ($1, $2, $3, $4, 'Folder') RETURNING id`,
      [tenantId, trimmed, slug, null],
    );
    return { id: res.rows[0].id, name: trimmed, isGlobal };
  }

  addCustomProjectType(tenantId: string, name: string): Promise<ProjectTypeItem> {
    return this.createProject(tenantId, name, false);
  }

  async activateGlobalProjectTypes(tenantId: string, names: string[]): Promise<ProjectTypeItem[]> {
    const added: ProjectTypeItem[] = [];
    for (const n of Array.isArray(names) ? names : []) {
      if (this.availableGlobalTypes.includes(n)) added.push(await this.createProject(tenantId, n, true));
    }
    return added;
  }

  /** Projects are deactivated (never deleted) so existing leads keep their project. */
  async removeProjectType(tenantId: string, id: string): Promise<boolean> {
    if (!isDatabaseConfigured() || !/^[0-9a-f-]{36}$/i.test(id)) return false;
    const res = await this.db.query(`UPDATE projects SET is_active = false WHERE id = $1 AND tenant_id = $2 RETURNING id`, [id, tenantId]);
    const assignments = this.teamDistribution[tenantId] || {};
    for (const team in assignments) assignments[team] = assignments[team].filter((x) => x !== id);
    return res.rows.length > 0;
  }

  assignTeamProjectTypes(tenantId: string, teamName: string, projectIds: string[]) {
    this.teamDistribution[tenantId] = this.teamDistribution[tenantId] || {};
    this.teamDistribution[tenantId][teamName] = Array.isArray(projectIds) ? projectIds : [];
    return this.teamDistribution[tenantId][teamName];
  }

  async listProjects(tenantId: string) {
    if (!isDatabaseConfigured()) return [];
    const res = await this.db.query(
      `SELECT id, name, slug, description, icon, is_active FROM projects WHERE (tenant_id = $1 OR is_template) AND is_active = true ORDER BY name ASC`,
      [tenantId],
    );
    return res.rows;
  }

  async getProjectWithQuestionnaire(projectId: string, tenantId: string) {
    try {
      const projRes = await this.db.query(
        `SELECT id, name, slug, description, icon FROM projects WHERE id = $1`,
        [projectId]
      );
      if (projRes.rows.length > 0) {
        const project = projRes.rows[0];
        const questRes = await this.db.query(
          `SELECT q.id as quest_id, qv.id as version_id, qv.version, qv.status
           FROM questionnaires q
           JOIN questionnaire_versions qv ON qv.questionnaire_id = q.id
           WHERE q.project_id = $1 AND qv.status = 'PUBLISHED'
           ORDER BY qv.version DESC LIMIT 1`,
          [projectId]
        );

        let questions: any[] = [];
        if (questRes.rows.length > 0) {
          const versionId = questRes.rows[0].version_id;
          const questionsRes = await this.db.query(
            `SELECT id, code, label, input_type, options, is_required, order_index
             FROM questions
             WHERE questionnaire_version_id = $1
             ORDER BY order_index ASC`,
            [versionId]
          );
          questions = questionsRes.rows;
        }

        return {
          ...project,
          questionnaire: questRes.rows[0] || null,
          questions,
        };
      }
    } catch {
      // DB offline fallback
    }

    const foundIndex = SEEDED_PRODUCTS.findIndex(
      (p, idx) =>
        projectId === `cccccccc-0000-0000-0000-${(idx + 1).toString().padStart(12, '0')}` ||
        p.slug === projectId ||
        p.name.toLowerCase() === projectId.toLowerCase()
    );

    if (foundIndex !== -1) {
      const prod = SEEDED_PRODUCTS[foundIndex];
      return {
        id: `cccccccc-0000-0000-0000-${(foundIndex + 1).toString().padStart(12, '0')}`,
        name: prod.name,
        slug: prod.slug,
        description: prod.description,
        icon: prod.icon,
        category: prod.category,
        questionnaire: {
          version: 1,
          status: 'PUBLISHED',
        },
        questions: prod.questions.map((q, qIdx) => ({
          id: `ffffffff-${(foundIndex + 1).toString().padStart(4, '0')}-0000-0000-${(qIdx + 1).toString().padStart(12, '0')}`,
          code: q.code,
          label: q.label,
          input_type: q.inputType,
          options: q.options || null,
          is_required: q.isRequired,
          order_index: q.orderIndex,
        })),
      };
    }

    throw new NotFoundException(`Project with ID ${projectId} not found`);
  }
}
