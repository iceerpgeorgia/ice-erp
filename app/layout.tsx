// app/layout.tsx
import "./globals.css";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import Providers from "./providers";
import { AppShell } from "./app-shell";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE } from "@/lib/i18n/dictionary";

export const metadata = {
  title: {
    template: "%s | ICE ERP",
    default: "Home | ICE ERP",
  },
  description: "ICE ERP — Financial Management System",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // First paint in the language the browser last used (cookie); the provider then loads the
  // user's saved language from the database. Georgian by default.
  const cookieLocale = cookies().get(LOCALE_COOKIE)?.value;
  const locale = isLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <Providers initialLocale={locale}>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
