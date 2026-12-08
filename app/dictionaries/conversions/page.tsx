import { ConversionsTable } from '@/components/figma/conversions-table';
import { LT } from '@/lib/i18n/client';

export const revalidate = 0;

export default function ConversionsPage() {
  return (
    <div className="w-full px-6 py-6">
      <div className="mb-4">
        <h1 className="text-2xl font-semibold"><LT en={'Conversions'} /></h1>
        <p className="text-sm text-muted-foreground">
          <LT en={'BOG conversion pairs with account and currency labels.'} />
        </p>
      </div>
      <ConversionsTable />
    </div>
  );
}
