import { useState } from 'react';
import { ApiRequestError, apiFetch } from '@/lib/api-fetch';
import { completeSavedCallback, refreshAfterSave } from '@/lib/saved-refresh';

export function installSavedRefreshFetch() {
  Object.assign(window, { recoveryAudit: { saves: 0, reads: 0, callbacks: 0, failReload: true } });
  window.fetch = async (_input, init) => {
    const audit = (window as any).recoveryAudit;
    if (init?.method === 'POST') { audit.saves++; return Response.json({ data: { id: 'saved-1' } }); }
    audit.reads++;
    return audit.failReload ? Response.json({ message: 'Temporarily unavailable' }, { status: 503, headers: { 'x-request-id': 'recovery-read-123' } })
      : Response.json({ data: { id: 'saved-1' } });
  };
}

export function SavedRefreshFixture({ callback = false }: { callback?: boolean }) {
  const [saved, setSaved] = useState(''), [latest, setLatest] = useState(''), [busy, setBusy] = useState(false);
  async function reload() { const row = await apiFetch<{ id: string }>('/api/platform/recovery-fixture'); setLatest(row.id); }
  async function save() {
    if (busy || saved) return;
    setBusy(true);
    try {
      const row = await apiFetch<{ id: string }>('/api/platform/recovery-fixture', { method: 'POST', body: '{}' });
      setSaved(row.id);
      if (callback) await completeSavedCallback(() => { (window as any).recoveryAudit.callbacks++; throw new ApiRequestError('Parent callback failed', 503, 'parent-callback-123', null); });
      else await refreshAfterSave(reload);
    } finally { setBusy(false); }
  }
  return <section><button type="button" disabled={busy || Boolean(saved)} onClick={() => void save()}>Save once</button>
    <p data-testid="saved-result">{saved ? 'Saved successfully' : 'Not saved'}</p>
    <p data-testid="latest-result">{latest ? 'Latest details loaded' : 'Latest details not loaded'}</p></section>;
}
