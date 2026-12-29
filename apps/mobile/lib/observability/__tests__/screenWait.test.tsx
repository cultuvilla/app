import { render } from '@testing-library/react-native';
import { observability } from '@cultuvilla/shared';
import {
  _resetScreenWaitForTests,
  noteScreenTap,
  useScreenWait,
  writeScreenReadyLines,
  type WaitScreen,
} from '../screenWait';

jest.mock('@cultuvilla/shared', () => ({
  observability: { trackEvent: jest.fn() },
  OBSERVABILITY_EVENTS: { SCREEN_CONTENT_SHOWN: 'screen.content.shown' },
}));

const trackEvent = observability.trackEvent as jest.Mock;

function Screen({ screen, hasContent }: { screen: WaitScreen | null; hasContent: boolean }) {
  useScreenWait(screen, hasContent);
  return null;
}


describe('useScreenWait', () => {
  let info: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers({ now: 1_000_000 });
    trackEvent.mockClear();
    _resetScreenWaitForTests();
    info = jest.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    info.mockRestore();
    jest.useRealTimers();
  });

  it('says nothing while the screen has no content', () => {
    render(<Screen screen="explora" hasContent={false} />);
    jest.advanceTimersByTime(5_000);
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('reports the time from mounting until the content is there, once', () => {
    const view = render(<Screen screen="explora" hasContent={false} />);
    jest.advanceTimersByTime(420);
    view.rerender(<Screen screen="explora" hasContent />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('screen.content.shown', { surface: 'explora', content_ms: 420 });

    view.rerender(<Screen screen="explora" hasContent={false} />);
    jest.advanceTimersByTime(300);
    view.rerender(<Screen screen="explora" hasContent />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
  });

  it('adds the time from the tap that opened it', () => {
    noteScreenTap('mi_pueblo');
    jest.advanceTimersByTime(80);
    const view = render(<Screen screen="mi_pueblo" hasContent={false} />);
    jest.advanceTimersByTime(200);
    view.rerender(<Screen screen="mi_pueblo" hasContent />);
    expect(trackEvent).toHaveBeenCalledWith('screen.content.shown', {
      surface: 'mi_pueblo',
      content_ms: 200,
      tap_ms: 280,
    });
  });

  it('leaves out a tap on another screen, and one too old to have opened this one', () => {
    noteScreenTap('perfil');
    render(<Screen screen="mi_pueblo" hasContent />);
    expect(trackEvent).toHaveBeenLastCalledWith('screen.content.shown', { surface: 'mi_pueblo', content_ms: 0 });

    noteScreenTap('grupos');
    jest.advanceTimersByTime(60_000);
    render(<Screen screen="grupos" hasContent />);
    expect(trackEvent).toHaveBeenLastCalledWith('screen.content.shown', { surface: 'grupos', content_ms: 0 });
  });

  it('reports nothing for a caller that is not a screen', () => {
    render(<Screen screen={null} hasContent />);
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('writes the line the smoothness tools read only once the bootstrap asks for it', () => {
    render(<Screen screen="explora" hasContent />);
    expect(info).not.toHaveBeenCalled();

    writeScreenReadyLines();
    render(<Screen screen="perfil" hasContent />);
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0][0]).toContain('"event":"screen.ready"');
    expect(info.mock.calls[0][0]).toContain('"screen":"perfil"');
  });

  it('never breaks the screen when the report throws', () => {
    trackEvent.mockImplementationOnce(() => {
      throw new Error('analytics down');
    });
    expect(() => render(<Screen screen="explora" hasContent />)).not.toThrow();
  });
});
