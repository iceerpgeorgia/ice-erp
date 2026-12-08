import { LT } from '@/lib/i18n/client';
export default function Loading() {
  return (
    <div className="flex items-center justify-center min-h-[40vh]">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-blue-600" />
        <p className="text-sm text-gray-500"><LT en={'Loading…'} /></p>
      </div>
    </div>
  );
}
