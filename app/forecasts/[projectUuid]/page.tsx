import { ForecastEditor } from '@/components/forecasts/forecast-editor';

export const revalidate = 0;
export const metadata = { title: 'Forecast' };

export default function ForecastPage({ params }: { params: { projectUuid: string } }) {
  return (
    <div className="p-6">
      <ForecastEditor projectUuid={params.projectUuid} />
    </div>
  );
}
