import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import LoginScreen from '../entrar';
import { readPendingOtp, rememberPendingOtp } from '../../../lib/auth/pendingOtp';

jest.mock('../../../lib/i18n', () => ({
  useT: () => ({
    locale: 'es',
    t: (key: string, vars?: Record<string, unknown>) =>
      vars ? `${key}:${JSON.stringify(vars)}` : key,
  }),
}));

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const mockSendOtpCode = jest.fn();
const mockVerifyOtpCode = jest.fn();
const mockSignInWithGoogle = jest.fn();
const mockSignInWithApple = jest.fn();
const mockSignInWithDevAccount = jest.fn();

const mockUseAuth = jest.fn();
jest.mock('../../../lib/auth/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockUseAuth.mockReturnValue({
    sendOtpCode: mockSendOtpCode,
    verifyOtpCode: mockVerifyOtpCode,
    signInWithGoogle: mockSignInWithGoogle,
    signInWithApple: mockSignInWithApple,
    devAccounts: [],
    signInWithDevAccount: mockSignInWithDevAccount,
  });
});

const EMAIL = 'ana@correo.com';

function submitEmail(getByTestId: ReturnType<typeof render>['getByTestId'], email = EMAIL) {
  fireEvent.changeText(getByTestId('login-email-input'), email);
  fireEvent.press(getByTestId('login-submit'));
}

