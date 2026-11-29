import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { buildSocioData } from '@cultuvilla/shared/models/organization';
import { madridDayKey } from '@cultuvilla/shared/models/event';
import { collectCuotaPayment } from '@cultuvilla/shared/services/cuotaService';
import { resetWatchers, setWatched } from '../../../../test/watchers';
import { CuotaCollectorCard } from '../CuotaCollectorCard';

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
    .fakeService<typeof import('@cultuvilla/shared/services/cuotaService')>('@cultuvilla/shared/services/cuotaService', () => {
      const { mockWatcher } = jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers');
      return {
        watchMyCuotaCollector: mockWatcher('mine'),
        watchCuotaSettings: mockWatcher('settings'),
        watchCuotaAssignments: mockWatcher('assignments'),
        watchCuotaPeriodPayments: mockWatcher('payments'),
        watchCuotaHeldPayments: mockWatcher('held'),
        watchCuotaPaymentChecks: mockWatcher('checks'),
        watchCuotaReversals: mockWatcher('reversals'),
        collectCuotaPayment: async () => 'new',
      };
    }),
);
jest.mock('@cultuvilla/shared/services/socioService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/socioService')>('@cultuvilla/shared/services/socioService', () => ({
      watchOrgSocios: jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers').mockWatcher('socios'),
    })),
);

const TODAY = madridDayKey(new Date());
const YEAR = TODAY.slice(0, 4);
const SETTINGS = {
  id: 'current', amountCents: 3000, yearAmounts: [], periodicity: 'yearly', dueMonth: 12, dueDay: 31, graceDays: 0, startPeriod: '2020',
  tiers: [], bizum: null, iban: null, payInstructions: null, remindersEnabled: false, configuredBy: 'admin', updatedAt: new Date(),
};
const cash = (id: string, amountCents: number) => ({
  id, socioId: 'Paco', periodKey: YEAR, kind: 'payment', reversesId: null, amountCents, method: 'efectivo', paidOn: TODAY,
  note: null, recordedBy: 'u1', recordedAt: new Date(), source: 'cobrador', heldBy: 'u1', hasReceipt: false,
});

beforeEach(() => {
  resetWatchers();
  jest.clearAllMocks();
  setWatched('settings', SETTINGS);
  setWatched('assignments', []);
  setWatched('payments', []);
  setWatched('socios', [{ id: 'Paco', ...buildSocioData({ kind: 'typed', displayName: 'Paco', createdBy: 'x', altaAt: new Date('2020-01-01') }) }]);
  setWatched('held', [cash('c1', 3000), cash('c2', 1200)]);
  setWatched('checks', [{ id: 'c2', heldBy: 'u1', checkedBy: 'admin', checkedAt: new Date() }]);
  setWatched('reversals', []);
});

describe('CuotaCollectorCard', () => {
  it('shows nothing to a member the junta has not enabled', () => {
    setWatched('mine', null);
    expect(render(<CuotaCollectorCard orgId="org1" uid="u1" />).queryByTestId('cuota-collector')).toBeNull();
  });

  it('shows the cash still in hand and collects cash only, held by the collector', async () => {
    setWatched('mine', { id: 'u1', enabledBy: 'admin', enabledAt: new Date() });
    const { getByTestId, queryByTestId } = render(<CuotaCollectorCard orgId="org1" uid="u1" />);
    expect(getByTestId('cuota-collector-holding')).toHaveTextContent(/holding:30,00/);
    fireEvent.press(getByTestId('cuota-collector-open'));
    fireEvent.changeText(getByTestId('cuota-desk-search'), 'pac');
    fireEvent.press(getByTestId('cuota-desk-result-Paco'));
    expect(queryByTestId('cuota-desk-method-bizum')).toBeNull();
    fireEvent.press(getByTestId('cuota-desk-method-efectivo'));
    await waitFor(() =>
      expect(collectCuotaPayment).toHaveBeenCalledWith('org1', { socioId: 'Paco', periodKey: YEAR, amountCents: 3000, paidOn: TODAY, note: '' }, 'u1'),
    );
  });
});
