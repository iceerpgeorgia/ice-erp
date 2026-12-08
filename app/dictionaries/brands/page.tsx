'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Power, PowerOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { MultiCombobox, type MultiComboboxOption } from '@/components/ui/multi-combobox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { appAlert, appConfirm } from '@/components/app-dialogs';
import { useI18n } from '@/lib/i18n/client';

// Brands of lifts (jobs). Added 2026-12-08: until then brands could only be added in the database.
type Brand = {
  id: number;
  uuid: string;
  name: string;
  isActive: boolean;
  counteragentUuids: string[];
  jobCount: number;
};

type Draft = { id: number | null; name: string; counteragentUuids: string[] };

const errorText = async (res: Response, fallback: string) => {
  const body = await res.json().catch(() => null);
  return body?.error || fallback;
};

export default function BrandsPage() {
  const { t } = useI18n();
  const [brands, setBrands] = useState<Brand[]>([]);
  const [counteragents, setCounteragents] = useState<MultiComboboxOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/brands?all=1');
    if (!res.ok) throw new Error(await errorText(res, t('brands.loadFailed')));
    setBrands(await res.json());
  }, [t]);

  useEffect(() => {
    load()
      .catch((e) => void appAlert(e.message))
      .finally(() => setLoading(false));
    // Counteragents are only needed for the names and the picker; the list shows without them.
    fetch('/api/counteragents')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: any[]) =>
        setCounteragents(
          (Array.isArray(rows) ? rows : [])
            .map((c): MultiComboboxOption | null => {
              const uuid = c.counteragent_uuid || c.counteragentUuid;
              const name = c.counteragent || c.name || '';
              const inn = c.identification_number || c.identificationNumber || '';
              return uuid ? { value: uuid, label: inn ? `${name} (${inn})` : name, keywords: `${name} ${inn}` } : null;
            })
            .filter((o): o is MultiComboboxOption => !!o)
        )
      )
      .catch(() => {});
  }, [load]);

  const counteragentName = useMemo(() => new Map(counteragents.map((o) => [o.value, o.label])), [counteragents]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return brands.filter(
      (b) =>
        (showInactive || b.isActive) &&
        (!q ||
          b.name.toLowerCase().includes(q) ||
          b.counteragentUuids.some((u) => (counteragentName.get(u) || '').toLowerCase().includes(q)))
    );
  }, [brands, search, showInactive, counteragentName]);

  const save = async () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) return void appAlert(t('brands.nameRequired'));
    setSaving(true);
    try {
      const res = await fetch('/api/brands', {
        method: draft.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: draft.id ?? undefined, name, counteragentUuids: draft.counteragentUuids }),
      });
      if (!res.ok) throw new Error(await errorText(res, t('brands.saveFailed')));
      setDraft(null);
      await load();
    } catch (e: any) {
      await appAlert(e.message);
    } finally {
      setSaving(false);
    }
  };

  const setActive = async (brand: Brand, active: boolean) => {
    if (!active) {
      const ok = await appConfirm(t('brands.deactivateConfirm', { name: brand.name, jobs: brand.jobCount }), {
        confirmLabel: t('brands.deactivate'),
        destructive: true,
      });
      if (!ok) return;
    }
    const res = active
      ? await fetch('/api/brands', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: brand.id, name: brand.name, isActive: true }),
        })
      : await fetch(`/api/brands?id=${brand.id}`, { method: 'DELETE' });
    if (!res.ok) return void appAlert(await errorText(res, t('brands.saveFailed')));
    await load().catch((e) => void appAlert(e.message));
  };

  return (
    <div className="space-y-4 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{t('brands.intro')}</p>
        <Button onClick={() => setDraft({ id: null, name: '', counteragentUuids: [] })}>
          <Plus className="mr-1 h-4 w-4" />
          {t('brands.add')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <Input className="w-72" placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={showInactive} onCheckedChange={(v) => setShowInactive(v === true)} />
          {t('brands.showInactive')}
        </label>
        <span className="text-sm text-muted-foreground">{t('brands.count', { n: shown.length })}</span>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('brands.name')}</TableHead>
              <TableHead>{t('brands.counteragents')}</TableHead>
              <TableHead className="text-right">{t('brands.jobs')}</TableHead>
              <TableHead>{t('brands.status')}</TableHead>
              <TableHead className="w-28" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={5} className="text-muted-foreground">{t('common.loading')}</TableCell>
              </TableRow>
            ) : shown.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-muted-foreground">{t('brands.empty')}</TableCell>
              </TableRow>
            ) : (
              shown.map((b) => (
                <TableRow key={b.id} className={b.isActive ? '' : 'opacity-60'}>
                  <TableCell className="font-medium">{b.name}</TableCell>
                  <TableCell className="text-sm">
                    {b.counteragentUuids.length
                      ? b.counteragentUuids.map((u) => counteragentName.get(u) || u.slice(0, 8)).join(', ')
                      : '—'}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{b.jobCount}</TableCell>
                  <TableCell>
                    <Badge variant={b.isActive ? 'default' : 'secondary'}>
                      {b.isActive ? t('brands.active') : t('brands.inactive')}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        title={t('common.edit')}
                        onClick={() => setDraft({ id: b.id, name: b.name, counteragentUuids: b.counteragentUuids })}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      {b.isActive ? (
                        <Button size="icon" variant="ghost" title={t('brands.deactivate')} onClick={() => setActive(b, false)}>
                          <PowerOff className="h-4 w-4" />
                        </Button>
                      ) : (
                        <Button size="icon" variant="ghost" title={t('brands.activate')} onClick={() => setActive(b, true)}>
                          <Power className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!draft} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{draft?.id ? t('brands.editTitle') : t('brands.add')}</DialogTitle>
            <DialogDescription>{t('brands.counteragentsHint')}</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="space-y-1">
                <Label htmlFor="brand-name">{t('brands.name')}</Label>
                <Input
                  id="brand-name"
                  autoFocus
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && void save()}
                />
              </div>
              <div className="space-y-1">
                <Label>{t('brands.counteragents')}</Label>
                <MultiCombobox
                  options={counteragents}
                  value={draft.counteragentUuids}
                  onValueChange={(v) => setDraft({ ...draft, counteragentUuids: v })}
                  placeholder={t('brands.chooseCounteragents')}
                  searchPlaceholder={t('brands.searchCounteragents')}
                  emptyText={t('brands.noCounteragent')}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={saving}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
