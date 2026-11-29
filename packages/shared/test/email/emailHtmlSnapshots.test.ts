import { describe, it, expect } from 'vitest';
import {
  renderCuotaReminderEmailHtml,
  renderGroupMessageEmailHtml,
  renderRegistrationEmailHtml,
  type CuotaReminderEmailContent,
  type GroupMessageEmailContent,
  type RegistrationEmailContent,
} from '../../src/email';

// The rendered HTML is what reaches an inbox. These snapshots pin it byte for
// byte, so a refactor of the shared layout cannot change what a recipient sees
// without a reviewed snapshot diff.

const base = {
  eventTitle: 'Fiesta de <San Juan> & "amigos"',
  eventUrl: 'https://villa-events.web.app/villarriba/evento/fiesta_e1?a=1&b=2',
  imageURL: 'https://storage.example/flyer.jpg',
  dateLabel: '24 de junio de 2026, 20:00',
  locationName: 'Plaza Mayor',
  villageName: 'Villarriba',
};

const registrations: Record<string, RegistrationEmailContent> = {
  registration: {
    ...base,
    kind: 'registration',
    attendees: [
      { name: 'Ana', status: 'confirmed', position: 1 },
      { name: 'Luis', status: 'waitlisted', position: 2 },
    ],
    confirmedCount: 3,
    maxAttendees: 50,
  },
  waitlistPromotionNoImage: {
    ...base,
    imageURL: null,
    kind: 'waitlist_promotion',
    attendees: [{ name: 'Ana', status: 'confirmed', position: 1 }],
    confirmedCount: 7,
    maxAttendees: null,
  },
  cancellation: { ...base, kind: 'cancellation', attendees: [{ name: 'Ana' }] },
  removedNoImage: { ...base, imageURL: null, kind: 'removed', attendees: [{ name: 'Ana' }, { name: 'Eva' }] },
};

const cuota = (over: Partial<CuotaReminderEmailContent> = {}): CuotaReminderEmailContent => ({
  stage: 'before',
  orgName: 'Asociación <La Anduela>',
  periodLabel: '2026',
  dueLabel: '1 de marzo de 2026',
  lines: [{ name: 'Ana García', amountLabel: '30,00 €', concept: 'Cuota 2026 — Ana García' }],
  totalLabel: '30,00 €',
  bizum: '600111222',
  iban: 'ES12 3456',
  payInstructions: 'Paga en el bar & avisa',
  signer: { name: 'Luis Pérez', title: 'tesorero' },
  appUrl: 'https://cultuvilla.es/grupos?grupo=org1&x=1',
  ...over,
});

const cuotas: Record<string, CuotaReminderEmailContent> = {
  before: cuota(),
  afterHouseholdNoPayNoSigner: cuota({
    stage: 'after',
    lines: [
      { name: 'Ana', amountLabel: '30,00 €', concept: 'Cuota 2026 — Ana' },
      { name: 'Leo', amountLabel: '15,00 €', concept: 'Cuota 2026 — Leo' },
    ],
    totalLabel: '45,00 €',
    bizum: null,
    iban: null,
    payInstructions: null,
    signer: null,
  }),
  untitledSigner: cuota({ signer: { name: 'Marta', title: null } }),
};

const group = (over: Partial<GroupMessageEmailContent> = {}): GroupMessageEmailContent => ({
  title: 'Asamblea anual',
  body: 'Será el sábado a las 18:00.\nEn el local.\n\nTraed <ideas> & ganas.',
  poll: null,
  orgName: 'Asociación La Anduela',
  signerName: 'Luis Pérez',
  signerTitle: 'secretario',
  appUrl: 'https://cultuvilla.es/grupos?grupo=org1',
  ...over,
});

const groups: Record<string, GroupMessageEmailContent> = {
  message: group(),
  poll: group({ poll: { question: '¿Venís?', options: ['Sí', 'No', 'Quizá <tarde>'] }, signerTitle: null }),
};

describe('email HTML is pinned byte for byte', () => {
  it.each(Object.entries(registrations))('registration: %s', (_name, c) => {
    expect(renderRegistrationEmailHtml(c)).toMatchSnapshot();
  });

  it.each(Object.entries(cuotas))('cuota reminder: %s', (_name, c) => {
    expect(renderCuotaReminderEmailHtml(c)).toMatchSnapshot();
  });

  it.each(Object.entries(groups))('group message: %s', (_name, c) => {
    expect(renderGroupMessageEmailHtml(c)).toMatchSnapshot();
  });
});
