'use client';

import { useEffect, useState } from 'react';
import { CounteragentFormDialog } from './CounteragentFormDialog';
import { getApiErrorMessage, mapCounteragentData, normalizeCountry, normalizeEntityType } from '@/lib/counteragents/form-mapping';
import { lt } from '@/lib/i18n/client';

// Opens the standard counteragent form from any page: add a new counteragent (counteragentUuid null)
// or edit an existing one. Loads the form's lists when opened and saves through /api/counteragents,
// like the Counteragents page.
export function CounteragentEditDialog({
  open,
  onOpenChange,
  counteragentUuid,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  counteragentUuid: string | null;
  onSaved?: () => void;
}) {
  const [ready, setReady] = useState(false);
  const [entityTypes, setEntityTypes] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [insiders, setInsiders] = useState<Array<{ counteragentUuid: string; label: string }>>([]);
  const [editData, setEditData] = useState<any>(null);

  useEffect(() => {
    if (!open) {
      setReady(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const [entityRes, countryRes, caRes] = await Promise.all([
          fetch('/api/entity-types'),
          fetch('/api/countries'),
          fetch('/api/counteragents'),
        ]);
        const entityData = entityRes.ok ? await entityRes.json() : [];
        const countryData = countryRes.ok ? await countryRes.json() : [];
        const caData = caRes.ok ? await caRes.json() : [];
        const rows: any[] = Array.isArray(caData) ? caData : [];
        if (cancelled) return;
        setEntityTypes((Array.isArray(entityData) ? entityData : []).map(normalizeEntityType));
        setCountries((Array.isArray(countryData) ? countryData : []).map(normalizeCountry));
        setInsiders(
          rows
            .filter((ca) => ca.insider === true)
            .map((ca) => ({ counteragentUuid: ca.counteragent_uuid, label: ca.counteragent || ca.name || ca.counteragent_uuid }))
        );
        if (counteragentUuid) {
          const row = rows.find((ca) => ca.counteragent_uuid === counteragentUuid);
          if (!row) {
            alert(lt('Counteragent not found'));
            onOpenChange(false);
            return;
          }
          setEditData(mapCounteragentData(row));
        } else {
          setEditData(null);
        }
        setReady(true);
      } catch (error) {
        if (!cancelled) {
          alert(error instanceof Error ? error.message : lt('Failed to load the counteragent form'));
          onOpenChange(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, counteragentUuid]);

  if (!open || !ready) return null;

  return (
    <CounteragentFormDialog
      isOpen
      onClose={() => onOpenChange(false)}
      onSave={async (payload) => {
        const response = editData?.id
          ? await fetch(`/api/counteragents?id=${editData.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
          : await fetch('/api/counteragents', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
        if (!response.ok) {
          throw new Error(await getApiErrorMessage(response, editData?.id ? 'Failed to update counteragent' : 'Failed to create counteragent'));
        }
        onSaved?.();
      }}
      editData={editData}
      entityTypes={entityTypes}
      countries={countries}
      insiders={insiders}
    />
  );
}
