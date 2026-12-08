import { WaybillsTable } from '@/components/figma/waybills-table';
import { LT } from '@/lib/i18n/client';

export const revalidate = 0;

export default function WaybillsPage() {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-semibold mb-4"><LT en={'Waybills In'} /></h1>
      <WaybillsTable />
    </div>
  );
}
