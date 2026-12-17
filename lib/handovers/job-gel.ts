// GEL amounts of a lift on the Handovers page and in the handover act.
//
// A lift handed over (it has a certificate date) is valued in GEL as at that date:
// payments received strictly before the handover keep the GEL they came in with,
// and everything still unpaid at the handover (including payments received on the
// handover day or later) is converted at the NBG rate of the handover date.
// A lift without a certificate counts every payment.

export type HandoverGelDistribution = {
  amount: number; // nominal (payment currency)
  amountGel: number; // amount_account_curr
  paymentDate: string | null; // YYYY-MM-DD of the bank transaction
};

export type HandoverGel = {
  paidNominal: number; // every payment
  paidPercent: number | null;
  debitNominal: number; // selling price minus every payment
  paidGel: number; // payments before the handover date (all when no handover)
  debitGel: number | null; // unpaid at the handover date × rate of the handover date
  totalGel: number | null;
  paidOnOrAfterHandoverNominal: number;
};

export function toDateKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const s = String(value).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return null;
}

const round2 = (n: number) => Number(n.toFixed(2));

export function computeHandoverGel(params: {
  sellingPrice: number | null | undefined;
  certDate: string | null | undefined;
  rate: number | null | undefined; // NBG rate of the certificate date (1 for GEL)
  distributions: HandoverGelDistribution[];
}): HandoverGel {
  const sellingPrice = params.sellingPrice != null ? Number(params.sellingPrice) : 0;
  const certKey = toDateKey(params.certDate ?? null);

  let paidNominal = 0;
  let paidNominalBefore = 0;
  let paidGelBefore = 0;
  for (const d of params.distributions) {
    const amount = Number(d.amount ?? 0);
    paidNominal += amount;
    const payKey = toDateKey(d.paymentDate);
    // a payment with an unknown date is treated as received before the handover
    const before = !certKey || !payKey || payKey < certKey;
    if (before) {
      paidNominalBefore += amount;
      paidGelBefore += Number(d.amountGel ?? 0);
    }
  }

  const rate = params.rate;
  const debitGel =
    certKey && rate != null ? round2((sellingPrice - paidNominalBefore) * rate) : null;
  const paidGel = round2(paidGelBefore);

  return {
    paidNominal: round2(paidNominal),
    // 6 decimals, so Paid % × Selling Price gives Paid Nominal to the cent
    paidPercent: sellingPrice ? Number(((paidNominal / sellingPrice) * 100).toFixed(6)) : null,
    debitNominal: round2(sellingPrice - paidNominal),
    paidGel,
    debitGel,
    totalGel: debitGel != null ? round2(paidGel + debitGel) : null,
    paidOnOrAfterHandoverNominal: round2(paidNominal - paidNominalBefore),
  };
}

/** A /api/payments-jobs row (or the same fields from SQL) as a HandoverGelDistribution. */
export function toGelDistribution(dist: {
  amount?: unknown;
  amount_account_curr?: unknown;
  payment_date?: string | null;
}): HandoverGelDistribution {
  return {
    amount: Number(dist.amount ?? 0),
    amountGel: Number(dist.amount_account_curr ?? 0),
    paymentDate: dist.payment_date ?? null,
  };
}
