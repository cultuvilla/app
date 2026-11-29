import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { getPerson } from '@cultuvilla/shared/services/personService';
import * as Clipboard from 'expo-clipboard';
import { buildSocioData, type SocioDataInput } from '@cultuvilla/shared/models/organization';
import { madridDayKey } from '@cultuvilla/shared/models/event';
import { resetWatchers, setWatched } from '../../../../test/watchers';
import { reportCuotaPayment } from '@cultuvilla/shared/services/cuotaService';
import { MyCuota } from '../MyCuota';

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../../../../lib/i18n', () => ({
  useT: () => ({
    locale: 'es',
    t: (k: string, v?: Record<string, unknown>) => (v ? `${k}:${Object.values(v).map(String).join('|')}` : k),
  }),
}));
jest.mock('@cultuvilla/shared/services/cuotaService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/cuotaService')>(
      '@cultuvilla/shared/services/cuotaService',
      () => {
        const { mockWatcher } = jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers');
        return {
          watchCuotaSettings: mockWatcher('settings'),
          watchCuotaAssignmentsOf: mockWatcher('assignments'),
          watchSocioCuotaPayments: mockWatcher('payments'),
          reportCuotaPayment: jest.fn().mockResolvedValue('new'),
        };
      },
    ),
);
jest.mock('@cultuvilla/shared/services/personService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/personService')>('@cultuvilla/shared/services/personService', () => ({
      getPerson: jest.fn(),
    })),
);
jest.mock('@cultuvilla/shared/services/socioService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/socioService')>(
      '@cultuvilla/shared/services/socioService',
      () => ({
        watchMySocios: jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers').mockWatcher('mine'),
      }),
    ),
);

const YEAR = madridDayKey(new Date()).slice(0, 4);

function socio(id: string, input: Partial<SocioDataInput>) {
  return { id, ...buildSocioData({ kind: 'member', displayName: id, createdBy: 'x', altaAt: new Date('2020-01-01'), ...input }) };
}

const SETTINGS = {
  id: 'current', amountCents: 3000, yearAmounts: [], periodicity: 'yearly', dueMonth: 12, dueDay: 31, graceDays: 0, startPeriod: '2020',
  tiers: [{ id: 'fam', name: 'Familiar', amountCents: 5000, yearAmounts: [], coversPersonas: true }],
  bizum: '600111222', iban: 'ES12 3456', payInstructions: 'En mano al tesorero', remindersEnabled: true,
  configuredBy: 'admin', updatedAt: new Date(),
};

const payment = (id: string, socioId: string, over: Record<string, unknown> = {}) => ({
  id, socioId, periodKey: YEAR, kind: 'payment', reversesId: null, amountCents: 5000, method: 'bizum',
  paidOn: `${YEAR}-01-15`, note: null, recordedBy: 'admin', recordedAt: new Date(), ...over,
});

beforeEach(() => {
  resetWatchers();
  setWatched('mine', [socio('Ana', { uid: 'u1' }), socio('Nene', { kind: 'persona', personId: 'p1', responsibleUid: 'u1' })]);
  setWatched('assignments', [{ id: 'Ana', tierId: 'fam', exempt: false, customAmountCents: null, updatedBy: 'admin', updatedAt: new Date() }]);
});

