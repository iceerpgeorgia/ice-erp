import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { resolveInsiderSelection } from '@/lib/insider-selection';
import { logAudit } from '@/lib/audit';
import { cashErrorResponse, readCashFields, requireCashInput } from '@/lib/cash/http';
import { parseCashDate } from '@/lib/cash/import-rows';
import { CashError, createCash, listCash, listCashBalances } from '@/lib/cash/store';

export const revalidate = 0;

/** GET ?fromDate=&toDate= → the cash ledger of the companies ticked in Insider View, and the employees' balances. */
export async function GET(request: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const params = request.nextUrl.searchParams;
    const day = (key: string) => {
      const value = params.get(key);
      if (!value) return null;
      const iso = parseCashDate(value);
      if (!iso) throw new CashError('Enter a valid date (dd.mm.yyyy)');
      return iso;
    };
    const { selectedUuids } = await resolveInsiderSelection(request);
    const data = await listCash({ insiderUuids: selectedUuids, from: day('fromDate'), to: day('toDate') });
    const balances = await listCashBalances(selectedUuids);
    return NextResponse.json({ data, balances });
  } catch (error) {
    return cashErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const input = requireCashInput(readCashFields(await request.json().catch(() => null)));
    const saved = await createCash(input, auth.user.email);
    await logAudit({ table: 'cash_transactions', recordId: saved.id, action: 'create', changes: input });
    return NextResponse.json({ success: true, ...saved });
  } catch (error) {
    return cashErrorResponse(error);
  }
}
