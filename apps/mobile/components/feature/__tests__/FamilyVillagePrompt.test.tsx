import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { setPersonsVillage } from '@cultuvilla/shared/services/personService';
import { resetWatchers, setWatched } from '../../../test/watchers';
import { FamilyVillagePrompt } from '../FamilyVillagePrompt';

jest.mock('../../../lib/i18n', () => ({
  useT: () => ({
    locale: 'es',
    t: (k: string, p?: Record<string, string>) => (p ? `${k}|${Object.values(p).join('|')}` : k),
  }),
}));
jest.mock('@cultuvilla/shared/services/personService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/personService')>(
      '@cultuvilla/shared/services/personService',
      () => ({
        watchPersonsByCreator: jest.requireActual<typeof import('../../../test/watchers')>('../../../test/watchers').mockWatcher('persons'),
        setPersonsVillage: () => Promise.resolve(),
      }),
    ),
);

function person(id: string, givenName: string, extra: Record<string, unknown> = {}) {
  return {
    id, givenName, middleNames: [], firstSurname: 'García', secondSurname: null, nickname: null,
    userId: null, municipalityLinks: [], deathDate: null, burialPlace: null, createdBy: 'u1', ...extra,
  };
}

beforeEach(async () => {
  resetWatchers();
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

function renderPrompt() {
  return render(<FamilyVillagePrompt uid="u1" municipalityId="m1" villageName="Matabuena" />);
}

describe('FamilyVillagePrompt', () => {
  it('asks about the living dependents with no village, and links them all on yes', async () => {
    setWatched('persons', [
      person('self', 'Ana', { userId: 'u1' }),
      person('kid1', 'Lucía'),
      person('kid2', 'Pablo', { nickname: 'Pablito' }),
      person('linked', 'Rosa', { municipalityLinks: [{ municipalityId: 'm2', barrioId: null }] }),
      person('abuelo', 'José', { deathDate: { year: 1990, month: null, day: null } }),
    ]);
    const { findByTestId, getByText } = renderPrompt();
    fireEvent.press(await findByTestId('family-village-confirm'));
    expect(getByText('village.familyVillage.titleOther|village.familyVillage.namesAnd|Lucía|Pablito|Matabuena')).toBeTruthy();
    expect(setPersonsVillage).toHaveBeenCalledWith(['kid1', 'kid2'], 'm1');
    await act(async () => {});
  });

  it('uses the singular for one persona', async () => {
    setWatched('persons', [person('kid1', 'Lucía')]);
    const { findByText } = renderPrompt();
    expect(await findByText('village.familyVillage.confirmOne|Lucía|Matabuena')).toBeTruthy();
  });

  it('shows nothing when every persona already has a village', async () => {
    setWatched('persons', [person('self', 'Ana', { userId: 'u1' })]);
    const { queryByTestId } = renderPrompt();
    await act(async () => {});
    expect(queryByTestId('family-village-prompt')).toBeNull();
  });

  it('"Ahora no" hides it for this village, and it stays hidden next visit', async () => {
    setWatched('persons', [person('kid1', 'Lucía')]);
    const first = renderPrompt();
    fireEvent.press(await first.findByTestId('family-village-dismiss'));
    expect(first.queryByTestId('family-village-prompt')).toBeNull();
    await waitFor(async () => expect(await AsyncStorage.getItem('cultuvilla.familyVillageDismissed.u1.m1')).toBe('1'));
    first.unmount();

    const second = renderPrompt();
    await act(async () => {});
    expect(second.queryByTestId('family-village-prompt')).toBeNull();
    expect(setPersonsVillage).not.toHaveBeenCalled();
  });
});
