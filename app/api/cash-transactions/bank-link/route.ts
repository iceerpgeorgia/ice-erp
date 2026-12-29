import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { logAudit } from '@/lib/audit';
import { cashErrorResponse } from '@/lib/cash/http';
import { CashError, isUuid, linkBankTransaction, listBankLinks } from '@/lib/cash/store';

export const dynamic = 'force-dynamic';

/** GET → which bank transactions are cash given to (or returned by) an employee, and to whom. */
export async function GET() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    return NextResponse.json({ links: await listBankLinks() });
  } catch (error) {
    return cashErrorResponse(error);
  }
}

/** POST { sourceTable, uuid, employeeUuid } → adds the matching entry to the employee's cash. Unlink by deleting that entry. */
export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const body = await request.json().catch(() => ({}));
    if (!isUuid(body?.uuid)) throw new CashError('Bank transaction not found', 404);
    if (!isUuid(body?.employeeUuid)) throw new CashError('Choose an employee');
    const saved = await linkBankTransaction(String(body.sourceTable ?? ''), body.uuid, body.employeeUuid, auth.user.email);
    await logAudit({
      table: 'cash_transactions',
      recordId: saved.id,
      action: 'create',
      changes: { source: 'Bank transaction linked to employee cash', bankTable: body.sourceTable, bankUuid: body.uuid, employeeUuid: body.employeeUuid },
    });
    return NextResponse.json({ success: true, ...saved });
  } catch (error) {
    return cashErrorResponse(error);
  }
}
