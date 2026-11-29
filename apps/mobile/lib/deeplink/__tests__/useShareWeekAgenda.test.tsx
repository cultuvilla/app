import { renderHook } from '@testing-library/react-native';
import { Share } from 'react-native';
import type { ReactNode } from 'react';
import { useShareWeekAgenda } from '../useShareWeekAgenda';
import { I18nProvider } from '../../i18n';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { deepLinkHost: 'cultuvilla.test' } } },
}));

describe('useShareWeekAgenda', () => {
  it('shares one message, from the real catalog, with each event link once', async () => {
    const shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    const { result } = renderHook(() => useShareWeekAgenda(), {
      wrapper: ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>,
    });

    await result.current({ name: 'Matabuena', slug: 'matabuena' }, [
      {
        id: 'abc',
        title: 'Concierto en la plaza',
        startDate: new Date('2026-11-28T17:00:00Z'),
        endDate: null,
        status: 'published',
        visibilityOrgId: null,
      },
    ]);

    const arg = shareSpy.mock.calls[0]?.[0] as { message: string; url?: string };
    expect(arg.url).toBeUndefined();
    expect(arg.message).toBe(
      [
        'Esta semana en Matabuena:',
        '• Sáb 28 · 18:00 — Concierto en la plaza',
        'https://cultuvilla.test/matabuena/evento/concierto-en-la-plaza_abc',
        'Toda la agenda de Matabuena: https://cultuvilla.test/matabuena',
      ].join('\n'),
    );
    shareSpy.mockRestore();
  });
});
