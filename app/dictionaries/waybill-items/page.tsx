import { WaybillItemsTable } from '@/components/figma/waybill-items-table';
import { LT } from '@/lib/i18n/client';

export const revalidate = 0;

export default function WaybillItemsPage() {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-semibold mb-4"><LT en={'Waybill Items'} /></h1>
      <WaybillItemsTable />
    </div>
  );
}
