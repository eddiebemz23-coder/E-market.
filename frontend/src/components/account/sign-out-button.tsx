'use client';

import { useState } from 'react';
import { signOut } from 'next-auth/react';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function SignOutButton() {
  const [busy, setBusy] = useState(false);

  async function signOutNow() {
    setBusy(true);
    try {
      await signOut({ callbackUrl: '/' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button type="button" variant="outline" size="sm" loading={busy} onClick={() => void signOutNow()}>
      <LogOut className="size-4" />
      Sign out
    </Button>
  );
}
