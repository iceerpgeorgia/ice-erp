import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { logAudit } from '@/lib/audit';
import { cashErrorResponse, readCashFields } from '@/lib/cash/http';
import { CashError, deleteCash, updateCash } from '@/lib/cash/store';

// The id here is the row's own id in cash_transactions (source_id in the list), not the id shared
// with bank transactions. Payments are bound through /api/bank-transactions/[id].
type Context = { params: Promise<{ id: string }> };

async function readId(context: Context): Promise<number> {
  const { id } = await context.params;
  if (!/^\d{1,12}$/.test(id)) throw new CashError('Cash transaction not found', 404);
  return Number(id);
}

export async function PATCH(request: NextRequest, context: Context) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const id = await readId(context);
    const { paymentId: _paymentId, ...edit } = readCashFields(await request.json().catch(() => null));
    const { before, changed } = await updateCash(id, edit);
    await logAudit({ table: 'cash_transactions', recordId: id, action: 'update', changes: { before, after: changed } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return cashErrorResponse(error);
  }
}

export async function DELETE(_request: NextRequest, context: Context) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const id = await readId(context);
    const before = await deleteCash(id);
    await logAudit({ table: 'cash_transactions', recordId: id, action: 'delete', changes: { before } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return cashErrorResponse(error);
  }
}
