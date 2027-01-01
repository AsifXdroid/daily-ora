// GitHub-file sync against the private mediator repo.
// Editor rules enforced here: stable ids, version+updated_at bumps (store.js),
// deleted_at tombstones (merge.js), sha-checked merge-and-retry writes,
// never force-overwrite. See docs/SYNC_CONTRACT.md.
import { emptyData, mergeData, toSyncFile, fromSyncFile } from './merge.js';
import {
  loadData, saveData, getToken, isPendingPush, setPendingPush,
  isSeededSample, dropSample, clearSeededSample,
} from './store.js';

export const MEDIATOR = { owner: 'AsifXdroid', repo: 'my-planner', path: 'planner-sync.json', branch: 'main' };

const API = `https://api.github.com/repos/${MEDIATOR.owner}/${MEDIATOR.repo}/contents/${MEDIATOR.path}`;

function headers(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function fromBase64Utf8(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

// Returns { state: 'ok'|'missing'|'no-token'|'error', data?, sha?, message? }
// 'error' means "couldn't check" — callers must never render it as empty/none.
export async function fetchRemote() {
  const token = getToken();
  if (!token) return { state: 'no-token' };
  let res;
  try {
    res = await fetch(`${API}?ref=${MEDIATOR.branch}`, { headers: headers(token) });
  } catch {
    return { state: 'error', message: 'No connection. Showing what is on this phone.' };
  }
  if (res.status === 404) return { state: 'missing', data: emptyData(), sha: null };
  if (res.status === 401 || res.status === 403) {
    return { state: 'error', message: 'Token was refused. Check it in More → Sync.' };
  }
  if (!res.ok) return { state: 'error', message: `Couldn't check for updates (GitHub ${res.status}).` };
  const body = await res.json();
  try {
    if (body.content) {
      return { state: 'ok', data: fromSyncFile(JSON.parse(fromBase64Utf8(body.content))), sha: body.sha };
    }
    // Contents API omits content for files over ~1 MB; fetch raw instead,
    // keeping the sha from the metadata response for the write check.
    const raw = await fetch(`${API}?ref=${MEDIATOR.branch}`, {
      headers: { ...headers(token), Accept: 'application/vnd.github.raw+json' },
    });
    if (!raw.ok) return { state: 'error', message: `Couldn't check for updates (GitHub ${raw.status}).` };
    return { state: 'ok', data: fromSyncFile(JSON.parse(await raw.text())), sha: body.sha };
  } catch {
    return { state: 'error', message: 'Sync file could not be read. Nothing was changed.' };
  }
}

async function putRemote(data, sha) {
  const token = getToken();
  const payload = {
    message: 'planner: sync from phone app',
    content: toBase64Utf8(JSON.stringify(toSyncFile(data), null, 2)),
    branch: MEDIATOR.branch,
  };
  if (sha) payload.sha = sha;
  const res = await fetch(API, {
    method: 'PUT',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res;
}

// Pull, merge into local, save. Returns a status object for the UI banner.
export async function pull() {
  const remote = await fetchRemote();
  if (remote.state === 'no-token') {
    return { state: 'no-token', message: "Couldn't check for updates — no token yet. Add one in More → Sync." };
  }
  if (remote.state === 'error') return remote;
  let local = loadData();
  const dropping = isSeededSample() && remote.state === 'ok';
  if (dropping) local = dropSample(local);
  const merged = mergeData(local, remote.data);
  saveData(merged);
  if (dropping) clearSeededSample();
  if (remote.state === 'missing') {
    return { state: 'missing', message: 'No sync file yet. Your first change will create it.' };
  }
  return { state: 'ok', message: 'Up to date.' };
}

// Push local state: read latest + sha, merge, write with sha; on conflict
// re-read, re-merge, retry (max 3). Never force-overwrite.
export async function push() {
  if (!getToken()) {
    setPendingPush(true);
    return { state: 'no-token', message: 'Saved on this phone. Add a token in More → Sync to send it.' };
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const remote = await fetchRemote();
    if (remote.state === 'error' || remote.state === 'no-token') {
      setPendingPush(true);
      return { state: 'error', message: "Saved on this phone. Couldn't send yet — will retry." };
    }
    let local = loadData();
    if (isSeededSample()) local = dropSample(local);
    const merged = mergeData(local, remote.data);
    let res;
    try {
      res = await putRemote(merged, remote.sha);
    } catch {
      setPendingPush(true);
      return { state: 'error', message: "Saved on this phone. Couldn't send yet — will retry." };
    }
    if (res.ok) {
      saveData(merged);
      clearSeededSample();
      setPendingPush(false);
      return { state: 'ok', message: 'Sent.' };
    }
    if (res.status === 409 || res.status === 422) continue; // sha conflict: merge-and-retry
    setPendingPush(true);
    return { state: 'error', message: `Saved on this phone. Send failed (GitHub ${res.status}).` };
  }
  setPendingPush(true);
  return { state: 'error', message: 'Saved on this phone. Sync kept changing — will retry.' };
}

export async function syncNow() {
  const pulled = await pull();
  if (pulled.state === 'ok' || pulled.state === 'missing') {
    if (isPendingPush()) return push();
  }
  return pulled;
}
