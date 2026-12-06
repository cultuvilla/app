import { renderHook } from '@testing-library/react-native';
import { useLeaveGuard } from '../useLeaveGuard';

type BeforeRemove = (e: { preventDefault: () => void; data: { action: { type: string } } }) => void;

const mockListeners: BeforeRemove[] = [];
const mockDispatch = jest.fn();
const mockNavigation = {
  addListener: jest.fn((_event: string, listener: BeforeRemove) => {
    mockListeners.push(listener);
    return () => undefined;
  }),
  dispatch: mockDispatch,
};
jest.mock('expo-router', () => ({ useNavigation: () => mockNavigation }));

function leave(): { preventDefault: jest.Mock } {
  const e = { preventDefault: jest.fn(), data: { action: { type: 'GO_BACK' } } };
  for (const listener of mockListeners) listener(e);
  return e;
}

describe('useLeaveGuard', () => {
  beforeEach(() => {
    mockListeners.length = 0;
    mockDispatch.mockClear();
  });

  it('lets the screen go when nothing is at stake', () => {
    const confirm = jest.fn();
    renderHook(() => useLeaveGuard(() => false, confirm));
    expect(leave().preventDefault).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('holds the screen and asks, then leaves only if the person confirms', () => {
    const confirm = jest.fn();
    renderHook(() => useLeaveGuard(() => true, confirm));
    expect(leave().preventDefault).toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    const [goAnyway] = confirm.mock.calls[0] as [() => void];
    goAnyway();
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
  });

  // A save that finishes clears the flag and replaces the route in one tick;
  // the guard must read the flag then, not the value from the last render.
  it('reads the flag when leaving, not when it rendered', () => {
    let atStake = true;
    const confirm = jest.fn();
    renderHook(() => useLeaveGuard(() => atStake, confirm));
    atStake = false;
    expect(leave().preventDefault).not.toHaveBeenCalled();
  });
});
