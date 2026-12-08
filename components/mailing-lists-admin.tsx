'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { lt, ltx } from '@/lib/i18n/client';

type Person = { id: string; email: string; name: string | null };
type MailingList = { uuid: string; name: string; description: string | null; isActive: boolean; members: Person[] };
type EmailTypeRow = { type: string; label: string; note: string; listUuid: string | null };
type SendRow = {
  id: number;
  sentAt: string;
  sentBy: string | null;
  lists: Array<{ uuid: string; name: string }>;
  recipients: Array<{ email: string; name: string | null; status: 'sent' | 'failed'; error?: string }>;
  paymentIds: string[];
  rows: Array<{ paymentId: string; counteragent: string | null; currency: string | null; accrual: number; order: number; payment: number; due: number; balance: number }>;
  maxDate: string | null;
  subject: string;
  message: string | null;
  status: 'sent' | 'partial' | 'failed';
  bankExports?: Array<{
    id: number;
    sentAt: string;
    sentBy: string | null;
    files: Array<{ insiderName: string; fileName: string; payments: number }>;
    recipients: Array<{ email: string; status: 'sent' | 'failed' }>;
    status: 'sent' | 'partial' | 'failed';
  }>;
};

const formatDateTime = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const money = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const STATUS_STYLE = {
  sent: 'bg-green-50 text-green-800 border-green-200',
  partial: 'bg-amber-50 text-amber-800 border-amber-200',
  failed: 'bg-red-50 text-red-800 border-red-200',
} as const;

async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as T;
}

