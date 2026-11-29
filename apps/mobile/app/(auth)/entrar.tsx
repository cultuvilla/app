import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { observability } from '@cultuvilla/shared';
import { isValidEmail } from '@cultuvilla/shared/utils';
import { Button, Input, Text, VStack } from '../../components/primitives';
import {
  AppleButton,
  AuthCard,
  AuthHeader,
  DevLoginButtons,
  GoogleButton,
  OrDivider,
} from '../../components/auth';
import { useAuth } from '../../lib/auth/useAuth';
import { authErrorMessage } from '../../lib/auth/authErrorMessage';
import { reportAuthError } from '../../lib/auth/reportAuthError';
import { clearPendingOtp, readPendingOtp, rememberPendingOtp } from '../../lib/auth/pendingOtp';
import { useT } from '../../lib/i18n';

type Step = 'email' | 'code';

function reportPendingOtpError(err: unknown) {
  observability.captureError(err, { operation: 'auth:pendingOtp' });
}

export default function LoginScreen() {
  const {
    sendOtpCode,
    verifyOtpCode,
    signInWithGoogle,
    signInWithApple,
    devAccounts,
    signInWithDevAccount,
  } = useAuth();
  const { t } = useT();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  // Both fields are uncontrolled (see UncontrolledInputProps): emptying the
  // code box means remounting it under a new key.
  const [codeField, setCodeField] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [sendLoading, setSendLoading] = useState(false);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [devLoadingEmail, setDevLoadingEmail] = useState<string | null>(null);

  useEffect(() => {
    void readPendingOtp()
      .then((pendingEmail) => {
        if (!pendingEmail) return;
        setEmail(pendingEmail);
        setStep('code');
      })
      .catch(reportPendingOtpError);
    return () => {
      void clearPendingOtp().catch(reportPendingOtpError);
    };
  }, []);

  async function onSendCode() {
    setError(null);
    if (!isValidEmail(email)) {
      setEmailError(t('auth.login.invalidEmail'));
      return;
    }
    setSendLoading(true);
    try {
      await sendOtpCode(email);
      setStep('code');
      void rememberPendingOtp(email).catch(reportPendingOtpError);
    } catch (e) {
      reportAuthError('auth:sendOtpCode', e);
      setError(authErrorMessage(e, t('auth.error.unknown')));
    } finally {
      setSendLoading(false);
    }
  }

  // A resend that changes nothing on screen reads as a dead button, and the old
  // code left in the box is now wrong — so confirm inline and empty it.
  async function onResendCode() {
    setError(null);
    setResent(false);
    setSendLoading(true);
    try {
      await sendOtpCode(email);
      setCode('');
      setCodeField((n) => n + 1);
      setResent(true);
    } catch (e) {
      reportAuthError('auth:sendOtpCode', e);
      setError(authErrorMessage(e, t('auth.error.unknown')));
    } finally {
      setSendLoading(false);
    }
  }

  function onChangeCodeText(next: string) {
    setCode(next);
    setResent(false);
  }

  async function onVerifyCode() {
    setError(null);
    setResent(false);
    setVerifyLoading(true);
    try {
      await verifyOtpCode(email, code);
      // AuthGate (app/_layout.tsx) picks up the auth state change and routes.
    } catch (e) {
      reportAuthError('auth:verifyOtpCode', e);
      setError(authErrorMessage(e, t('auth.error.unknown')));
    } finally {
      setVerifyLoading(false);
    }
  }

  function onChangeEmailText(next: string) {
    setEmail(next);
    setEmailError(null);
  }

  // Flagged on leaving the field, never mid-typing: 'ana@' is a valid prefix of
  // a valid address, and shouting at it would be noise.
  function onEmailBlur() {
    if (email.trim() && !isValidEmail(email)) setEmailError(t('auth.login.invalidEmail'));
  }

  // A typo in the address is only visible once the code screen names it, so
  // the code step must be able to go back — otherwise the only way out of a
  // wrong email is to verify it and get stuck behind the onboarding gate.
  function onChangeEmail() {
    setError(null);
    setResent(false);
    setCode('');
    setStep('email');
    void clearPendingOtp().catch(reportPendingOtpError);
  }

  async function onGoogle() {
    setError(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (e) {
      reportAuthError('auth:signInWithGoogle', e);
      setError(authErrorMessage(e, t('auth.error.unknown')));
    } finally {
      setGoogleLoading(false);
    }
  }

  async function onApple() {
    setError(null);
    setAppleLoading(true);
    try {
      await signInWithApple();
    } catch (e) {
      reportAuthError('auth:signInWithApple', e);
      setError(authErrorMessage(e, t('auth.error.unknown')));
    } finally {
      setAppleLoading(false);
    }
  }

  async function onDevAccount(devEmail: string) {
    setError(null);
    setDevLoadingEmail(devEmail);
    try {
      await signInWithDevAccount(devEmail);
    } catch (e) {
      // Not sent to reportAuthError: a dev-account failure is a local .env or
      // seed problem, not a production auth signal worth an error report.
      setError(authErrorMessage(e, t('auth.error.unknown')));
    } finally {
      setDevLoadingEmail(null);
    }
  }

  if (step === 'code') {
    return (
      <AuthCard>
        <AuthHeader title={t('auth.login.title')} />
        <VStack gap={3}>
          <Text tone="muted" testID="login-code-sent">
            {t('auth.otp.sent', { email })}
          </Text>
          <Input
            key={codeField}
            label={t('auth.otp.codeLabel')}
            defaultValue={code}
            onChangeText={onChangeCodeText}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            maxLength={6}
            testID="login-code-input"
          />
          {resent && (
            <Text tone="success" variant="bodySm" testID="login-code-resent">
              {t('auth.otp.resent')}
            </Text>
          )}
          {error != null && <Text tone="danger">{error}</Text>}
          <Button onPress={onVerifyCode} loading={verifyLoading} fullWidth testID="login-verify-code">
            {t('auth.otp.verify')}
          </Button>
          <Button variant="ghost" onPress={onResendCode} loading={sendLoading} fullWidth testID="login-resend-code">
            {t('auth.otp.resend')}
          </Button>
          <Button variant="ghost" onPress={onChangeEmail} fullWidth testID="login-change-email">
            {t('auth.otp.changeEmail')}
          </Button>
        </VStack>
      </AuthCard>
    );
  }

  return (
    <AuthCard>
      <AuthHeader title={t('auth.login.title')} />
      <VStack gap={3}>
        <Input
          key="email"
          defaultValue={email}
          onChangeText={onChangeEmailText}
          onBlur={onEmailBlur}
          error={emailError ?? undefined}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          testID="login-email-input"
        />
        <Text tone="muted" variant="bodySm">
          {t('auth.otp.hint')}
        </Text>
        {error != null && <Text tone="danger">{error}</Text>}
        <Button onPress={onSendCode} loading={sendLoading} fullWidth testID="login-submit">
          {t('auth.login.submit')}
        </Button>
        <OrDivider />
        <GoogleButton onPress={onGoogle} loading={googleLoading} testID="login-google-button" />
        {Platform.OS === 'ios' && (
          <AppleButton
            onPress={appleLoading ? () => {} : onApple}
            testID="login-apple-button"
          />
        )}
        <DevLoginButtons
          accounts={devAccounts}
          onSelect={onDevAccount}
          loadingEmail={devLoadingEmail}
        />
      </VStack>
    </AuthCard>
  );
}
