import { planLeadEdit } from '../src/modules/leads/lead-edit.js';
import { buildVipCallPayload } from '../src/modules/marketplace/vipcall.payload.js';

const current = {
  first_name: 'Peter',
  last_name: 'Wostry',
  email: null,
  phone_e164: '+491723536987',
  street: 'Arthur-Thiermann-Str.',
  house_number: '34',
  postal_code: '01796',
  city: 'Pirna',
  extra_data: { hyperion: { zeitrahmen: 'SPAETER', haustyp: 'Einfamilienhaus', pflegegrad: 'KEIN' } },
};

describe('Lead bearbeiten (planLeadEdit)', () => {
  it('sets a missing e-mail and records the change', () => {
    const p = planLeadEdit(current, { email: '  Peter.Wostry@Example.de ' });
    expect(p.errors).toEqual({});
    expect(p.columns).toEqual({ email: 'peter.wostry@example.de' });
    expect(p.changes.email).toEqual({ from: null, to: 'peter.wostry@example.de' });
  });

  it('rejects invalid input instead of saving it', () => {
    const p = planLeadEdit(current, {
      email: 'kein-mail',
      postalCode: '123',
      phone: 'abc',
      firstName: '',
      answers: { pflegegrad: 'PG9', etagen: 'zwei', unbekannt: 'x' },
    });
    expect(Object.keys(p.errors).sort()).toEqual(
      ['answers.etagen', 'answers.pflegegrad', 'answers.unbekannt', 'email', 'firstName', 'phone', 'postalCode'].sort(),
    );
    expect(p.columns).toEqual({});
    expect(p.answers).toEqual({});
  });

  it('normalises a new phone number to E.164', () => {
    const p = planLeadEdit(current, { phone: '0171 2345678' });
    expect(p.columns).toMatchObject({ phone_e164: '+491712345678', phone_raw: '0171 2345678' });
  });

  it('changes questionnaire answers and ignores unchanged values', () => {
    const p = planLeadEdit(current, { city: 'Pirna', answers: { zeitrahmen: 'M7_12', haustyp: 'Einfamilienhaus', etagen: '2' } });
    expect(p.columns).toEqual({});
    expect(p.answers).toEqual({ zeitrahmen: 'M7_12', etagen: 2 });
    expect(Object.keys(p.changes).sort()).toEqual(['answers.etagen', 'answers.zeitrahmen']);
  });

  it('an edited time frame reaches VIP Call in its accepted wording', () => {
    const lead: any = {
      id: '6a1cb962-0fdf-4c9c-bfb5-6f5d0921f543',
      project_slug: 'treppenlift',
      first_name: 'Peter',
      last_name: 'Wostry',
      phone_e164: '+491723536987',
      street: 'Arthur-Thiermann-Str.',
      house_number: '34',
      postal_code: '01796',
      city: 'Pirna',
      consent_verified: true,
      extra_data: { hyperion: { zeitrahmen: 'M12_PLUS' } },
    };
    expect(buildVipCallPayload(lead).payload!.answers.wann_wird_der_lift_benoetigt).toBe('Später als 12 Monate');
  });

  it('stores the user weight in kg and validates it', () => {
    expect(planLeadEdit(current, { answers: { nutzergewicht: '85,4' } }).answers).toEqual({ nutzergewicht: 85 });
    expect(planLeadEdit(current, { answers: { nutzergewicht: 'schwer' } }).errors['answers.nutzergewicht']).toBeDefined();
    expect(planLeadEdit(current, { answers: { nutzergewicht: '500' } }).errors['answers.nutzergewicht']).toBeDefined();
  });

  it('the weight reaches VIP Call in the note', () => {
    const lead: any = {
      id: '6a1cb962-0fdf-4c9c-bfb5-6f5d0921f543',
      project_slug: 'treppenlift',
      first_name: 'Peter',
      last_name: 'Wostry',
      phone_e164: '+491723536987',
      street: 'Arthur-Thiermann-Str.',
      house_number: '34',
      postal_code: '01796',
      city: 'Pirna',
      consent_verified: true,
      extra_data: { hyperion: { nutzergewicht: 92 } },
    };
    expect(buildVipCallPayload(lead).payload!.customer.note).toContain('Nutzergewicht: 92 kg');
  });
});

