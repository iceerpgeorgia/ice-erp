import { NextResponse } from 'next/server';
import { CashError, isUuid } from './store';
import { parseCashAmount, parseCashDate, type CashInput } from './import-rows';

/** The answer for a failed cash request: refusals with their own status and text, the rest as 500. */
export function cashErrorResponse(error: unknown): NextResponse {
  if (error instanceof CashError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error('[cash-transactions]', error);
  return NextResponse.json({ error: 'The cash request failed' }, { status: 500 });
}

const optionalText = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s || null;
};

/** Reads the fields that were sent; a field that was sent but is not valid is refused. */
export function readCashFields(body: any): Partial<CashInput> {
  const out: Partial<CashInput> = {};
  if (!body || typeof body !== 'object') throw new CashError('Nothing was sent');
  if (body.date !== undefined) {
    const date = parseCashDate(body.date);
    if (!date) throw new CashError('Enter a valid date (dd.mm.yyyy)');
    out.date = date;
  }
  if (body.amount !== undefined) {
    const amount = parseCashAmount(body.amount);
    if (!amount) throw new CashError('Enter an amount other than 0, with at most 2 decimals');
    out.amount = amount;
  }
  const uuidField = (key: 'employeeUuid' | 'insiderUuid' | 'currencyUuid', message: string) => {
    if (body[key] === undefined) return;
    if (!isUuid(body[key])) throw new CashError(message);
    out[key] = body[key];
  };
  uuidField('employeeUuid', 'Choose an employee');
  uuidField('insiderUuid', 'Choose a company');
  uuidField('currencyUuid', 'Choose a currency');
  if (body.counteragentUuid !== undefined) {
    if (body.counteragentUuid && !isUuid(body.counteragentUuid)) throw new CashError('Counteragent not found');
    out.counteragentUuid = body.counteragentUuid || null;
  }
  if (body.paymentId !== undefined) out.paymentId = optionalText(body.paymentId);
  if (body.description !== undefined) out.description = optionalText(body.description);
  if (body.comment !== undefined) out.comment = optionalText(body.comment);
  return out;
}

export function requireCashInput(fields: Partial<CashInput>): CashInput {
  if (!fields.date) throw new CashError('Enter a valid date (dd.mm.yyyy)');
  if (!fields.employeeUuid) throw new CashError('Choose an employee');
  if (!fields.insiderUuid) throw new CashError('Choose a company');
  if (!fields.amount) throw new CashError('Enter an amount other than 0, with at most 2 decimals');
  if (!fields.currencyUuid) throw new CashError('Choose a currency');
  return {
    date: fields.date,
    employeeUuid: fields.employeeUuid,
    insiderUuid: fields.insiderUuid,
    amount: fields.amount,
    currencyUuid: fields.currencyUuid,
    counteragentUuid: fields.counteragentUuid ?? null,
    paymentId: fields.paymentId ?? null,
    description: fields.description ?? null,
    comment: fields.comment ?? null,
  };
}
