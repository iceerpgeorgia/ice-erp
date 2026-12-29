import { CashTransactions } from '@/components/cash/cash-transactions';

export const metadata = {
  title: 'Cash Transactions',
  description: 'Cash received and spent by employees',
};

export default function CashTransactionsPage() {
  return (
    <div className="w-full">
      <CashTransactions />
    </div>
  );
}
