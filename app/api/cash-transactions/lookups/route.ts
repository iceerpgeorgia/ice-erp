import { NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { cashErrorResponse } from '@/lib/cash/http';
import { loadCashLookups } from '@/lib/cash/store';

export const dynamic = 'force-dynamic';

/** Employees, companies, currencies and counteragents to choose from in the cash forms. */
export async function GET() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    return NextResponse.json(await loadCashLookups());
  } catch (error) {
    return cashErrorResponse(error);
  }
}