describe('MyCuota', () => {
  it('shows nothing until the group has a cuota', () => {
    setWatched('settings', null);
    setWatched('payments', []);
    const { queryByTestId } = render(<MyCuota orgId="org1" uid="u1" />);
    expect(queryByTestId('my-cuota')).toBeNull();
  });

  it('stamps the household PAGADA once one family payment covers it, with no way to pay', () => {
    setWatched('settings', SETTINGS);
    setWatched('payments', [payment('p1', 'Ana')]);
    const { getByTestId, queryByTestId } = render(<MyCuota orgId="org1" uid="u1" />);
    expect(getByTestId('my-cuota-stamp-al_dia')).toHaveTextContent('groups.myCuota.stamp.al_dia');
    expect(getByTestId('my-cuota-amount')).toHaveTextContent(/50,00/);
    expect(getByTestId('my-cuota-row-Ana')).toHaveTextContent(/groups\.cuota\.status\.al_dia/);
    expect(getByTestId('my-cuota-row-Nene')).toHaveTextContent(/groups\.myCuota\.inYours/);
    expect(queryByTestId('my-cuota-due')).toBeNull();
    expect(queryByTestId('my-cuota-how-to-pay')).toBeNull();
    expect(getByTestId('my-cuota-entry-p1')).toHaveTextContent(/groups\.cuota\.methods\.bizum/);
  });

  it('owes the cuota while unpaid: the amount, the days left and how to pay with copy buttons', () => {
    setWatched('settings', SETTINGS);
    setWatched('payments', []);
    const { getByTestId, getByText, queryByTestId } = render(<MyCuota orgId="org1" uid="u1" />);
    expect(getByTestId('my-cuota-stamp-pendiente')).toHaveTextContent('groups.myCuota.stamp.pendiente');
    expect(getByTestId('my-cuota-amount')).toHaveTextContent(/50,00/);
    expect(getByTestId('my-cuota-due')).toHaveTextContent(/groups\.cuota\.dueOn/);
    expect(getByTestId('my-cuota-bizum')).toHaveTextContent(/600111222/);
    expect(getByTestId('my-cuota-iban')).toHaveTextContent(/ES12 3456/);
    expect(getByTestId('my-cuota-concept')).toHaveTextContent(new RegExp(`Cuota ${YEAR} — Ana`));
    expect(getByText('En mano al tesorero')).toBeTruthy();
    expect(queryByTestId('my-cuota-paid')).toBeNull();

    fireEvent.press(getByTestId('my-cuota-iban-copy'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('ES12 3456');
    fireEvent.press(getByTestId('my-cuota-bizum-copy'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('600111222');
    fireEvent.press(getByTestId('my-cuota-concept-copy'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(`Cuota ${YEAR} — Ana`);
  });

  it('strikes out a reversed payment, hides the reversal itself and owes the cuota again', () => {
    setWatched('settings', SETTINGS);
    setWatched('payments', [
      payment('rev_p1', 'Ana', { kind: 'reversal', reversesId: 'p1' }),
      payment('p1', 'Ana'),
    ]);
    const { getByTestId, queryByTestId } = render(<MyCuota orgId="org1" uid="u1" />);
    expect(getByTestId('my-cuota-stamp-pendiente')).toBeTruthy();
    expect(getByTestId('my-cuota-entry-p1')).toHaveTextContent(/groups\.cuota\.reversed/);
    expect(queryByTestId('my-cuota-entry-rev_p1')).toBeNull();
  });

  it('leaves the persona lines out when the member pays only for themselves', () => {
    setWatched('mine', [socio('Ana', { uid: 'u1' })]);
    setWatched('assignments', []);
    setWatched('settings', SETTINGS);
    setWatched('payments', []);
    const { getByTestId, queryByTestId } = render(<MyCuota orgId="org1" uid="u1" />);
    expect(getByTestId('my-cuota-amount')).toHaveTextContent(/30,00/);
    expect(queryByTestId('my-cuota-row-Ana')).toBeNull();
  });

  it('reports a payment with "He pagado", for the row the member picks, prefilled with what it owes', async () => {
    setWatched('assignments', []);
    setWatched('settings', SETTINGS);
    setWatched('payments', []);
    const { getByTestId, queryByTestId } = render(<MyCuota orgId="org1" uid="u1" />);
    fireEvent.press(getByTestId('cuota-report-open'));
    expect(getByTestId('cuota-report-sheet')).toBeTruthy();
    expect(getByTestId('cuota-report-scroll')).toBeTruthy();
    // Ana and her persona Nene both owe: Ana is picked first.
    expect(getByTestId('cuota-report-socio')).toBeTruthy();
    expect(getByTestId('cuota-report-amount').props.value).toBe('30');
    expect(getByTestId('cuota-report-method')).toBeTruthy();
    fireEvent.changeText(getByTestId('cuota-report-note'), 'Bizum del día 3');
    expect(getByTestId('cuota-report-receipt')).toBeTruthy();
    // Nothing picked, nothing to remove.
    expect(queryByTestId('cuota-report-receipt-remove')).toBeNull();
    fireEvent.press(getByTestId('cuota-report-save'));
    await waitFor(() =>
      expect(reportCuotaPayment).toHaveBeenCalledWith(
        'org1',
        expect.objectContaining({ socioId: 'Ana', periodKey: YEAR, amountCents: 3000, method: 'bizum', note: 'Bizum del día 3' }),
        'u1',
        null,
      ),
    );
  });

  it('offers no "He pagado" once the cuota is al día', () => {
    setWatched('settings', SETTINGS);
    setWatched('payments', [payment('p1', 'Ana')]);
    const { queryByTestId } = render(<MyCuota orgId="org1" uid="u1" />);
    expect(queryByTestId('cuota-report-open')).toBeNull();
  });

  it('charges each of my rows the tier its age puts it on, read from my own personas', async () => {
    const infantil = { id: 'inf', name: 'Infantil', amountCents: 600, yearAmounts: [], coversPersonas: false, ageFrom: null, ageUntil: 16 };
    setWatched('settings', { ...SETTINGS, tiers: [infantil] });
    setWatched('assignments', []);
    setWatched('payments', []);
    jest.mocked(getPerson).mockImplementation(async (id: string) =>
      id === 'p1' ? ({ id, birthday: { year: Number(YEAR) - 10, month: null, day: null } } as Awaited<ReturnType<typeof getPerson>>) : null,
    );
    const { findByTestId, getByTestId } = render(<MyCuota orgId="org1" uid="u1" />);
    expect(await findByTestId('my-cuota-row-Nene')).toHaveTextContent(/6,00/);
    expect(getByTestId('my-cuota-row-Ana')).toHaveTextContent(/30,00/);
    expect(getPerson).toHaveBeenCalledWith('p1');
  });
});
