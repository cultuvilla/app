import { joinFamilyNames } from '../familyVillage';

const t = (k: string, p?: Record<string, string>) =>
  k === 'village.familyVillage.namesAnd' ? `${p?.list ?? ''} y ${p?.last ?? ''}` : `${p?.list ?? ''} y ${p?.count ?? ''} más`;

describe('joinFamilyNames', () => {
  it('reads as Spanish for one to three names', () => {
    expect(joinFamilyNames(['Ana'], t)).toBe('Ana');
    expect(joinFamilyNames(['Ana', 'Pablo'], t)).toBe('Ana y Pablo');
    expect(joinFamilyNames(['Ana', 'Pablo', 'Lucía'], t)).toBe('Ana, Pablo y Lucía');
  });

  it('folds the rest into "y N más" past three', () => {
    expect(joinFamilyNames(['Ana', 'Pablo', 'Lucía', 'Rosa'], t)).toBe('Ana, Pablo y 2 más');
  });
});