describe('<LoginScreen>', () => {
  describe('invalid email', () => {
    it('warns inline and never asks the server for a code', async () => {
      const { getByTestId, findByText, queryByTestId } = render(<LoginScreen />);

      submitEmail(getByTestId, 'ana@correo');

      await findByText('auth.login.invalidEmail');
      expect(mockSendOtpCode).not.toHaveBeenCalled();
      expect(queryByTestId('login-code-input')).toBeNull();
    });

    it('warns when leaving the field with an invalid address, and clears on edit', async () => {
      const { getByTestId, findByText, queryByText } = render(<LoginScreen />);
      const input = getByTestId('login-email-input');

      fireEvent.changeText(input, 'ana');
      expect(queryByText('auth.login.invalidEmail')).toBeNull();
      fireEvent(input, 'blur');
      await findByText('auth.login.invalidEmail');

      fireEvent.changeText(input, 'ana@correo.com');
      expect(queryByText('auth.login.invalidEmail')).toBeNull();
    });

    it('stays quiet when leaving an empty field', () => {
      const { getByTestId, queryByText } = render(<LoginScreen />);
      fireEvent(getByTestId('login-email-input'), 'blur');
      expect(queryByText('auth.login.invalidEmail')).toBeNull();
    });
  });

  it('sends a code and advances to the code step', async () => {
    mockSendOtpCode.mockResolvedValue(undefined);
    const { getByTestId, queryByTestId } = render(<LoginScreen />);

    submitEmail(getByTestId);

    await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());
    expect(mockSendOtpCode).toHaveBeenCalledTimes(1);
    expect(queryByTestId('login-submit')).toBeNull();
  });

  it('shows an error and stays on the email step when sending the code fails', async () => {
    mockSendOtpCode.mockRejectedValue(new Error('Email inválido.'));
    const { getByTestId, queryByTestId, findByText } = render(<LoginScreen />);

    submitEmail(getByTestId);

    await findByText('Email inválido.');
    expect(queryByTestId('login-code-input')).toBeNull();
  });

  // A value written back while keystrokes are still arriving moved the cursor
  // or wiped the field on iOS (ios-e2e flow 11: an email typed into the middle
  // of itself, a code sent as ""), so the screen never writes either field.
  it('leaves the email and the code to their fields while they are typed', async () => {
    mockSendOtpCode.mockResolvedValue(undefined);
    const { getByTestId } = render(<LoginScreen />);

    fireEvent.changeText(getByTestId('login-email-input'), EMAIL);
    expect(getByTestId('login-email-input').props.value).toBeUndefined();
    fireEvent.press(getByTestId('login-submit'));
    await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());

    fireEvent.changeText(getByTestId('login-code-input'), '123456');
    expect(getByTestId('login-code-input').props.value).toBeUndefined();
  });

  it('keeps the typed address when going back to change it', async () => {
    mockSendOtpCode.mockResolvedValue(undefined);
    const { getByTestId } = render(<LoginScreen />);

    submitEmail(getByTestId);
    await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());
    fireEvent.press(getByTestId('login-change-email'));

    await waitFor(() => expect(getByTestId('login-email-input').props.defaultValue).toBe(EMAIL));
  });

  it('verifies the code once entered', async () => {
    mockSendOtpCode.mockResolvedValue(undefined);
    mockVerifyOtpCode.mockResolvedValue(undefined);
    const { getByTestId } = render(<LoginScreen />);

    submitEmail(getByTestId);
    await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());

    fireEvent.changeText(getByTestId('login-code-input'), '123456');
    fireEvent.press(getByTestId('login-verify-code'));

    await waitFor(() => expect(mockVerifyOtpCode).toHaveBeenCalledWith(EMAIL, '123456'));
  });

  it('resends the code, confirms it inline and clears the stale code', async () => {
    mockSendOtpCode.mockResolvedValue(undefined);
    const { getByTestId, findByTestId, queryByTestId } = render(<LoginScreen />);

    submitEmail(getByTestId);
    await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());
    expect(queryByTestId('login-code-resent')).toBeNull();

    const stale = getByTestId('login-code-input');
    fireEvent.changeText(stale, '999999');
    fireEvent.press(getByTestId('login-resend-code'));

    await waitFor(() => expect(mockSendOtpCode).toHaveBeenCalledTimes(2));
    expect((await findByTestId('login-code-resent')).props.children).toBe('auth.otp.resent');
    // The field owns its text, so emptying it means a fresh one.
    const fresh = getByTestId('login-code-input');
    expect(fresh).not.toBe(stale);
    expect(fresh.props.defaultValue).toBe('');

    // The confirmation is about the send, so it goes once the new code is typed.
    fireEvent.changeText(getByTestId('login-code-input'), '1');
    expect(queryByTestId('login-code-resent')).toBeNull();
  });

  it('shows the error, not a confirmation, and keeps the code when the resend fails', async () => {
    mockSendOtpCode.mockResolvedValueOnce(undefined);
    const { getByTestId, findByText, queryByTestId } = render(<LoginScreen />);

    submitEmail(getByTestId);
    await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());

    const typed = getByTestId('login-code-input');
    fireEvent.changeText(typed, '123456');
    mockSendOtpCode.mockRejectedValueOnce(new Error('Has pedido demasiados códigos.'));
    fireEvent.press(getByTestId('login-resend-code'));

    await findByText('Has pedido demasiados códigos.');
    expect(queryByTestId('login-code-resent')).toBeNull();
    expect(getByTestId('login-code-input')).toBe(typed);
    fireEvent.press(getByTestId('login-verify-code'));
    await waitFor(() => expect(mockVerifyOtpCode).toHaveBeenCalledWith(EMAIL, '123456'));
  });

  it('goes back to the email step so a typo can be corrected before verifying', async () => {
    mockSendOtpCode.mockResolvedValue(undefined);
    const { getByTestId, queryByTestId } = render(<LoginScreen />);

    submitEmail(getByTestId);
    await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());
    fireEvent.changeText(getByTestId('login-code-input'), '123456');

    fireEvent.press(getByTestId('login-change-email'));

    // Back on the email step, with the stale code discarded.
    await waitFor(() => expect(getByTestId('login-submit')).toBeTruthy());
    expect(queryByTestId('login-code-input')).toBeNull();
    submitEmail(getByTestId);
    await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());
    expect(getByTestId('login-code-input').props.defaultValue).toBe('');
  });

  // Reading the code means leaving for the mail app, and a phone short on memory
  // closes this one meanwhile. Coming back used to mean a blank email step.
  describe('when the OS closes the app on the code step', () => {
    beforeEach(() => AsyncStorage.clear());

    it('remembers the address only once the code has been sent', async () => {
      mockSendOtpCode.mockRejectedValueOnce(new Error('Email inválido.'));
      const { getByTestId, findByText } = render(<LoginScreen />);

      submitEmail(getByTestId);
      await findByText('Email inválido.');
      expect(await readPendingOtp()).toBeNull();

      mockSendOtpCode.mockResolvedValue(undefined);
      submitEmail(getByTestId);
      await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());
      await waitFor(async () => expect(await readPendingOtp()).toBe(EMAIL));
    });

    it('reopens on the code step for the remembered address', async () => {
      await rememberPendingOtp(EMAIL);
      mockVerifyOtpCode.mockResolvedValue(undefined);
      const { findByTestId, getByTestId } = render(<LoginScreen />);

      fireEvent.changeText(await findByTestId('login-code-input'), '123456');
      fireEvent.press(getByTestId('login-verify-code'));

      await waitFor(() => expect(mockVerifyOtpCode).toHaveBeenCalledWith(EMAIL, '123456'));
    });

    it('forgets the address when the user goes back to change it', async () => {
      await rememberPendingOtp(EMAIL);
      const { findByTestId, getByTestId } = render(<LoginScreen />);

      await findByTestId('login-code-input');
      fireEvent.press(getByTestId('login-change-email'));

      await waitFor(async () => expect(await readPendingOtp()).toBeNull());
    });

    // Unmounting is every deliberate way out (back, or signed in), and the one
    // thing a killed process never does.
    it('forgets the address when the user leaves the screen', async () => {
      await rememberPendingOtp(EMAIL);
      const { findByTestId, unmount } = render(<LoginScreen />);

      await findByTestId('login-code-input');
      unmount();

      await waitFor(async () => expect(await readPendingOtp()).toBeNull());
    });
  });

  // Regression: a bad connection during signup used to render the SDK's own
  // developer string ("Firebase: Error (auth/network-request-failed).") straight
  // into the danger text under the input.
  describe('connection failures', () => {
    const networkError = () =>
      Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), {
        code: 'auth/network-request-failed',
      });

    it('shows connection copy, not the raw Firebase string, when sending the code fails', async () => {
      mockSendOtpCode.mockRejectedValue(networkError());
      const { getByTestId, findByText, queryByText } = render(<LoginScreen />);

      submitEmail(getByTestId);

      await findByText(/conexión/i);
      expect(queryByText(/Firebase:/)).toBeNull();
      expect(queryByText(/auth\//)).toBeNull();
    });

    it('shows connection copy when verifying the code fails', async () => {
      mockSendOtpCode.mockResolvedValue(undefined);
      mockVerifyOtpCode.mockRejectedValue(networkError());
      const { getByTestId, findByText, queryByText } = render(<LoginScreen />);

      submitEmail(getByTestId);
      await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());
      fireEvent.changeText(getByTestId('login-code-input'), '123456');
      fireEvent.press(getByTestId('login-verify-code'));

      await findByText(/conexión/i);
      expect(queryByText(/Firebase:/)).toBeNull();
    });

    it('shows connection copy when Google sign-in fails', async () => {
      mockSignInWithGoogle.mockRejectedValue(networkError());
      const { getByTestId, findByText, queryByText } = render(<LoginScreen />);

      fireEvent.press(getByTestId('login-google-button'));

      await findByText(/conexión/i);
      expect(queryByText(/Firebase:/)).toBeNull();
    });

    // The server's own Spanish copy is more useful than any generic message,
    // so the classifier must not swallow it.
    it('still shows the server message for a rejected code', async () => {
      mockSendOtpCode.mockResolvedValue(undefined);
      mockVerifyOtpCode.mockRejectedValue(
        Object.assign(new Error('Código incorrecto o caducado.'), {
          code: 'functions/invalid-argument',
        }),
      );
      const { getByTestId, findByText } = render(<LoginScreen />);

      submitEmail(getByTestId);
      await waitFor(() => expect(getByTestId('login-code-input')).toBeTruthy());
      fireEvent.press(getByTestId('login-verify-code'));

      await findByText('Código incorrecto o caducado.');
    });
  });

  it('calls signInWithGoogle from the Google button', async () => {
    mockSignInWithGoogle.mockResolvedValue(undefined);
    const { getByTestId } = render(<LoginScreen />);

    fireEvent.press(getByTestId('login-google-button'));

    await waitFor(() => expect(mockSignInWithGoogle).toHaveBeenCalledTimes(1));
  });

  // The RN jest preset defaults Platform.OS to 'ios', which is exactly the
  // one platform the Apple button must render on.
  it('calls signInWithApple from the Apple button', async () => {
    mockSignInWithApple.mockResolvedValue(undefined);
    const { getByTestId } = render(<LoginScreen />);

    fireEvent.press(getByTestId('login-apple-button'));

    await waitFor(() => expect(mockSignInWithApple).toHaveBeenCalledTimes(1));
  });

  describe('dev login buttons', () => {
    it('are absent when the build carries no dev accounts', () => {
      const { queryByTestId } = render(<LoginScreen />);
      expect(queryByTestId('login-dev-account-demo-vecino@cultuvilla.dev')).toBeNull();
    });

    it('sign into the tapped account', async () => {
      mockSignInWithDevAccount.mockResolvedValue(undefined);
      mockUseAuth.mockReturnValue({
        ...mockUseAuth(),
        devAccounts: ['demo-vecino@cultuvilla.dev', 'demo-admin@cultuvilla.dev'],
      });
      const { getByTestId } = render(<LoginScreen />);

      fireEvent.press(getByTestId('login-dev-account-demo-admin@cultuvilla.dev'));

      await waitFor(() =>
        expect(mockSignInWithDevAccount).toHaveBeenCalledWith('demo-admin@cultuvilla.dev'),
      );
    });

    it('shows the error and frees the button when the sign-in fails', async () => {
      let reject: (e: Error) => void = () => {};
      mockSignInWithDevAccount.mockReturnValue(
        new Promise((_, r) => {
          reject = r;
        }),
      );
      mockUseAuth.mockReturnValue({
        ...mockUseAuth(),
        devAccounts: ['demo-vecino@cultuvilla.dev'],
      });
      const id = 'login-dev-account-demo-vecino@cultuvilla.dev';
      const { getByTestId, findByText, findByTestId, queryByTestId } = render(<LoginScreen />);

      fireEvent.press(getByTestId(id));
      await findByTestId(`${id}-spinner`);

      reject(new Error('wrong password'));
      await findByText('wrong password');
      expect(queryByTestId(`${id}-spinner`)).toBeNull();
    });
  });
});
