'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { signIn } from 'next-auth/react';
import Link from 'next/link';
import { ArrowRight, Mail } from 'lucide-react';
import { api, ApiFailure } from '@/lib/client/api';
import { useCart } from '@/lib/client/cart-store';
import { getDeviceIdentity } from '@/lib/client/device-identity';
import { PhoneInput } from '@/components/auth/phone-input';
import { Button } from '@/components/ui/button';
import { CheckboxField, SwitchField, TextField } from '@/components/ui/field';
import { REGIONS, type RegionInfo } from '@/lib/client/regions';
import type { AfricanCountryCode } from '@/lib/geo-africa';

type Region = AfricanCountryCode;
type DeviceIdentity = { deviceId: string; deviceFingerprint: string };

interface RegisterResponse {
  user: { id: string; name: string | null; phone: string; email: string; role: string };
  shop: { id: string; name: string; slug: string } | null;
  hasPassword: boolean;
  cartMerged: boolean;
}

interface OtpTicket {
  e164: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  devCode?: string;
}

interface TwoFactorTicket {
  challengeId: string;
  emailHint: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  devCode?: string;
  message: string;
}

export function RegisterForm({ initialSeller = false, callbackUrl = '/' }: { initialSeller?: boolean; callbackUrl?: string }) {
  const router = useRouter();
  const { mergeAfterSignIn, count } = useCart();

  const [region, setRegion] = useState<Region>('UG');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [asSeller, setAsSeller] = useState(initialSeller);
  const [shopName, setShopName] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [device, setDevice] = useState<DeviceIdentity | null>(null);

  const [issues, setIssues] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [signedUpPhone, setSignedUpPhone] = useState<string | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [shopCreated, setShopCreated] = useState(false);
  const [busy, setBusy] = useState(false);

  const [code, setCode] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpBusy, setOtpBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [developmentCode, setDevelopmentCode] = useState<string | undefined>();
  const [challenge, setChallenge] = useState<TwoFactorTicket | null>(null);
  const [secondFactorCode, setSecondFactorCode] = useState('');

  useEffect(() => {
    void getDeviceIdentity().then(setDevice).catch(() => setFormError('This browser could not create a secure device identity.'));
  }, []);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  function requireDevice() {
    if (device) return device;
    throw new Error('Device identity is not ready yet');
  }

  function rememberRegion(next: Region) {
    setRegion(next);
    setIssues((current) => ({ ...current, country: '', phone: '' }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setIssues({});
    setBusy(true);
    try {
      const result = await api.post<RegisterResponse>('/api/auth/register', {
        name,
        phone,
        email: email.trim(),
        password,
        country: region,
        asSeller,
        shopName: asSeller ? shopName : undefined,
        acceptTerms: true,
        ...requireDevice(),
      });

      const otp = await api
        .post<OtpTicket>('/api/auth/otp/request', {
          phone,
          purpose: 'REGISTER',
          defaultRegion: region,
          ...requireDevice(),
        })
        .catch(() => null);

      setShopCreated(Boolean(asSeller && result.shop));
      setSignedUpPhone(result.user.phone);
      setRegisteredEmail(result.user.email);
      setDevelopmentCode(otp?.devCode);
      setSecondsLeft(otp?.cooldownSeconds ?? 60);
    } catch (failure) {
      if (failure instanceof ApiFailure) {
        setIssues(failure.issues);
        setFormError(failure.message);
      } else {
        setFormError('Could not create the account. Check your connection and try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: React.FormEvent) {
    event.preventDefault();
    if (!signedUpPhone) return;
    setOtpError(null);
    setOtpBusy(true);
    try {
      await api.post('/api/auth/otp/verify', {
        phone: signedUpPhone,
        code,
        purpose: 'REGISTER',
        defaultRegion: region,
        ...requireDevice(),
      });
      const ticket = await api.post<TwoFactorTicket>('/api/auth/2fa/challenge', {
        provider: 'password',
        identifier: registeredEmail,
        password,
        ...requireDevice(),
      });
      setChallenge(ticket);
      setCode('');
      setSecondFactorCode('');
      setSecondsLeft(ticket.cooldownSeconds);
    } catch (failure) {
      setOtpError(failure instanceof ApiFailure ? failure.message : 'That code did not match. Check the latest text message and try again.');
    } finally {
      setOtpBusy(false);
    }
  }

  async function resendCode() {
    if (!signedUpPhone) return;
    setOtpError(null);
    setOtpBusy(true);
    try {
      const ticket = await api.post<OtpTicket>('/api/auth/otp/request', {
        phone: signedUpPhone,
        purpose: 'REGISTER',
        defaultRegion: region,
        ...requireDevice(),
      });
      setDevelopmentCode(ticket.devCode);
      setSecondsLeft(ticket.cooldownSeconds);
    } catch (failure) {
      setOtpError(failure instanceof ApiFailure ? failure.message : 'Could not resend the code');
    } finally {
      setOtpBusy(false);
    }
  }

  async function resendSecondFactor() {
    if (!challenge) return;
    setOtpError(null);
    setOtpBusy(true);
    try {
      const ticket = await api.post<TwoFactorTicket>('/api/auth/2fa/resend', {
        challengeId: challenge.challengeId,
        ...requireDevice(),
      });
      setChallenge(ticket);
      setSecondFactorCode('');
      setSecondsLeft(ticket.cooldownSeconds);
    } catch (failure) {
      setOtpError(failure instanceof ApiFailure ? failure.message : 'Could not resend the second-factor code');
    } finally {
      setOtpBusy(false);
    }
  }

  async function finishRegistration(event: React.FormEvent) {
    event.preventDefault();
    if (!challenge || !device) return;
    setOtpError(null);
    setOtpBusy(true);
    try {
      const result = await signIn('password', {
        challengeId: challenge.challengeId,
        code: secondFactorCode,
        ...device,
        redirect: false,
      });
      if (!result || result.error) {
        setOtpError('That second-factor code did not match. Check your email and try again.');
        return;
      }
      if (count > 0) await mergeAfterSignIn();
      router.replace(shopCreated ? '/seller' : callbackUrl);
      router.refresh();
    } catch {
      setOtpError('Could not complete registration. Check your connection and try again.');
    } finally {
      setOtpBusy(false);
    }
  }

  if (challenge) {
    return (
      <div className="auth-card mx-auto max-w-lg">
        <p className="mb-5 text-[11px] font-semibold tracking-[0.2em] text-bemz-800">SECURE YOUR ACCOUNT</p>
        <h1 className="text-3xl font-semibold tracking-tight text-bemz-950">Check your email</h1>
        <p className="mt-2 text-sm text-ink-600">{challenge.message}</p>
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-bemz-100 bg-bemz-50/60 p-4">
          <Mail className="mt-0.5 size-5 shrink-0 text-bemz-800" aria-hidden="true" />
          <p className="text-sm text-ink-600">
            Enter the code sent to <span className="font-medium text-ink-900">{challenge.emailHint}</span> to finish creating your account.
          </p>
        </div>
        {otpError && (
          <p role="alert" className="mt-4 rounded-lg bg-clay-50 px-3 py-2 text-sm text-clay-800">
            {otpError}
          </p>
        )}
        <form className="mt-5 space-y-4" onSubmit={finishRegistration}>
          <TextField
            label="Second-factor code"
            name="secondFactorCode"
            value={secondFactorCode}
            onChange={(event) => setSecondFactorCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder="000000"
            hint={challenge.devCode ? `Development mode — the code is ${challenge.devCode}.` : 'This code is valid for a few minutes.'}
          />
          <div className="flex items-center gap-3">
            <Button block size="lg" type="submit" loading={otpBusy} disabled={secondFactorCode.length !== 6}>
              Create account <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="lg" type="button" disabled={secondsLeft > 0 || otpBusy} onClick={resendSecondFactor}>
              {secondsLeft > 0 ? `${secondsLeft}s` : 'Resend'}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  if (signedUpPhone) {
    return (
      <div className="auth-card mx-auto max-w-lg">
        <p className="mb-5 text-[11px] font-semibold tracking-[0.2em] text-bemz-800">ALMOST THERE</p>
        <h1 className="text-3xl font-semibold tracking-tight text-bemz-950">Check your code</h1>
        <p className="mt-2 text-sm text-ink-600">
          {shopCreated
            ? 'Your shop is open in draft. Verify the account, then add your first listing.'
            : 'One last step before you start buying.'}
        </p>
        <p className="mt-3 text-sm text-ink-500">
          We sent a 6-digit code to <span className="font-medium text-ink-800">{signedUpPhone}</span>. Enter it below, then confirm a separate code sent to your email.
        </p>

        {otpError && (
          <p role="alert" className="mt-4 rounded-lg bg-clay-50 px-3 py-2 text-sm text-clay-800">
            {otpError}
          </p>
        )}

        <form className="mt-4 space-y-4" onSubmit={verifyCode}>
          <TextField
            label="6-digit code"
            name="code"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder="000000"
            hint={developmentCode ? `Development mode — the code is ${developmentCode}.` : 'This phone code is separate from the email code you will use next.'}
          />
          <div className="flex items-center gap-3">
            <Button block size="lg" type="submit" loading={otpBusy} disabled={code.length !== 6 || !device}>
              Verify and continue
            </Button>
            <Button variant="ghost" size="lg" type="button" disabled={secondsLeft > 0 || otpBusy} onClick={resendCode}>
              {secondsLeft > 0 ? `${secondsLeft}s` : 'Resend'}
            </Button>
          </div>
        </form>

        <Link href="/login" className="mt-4 inline-block text-sm text-bemz-700 underline">
          Account already created? Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="auth-card mx-auto max-w-lg">
      <p className="mb-5 text-[11px] font-semibold tracking-[0.2em] text-bemz-800">JOIN BEMZ AFRICA</p>
      <h1 className="text-3xl font-semibold tracking-tight text-bemz-950">Your next connection starts here.</h1>
      <p className="mt-3 text-sm leading-relaxed text-ink-600">
        Create your account to shop, sell and connect across Africa.
      </p>

      {formError && (
        <p role="alert" className="mt-4 rounded-lg bg-clay-50 px-3 py-2 text-sm text-clay-800">
          {formError}
        </p>
      )}

      <form className="mt-5 space-y-4" onSubmit={submit}>
        <TextField
          label="Full name"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="name"
          placeholder="Sarah Nakato"
          error={issues.name}
          required
        />

        <PhoneInput
          value={phone}
          onChange={setPhone}
          region={region}
          onRegionChange={rememberRegion}
          error={issues.phone}
          label="Phone number"
          autoComplete="tel"
          required
        />

        <div>
          <label className="field-label" htmlFor="register-country">
            Country
          </label>
          <select
            id="register-country"
            className="field-input"
            value={region}
            onChange={(event) => rememberRegion(event.target.value as Region)}
          >
            {(Object.values(REGIONS) as RegionInfo[]).map((option) => (
              <option key={option.code} value={option.code}>
                {option.name} — prices in {option.currency}
              </option>
            ))}
          </select>
          {issues.country && <p className="mt-1 text-sm text-clay-700">{issues.country}</p>}
        </div>

        <TextField
          label="Email"
          name="email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          error={issues.email}
          hint="Verification codes and receipts go here."
          required
        />

        <TextField
          label="Password"
          name="password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password"
          error={issues.password}
          hint="At least 8 characters with one number."
          required
        />

        <div className="rounded-card border border-ink-200 p-4">
          <SwitchField
            label="Register as a seller"
            description="Open a shop and list products. You can do this later too."
            checked={asSeller}
            onChange={setAsSeller}
          />
          {asSeller && (
            <div className="mt-4">
              <TextField
                label="Shop name"
                name="shopName"
                value={shopName}
                onChange={(event) => setShopName(event.target.value)}
                placeholder="Nakato Fresh Produce"
                error={issues.shopName}
                hint="Buyers see this on every listing. You can rename it later."
                required
              />
            </div>
          )}
        </div>

        <CheckboxField
          label={
            <>
              I accept the{' '}
              <Link
                href="/terms"
                target="_blank"
                rel="noreferrer"
                onClick={(event) => event.stopPropagation()}
                className="font-semibold text-bemz-700 underline underline-offset-2 hover:text-bemz-900"
              >
                Terms &amp; Conditions<span className="sr-only"> (opens in a new tab)</span>
              </Link>{' '}
              and have read the{' '}
              <Link
                href="/privacy"
                target="_blank"
                rel="noreferrer"
                onClick={(event) => event.stopPropagation()}
                className="font-semibold text-bemz-700 underline underline-offset-2 hover:text-bemz-900"
              >
                Privacy Policy<span className="sr-only"> (opens in a new tab)</span>
              </Link>.
            </>
          }
          description="Includes the delivery, returns, commission, account, data, and marketplace safety rules that apply to you."
          checked={acceptTerms}
          onChange={(event) => setAcceptTerms(event.target.checked)}
        />
        {issues.acceptTerms && <p className="text-sm text-clay-700">{issues.acceptTerms}</p>}

        <Button block size="lg" className="rounded-xl bg-bemz-800 hover:bg-bemz-900" type="submit" loading={busy} disabled={!acceptTerms || !device}>
          {asSeller ? 'Create account and shop' : 'Create account'}
        </Button>
      </form>

      <p className="mt-8 border-t border-ink-100 pt-6 text-center text-sm text-ink-600">
        Already registered?{' '}
        <Link href="/login" className="font-semibold text-pink-800 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
