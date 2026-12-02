export type PendingMutationStatus = 'pending' | 'syncing' | 'conflict';

export interface PendingMutationItem {
  id: string;
  idempotencyKey: string;
  url: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body: Record<string, unknown>;
  label: string;
  status: PendingMutationStatus;
  conflictMessage?: string;
  createdAt: string;
}

export interface DraftRecord<T = Record<string, unknown>> {
  key: string;
  data: T;
  updatedAt: string;
}

const DB_NAME = 'karyanusa-hrm-offline';
const DB_VERSION = 1;
const STORE_MUTATIONS = 'pending_mutations';
const STORE_DRAFTS = 'drafts';
const STORE_SNAPSHOTS = 'snapshots';

const memoryMutations = new Map<string, PendingMutationItem>();
const memoryDrafts = new Map<string, DraftRecord>();
const memorySnapshots = new Map<string, unknown>();

function notifyQueueChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('kn:offline-queue-changed'));
  }
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MUTATIONS)) {
          db.createObjectStore(STORE_MUTATIONS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueueMutation(params: {
  url: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body: Record<string, unknown>;
  label: string;
  idempotencyKey?: string;
}): Promise<PendingMutationItem> {
  const item: PendingMutationItem = {
    id: generateId('mut'),
    idempotencyKey: params.idempotencyKey || generateId('idem'),
    url: params.url,
    method: params.method,
    body: params.body,
    label: params.label,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  const db = await openOfflineDb();
  if (!db) {
    memoryMutations.set(item.id, item);
    notifyQueueChanged();
    return item;
  }

  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_MUTATIONS, 'readwrite');
    tx.objectStore(STORE_MUTATIONS).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => {
      memoryMutations.set(item.id, item);
      resolve();
    };
  });
  notifyQueueChanged();
  return item;
}

export async function listPendingMutations(): Promise<PendingMutationItem[]> {
  const db = await openOfflineDb();
  if (!db) {
    return Array.from(memoryMutations.values()).sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );
  }

  return new Promise((resolve) => {
    const tx = db.transaction(STORE_MUTATIONS, 'readonly');
    const req = tx.objectStore(STORE_MUTATIONS).getAll();
    req.onsuccess = () => {
      const rows = (req.result || []) as PendingMutationItem[];
      rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      resolve(rows);
    };
    req.onerror = () => resolve(Array.from(memoryMutations.values()));
  });
}

export async function updatePendingMutation(item: PendingMutationItem): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    memoryMutations.set(item.id, item);
    notifyQueueChanged();
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_MUTATIONS, 'readwrite');
    tx.objectStore(STORE_MUTATIONS).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  notifyQueueChanged();
}

export async function removePendingMutation(id: string): Promise<void> {
  memoryMutations.delete(id);
  const db = await openOfflineDb();
  if (!db) {
    notifyQueueChanged();
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_MUTATIONS, 'readwrite');
    tx.objectStore(STORE_MUTATIONS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  notifyQueueChanged();
}

export async function saveDraft<T = Record<string, unknown>>(key: string, data: T): Promise<void> {
  const record: DraftRecord<T> = {
    key,
    data,
    updatedAt: new Date().toISOString(),
  };
  const db = await openOfflineDb();
  if (!db) {
    memoryDrafts.set(key, record as DraftRecord);
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function loadDraft<T = Record<string, unknown>>(key: string): Promise<T | null> {
  const db = await openOfflineDb();
  if (!db) {
    return (memoryDrafts.get(key)?.data as T) || null;
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_DRAFTS, 'readonly');
    const req = tx.objectStore(STORE_DRAFTS).get(key);
    req.onsuccess = () => {
      const rec = req.result as DraftRecord<T> | undefined;
      resolve(rec?.data || null);
    };
    req.onerror = () => resolve(null);
  });
}

export async function clearDraft(key: string): Promise<void> {
  memoryDrafts.delete(key);
  const db = await openOfflineDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function saveSnapshotCache<T>(uid: string, snapshot: T): Promise<void> {
  const key = `bootstrap:${uid}`;
  memorySnapshots.set(key, snapshot);
  const db = await openOfflineDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    tx.objectStore(STORE_SNAPSHOTS).put({
      key,
      snapshot,
      updatedAt: new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function loadSnapshotCache<T>(uid: string): Promise<T | null> {
  const key = `bootstrap:${uid}`;
  const db = await openOfflineDb();
  if (!db) {
    return (memorySnapshots.get(key) as T) || null;
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const req = tx.objectStore(STORE_SNAPSHOTS).get(key);
    req.onsuccess = () => {
      const rec = req.result as { snapshot?: T } | undefined;
      resolve(rec?.snapshot || null);
    };
    req.onerror = () => resolve((memorySnapshots.get(key) as T) || null);
  });
}
