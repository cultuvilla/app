import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { sendMock, loggerMock } = vi.hoisted(() => ({
  sendMock: vi.fn(() => Promise.resolve({ data: { id: 'email-1' }, error: null })),
  loggerMock: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('firebase-functions/v2', () => ({ logger: loggerMock }));
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => ({}) }));
vi.mock('@cultuvilla/shared/firebase/refs/admin', () => ({
  userDoc: () => ({
    get: () => Promise.resolve({ data: () => ({ email: 'ana@example.test' }) }),
  }),
}));
// The recipient has an account in this project's Auth, so the non-production
// delivery audience lets the mail through.
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({ getUsers: () => Promise.resolve({ users: [{ email: 'ana@example.test' }], notFound: [] }) }),
}));
vi.mock('../../auth/secret', () => ({ RESEND_API_KEY: { value: () => 'TEST_RESEND_KEY' } }));
vi.mock('resend', () => ({
  Resend: vi.fn(function ResendMock(this: { emails: { send: typeof sendMock } }) {
    this.emails = { send: sendMock };
  }),
}));

import { sendEventEmail } from '../../events/eventEmail';

const args = {
  handler: 'registerToEvent',
  userId: 'ana',
  eventId: 'e1',
  content: {
    kind: 'cancellation' as const,
    attendees: [{ name: 'Ana' }],
    eventTitle: 'Fiesta',
    eventUrl: 'https://example.test/e1',
    imageURL: null,
    dateLabel: 'sábado',
    locationName: 'Plaza',
    villageName: 'Matabuena',
  },
};

describe('sendEventEmail', () => {
  beforeEach(() => {
    sendMock.mockClear();
    loggerMock.info.mockClear();
    loggerMock.error.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sends through Resend outside the emulator', async () => {
    vi.stubEnv('FUNCTIONS_EMULATOR', '');
    await sendEventEmail(args);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  // The emulator has no RESEND_API_KEY: sending there failed every time and
  // logged a "resend send failed" error into every E2E run.
  it('skips the send under the functions emulator, at info and not error', async () => {
    vi.stubEnv('FUNCTIONS_EMULATOR', 'true');
    await sendEventEmail(args);
    expect(sendMock).not.toHaveBeenCalled();
    expect(loggerMock.error).not.toHaveBeenCalled();
    expect(loggerMock.info).toHaveBeenCalledWith(
      'Event email skipped (functions emulator)',
      expect.objectContaining({ handler: 'registerToEvent', eventId: 'e1' }),
    );
  });

  // A walk-in is stored with `userId: ''`, and `userDoc(db, '')` throws, which
  // used to land in Error Reporting as "Could not load user for event email".
  it('skips a walk-in, who has no account, at info and not error', async () => {
    vi.stubEnv('FUNCTIONS_EMULATOR', '');
    await sendEventEmail({ ...args, userId: '' });
    expect(sendMock).not.toHaveBeenCalled();
    expect(loggerMock.error).not.toHaveBeenCalled();
    expect(loggerMock.info).toHaveBeenCalledWith(
      'Walk-in seat has no account; skipping event email',
      expect.objectContaining({ handler: 'registerToEvent', eventId: 'e1' }),
    );
  });
});
