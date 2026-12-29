import { render } from '@testing-library/react-native';
import TabsLayout from '../_layout';

const mockScreens: Record<string, { href?: unknown }> = {};
const mockListeners: Record<string, { tabPress?: (e: { preventDefault: () => void }) => void } | undefined> = {};
let mockGroupCount = 0;

jest.mock('expo-router', () => {
  const Tabs = ({ children }: { children: unknown }) => children;
  Tabs.Screen = ({
    name,
    options,
    listeners,
  }: {
    name: string;
    options?: { href?: unknown };
    listeners?: { tabPress?: (e: { preventDefault: () => void }) => void };
  }) => {
    mockScreens[name] = options ?? {};
    mockListeners[name] = listeners;
    return null;
  };
  return { Tabs };
});
jest.mock('../../../lib/i18n', () => ({ useT: () => ({ locale: 'es', t: (k: string) => k }) }));
jest.mock('../../../lib/auth/useAuth', () => ({ useAuth: () => ({ user: { uid: 'u1' }, loading: false }) }));
jest.mock('../../../lib/auth/RegisterGateContext', () => ({ useRegisterGate: () => ({ requireAuth: jest.fn() }) }));
jest.mock('../../../lib/village/GuestActiveVillageContext', () => ({ useGuestActiveVillage: () => ({ guestVillageId: null }) }));
jest.mock('../../../lib/orgs/useMyGroups', () => ({
  useMyGroups: () => ({ groups: Array.from({ length: mockGroupCount }, (_, i) => ({ org: { id: `o${i}` }, role: 'member' })), status: 'ready' }),
}));

describe('Grupos tab visibility', () => {
  it('is hidden for someone in no group', () => {
    mockGroupCount = 0;
    render(<TabsLayout />);
    expect(mockScreens.grupos?.href).toBeNull();
  });

  it('shows once the user belongs to a group', () => {
    mockGroupCount = 1;
    render(<TabsLayout />);
    expect(mockScreens.grupos?.href).toBeUndefined();
  });
});

jest.mock('../../../lib/observability/screenWait', () => ({ noteScreenTap: jest.fn() }));

describe('a tap on a tab starts the wait it opens', () => {
  it('notes the tap for Mi pueblo, Grupos and Perfil', () => {
    const { noteScreenTap } = jest.requireMock<{ noteScreenTap: jest.Mock }>('../../../lib/observability/screenWait');
    mockGroupCount = 1;
    render(<TabsLayout />);
    for (const name of ['mi-pueblo', 'grupos', 'perfil']) {
      mockListeners[name]?.tabPress?.({ preventDefault: jest.fn() });
    }
    expect(noteScreenTap.mock.calls.map(([screen]) => screen)).toEqual(['mi_pueblo', 'grupos', 'perfil']);
  });
});
