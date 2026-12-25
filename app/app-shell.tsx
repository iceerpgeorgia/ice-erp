'use client';

import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { AppSidebar } from '@/components/app-sidebar';
import { NavConfigProvider } from '@/components/nav-config-context';
import { useSession, signOut } from 'next-auth/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LogOut, User } from 'lucide-react';
import PageTitle from './page-title';
import { NavIconTitleSync } from '@/components/nav-icon-title-sync';
import { WithErrorBoundary } from '@/components/error-boundary';
import { useComponentLogger } from '@/lib/logging/component-logger';
import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useI18n, lt } from '@/lib/i18n/client';
import { AppDialogs } from '@/components/app-dialogs';

// Asks for a natural person's phone number before a payment to them is registered.
const PaymentPhonePrompt = dynamic(
  () => import('@/components/payment-phone-prompt').then((m) => ({ default: m.PaymentPhonePrompt })),
  { ssr: false }
);

// Client-only: the chat uses useSession, so it must never render on the server (see AGENTS.md AppShell rules).
const FloatingAIButton = dynamic(
  () => import('@/components/floating-ai-button').then((m) => m.FloatingAIButton),
  { ssr: false }
);

// ქა / EN switch: saved on the user (all devices) and in a cookie. Georgian by default.
function LanguageSwitch() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div className="flex items-center rounded-md border border-border p-0.5 text-xs" role="group" aria-label={t('header.language')}>
      {(['ka', 'en'] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => void setLocale(l)}
          aria-pressed={locale === l}
          title={l === 'ka' ? t('header.languageKa') : t('header.languageEn')}
          className={`rounded px-2 py-0.5 font-medium transition-colors ${
            locale === l ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {l === 'ka' ? 'ქა' : 'EN'}
        </button>
      ))}
    </div>
  );
}

function Topbar() {
  const { data: session } = useSession();
  const { t } = useI18n();

  return (
    <header className="flex h-topbar shrink-0 items-center gap-3 border-b border-border bg-card px-4 shadow-xs">
      <SidebarTrigger className="text-muted-foreground hover:text-foreground transition-colors" />

      <div className="h-4 w-px bg-border" />

      {/* Dynamic page title */}
      <div className="flex-1 min-w-0">
        <PageTitle className="text-sm font-medium text-foreground truncate" />
      </div>

      <LanguageSwitch />

      {/* User menu */}
      {session?.user && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="hidden sm:block max-w-[140px] truncate">
                {session.user.name ?? session.user.email}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <div className="px-3 py-2">
              <p className="text-xs font-medium text-foreground truncate">{session.user.name}</p>
              <p className="text-xs text-muted-foreground truncate">{session.user.email}</p>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => signOut()} className="text-destructive focus:text-destructive">
              <LogOut className="h-3.5 w-3.5 mr-2" />
              {t('header.signOut')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </header>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const log = useComponentLogger('AppShell');

  useEffect(() => {
    log.trackMount();
    log.info('AppShell Initializing', {
      childrenType: typeof children,
    });

    return () => {
      log.trackUnmount();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    log.trackRender({
      timestamp: new Date().toISOString(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  return (
    <NavConfigProvider>
      <NavIconTitleSync />
      <SidebarProvider>
        <AppSidebar />
        <div className="flex flex-1 flex-col min-w-0 min-h-svh">
          <Topbar />
          <main className="flex-1 min-h-0">
            {children}
          </main>
        </div>
        {/* FloatingAIButton wrapped in error boundary */}
        <WithErrorBoundary
          componentName="FloatingAIButton"
          fallback={
            <div className="fixed bottom-6 right-6 p-2 text-xs text-red-600 bg-red-50 rounded border border-red-200">
              {lt('AI Button Error')}
            </div>
          }
        >
          <FloatingAIButton />
        </WithErrorBoundary>
        <WithErrorBoundary componentName="AppDialogs" fallback={null}>
          <AppDialogs />
        </WithErrorBoundary>
        <WithErrorBoundary componentName="PaymentPhonePrompt" fallback={null}>
          <PaymentPhonePrompt />
        </WithErrorBoundary>
      </SidebarProvider>
    </NavConfigProvider>
  );
}
