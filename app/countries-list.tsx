// app/countries-list.tsx
import { prisma } from "@/lib/prisma";
import { LT } from '@/lib/i18n/client';

export default async function CountriesList() {
  const countries = await prisma.countries.findMany({
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  if (!countries.length) {
    return <p className="text-gray-500"><LT en={'No countries yet.'} /></p>;
  }

  return (
    <ul className="space-y-2">
      {countries.map((c) => (
        <li key={c.id} className="border rounded p-3">
          <div className="font-medium">
            {c.name_ka} ({c.iso3})
          </div>
          <div className="text-sm text-gray-500">{c.name_en}</div>
        </li>
      ))}
    </ul>
  );
}
