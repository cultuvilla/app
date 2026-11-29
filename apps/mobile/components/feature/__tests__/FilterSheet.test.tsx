import { fireEvent, render } from '@testing-library/react-native';
import { FilterSheet } from '../FilterSheet';

jest.mock('../../../lib/i18n', () => ({ useT: () => ({ locale: 'es', t: (k: string) => k }) }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('FilterSheet search', () => {
  it('finds an accented option from an unaccented search', () => {
    const { getByTestId, queryByTestId } = render(
      <FilterSheet
        visible
        title="Pueblo"
        options={[
          { value: 'avila', label: 'Ávila' },
          { value: 'soria', label: 'Soria' },
        ]}
        selectedValue={null}
        onSelect={jest.fn()}
        onClose={jest.fn()}
        allLabel="Todos"
        searchable
        testID="village"
      />,
    );
    fireEvent.changeText(getByTestId('village-search'), 'avila');

    expect(getByTestId('village-option-avila')).toBeTruthy();
    expect(queryByTestId('village-option-soria')).toBeNull();
  });
});
