"use client";
import { lt } from '@/lib/i18n/client';

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex items-center justify-center min-h-[40vh]">
      <div className="flex flex-col items-center gap-4 max-w-md text-center">
        <h2 className="text-lg font-semibold text-red-600">{lt('Something went wrong')}</h2>
        <p className="text-sm text-gray-600">{error.message || lt('An unexpected error occurred.')}</p>
        <button
          onClick={reset}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700"
        >
          {lt('Try again')}
        </button>
      </div>
    </div>
  );
}
