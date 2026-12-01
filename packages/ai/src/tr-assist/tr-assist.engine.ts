import { LlmProvider, TrAssistBrief } from '../interfaces/llm-provider.js';

export interface PrioritizedTrLead {
  leadId: string;
  customerName: string;
  phone: string;
  city: string;
  product: string;
  priorityScore: number; // 0 - 100
  scoreBand: 'A' | 'B' | 'C' | 'D';
  bestCallingWindow: string;
  briefTr: string;
  openingHookDe: string;
  riskWarningTr?: string;
  isFlaggedUnqualified: boolean;
}

export class TrAssistEngine {
  private readonly provider: LlmProvider;

  constructor(provider: LlmProvider) {
    this.provider = provider;
  }

  public async getLeadBrief(leadData: Record<string, any>, promptVersion = 'v1.0'): Promise<TrAssistBrief> {
    return this.provider.generateTrBrief(leadData, promptVersion);
  }

  /**
   * Rule-based call order built only from facts in the lead (owner status, stated budget,
   * reachability). Texts are derived from those facts – nothing is invented.
   */
  public async prioritizeCallList(leads: Array<Record<string, any>>): Promise<PrioritizedTrLead[]> {
    const list: PrioritizedTrLead[] = [];

    for (const lead of leads) {
      const ownerFlag =
        lead.is_homeowner ?? lead.isHomeowner ??
        (lead.owner === 'OWNER' || String(lead.ownership || '').toLowerCase().includes('eigentüm') ? true : undefined);
      const owner: boolean | undefined = typeof ownerFlag === 'boolean' ? ownerFlag : undefined;
      const billRaw = lead.electricity_bill ?? lead.electricityBill;
      const bill = billRaw !== undefined && billRaw !== null && billRaw !== '' ? Number(billRaw) : undefined;

      let priorityScore = 50;
      if (owner === true) priorityScore += 35;
      if (owner === false) priorityScore -= 30;
      if (bill !== undefined && bill >= 140) priorityScore += 15;
      priorityScore = Math.max(10, Math.min(98, priorityScore));

      let scoreBand: 'A' | 'B' | 'C' | 'D' = 'D';
      if (priorityScore >= 80) scoreBand = 'A';
      else if (priorityScore >= 60) scoreBand = 'B';
      else if (priorityScore >= 40) scoreBand = 'C';

      const product = lead.project_name || lead.projectName || '';
      const ownerText =
        owner === true ? 'Ev sahibi (müşteri beyanı).' : owner === false ? 'Kiracı – ev sahibi onayı gerekli.' : 'Mülk durumu bilinmiyor – görüşmede sorulmalı.';
      const reach = lead.besteErreichbarkeit || lead.bestCallingWindow || '';
      const isFlaggedUnqualified = owner === false;

      list.push({
        leadId: lead.id,
        customerName: `${lead.first_name || lead.firstName || ''} ${lead.last_name || lead.lastName || ''}`.trim(),
        phone: lead.phone_e164 || lead.phone || '',
        city: lead.city || '',
        product,
        priorityScore,
        scoreBand,
        bestCallingWindow: reach || '—',
        briefTr: [product && `Talep: ${product}.`, ownerText, bill !== undefined && `Elektrik faturası: ${bill} €/ay.`]
          .filter(Boolean)
          .join(' '),
        openingHookDe: `Guten Tag${lead.last_name || lead.lastName ? ' Herr/Frau ' + (lead.last_name || lead.lastName) : ''}, Sie hatten sich${product ? ` wegen ${product}` : ''} bei uns gemeldet …`,
        riskWarningTr: isFlaggedUnqualified ? 'UYARI: Müşteri kiracı – ev sahibi onayı olmadan randevu verilmemeli.' : undefined,
        isFlaggedUnqualified,
      });
    }

    list.sort((a, b) => b.priorityScore - a.priorityScore);
    return list;
  }
}
