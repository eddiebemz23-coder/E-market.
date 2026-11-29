'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock3, ShieldCheck } from 'lucide-react';
import { api, ApiFailure } from '@/lib/client/api';
import { formatDate } from '@/lib/client/format';
import { Button } from '@/components/ui/button';
import { CheckboxField, TextAreaField } from '@/components/ui/field';
import { useToast } from '@/components/toast';

type ClosureRequest = {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reason: string | null;
  requestedAt: Date | string;
  reviewedAt: Date | string | null;
  reviewReason: string | null;
};

export function AccountClosureForm({ request }: { request: ClosureRequest | null }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/me/closure', { reason: reason.trim() || undefined });
      setOpen(false);
      setReason('');
      setConfirmed(false);
      toast.push('Closure request submitted. An app admin must approve it before your account closes.', 'success');
      router.refresh();
    } catch (failure) {
      const message = failure instanceof ApiFailure ? failure.message : 'Could not submit the closure request';
      setError(message);
      toast.push(message, 'error');
    } finally {
      setBusy(false);
    }
  }

  if (request?.status === 'PENDING') {
    return (
      <div className="rounded-card border border-amber-200 bg-amber-50 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-amber-950">
          <Clock3 className="size-4" />
          Account closure pending admin review
        </p>
        <p className="mt-2 text-sm text-amber-900">
          Requested {formatDate(request.requestedAt)}. Your account stays active until an app admin approves it.
          If approved, you will receive an email confirming that the closure request was accepted.
        </p>
        {request.reason && <p className="mt-2 whitespace-pre-wrap text-xs text-amber-800">Your reason: {request.reason}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {request?.status === 'REJECTED' && (
        <div className="rounded-card border border-ink-200 bg-ink-50 p-4 text-sm text-ink-700">
          <p className="font-medium text-ink-900">Your last closure request was not approved. Your account remains active.</p>
          {request.reviewReason && <p className="mt-1 whitespace-pre-wrap">Admin note: {request.reviewReason}</p>}
        </div>
      )}

      {!open ? (
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          Request account closure
        </Button>
      ) : (
        <form onSubmit={submit} className="space-y-4 rounded-card border border-clay-200 bg-clay-50/60 p-4">
          <div>
            <h3 className="text-sm font-semibold text-clay-950">Request account closure</h3>
            <p className="mt-1 text-sm text-clay-800">
              This does not sign you out or close the account immediately. An app admin must review and approve the request.
            </p>
          </div>
          <TextAreaField
            label="Reason for leaving (optional)"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={400}
            rows={3}
            hint="This helps the admin review your request. Do not include passwords, verification codes, or card details."
          />
          <CheckboxField
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            label="I understand that approval permanently closes my account and removes my profile sign-in details."
          />
          {error && <p role="alert" className="text-sm text-clay-700">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" loading={busy} disabled={!confirmed}>
              <ShieldCheck className="size-4" />
              Submit closure request
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
