import { Injectable, BadRequestException, NotFoundException, Logger, Optional } from '@nestjs/common';
import { TelephonyShopService } from '../telephony/telephony-shop.service.js';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../common/services/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import { LeadsService } from '../leads/leads.service.js';
import { MarketplaceService } from '../marketplace/marketplace.service.js';
import { AgentStateService } from './agent-state.service.js';
import { LiveGateway } from '../gateway/live.gateway.js';
import {
  TelephonyProvider,
  MockTelephonyProvider,
  TelnyxProvider,
  GitasisProvider,
  CallSession,
  SupervisionMode,
} from '@linkora/telephony';

export interface ActiveCallDto {
  callId: string;
  leadId: string;
  customerName: string;
  calleeNumber: string;
  callerNumber: string;
  agentId: string;
  status: 'RINGING' | 'ON_CALL' | 'WRAP_UP' | 'ENDED';
  startTime: string;
  durationSeconds: number;
  /** Line quality as reported by the provider; null when the provider reports none. */
  mos: number | null;
  jitterMs: number | null;
  packetLossPercent: number | null;
}

const memoryActiveCalls = new Map<string, ActiveCallDto>();

@Injectable()
export class DialerService {
  private telephony: TelephonyProvider;
  private readonly logger = new Logger(DialerService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly auditService: AuditService,
    private readonly leadsService: LeadsService,
    private readonly agentStateService: AgentStateService,
    private readonly liveGateway: LiveGateway,
    private readonly marketplaceService: MarketplaceService,
    @Optional() private readonly telephonyShop?: TelephonyShopService,
  ) {
    const provider = process.env.TELEPHONY_PROVIDER || 'GITASIS';
    if (provider === 'GITASIS') {
      this.telephony = new GitasisProvider();
    } else if (provider === 'TELNYX') {
      this.telephony = new TelnyxProvider();
    } else {
      this.telephony = new MockTelephonyProvider();
    }
  }

  getTrunkConfig() {
    const isTelnyx = (process.env.TELEPHONY_PROVIDER || '').toUpperCase() === 'TELNYX';
    if (isTelnyx) {
      return {
        provider: 'TELNYX',
        accountName: 'Calendra Web (Telnyx WebRTC)',
        connectionId: process.env.TELNYX_CONNECTION_ID || '3087410408517010553',
        sipServer: 'sip.telnyx.com',
        sipPort: 5060,
        username: 'usererenbal8505739498',
        callerId: process.env.GITASIS_CALLER_ID || '+4981317799867',
        callerIdFormatted: '+49 8131 7799867',
        transport: 'TLS / WSS / UDP',
        webrtcGateway: 'wss://rtc.telnyx.com',
        codecs: ['Opus', 'G.711 (Alaw)', 'G.722'],
        outboundDialFormat: '+[ülke kodu][numara] (Örn: +491718923019)',
        destinationWhitelist: ['Germany (+49)'],
      };
    }

    // SIP credentials come exclusively from environment variables (never hardcode them).
    const sipHost = process.env.GITASIS_SIP_HOST || '';
    const sipUser = process.env.GITASIS_SIP_USER || '';
    const sipPass = process.env.GITASIS_SIP_PASS || '';
    return {
      provider: 'GITASIS_PJSIP',
      accountName: 'Calendra SIP',
      configured: Boolean(sipHost && sipUser && sipPass),
      sipServer: sipHost,
      sipPort: Number(process.env.GITASIS_SIP_PORT) || 5060,
      username: sipUser,
      password: sipPass,
      realm: process.env.GITASIS_SIP_REALM || sipHost,
      callerId: process.env.GITASIS_CALLER_ID || '4981317799867',
      callerIdFormatted: '+49 8131 7799867',
      transport: 'UDP',
      srtp: false,
      codecs: ['G.711 (Alaw)', 'G.711 (Ulaw)'],
      outboundDialFormat: '+[ülke kodu][numara] (Örn: +49123456789)',
      recommendedSoftphones: [
        {
          name: 'MicroSIP (Windows)',
          url: 'https://www.microsip.org/',
          instructions: `Ayarlar -> Hesap Ekle -> SIP Sunucu: ${sipHost}, Kullanıcı: ${sipUser}, Şifre: (yukarıdaki şifre)`,
        },
        {
          name: 'Zoiper (Windows / Mac / Mobil)',
          url: 'https://www.zoiper.com/',
          instructions: `Settings -> Accounts -> Create -> SIP -> Domain: ${sipHost}, Username: ${sipUser}, Password: (see above)`,
        },
      ],
    };
  }

