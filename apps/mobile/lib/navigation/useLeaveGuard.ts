import { useEffect, useRef } from 'react';
import { useNavigation } from 'expo-router';

/**
 * Asks before the screen is left while `shouldBlock()` is true — back button,
 * header back or Android back alike. `confirm` gets a `leave` to call if the
 * person goes anyway.
 *
 * `shouldBlock` is read at the moment of leaving, not at render, so a screen
 * can clear it and navigate away in the same tick (a save that finishes and
 * replaces the route) without tripping its own guard.
 */
export function useLeaveGuard(shouldBlock: () => boolean, confirm: (leave: () => void) => void): void {
  const navigation = useNavigation();
  const latest = useRef({ shouldBlock, confirm });
  latest.current = { shouldBlock, confirm };

  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (!latest.current.shouldBlock()) return;
        e.preventDefault();
        latest.current.confirm(() => navigation.dispatch(e.data.action));
      }),
    [navigation],
  );
}
