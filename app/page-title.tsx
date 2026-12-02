'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const toTitleCase = (value: string) =>
  value
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim();

const routeTitles: Record<string, string> = {
  '/': 'Home',
  '/dictionaries': 'Dictionaries',
  '/dictionaries/bank-accounts': 'Bank Accounts',
  '/dictionaries/bank-transactions': 'Bank Transactions',
  '/dictionaries/banks': 'Banks',
  '/dictionaries/counteragents': 'Counteragents',
  '/dictionaries/currencies': 'Currencies',
  '/dictionaries/entity-types': 'Entity Types',
  '/dictionaries/financial-codes': 'Financial Codes',
  '/dictionaries/jobs': 'Jobs',
  '/handovers': 'Handovers',
  '/dictionaries/nbg-rates': 'NBG Rates',
  '/dictionaries/parsing-scheme-rules': 'Parsing Scheme Rules',
  '/dictionaries/payments': 'Payments',
  '/dictionaries/payments-ledger': 'Payments Ledger',
  '/dictionaries/payments-report': 'Payments Report',
  '/dictionaries/services-report': 'Services Report',
  '/dictionaries/waybills': 'Waybills In',
  '/dictionaries/waybill-items': 'Waybill Items',
  '/dictionaries/projects': 'Projects',
  '/dictionaries/salary-accruals': 'Salary Accruals',
  '/bank-transaction-batches': 'Bank Transaction Batches',
};

const resolveTitle = (pathname: string) => {
  if (routeTitles[pathname]) return routeTitles[pathname];

  if (pathname.startsWith('/payment-statement')) {
    return 'Payment Statement';
  }

  if (/^\/dictionaries\/projects\/[^/]+\/jobs$/.test(pathname)) return 'Project Jobs';
  if (pathname === '/forecasts/template') return 'Forecast Template';
  if (pathname.startsWith('/forecasts/')) return 'Forecast';
  if (pathname === '/forecasts') return 'Forecasts';

  if (pathname.startsWith('/counteragent-statement')) {
    return 'Counteragent Statement';
  }

  if (pathname.startsWith('/salary-report')) {
    return 'Salary Report';
  }

  if (pathname.startsWith('/dictionaries/counteragents/')) {
    return 'Counteragents';
  }

  if (pathname.startsWith('/dictionaries/countries')) {
    return 'Countries';
  }

  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return 'Home';
  return toTitleCase(segments[segments.length - 1]);
};

export default function PageTitle({ className }: { className?: string }) {
  const pathname = usePathname();
  const title = resolveTitle(pathname);

  useEffect(() => {
    if (!pathname) return;
    document.title = `${title} | ICE ERP`;
  }, [pathname, title]);

  if (!className) return null;
  return <span className={className}>{title}</span>;
}
