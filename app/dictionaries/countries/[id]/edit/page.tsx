// app/dictionaries/countries/[id]/edit/page.tsx
import { getServerSession } from "next-auth/next";
import { authOptions, prisma } from "@/lib/auth";
import { redirect } from "next/navigation";
import { updateCountry, deleteCountry } from "../../actions";
import DeleteButton from "../../DeleteButton";
import Link from "next/link";
import { LT } from '@/lib/i18n/client';

export default async function EditCountryPage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/api/auth/signin");

  const idNum = Number(params.id);
  const id = BigInt(idNum);
  const c = await prisma.countries.findUnique({ where: { id } });
  if (!c) redirect("/dictionaries/countries");

  return (
    <>
      <h1><LT en={'Edit country #'} />{c.id.toString()}</h1>
      <form action={updateCountry.bind(null, params.id)} style={{display:"grid", gap:12, maxWidth:420}}>
        <label>
          <LT en={'Name (EN)'} />
          <input name="name_en" defaultValue={c.name_en} required />
        </label>
        <label>
          <LT en={'Name (KA)'} />
          <input name="name_ka" defaultValue={c.name_ka} required />
        </label>
        <label>
          ISO2
          <input name="iso2" defaultValue={c.iso2} required maxLength={2} />
        </label>
        <label>
          ISO3
          <input name="iso3" defaultValue={c.iso3} required maxLength={3} />
        </label>
        <label>
          <LT en={'UN code'} />
          <input name="un_code" type="number" defaultValue={c.un_code ?? undefined} />
        </label>
        <div style={{display:"flex", gap:8, alignItems: "center"}}>
          <button type="submit"><LT en={'Save'} /></button>
          <Link href="/dictionaries/countries"><LT en={'Cancel'} /></Link>
          <DeleteButton
            action={deleteCountry.bind(null, params.id)}
            label="Delete"
            confirmMessage="Delete this country?"
            className="ml-auto"
          />
        </div>
      </form>
      <p style={{marginTop:12, color:"#666"}}>
        <b><LT en={'Label'} /></b>{' '}<LT en={'(read-only, maintained by trigger):'} />{' '}{c.country ?? ""}
      </p>
    </>
  );
}



