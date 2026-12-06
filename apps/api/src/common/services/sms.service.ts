import { Injectable, Logger } from '@nestjs/common';

export interface SmsResult {
  ok: boolean;
  skipped?: boolean;
  id?: string | null;
  error?: string;
}

/**
 * Sends text messages through the configured provider:
 *   SMS_PROVIDER=seven   → SMS_API_KEY (seven.io)
 *   SMS_PROVIDER=twilio  → TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN
 * SMS_SENDER is the sender name or number. Without configuration nothing is sent.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  provider(): 'seven' | 'twilio' | null {
    const p = String(process.env.SMS_PROVIDER || '').toLowerCase();
    if (p === 'seven' && process.env.SMS_API_KEY) return 'seven';
    if (p === 'twilio' && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) return 'twilio';
    return null;
  }

  isConfigured() {
    return this.provider() !== null;
  }

  async send(to: string, text: string): Promise<SmsResult> {
    const provider = this.provider();
    if (!provider) return { ok: false, skipped: true, error: 'SMS-Versand ist nicht eingerichtet.' };
    const phone = String(to || '').replace(/[^\d+]/g, '');
    if (!/^\+?\d{8,15}$/.test(phone)) return { ok: false, error: 'Ungültige Telefonnummer.' };
    const sender = String(process.env.SMS_SENDER || 'Hanse').slice(0, 16);
    try {
      if (provider === 'seven') {
        const res = await fetch('https://gateway.seven.io/api/sms', {
          method: 'POST',
          headers: { 'X-Api-Key': String(process.env.SMS_API_KEY), 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ to: phone, text, from: sender }),
        });
        const data: any = await res.json().catch(() => null);
        const code = String(data?.success ?? '');
        if (!res.ok || (code && code !== '100' && code !== '101')) {
          return { ok: false, error: `seven.io: ${code || res.status}` };
        }
        return { ok: true, id: data?.messages?.[0]?.id ?? null };
      }
      const sid = String(process.env.TWILIO_ACCOUNT_SID);
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: phone.startsWith('+') ? phone : `+${phone}`, From: sender, Body: text }).toString(),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok) return { ok: false, error: `Twilio: ${data?.message || res.status}` };
      return { ok: true, id: data?.sid ?? null };
    } catch (e: any) {
      this.logger.warn(`SMS failed: ${e?.message}`);
      return { ok: false, error: 'SMS-Anbieter nicht erreichbar.' };
    }
  }
}
