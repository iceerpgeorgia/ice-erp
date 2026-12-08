"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { lt, ltx } from '@/lib/i18n/client';

type ET = { name_ka: string; entity_type_uuid: string; is_natural_person?: boolean; is_id_exempt?: boolean };
type Props = {
  mode: "create" | "edit";
  initial?: any | null;
  countries: string[];
  entityTypes: ET[];
};

const PERSON_11 = new Set(["bf4d83f9-5064-4958-af6e-e4c21b2e4880","470412f4-e2c0-4f9d-91f1-1c0630a02364","ba538574-e93f-4ce8-a780-667b61fc970a"]);

export default function CounteragentForm({ mode, initial, countries, entityTypes }: Props) {
  const r = useRouter();
  
  // Ensure proper default values for form fields
  const normalizeInitial = (data: any) => {
    if (!data) return {};
    return {
      ...data,
      entity_type_uuid: data.entity_type_uuid || "",
      sex: data.sex || "",
      country: data.country || "",
      // Boolean fields converted to strings for consistent select handling
      pension_scheme: data.pension_scheme === true ? "true" : data.pension_scheme === false ? "false" : "",
      is_emploee: data.is_emploee === true ? "true" : data.is_emploee === false ? "false" : "",
      was_emploee: data.was_emploee === true ? "true" : data.was_emploee === false ? "false" : "",
      department: data.department ?? "",
      birth_or_incorporation_date: (() => { if (!data.birth_or_incorporation_date) return ''; try { const dt = new Date(data.birth_or_incorporation_date); if (isNaN(dt.getTime())) return ''; const dd = String(dt.getDate()).padStart(2,'0'); const mm = String(dt.getMonth()+1).padStart(2,'0'); return `${dd}.${mm}.${dt.getFullYear()}`; } catch { return ''; } })(),
      job_title: data.job_title ?? "",
    };
  };
  
  const [v, setV] = React.useState<any>(() => {
    const normalized = normalizeInitial(initial);
    return {
      name: "",
      identification_number: "",
      birth_or_incorporation_date: "",
      entity_type_uuid: "",
      entity_type: "",
      sex: "",
      pension_scheme: "",
      country: "",
      address_line_1: "",
      address_line_2: "",
      zip_code: "",
      iban: "",
      swift: "",
      director: "",
      director_id: "",
      email: "",
      phone: "",
      oris_id: "",
      counteragent: "",
      is_emploee: "",
      was_emploee: "",
      department: "",
      job_title: "",
      ...normalized
    };
  });
  const [saving, setSaving] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const etUuid = v.entity_type_uuid || "";
  const selectedEntityType = entityTypes.find(e => e.entity_type_uuid === etUuid);
  const isNaturalPerson = !!selectedEntityType?.is_natural_person;
  const isIdExempt = !!selectedEntityType?.is_id_exempt;
  
  const mandatory = {
    name: true,
    identification_number: !isIdExempt,
    // Make birth_or_incorporation_date optional for all entity types
    birth_or_incorporation_date: false,
    entity_type: true,
    sex: isNaturalPerson,
    pension_scheme: isNaturalPerson,
    country: true,
  };

  // auto-fill entity_type text when UUID changes
  React.useEffect(() => {
    const found = entityTypes.find(e => e.entity_type_uuid === etUuid);
    setV((s:any)=>({ ...s, entity_type: found?.name_ka ?? s.entity_type }));
  }, [etUuid]); // eslint-disable-line

  React.useEffect(() => {
    if (!isNaturalPerson && (v.sex || v.pension_scheme)) {
      setV((s:any)=>({ ...s, sex: "", pension_scheme: "" }));
    }
  }, [isNaturalPerson, v.sex, v.pension_scheme]);

  const isEmployee = v.is_emploee === "true";

  React.useEffect(() => {
    if (!isEmployee && v.department) {
      setV((s:any) => ({ ...s, department: "" }));
    }
  }, [isEmployee]); // eslint-disable-line

  function field(label:string, name:string, input:React.ReactNode, req=false) {
    return (
      <label className="block mb-3">
        <span className="block text-sm font-medium mb-1">{ltx(label)}{req && <span className="text-red-600"> *</span>}</span>
        {input}
      </label>
    );
  }

  function inputText(name:string, disabled=false, type="text") {
    return (
      <input
        className="w-full border rounded px-3 py-2"
        type={type}
        disabled={disabled}
        value={v[name] ?? ""}
        onChange={(e)=>setV((s:any)=>({ ...s, [name]: e.target.value }))}
      />
    );
  }

  async function submit(nextNew=false) {
    setSaving(true); setErr(null);
    try {
      // Debug: log entity type UUID and validation state
      console.log("🔍 Entity Type UUID:", etUuid);
      console.log("🔍 isIdExempt:", isIdExempt);
      console.log("🔍 mandatory.identification_number:", mandatory.identification_number);
      console.log("🔍 ID value:", v.identification_number);

      // validations
      if (mandatory.name && !v.name?.trim()) throw new Error("Name is required");
      if (mandatory.entity_type && !etUuid) throw new Error("Entity Type is required");
      if (mandatory.country && !v.country) throw new Error("Country is required");
      // birth_or_incorporation_date is optional; no validation enforced

      if (!isIdExempt && v.identification_number) {
        const re = PERSON_11.has(etUuid) ? /^[0-9]{11}$/ : /^[0-9]{9}$/;
        if (!re.test(v.identification_number)) throw new Error("ID format is invalid");
      }
      if (mandatory.identification_number && !v.identification_number) throw new Error("ID is required");

      if (isNaturalPerson) {
        if (v.sex !== "Male" && v.sex !== "Female") throw new Error("Sex must be Male or Female");
      } else {
        v.sex = "";
      }
      if (isNaturalPerson) {
        if (v.pension_scheme !== "true" && v.pension_scheme !== "false") throw new Error("Pension Scheme must be True or False");
        // Convert string to boolean for API
        v.pension_scheme = v.pension_scheme === "true";
      } else {
        v.pension_scheme = null;
      }

      // Convert boolean string fields to actual booleans for API
      if (v.is_emploee === "true") v.is_emploee = true;
      else if (v.is_emploee === "false") v.is_emploee = false;
      else v.is_emploee = null;

      // Department required when is_emploee = true
      if (v.is_emploee === true) {
        if (!v.department) throw new Error("Department is required for employees");
        const validDepts = ["Tbilisi", "Batumi", "Administration"];
        if (!validDepts.includes(v.department)) throw new Error("Invalid department value");
      } else {
        v.department = null;
      }

      if (v.was_emploee === "true") v.was_emploee = true;
      else if (v.was_emploee === "false") v.was_emploee = false;
      else v.was_emploee = null;

      const payload = { ...v };
      if (payload.birth_or_incorporation_date) {
        const bm = payload.birth_or_incorporation_date.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        if (bm) payload.birth_or_incorporation_date = `${bm[3]}-${bm[2]}-${bm[1]}`;
      }
      const method = mode === "create" ? "POST" : "PUT";
      const res = await fetch("/dictionaries/counteragents/api", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 409) throw new Error("A counteragent with the same ID already exists");
      if (!res.ok) throw new Error((await res.json())?.error ?? "Save failed");

      if (nextNew) {
        // reset minimal fields
        setV({ entity_type_uuid: v.entity_type_uuid, entity_type: v.entity_type });
      } else {
        r.push("/dictionaries/counteragents");
      }
    } catch (e:any) {
      setErr(e.message ?? String(e));
    } finally {
      setSaving(false);
    }
  }

  // Build 3 columns: left = mandatory fields only
  const mandatoryFields = [
    field("Name","name", inputText("name"), mandatory.name),
    field("ID","identification_number", inputText("identification_number"), mandatory.identification_number),
    field("Birth or Incorporation Date","birth_or_incorporation_date",
      <div className="flex gap-2">
        <input className="w-full border rounded px-3 py-2 flex-1" type="text"
          value={v.birth_or_incorporation_date ?? ""}
          onChange={(e) => {
            let val = e.target.value.replace(/[^\d.]/g, '');
            if (val.length === 2 && !val.includes('.')) val += '.';
            else if (val.length === 5 && val.split('.').length === 2) val += '.';
            if (val.length <= 10) setV((s:any) => ({ ...s, birth_or_incorporation_date: val }));
          }}
          placeholder="dd.mm.yyyy"
          maxLength={10}
        />
        <input type="date" onChange={(e) => { if (e.target.value) { const [y,m,d] = e.target.value.split('-'); setV((s:any) => ({ ...s, birth_or_incorporation_date: `${d}.${m}.${y}` })); } }} className="border rounded px-2 cursor-pointer w-12 flex-shrink-0" title={lt('Pick date from calendar')} />
      </div>,
      mandatory.birth_or_incorporation_date),
    field("Entity Type","entity_type",
      <select className="w-full border rounded px-3 py-2" value={etUuid || ""}
        onChange={(e)=>{
          const val = e.target.value;
          const nextEntityType = entityTypes.find(et => et.entity_type_uuid === val);
          const nextIsNaturalPerson = !!nextEntityType?.is_natural_person;
          setV((s:any)=>({ 
            ...s, 
            entity_type_uuid: val,
            // Clear dependent fields when entity type changes
            sex: nextIsNaturalPerson ? s.sex : "",
            pension_scheme: nextIsNaturalPerson ? s.pension_scheme : ""
          }));
        }}
        onMouseDown={(e) => e.stopPropagation()}>
        <option value="">{lt('-- select --')}</option>
        {entityTypes.map(et => <option key={et.entity_type_uuid} value={et.entity_type_uuid}>{et.name_ka}</option>)}
      </select>,
      mandatory.entity_type),
    field("Sex","sex",
      <select className="w-full border rounded px-3 py-2" disabled={!isNaturalPerson} value={v.sex || ""}
        onChange={(e)=>setV((s:any)=>({ ...s, sex:e.target.value }))}
        onMouseDown={(e) => e.stopPropagation()}>
        <option value="">--</option>
        <option value="Male">{lt('Male')}</option>
        <option value="Female">{lt('Female')}</option>
      </select>,
      mandatory.sex),
    field("Pension Scheme","pension_scheme",
      <select className="w-full border rounded px-3 py-2" disabled={!isNaturalPerson} value={v.pension_scheme || ""} onChange={(e)=>setV((s:any)=>({ ...s, pension_scheme: e.target.value }))}
        onMouseDown={(e) => e.stopPropagation()}>
        <option value="">--</option>
        <option value="true">{lt('True')}</option>
        <option value="false">{lt('False')}</option>
      </select>,
      mandatory.pension_scheme),
    field("Country","country",
      <select className="w-full border rounded px-3 py-2" value={v.country || ""} onChange={(e)=>setV((s:any)=>({ ...s, country:e.target.value }))}
        onMouseDown={(e) => e.stopPropagation()}>
        <option value="">{lt('-- select --')}</option>
        {countries.map(c => <option key={c} value={c}>{c}</option>)}
      </select>,
      mandatory.country),
  ];

  const optionalFields = [
    field("Address Line 1","address_line_1", inputText("address_line_1")),
    field("Address Line 2","address_line_2", inputText("address_line_2")),
    field("ZIP Code","zip_code", inputText("zip_code")),
    field("IBAN","iban", inputText("iban")),
    field("SWIFT","swift", inputText("swift")),
    field("Director","director", inputText("director")),
    field("Director ID","director_id", inputText("director_id")),
    field("Email","email", inputText("email","text" as any)),
    field("Phone","phone", inputText("phone")),
    field("ORIS ID","oris_id", inputText("oris_id")),
    field("Is Employee","is_emploee",
      <select className="w-full border rounded px-3 py-2" value={v.is_emploee || ""}
        onChange={(e)=>setV((s:any)=>({ ...s, is_emploee: e.target.value }))}
        onMouseDown={(e) => e.stopPropagation()}>
        <option value="">--</option>
        <option value="true">{lt('True')}</option>
        <option value="false">{lt('False')}</option>
      </select>
    ),
    ...(isEmployee ? [
      field("Department","department",
        <select className="w-full border rounded px-3 py-2" value={v.department || ""}
          onChange={(e)=>setV((s:any)=>({ ...s, department: e.target.value }))}
          onMouseDown={(e) => e.stopPropagation()}>
          <option value="">{lt('-- select --')}</option>
          <option value="Tbilisi">{lt('Tbilisi')}</option>
          <option value="Batumi">{lt('Batumi')}</option>
          <option value="Administration">{lt('Administration')}</option>
        </select>,
        true  // required
      ),
      field("Job Title","job_title",
        <input className="w-full border rounded px-3 py-2" type="text"
          value={v.job_title || ""}
          onChange={(e)=>setV((s:any)=>({ ...s, job_title: e.target.value }))}
          placeholder={lt('e.g. Software Engineer')} />
      ),
    ] : []),
    field("Was Employee","was_emploee",
      <select className="w-full border rounded px-3 py-2" value={v.was_emploee || ""}
        onChange={(e)=>setV((s:any)=>({ ...s, was_emploee: e.target.value }))}
        onMouseDown={(e) => e.stopPropagation()}>
        <option value="">--</option>
        <option value="true">{lt('True')}</option>
        <option value="false">{lt('False')}</option>
      </select>
    ),
  ];

  // split optional to two columns roughly matching mandatory count
  const leftOpt = optionalFields.slice(0, Math.ceil(optionalFields.length/2));
  const rightOpt = optionalFields.slice(Math.ceil(optionalFields.length/2));

  return (
    <div>
      {err && <div className="mb-3 text-red-600">{err}</div>}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div>{mandatoryFields}</div>
        <div>{leftOpt}</div>
        <div>{rightOpt}</div>
      </div>

      <div className="mt-6 flex gap-2">
        <button disabled={saving} onClick={()=>submit(false)} className="px-4 py-2 rounded bg-blue-600 text-white">{saving?lt('Saving…'):lt('Save')}</button>
        <button disabled={saving} onClick={()=>submit(true)} className="px-4 py-2 rounded border">{lt('Save and New')}</button>
        <a href="/dictionaries/counteragents" className="px-4 py-2 rounded border ml-auto">{lt('Back')}</a>
      </div>
    </div>
  );
}
