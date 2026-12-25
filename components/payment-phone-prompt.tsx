'use client';

// A payment to a natural person cannot be registered before the person's phone number is known.
// The payments API refuses it (409, COUNTERAGENT_PHONE_REQUIRED); savePaymentRequest() then asks for
// the number, saves it on the counteragent and sends the same request again. Every form that creates
// or edits a payment must send it through savePaymentRequest() instead of fetch().

import { useEffect, useState } from 'react';
import { MissingPhonesDialog, type MissingPhoneItem } from '@/components/figma/missing-phones-dialog';
import { lt } from '@/lib/i18n/client';

type Prompt = { items: MissingPhoneItem[]; resolve: (saved: boolean) => void };

let openPrompt: ((p: Prompt) => void) | null = null;

export async function savePaymentRequest(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status !== 409 || !openPrompt) return response;
  const body = await response.clone().json().catch(() => null);
  if (body?.code !== 'COUNTERAGENT_PHONE_REQUIRED' || !body.counteragent) return response;

  const open = openPrompt;
  const saved = await new Promise<boolean>((resolve) => open({ items: [body.counteragent], resolve }));
  if (saved) return fetch(url, init);
  return new Response(
    JSON.stringify({ ...body, error: lt('The payment was not saved: the phone number of {v0} is needed first.', { v0: body.counteragent.name }) }),
    { status: 409, headers: { 'Content-Type': 'application/json' } }
  );
}

export function PaymentPhonePrompt() {
  const [prompt, setPrompt] = useState<Prompt | null>(null);

  useEffect(() => {
    openPrompt = setPrompt;
    return () => {
      openPrompt = null;
    };
  }, []);

  return (
    <MissingPhonesDialog
      items={prompt?.items ?? null}
      description={lt('This counteragent is a natural person or entrepreneur and has no phone number. The payment is registered only after you enter it; it is saved on the counteragent.')}
      onDone={(saved) => {
        setPrompt(null);
        prompt?.resolve(Boolean(saved));
      }}
    />
  );
}