// Admin page: mailing lists (members are app users), the list each automatic email goes to, and
// the log of payment reports sent from the Payments Report.
export default function MailingListsAdmin() {
  const [tab, setTab] = useState<'lists' | 'auto' | 'log'>('lists');
  const [lists, setLists] = useState<MailingList[]>([]);
  const [users, setUsers] = useState<Person[]>([]);
  const [emailTypes, setEmailTypes] = useState<EmailTypeRow[]>([]);
  const [sends, setSends] = useState<SendRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedUuid, setSelectedUuid] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ name: string; description: string; isActive: boolean; memberIds: Set<string> } | null>(null);
  const [memberFilter, setMemberFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const [openSendId, setOpenSendId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, typeRes, sendRes] = await Promise.all([
        api<{ data: MailingList[]; users: Person[] }>('/api/mailing-lists'),
        api<{ data: EmailTypeRow[] }>('/api/mailing-lists/email-types'),
        api<{ data: SendRow[] }>('/api/payments-report/sends'),
      ]);
      setLists(listRes.data);
      setUsers(listRes.users ?? []);
      setEmailTypes(typeRes.data);
      setSends(sendRes.data);
      setSelectedUuid((current) => current ?? listRes.data[0]?.uuid ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = lists.find((l) => l.uuid === selectedUuid) ?? null;
  useEffect(() => {
    setDraft(
      selected
        ? { name: selected.name, description: selected.description ?? '', isActive: selected.isActive, memberIds: new Set(selected.members.map((m) => m.id)) }
        : null
    );
    setMemberFilter('');
  }, [selected]);

  const dirty = useMemo(() => {
    if (!selected || !draft) return false;
    const before = new Set(selected.members.map((m) => m.id));
    return (
      draft.name !== selected.name ||
      draft.description !== (selected.description ?? '') ||
      draft.isActive !== selected.isActive ||
      before.size !== draft.memberIds.size ||
      [...draft.memberIds].some((id) => !before.has(id))
    );
  }, [selected, draft]);

  const filteredUsers = useMemo(() => {
    const q = memberFilter.trim().toLowerCase();
    return q ? users.filter((u) => `${u.name ?? ''} ${u.email}`.toLowerCase().includes(q)) : users;
  }, [users, memberFilter]);

  const createList = async () => {
    const name = window.prompt(lt('Name of the new mailing list'));
    if (!name?.trim()) return;
    try {
      const { uuid } = await api<{ uuid: string }>('/api/mailing-lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      setSelectedUuid(uuid);
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : lt('Failed to create the list'));
    }
  };

  const saveList = async () => {
    if (!selected || !draft) return;
    setSaving(true);
    try {
      await api(`/api/mailing-lists/${selected.uuid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: draft.name, description: draft.description, isActive: draft.isActive, memberIds: [...draft.memberIds] }),
      });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : lt('Failed to save'));
    } finally {
      setSaving(false);
    }
  };

  const removeList = async () => {
    if (!selected) return;
    const usedBy = emailTypes.filter((t) => t.listUuid === selected.uuid).map((t) => t.label);
    const warning = usedBy.length ? `\n\nIt is used by: ${usedBy.join(', ')}. Those emails will go to nobody until you choose another list.` : '';
    if (!window.confirm(lt('Delete the mailing list "{v0}"?{v1}', { v0: selected.name, v1: warning }))) return;
    try {
      await api(`/api/mailing-lists/${selected.uuid}`, { method: 'DELETE' });
      setSelectedUuid(null);
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : lt('Failed to delete'));
    }
  };

  const assignList = async (type: string, listUuid: string | null) => {
    setEmailTypes((current) => current.map((t) => (t.type === type ? { ...t, listUuid } : t)));
    try {
      await api('/api/mailing-lists/email-types', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, listUuid }),
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : lt('Failed to save'));
      void load();
    }
  };

  return (
    <div>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{lt('Mailing Lists')}</h1>
          <p className="mt-1 text-muted-foreground">{lt('Who gets which emails, and the payment reports that were sent')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{' '}{lt('Refresh')}
        </Button>
      </div>

      <div className="mb-4 flex gap-2 border-b">
        {([['lists', 'Lists'], ['auto', 'Automatic emails'], ['log', `Sent reports (${sends.length})`]] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === key ? 'border-primary font-medium' : 'border-transparent text-muted-foreground'}`}
          >
            {ltx(label)}
          </button>
        ))}
      </div>

      {error && <div className="mb-4 rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}

      {tab === 'lists' && (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="rounded-lg border">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <span className="text-sm font-medium">{lt('Lists')}</span>
              <Button size="sm" variant="outline" onClick={() => void createList()}>
                <Plus className="mr-1 h-4 w-4" />{' '}{lt('New list')}
              </Button>
            </div>
            {lists.length === 0 ? (
              <div className="p-4 text-sm text-muted-foreground">{loading ? lt('Loading…') : lt('No lists yet.')}</div>
            ) : (
              lists.map((list) => (
                <button
                  key={list.uuid}
                  type="button"
                  onClick={() => setSelectedUuid(list.uuid)}
                  className={`block w-full border-b px-3 py-2 text-left last:border-b-0 hover:bg-accent ${list.uuid === selectedUuid ? 'bg-accent' : ''}`}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{list.name}</span>
                    {!list.isActive && <span className="rounded border px-1 text-xs text-muted-foreground">{lt('inactive')}</span>}
                    <span className="ml-auto text-xs text-muted-foreground">{list.members.length}{' '}{lt('members')}</span>
                  </div>
                  {list.description && <div className="truncate text-xs text-muted-foreground">{ltx(list.description)}</div>}
                </button>
              ))
            )}
          </div>

          <div className="rounded-lg border p-4">
            {!selected || !draft ? (
              <p className="text-sm text-muted-foreground">{lt('Select a list, or create one.')}</p>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm">
                    <span className="mb-1 block font-medium">{lt('Name')}</span>
                    <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block font-medium">{lt('Description')}</span>
                    <Input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={draft.isActive} onCheckedChange={(v) => setDraft({ ...draft, isActive: Boolean(v) })} />
                  {lt('Active (inactive lists receive no emails and cannot be chosen when sending a report)')}
                </label>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-sm font-medium">{lt('Members (')}{draft.memberIds.size})</span>
                    <Input
                      className="h-8 w-56"
                      placeholder={lt('Search users…')}
                      value={memberFilter}
                      onChange={(e) => setMemberFilter(e.target.value)}
                    />
                  </div>
                  <div className="max-h-80 overflow-auto rounded border">
                    {filteredUsers.map((user) => (
                      <label key={user.id} className="flex cursor-pointer items-center gap-2 border-b px-3 py-1.5 text-sm last:border-b-0 hover:bg-accent">
                        <Checkbox
                          checked={draft.memberIds.has(user.id)}
                          onCheckedChange={(v) => {
                            const next = new Set(draft.memberIds);
                            if (v) next.add(user.id);
                            else next.delete(user.id);
                            setDraft({ ...draft, memberIds: next });
                          }}
                        />
                        <span className="min-w-0 flex-1 truncate">{user.name || user.email}</span>
                        {user.name && <span className="truncate text-xs text-muted-foreground">{user.email}</span>}
                      </label>
                    ))}
                    {filteredUsers.length === 0 && <div className="p-3 text-sm text-muted-foreground">{lt('No users match.')}</div>}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{lt('Only authorized users with an email can be members.')}</p>
                </div>

                <div className="flex items-center gap-2">
                  <Button size="sm" disabled={!dirty || saving || !draft.name.trim()} onClick={() => void saveList()}>
                    {lt('Save')}
                  </Button>
                  <Button size="sm" variant="outline" disabled={!dirty || saving} onClick={() => setSelectedUuid(selected.uuid)}>
                    {lt('Discard changes')}
                  </Button>
                  <Button size="sm" variant="outline" className="ml-auto text-destructive" onClick={() => void removeList()}>
                    <Trash2 className="mr-1 h-4 w-4" />{' '}{lt('Delete list')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'auto' && (
        <div className="rounded-lg border">
          {emailTypes.map((t) => (
            <div key={t.type} className="flex flex-wrap items-center gap-3 border-b px-4 py-3 last:border-b-0">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{ltx(t.label)}</div>
                <div className="text-xs text-muted-foreground">{t.note}</div>
              </div>
              <select
                className="h-9 rounded border bg-background px-2 text-sm"
                value={t.listUuid ?? ''}
                onChange={(e) => void assignList(t.type, e.target.value || null)}
              >
                <option value="">{lt('Nobody')}</option>
                {lists.map((l) => (
                  <option key={l.uuid} value={l.uuid}>
                    {l.name} ({l.members.length}){l.isActive ? '' : lt(' — inactive')}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}

      {tab === 'log' && (
        <div className="rounded-lg border">
          {sends.length === 0 ? (
            <div className="p-4 text-sm text-muted-foreground">{lt('No payment reports sent yet. They are sent from the Payments Report (select payments, then Send report).')}</div>
          ) : (
            sends.map((send) => (
              <div key={send.id} className="border-b last:border-b-0">
                <button
                  type="button"
                  onClick={() => setOpenSendId(openSendId === send.id ? null : send.id)}
                  className="flex w-full flex-wrap items-center gap-3 px-4 py-2 text-left text-sm hover:bg-accent"
                >
                  <span className="text-muted-foreground">#{send.id}</span>
                  <span>{formatDateTime(send.sentAt)}</span>
                  <span className="font-medium">{send.sentBy ?? lt('Unknown')}</span>
                  <span className="text-muted-foreground">{send.paymentIds.length}{' '}{lt('payments →')}{' '}{send.lists.map((l) => l.name).join(', ')}</span>
                  {(send.bankExports ?? []).length > 0 && (
                    <span className="rounded border px-1.5 text-xs text-muted-foreground">{lt('bank file sent')}</span>
                  )}
                  <span className={`ml-auto rounded border px-1.5 text-xs ${STATUS_STYLE[send.status]}`}>
                    {send.status === 'sent' ? lt('Sent') : send.status === 'partial' ? lt('Partly sent') : lt('Failed')} ·{' '}
                    {send.recipients.filter((r) => r.status === 'sent').length}/{send.recipients.length}
                  </span>
                </button>
                {openSendId === send.id && (
                  <div className="space-y-3 bg-muted/20 px-4 py-3 text-sm">
                    {send.maxDate && <div>{lt('Figures up to')}{' '}{send.maxDate}</div>}
                    {send.message && <div className="whitespace-pre-wrap border-l-2 pl-3">{send.message}</div>}
                    <div>
                      <div className="mb-1 font-medium">{lt('Recipients')}</div>
                      <ul className="space-y-0.5">
                        {send.recipients.map((r) => (
                          <li key={r.email}>
                            {r.status === 'sent' ? '✓' : '✗'} {r.name ? `${r.name} <${r.email}>` : r.email}
                            {r.error && <span className="text-xs text-destructive"> — {r.error}</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                    {(send.bankExports ?? []).length > 0 && (
                      <div>
                        <div className="mb-1 font-medium">{lt('Bank files after confirmation')}</div>
                        <ul className="space-y-1">
                          {send.bankExports!.map((b) => (
                            <li key={b.id}>
                              {formatDateTime(b.sentAt)} · {b.sentBy ?? lt('Unknown')} ·{' '}
                              <span className={`rounded border px-1 text-xs ${STATUS_STYLE[b.status]}`}>
                                {b.recipients.filter((r) => r.status === 'sent').length}/{b.recipients.length}{' '}{lt('sent')}
                              </span>
                              <ul className="ml-4 text-xs text-muted-foreground">
                                {b.files.map((f) => (
                                  <li key={f.fileName}>{f.insiderName}: {f.payments}{' '}{lt('payments (')}{f.fileName})</li>
                                ))}
                              </ul>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="overflow-auto">
                      <table className="text-xs">
                        <thead>
                          <tr className="text-left text-muted-foreground">
                            <th className="pr-3">{lt('Payment ID')}</th>
                            <th className="pr-3">{lt('Counteragent')}</th>
                            <th className="pr-3">{lt('Currency')}</th>
                            <th className="pr-3 text-right">{lt('Accrual')}</th>
                            <th className="pr-3 text-right">{lt('Order')}</th>
                            <th className="pr-3 text-right">{lt('Payment')}</th>
                            <th className="pr-3 text-right">{lt('Due')}</th>
                            <th className="text-right">{lt('Balance')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {send.rows.map((row) => (
                            <tr key={row.paymentId}>
                              <td className="pr-3">{row.paymentId}</td>
                              <td className="pr-3">{row.counteragent}</td>
                              <td className="pr-3">{row.currency}</td>
                              <td className="pr-3 text-right">{money(row.accrual)}</td>
                              <td className="pr-3 text-right">{money(row.order)}</td>
                              <td className="pr-3 text-right">{money(row.payment)}</td>
                              <td className="pr-3 text-right">{money(row.due)}</td>
                              <td className="text-right">{money(row.balance)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
