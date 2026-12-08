import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { TelnyxCredentials } from '../integrations/tenant-integrations.service.js';

/** Minimal client for the Telnyx API v2 (numbers, regulatory requirements). */
export class TelnyxClient {
  constructor(private readonly creds: TelnyxCredentials) {}

  get connectionId() {
    return this.creds.connectionId;
  }

  async request<T = any>(method: string, path: string, opts: { query?: Record<string, string | number | boolean | undefined>; body?: any } = {}): Promise<T> {
    const url = new URL(`${this.creds.apiUrl}${path}`);
    for (const [k, v] of Object.entries(opts.query || {})) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.creds.apiKey}`,
          Accept: 'application/json',
          ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      throw new ServiceUnavailableException('Der Telefonanbieter ist gerade nicht erreichbar. Bitte später erneut versuchen.');
    }
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const e = data?.errors?.[0];
      // the carrier's name never reaches the companies
      const detail = (e ? [e.title, e.detail].filter(Boolean).join(': ') : `HTTP ${res.status}`)
        .replace(/telnyx/gi, 'Anbieter')
        .replace(/https?:\/\/\S+/g, '');
      if (res.status === 401 || res.status === 403) throw new ServiceUnavailableException('Der Zugang zum Telefonanbieter ist ungültig. Bitte den Plattformbetreiber informieren.');
      throw new BadRequestException(`Telefonanbieter: ${detail}`.slice(0, 400));
    }
    return data as T;
  }

  /** Available numbers of a country / area code. */
  searchNumbers(f: { countryCode: string; ndc?: string; locality?: string; type?: string; contains?: string; limit?: number }) {
    return this.request<{ data?: any[] }>('GET', '/available_phone_numbers', {
      query: {
        'filter[country_code]': f.countryCode,
        'filter[national_destination_code]': f.ndc,
        'filter[locality]': f.locality,
        'filter[phone_number_type]': f.type,
        'filter[phone_number][contains]': f.contains,
        'filter[features]': 'voice',
        'filter[limit]': f.limit || 20,
      },
    });
  }

  /** What the regulator wants for ordering a number type in a country. */
  requirements(countryCode: string, type: string) {
    return this.request<{ data?: any[] }>('GET', '/requirements', {
      query: { 'filter[country_code]': countryCode, 'filter[phone_number_type]': type, 'filter[action]': 'ordering' },
    });
  }

  createAddress(a: Record<string, any>) {
    return this.request<{ data?: { id: string } }>('POST', '/addresses', { body: a });
  }

  uploadDocument(filename: string, base64: string, customerReference?: string) {
    return this.request<{ data?: { id: string } }>('POST', '/documents', {
      body: { document: { file: base64, filename, ...(customerReference ? { customer_reference: customerReference } : {}) } },
    });
  }

  createRequirementGroup(body: { country_code: string; phone_number_type: string; customer_reference?: string; regulatory_requirements: { requirement_id: string; field_value: string }[] }) {
    return this.request<any>('POST', '/requirement_groups', { body: { action: 'ordering', ...body } });
  }

  createNumberOrder(body: { phone_numbers: { phone_number: string; requirement_group_id?: string }[]; connection_id?: string; customer_reference?: string }) {
    return this.request<{ data?: any }>('POST', '/number_orders', { body });
  }

  numberOrder(id: string) {
    return this.request<{ data?: any }>('GET', `/number_orders/${encodeURIComponent(id)}`);
  }

  findNumber(e164: string) {
    return this.request<{ data?: any[] }>('GET', '/phone_numbers', { query: { 'filter[phone_number]': e164 } });
  }

  createOutboundProfile(name: string) {
    return this.request<{ data?: any }>('POST', '/outbound_voice_profiles', {
      body: { name, whitelisted_destinations: ['DE'], traffic_type: 'conversational', service_plan: 'global', enabled: true },
    });
  }

  createCredentialConnection(body: Record<string, any>) {
    return this.request<{ data?: any }>('POST', '/credential_connections', { body });
  }

  updateCredentialConnection(id: string, body: Record<string, any>) {
    return this.request<{ data?: any }>('PATCH', `/credential_connections/${encodeURIComponent(id)}`, { body });
  }

  /** Moves a phone number to a connection (calls from / to it run over that connection). */
  updatePhoneNumber(id: string, body: Record<string, any>) {
    return this.request<{ data?: any }>('PATCH', `/phone_numbers/${encodeURIComponent(id)}`, { body });
  }

  /** Call detail records of SIP trunking (authoritative duration and cost per call). */
  sipCallRecords(page = 1, dateRange = 'this_month') {
    return this.request<{ data?: any[]; meta?: any }>('GET', '/detail_records', {
      query: {
        'filter[record_type]': 'sip-trunking',
        'filter[date_range]': dateRange,
        'page[number]': page,
        'page[size]': 100,
      },
    });
  }

  releaseNumber(id: string) {
    return this.request<any>('DELETE', `/phone_numbers/${encodeURIComponent(id)}`);
  }
}

/** Some endpoints wrap the object in `data`, some do not. */
export const unwrap = (r: any) => (r && typeof r === 'object' && 'data' in r ? r.data : r);
