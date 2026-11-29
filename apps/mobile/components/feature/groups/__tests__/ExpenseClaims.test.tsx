import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { buildExpenseClaimData, buildSocioData } from '@cultuvilla/shared/models/organization';
import {
  approveExpenseClaim,
  markExpenseClaimRepaid,
  rejectExpenseClaim,
  submitExpenseClaim,
} from '@cultuvilla/shared/services/expenseClaimService';
import { resetWatchers, setWatched } from '../../../../test/watchers';
import { ExpenseClaimsAdmin, MyExpenseClaims } from '../ExpenseClaims';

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
jest.mock('@cultuvilla/shared/services/expenseClaimService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/expenseClaimService')>('@cultuvilla/shared/services/expenseClaimService', () => {
      const { mockWatcher } = jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers');
      return {
        watchExpenseClaims: mockWatcher('claims'),
        watchMyExpenseClaims: mockWatcher('mine'),
        submitExpenseClaim: async () => 'new',
        approveExpenseClaim: async () => undefined,
        rejectExpenseClaim: async () => undefined,
        markExpenseClaimRepaid: async () => undefined,
      };
    }),
);
jest.mock('@cultuvilla/shared/services/cuotaService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/cuotaService')>('@cultuvilla/shared/services/cuotaService', () => ({
      watchReceipt: jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers').mockWatcher('receipt'),
    })),
);
jest.mock('@cultuvilla/shared/services/socioService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/socioService')>('@cultuvilla/shared/services/socioService', () => ({
      watchOrgSocios: jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers').mockWatcher('socios'),
    })),
);

const claim = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  ...buildExpenseClaimData({ claimantUid: 'u-ana', amountCents: 2450, concept: 'Pan', on: '2026-11-20' }),
  ...over,
});

beforeEach(() => {
  resetWatchers();
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  setWatched('socios', [{ id: 's1', ...buildSocioData({ kind: 'member', uid: 'u-ana', displayName: 'Ana', createdBy: 'x', altaAt: new Date('2020-01-01') }) }]);
  setWatched('receipt', { id: 'g1', url: 'https://x.test/t.jpg', uploadedBy: 'u-ana', uploadedAt: new Date() });
});

describe('MyExpenseClaims', () => {
  it('sends a gasto adelantado to the junta and lists where each stands', async () => {
    setWatched('mine', [claim('g1', { status: 'approved' })]);
    const { getByTestId } = render(<MyExpenseClaims orgId="org1" uid="u-ana" />);
    expect(getByTestId('my-expenses')).toBeTruthy();
    expect(getByTestId('my-expense-g1')).toHaveTextContent(/Pan.*groups.expenses.status.approved/);
    fireEvent.press(getByTestId('expense-open'));
    expect(getByTestId('expense-sheet')).toBeTruthy();
    expect(getByTestId('expense-receipt')).toBeTruthy();
    fireEvent.changeText(getByTestId('expense-concept'), 'Leña');
    fireEvent.changeText(getByTestId('expense-amount'), '12,50');
    fireEvent.press(getByTestId('expense-save'));
    await waitFor(() =>
      expect(submitExpenseClaim).toHaveBeenCalledWith('org1', expect.objectContaining({ amountCents: 1250, concept: 'Leña' }), 'u-ana', null),
    );
  });
});

describe('ExpenseClaimsAdmin', () => {
  it('hides while nothing waits on the junta', () => {
    setWatched('claims', [claim('g9', { status: 'repaid' })]);
    expect(render(<ExpenseClaimsAdmin orgId="org1" uid="u-admin" />).queryByTestId('expenses-admin')).toBeNull();
  });

  it('approves or turns down a pending claim, and marks an approved one repaid', async () => {
    setWatched('claims', [claim('g1', { hasReceipt: true }), claim('g2'), claim('g3', { status: 'approved', ledgerEntryId: 'l1' })]);
    const { getByTestId } = render(<ExpenseClaimsAdmin orgId="org1" uid="u-admin" />);
    expect(getByTestId('expenses-admin')).toBeTruthy();
    expect(getByTestId('expense-pending-g1')).toHaveTextContent(/Ana · Pan/);
    expect(getByTestId('cuota-receipt-g1')).toBeTruthy();
    fireEvent.press(getByTestId('expense-approve-g1'));
    await waitFor(() => expect(approveExpenseClaim).toHaveBeenCalledWith('org1', expect.objectContaining({ id: 'g1' }), 'Ana', 'u-admin'));
    fireEvent.press(getByTestId('expense-reject-g2'));
    await waitFor(() => expect(rejectExpenseClaim).toHaveBeenCalledWith('org1', 'g2', 'u-admin'));
    expect(getByTestId('expense-owed-g3')).toHaveTextContent(/owed:Ana\|24,50/);
    fireEvent.press(getByTestId('expense-repaid-g3'));
    const buttons = (jest.mocked(Alert.alert).mock.calls.at(-1)?.[2] ?? []) as { onPress?: () => void }[];
    buttons.at(-1)?.onPress?.();
    await waitFor(() => expect(markExpenseClaimRepaid).toHaveBeenCalledWith('org1', 'g3', 'u-admin'));
  });
});
