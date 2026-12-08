// app/dictionaries/countries/new/page.tsx
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { createCountry } from "../actions";
import Link from "next/link";
import { LT } from '@/lib/i18n/client';

export default async function NewCountryPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/api/auth/signin");

  return (
    <>
      <h1><LT en={'New country'} /></h1>
      <form action={createCountry} style={{display:"grid", gap:12, maxWidth:420}}>
        <label>
          <LT en={'Name (EN)'} />
          <input name="name_en" required />
        </label>
        <label>
          <LT en={'Name (KA)'} />
          <input name="name_ka" required />
        </label>
        <label>
          ISO2
          <input name="iso2" required maxLength={2} />
        </label>
        <label>
          ISO3
          <input name="iso3" required maxLength={3} />
        </label>
        <label>
          <LT en={'UN code'} />
          <input name="un_code" type="number" />
        </label>
        <div style={{display:"flex", gap:8}}>
          <button type="submit"><LT en={'Save'} /></button>
          <Link href="/dictionaries/countries"><LT en={'Cancel'} /></Link>
        </div>
      </form>
    </>
  );
}
