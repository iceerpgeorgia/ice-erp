'use client';

// One shared notice / question dialog in the app's own style and language, replacing the browser's
// alert() and confirm() (their OK / Cancel follow the browser's language and cannot be translated).
// Call from anywhere, also outside React:
//   await appAlert('Saved');
//   if (!(await appConfirm('Delete this payment?'))) return;
// Pages move from alert/confirm to these page by page (bilingual app, 2026-12-03).

import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useT } from '@/lib/i18n/client';

type Request = {
  kind: 'alert' | 'confirm';
  message: string;
  title?: string;
  confirmLabel?: string;
  destructive?: boolean;
  resolve: (ok: boolean) => void;
};

let enqueue: ((r: Request) => void) | null = null;

export function appAlert(message: string, options: { title?: string } = {}): Promise<void> {
  if (!enqueue) {
    window.alert(message);
    return Promise.resolve();
  }
  return new Promise((resolve) => enqueue!({ kind: 'alert', message, ...options, resolve: () => resolve() }));
}

export function appConfirm(
  message: string,
  options: { title?: string; confirmLabel?: string; destructive?: boolean } = {}
): Promise<boolean> {
  if (!enqueue) return Promise.resolve(window.confirm(message));
  return new Promise((resolve) => enqueue!({ kind: 'confirm', message, ...options, resolve }));
}

export function AppDialogs() {
  const t = useT();
  const [queue, setQueue] = useState<Request[]>([]);

  useEffect(() => {
    enqueue = (r) => setQueue((q) => [...q, r]);
    return () => {
      enqueue = null;
    };
  }, []);

  const current = queue[0];
  const finish = (ok: boolean) => {
    if (!current) return;
    current.resolve(ok);
    setQueue((q) => q.slice(1));
  };

  return (
    <AlertDialog open={Boolean(current)} onOpenChange={(open) => !open && finish(false)}>
      {current && (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {current.title ?? (current.kind === 'confirm' ? t('common.areYouSure') : t('common.notice'))}
            </AlertDialogTitle>
            <AlertDialogDescription className="whitespace-pre-wrap break-words">{current.message}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {current.kind === 'confirm' && <AlertDialogCancel onClick={() => finish(false)}>{t('common.cancel')}</AlertDialogCancel>}
            <AlertDialogAction
              onClick={() => finish(true)}
              className={current.destructive ? 'bg-destructive text-white hover:bg-destructive/90' : undefined}
            >
              {current.kind === 'confirm' ? current.confirmLabel ?? t('common.confirm') : t('common.ok')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}