  /**
   * Start an outbound call to a lead from agent workspace.
   */
  async dialLead(
    tenantId: string,
    leadId: string,
    agentId: string,
    callerNumber: string = process.env.GITASIS_CALLER_ID || '+4981317799867'
  ): Promise<ActiveCallDto> {
    // 1. Compliance Hard Stop Check (Consent proof & DNC suppression)
    const eligibility = await this.leadsService.canDial(tenantId, leadId);
    if (!eligibility.allowed) {
      throw new BadRequestException(
        `Wahlvorgang abgebrochen: ${eligibility.message} (${eligibility.reason})`
      );
    }

    const detail = await this.leadsService.getLeadDetail(tenantId, leadId);
    const lead = detail.lead;

    // 2. Transition Agent to DIALING
    await this.agentStateService.setAgentState(tenantId, agentId, 'DIALING', {
      callId: leadId,
      agentName: 'Agent',
    });

    // 3. Telephony Originate
    const session = await this.telephony.originate({
      tenantId,
      leadId,
      callerNumber,
      calleeNumber: lead.phone_e164,
      enableAmd: true,
      enableRecording: true,
    });

    // 4. Bridge to Agent and Transition to ON_CALL
    await this.telephony.bridge(session.callId, agentId);
    await this.agentStateService.setAgentState(tenantId, agentId, 'ON_CALL', {
      callId: session.callId,
      agentName: 'Agent',
    });

    const activeCall: ActiveCallDto = {
      callId: session.callId,
      leadId: lead.id,
      customerName: `${lead.first_name} ${lead.last_name}`,
      calleeNumber: lead.phone_e164,
      callerNumber,
      agentId,
      status: 'ON_CALL',
      startTime: new Date().toISOString(),
      durationSeconds: 0,
      mos: session.quality?.mos ?? null,
      jitterMs: session.quality?.jitterMs ?? null,
      packetLossPercent: session.quality?.packetLossPercent ?? null,
    };

    memoryActiveCalls.set(session.callId, activeCall);

    // Broadcast call started
    this.liveGateway.server?.emit('call:started', { tenantId, call: activeCall });

    return activeCall;
  }

  /**
   * Hang up active call and transition agent to mandatory ACW (After-Call Work).
   */
  async hangupCall(tenantId: string, callId: string, agentId: string) {
    const call = memoryActiveCalls.get(callId);
    const hangupRes = await this.telephony.hangup(callId);

    if (call) {
      call.status = 'WRAP_UP';
      call.durationSeconds = hangupRes.durationSeconds;
    }

    // Agent enters mandatory ACW (After Call Work)
    await this.agentStateService.setAgentState(tenantId, agentId, 'WRAP_UP', {
      callId,
    });

    this.liveGateway.server?.emit('call:ended', {
      tenantId,
      callId,
      durationSeconds: hangupRes.durationSeconds,
    });

    return {
      success: true,
      callId,
      durationSeconds: hangupRes.durationSeconds,
      status: 'WRAP_UP',
    };
  }

