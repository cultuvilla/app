import { describe, expect, it } from 'vitest';
import { foldForSearch, matchesSearch } from '../../src/utils/searchText';

describe('foldForSearch', () => {
  it('drops accents and case', () => {
    expect(foldForSearch('Alcalá de HENARES')).toBe('alcala de henares');
    expect(foldForSearch('Ávila')).toBe('avila');
  });

  it('folds ñ to n, so «espana» finds «España»', () => {
    expect(foldForSearch('España')).toBe('espana');
  });

  it('trims and collapses whitespace', () => {
    expect(foldForSearch('  Esther   MARTÍN  ')).toBe('esther martin');
  });
});

describe('matchesSearch', () => {
  it('finds an accented word from an unaccented query', () => {
    expect(matchesSearch('Concierto de Música', 'musica')).toBe(true);
    expect(matchesSearch('León', 'leon')).toBe(true);
  });

  it('finds an unaccented word from an accented query', () => {
    expect(matchesSearch('Avila', 'Ávila')).toBe(true);
  });

  it('matches anywhere, not only at the start', () => {
    expect(matchesSearch('Sotos de Mayorga', 'mayor')).toBe(true);
  });

  it('matches everything on a blank query', () => {
    expect(matchesSearch('Verbena', '')).toBe(true);
    expect(matchesSearch('Verbena', '   ')).toBe(true);
  });

  it('rejects what is not there', () => {
    expect(matchesSearch('Verbena', 'zzz')).toBe(false);
  });
});
