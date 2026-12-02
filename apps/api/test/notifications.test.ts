import { describeNotification } from '../src/modules/dashboard/dashboard.service.js';

const base = { id: 'e1', lead_id: 'l1', created_at: '2026-12-01T10:00:00Z', first_name: 'Anna', last_name: 'Muster' };

describe('describeNotification', () => {
  it('describes an approved Aroundhome status with money', () => {
    const n = describeNotification({
      ...base,
      event_type: 'AROUNDHOME_STATUS',
      payload: { code: 'approved', label: 'Genehmigt', money: { amount: 199.5 } },
    });
    expect(n.tone).toBe('success');
    expect(n.title).toBe('Aroundhome: Genehmigt');
    expect(n.body).toBe('Anna Muster · 199,50 €');
  });

  it('marks a rejection with its reason as danger', () => {
    const n = describeNotification({
      ...base,
      event_type: 'AROUNDHOME_STATUS',
      payload: JSON.stringify({ code: 'rejected', label: 'Abgelehnt', reason: 'Blacklist' }),
    });
    expect(n.tone).toBe('danger');
    expect(n.body).toBe('Anna Muster – Blacklist');
  });

  it('describes a new lead', () => {
    const n = describeNotification({ ...base, event_type: 'LEAD_CREATED', payload: { source: 'PARTNER_API' } });
    expect(n.title).toBe('Neuer Lead');
    expect(n.body).toBe('Anna Muster · PARTNER_API');
    expect(n.createdAt).toBe('2026-12-01T10:00:00.000Z');
  });
});
