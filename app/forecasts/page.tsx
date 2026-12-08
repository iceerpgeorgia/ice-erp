import { ForecastsList } from '@/components/forecasts/forecasts-list';
import { LT } from '@/lib/i18n/client';

export const revalidate = 0;
export const metadata = { title: 'Forecasts' };

export default function ForecastsPage() {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-semibold mb-1"><LT en={'Forecasts'} /></h1>
      <p className="text-sm text-muted-foreground mb-4"><LT en={'Planned profit and loss of lift projects: lift groups, the financial-code matrix of costs, markup and price.'} /></p>
      <ForecastsList />
    </div>
  );
}
