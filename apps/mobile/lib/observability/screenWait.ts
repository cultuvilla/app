import { useEffect, useRef } from 'react';
import { observability, OBSERVABILITY_EVENTS } from '@cultuvilla/shared';

/**
 * How long a screen made the person wait for its content, so a smoothness pass
 * starts from the screens people really wait on (`pnpm smooth:where`).
 *
 * One `screen.content.shown` per time the screen is mounted: a tab stays
 * mounted and its listeners keep it current, so coming back to it is no wait.
 * It is a usage statistic like any other: it goes through the port, which drops
 * it unless the account said yes to them.
 */
export type WaitScreen = 'explora' | 'mi_pueblo' | 'grupos' | 'perfil';

/** A tap older than this did not open the screen that is mounting now. */
const TAP_FRESH_MS = 10_000;

let lastTap: { screen: WaitScreen; at: number } | null = null;

/** The person tapped the tab that opens `screen`. */
export function noteScreenTap(screen: WaitScreen): void {
  lastTap = { screen, at: Date.now() };
}

function takeTap(screen: WaitScreen, mountedAt: number): number | null {
  const tap = lastTap;
  if (!tap || tap.screen !== screen) return null;
  lastTap = null;
  return tap.at <= mountedAt && mountedAt - tap.at < TAP_FRESH_MS ? tap.at : null;
}

/** What `ready.match` in .agents/smooth.config.json looks for in the device's log. */
const READY_LINE_EVENT = 'screen.ready';
let readyLines = false;

/**
 * From here on each wait is also a line in the device's log, which is how
 * `pnpm smooth:measure` times it. Only `bootstrapFirebase` calls this, and only
 * in a build that talks to the local emulators: no build a person installs does.
 */
export function writeScreenReadyLines(): void {
  readyLines = true;
}

/**
 * Call it in a screen with whether its content is there: what the person came
 * for, not a spinner, a skeleton or an error. `null` for a caller that is not a
 * screen of its own.
 */
export function useScreenWait(screen: WaitScreen | null, hasContent: boolean): void {
  const mountedAt = useRef<number | null>(null);
  mountedAt.current ??= Date.now();
  const reported = useRef(false);

  useEffect(() => {
    if (!screen || !hasContent || reported.current || mountedAt.current === null) return;
    reported.current = true;
    try {
      const now = Date.now();
      const tappedAt = takeTap(screen, mountedAt.current);
      const content_ms = now - mountedAt.current;
      observability.trackEvent(OBSERVABILITY_EVENTS.SCREEN_CONTENT_SHOWN, {
        surface: screen,
        content_ms,
        ...(tappedAt === null ? {} : { tap_ms: now - tappedAt }),
      });
      if (readyLines) console.info(JSON.stringify({ event: READY_LINE_EVENT, screen, content_ms }));
    } catch {
      // Telemetry never breaks a screen.
    }
  }, [screen, hasContent]);
}

export function _resetScreenWaitForTests(): void {
  lastTap = null;
  readyLines = false;
}