  /**
   * Submit mandatory wrap-up code from ACW, finalize call, and return agent to READY.
   */
  async submitWrapup(
    tenantId: string,
    callId: string,
    agentId: string,
    data: {
      leadId: string;
      wrapupCode: string;
      notes?: string;
      countsAsConversion?: boolean;
    }
  ) {
    // 1. Update lead status if conversion
    if (data.countsAsConversion) {
      await this.leadsService.handleQcAction(
        tenantId,
        data.leadId,
        { action: 'APPROVE', reason: `Wrap-up Conversion Code: ${data.wrapupCode}` },
        { id: agentId }
      );
    }

    // 2. Persist the call record (CDR) with what is actually known about this call.
    //    Duration = time between dialing and hang-up as measured by Linkora (the SIP provider
    //    reports none). No invented numbers, durations or quality values.
    const call = memoryActiveCalls.get(callId);
    if (call) {
      const started = new Date(call.startTime).getTime();
      const seconds = call.durationSeconds > 0
        ? call.durationSeconds
        : Math.max(0, Math.round((Date.now() - started) / 1000));
      const billable = seconds > 0 ? Math.ceil(seconds / 60) * 60 : 0;
      // price per minute of the company (landline / mobile) and the purchase price for the margin
      const charge = this.telephonyShop
        ? await this.telephonyShop.callCharge(tenantId, call.calleeNumber, billable).catch(() => null)
        : null;
      const perMinute = Number(process.env.CALL_COST_PER_MINUTE_EUR ?? 0.04);
      const cost = charge ? charge.sell : Number(((billable / 60) * perMinute).toFixed(4));
      const cdrId = randomUUID();
      try {
        await this.db.query(
          `INSERT INTO calls (
             id, tenant_id, lead_id, agent_id, telephony_provider, provider_call_id, caller_number, callee_number,
             start_time, end_time, duration_seconds, billable_seconds, cost_eur, mos_score, jitter_ms, packet_loss_percent,
             destination_type, provider_cost_eur
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, $11, $12, $13, $14, $15, $16, $17)`,
          [
            cdrId, tenantId, data.leadId, agentId, this.telephony.providerName, callId,
            call.callerNumber, call.calleeNumber, call.startTime, seconds, billable,
            cost, call.mos, call.jitterMs, call.packetLossPercent,
            charge?.type || null, charge?.cost ?? null,
          ],
        );
        // the minutes are paid from the company's wallet
        if (this.telephonyShop && cost > 0) {
          await this.telephonyShop.chargeCall(tenantId, cdrId, cost, call.calleeNumber).catch((err: any) =>
            this.logger.warn(`Gespräch konnte nicht abgebucht werden: ${err?.message || err}`),
          );
        }
      } catch (err: any) {
        this.logger.warn(`CDR konnte nicht gespeichert werden: ${err?.message || err}`);
      }
      memoryActiveCalls.delete(callId);
    }

    // 3. 🚀 SALE FORWARDING: If this call resulted in a sale, push to Aroundhome
    //    Lead is already in Linkora DB — this just forwards it to Aroundhome on top.
    let aroundhomePush: any = null;
    if (data.countsAsConversion) {
      try {
        const lead = await this.leadsService.getLeadDetail(tenantId, data.leadId).catch(() => null);
        if (lead?.lead) {
          aroundhomePush = await this.marketplaceService.deliverLeadDirectly({
            tenantId,
            leadId: data.leadId,
            customPayload: {
              first_name: lead.lead.first_name,
              last_name: lead.lead.last_name,
              phone_e164: lead.lead.phone_e164,
              email: lead.lead.email,
              postal_code: lead.lead.postal_code,
              city: lead.lead.city,
              street: lead.lead.street,
              notes: data.notes || `Wrap-up satış: ${data.wrapupCode}`,
            },
          });
          this.logger.log(`✅ SALE FORWARDED via Wrapup: Lead ${data.leadId} → Aroundhome | Delivery: ${aroundhomePush?.deliveryId}`);
        }
      } catch (e: any) {
        this.logger.error(`❌ Wrapup sale forwarding failed for lead ${data.leadId}: ${e.message}`);
      }
    }

    memoryActiveCalls.delete(callId);

    // 4. Transition agent from WRAP_UP back to READY
    await this.agentStateService.setAgentState(tenantId, agentId, 'READY', {
      agentName: 'Agent',
    });

    return {
      success: true,
      callId,
      nextAgentState: 'READY',
      message: data.countsAsConversion
        ? 'Satış kaydedildi ve Aroundhome\'a iletildi. Lead Linkora veritabanında da saklanmaktadır.'
        : 'Nachbearbeitung abgeschlossen. Agent ist wieder anrufbereit.',
      aroundhomeForward: aroundhomePush ? {
        forwarded: true,
        deliveryId: aroundhomePush.deliveryId,
        buyer: aroundhomePush.buyerName,
      } : null,
    };
  }

  /**
   * Supervisor Operations: LISTEN, WHISPER, BARGE.
   */
  async superviseCall(
    tenantId: string,
    callId: string,
    supervisorId: string,
    mode: SupervisionMode
  ) {
    const res = await this.telephony.supervise(callId, supervisorId, mode);

    await this.auditService.log({
      tenantId,
      actorId: supervisorId,
      actorType: 'USER',
      action: `SUPERVISOR_${mode}`,
      entityTable: 'calls',
      entityId: callId,
      diff: { mode },
    });

    return res;
  }

  /**
   * Report bad line quality with WebRTC telemetry.
   */
  async reportBadLine(tenantId: string, callId: string, agentId: string, notes?: string) {
    const quality = await this.telephony.getCallQuality(callId);

    await this.auditService.log({
      tenantId,
      actorId: agentId,
      actorType: 'USER',
      action: 'REPORT_BAD_LINE',
      entityTable: 'calls',
      entityId: callId,
      diff: { quality, notes },
    });

    return {
      success: true,
      message: 'Leitungsqualität mit Messwerten (MOS, Jitter, Paketverlust) an Technik gemeldet.',
      quality,
    };
  }
}
