import { TemplateEditor } from '@/components/forecasts/template-editor';
import { LT } from '@/lib/i18n/client';

export const revalidate = 0;
export const metadata = { title: 'Forecast template' };

export default function ForecastTemplatePage() {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-semibold mb-1"><LT en={'Forecast template'} /></h1>
      <p className="text-sm text-muted-foreground mb-4"><LT en={'Named financial-code templates. A forecast is made from one of them, picked by name.'} /></p>
      <TemplateEditor />
    </div>
  );
}
