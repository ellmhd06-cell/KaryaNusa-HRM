import type { Response } from 'express';

interface SseClientEntry {
  res: Response;
  uid: string;
}

const sseClients = new Set<SseClientEntry>();
const publicSseClients = new Set<Response>();

export function registerPublicSseClient(res: Response): () => void {
  publicSseClients.add(res);
  return () => {
    publicSseClients.delete(res);
  };
}

export function registerAuthedSseClient(res: Response, uid: string): () => void {
  const entry: SseClientEntry = { res, uid };
  sseClients.add(entry);
  return () => {
    sseClients.delete(entry);
  };
}

export function broadcastPublicEvent(scope: 'demo_workers' | 'branding'): void {
  const frame = `event: public_changed\ndata: ${JSON.stringify({
    scope,
    timestamp: new Date().toISOString(),
  })}\n\n`;
  for (const client of publicSseClients) {
    try {
      client.write(frame);
    } catch {
      publicSseClients.delete(client);
    }
  }
}

export function broadcastHrmEvent(payload: {
  scope: string;
  entityId?: string;
  actorName?: string;
}): void {
  const data = JSON.stringify({
    ...payload,
    timestamp: new Date().toISOString(),
  });
  const frame = `event: hrm_changed\ndata: ${data}\n\n`;
  for (const client of sseClients) {
    try {
      client.res.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
  if (payload.scope === 'employees' || payload.scope === 'users') {
    broadcastPublicEvent('demo_workers');
  } else if (payload.scope === 'companySettings') {
    broadcastPublicEvent('branding');
  }
}

export function broadcastSessionRevoked(uid: string, reason = 'Akun Anda telah dinonaktifkan.'): void {
  const frame = `event: session_revoked\ndata: ${JSON.stringify({
    uid,
    reason,
    timestamp: new Date().toISOString(),
  })}\n\n`;
  for (const client of sseClients) {
    if (client.uid === uid) {
      try {
        client.res.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  }
}
