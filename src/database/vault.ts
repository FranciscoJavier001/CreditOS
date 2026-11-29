import Dexie, { type EntityTable } from 'dexie';
import { bookSchema, emptyBook, type Book } from '../domain/model';
import { derive, parameters, seal, unseal, type Encrypted, type Parameters } from '../services/security';

export type Profile = 'personal' | 'local' | 'demo';
export type SecurityConfig = Parameters & { failures: number; retryAfter: number };
type Row = { id: Profile; revision: number; localSecret?: string; security: SecurityConfig; payload: Encrypted };
export class Vault extends Dexie {
  vault!: EntityTable<Row, 'id'>;
  constructor(name = 'creditos') {
    super(name);
    this.version(1).stores({ vault: 'id' });
    this.version(2).stores({ vault: 'id' }).upgrade(tx => tx.table('vault').toCollection().modify(row => {
      row.security.failures ??= 0;
      row.security.retryAfter ??= 0;
    }));
  }
}
export const db = new Vault();
const context = (id: Profile, revision: number) => `creditos:vault:1:${id}:${revision}`;
export type Session = { id: Profile; key: CryptoKey; revision: number; versionToken: string; book: Book; automatic?: boolean };

export async function create(id: Profile, secret: string | null, book: Book): Promise<Session> {
  const config = parameters();
  const localSecret = secret === null ? crypto.randomUUID() : undefined;
  const key = await derive(localSecret ?? secret!, config);
  const payload = await seal(key, bookSchema.parse(book), context(id, 1));
  await db.vault.add({ id, revision: 1, localSecret, security: { ...config, failures: 0, retryAfter: 0 }, payload });
  return { id, key, revision: 1, versionToken: payload.iv, book, automatic: !!localSecret };
}

export async function unlock(id: Profile, secret?: string): Promise<Session> {
  const row = await db.vault.get(id);
  if (!row) throw new Error('El perfil no existe.');
  if (row.security.retryAfter > Date.now()) throw new Error(`Intenta de nuevo en ${Math.ceil((row.security.retryAfter - Date.now()) / 1000)} s.`);
  const credential = secret ?? row.localSecret;
  if (credential === undefined) throw new Error('Ingresa el PIN o la contraseña.');
  let key: CryptoKey;
  let content: unknown;
  try {
    key = await derive(credential, row.security);
    content = await unseal(key, row.payload, context(id, row.revision));
  } catch {
    await db.transaction('rw', db.vault, async () => {
      const current = await db.vault.get(id);
      if (!current || current.payload.iv !== row.payload.iv) return;
      const failures = current.security.failures + 1;
      const seconds = failures < 3 ? 0 : Math.min(900, 2 ** Math.min(failures, 14));
      await db.vault.put({ ...current, security: { ...current.security, failures, retryAfter: Date.now() + seconds * 1000 } });
    });
    throw new Error('El acceso es incorrecto o la bóveda está dañada.');
  }
  const book = bookSchema.parse(content);
  await db.transaction('rw', db.vault, async () => {
    const current = await db.vault.get(id);
    if (!current || current.payload.iv !== row.payload.iv) throw new Error('La bóveda cambió. Vuelve a desbloquear.');
    await db.vault.put({ ...current, security: { ...current.security, failures: 0, retryAfter: 0 } });
  });
  return { id, key, revision: row.revision, versionToken: row.payload.iv, book, automatic: !!row.localSecret };
}

export async function commit(session: Session, book: Book, replacement?: string | null): Promise<Session> {
  const { id } = session;
  const revision = session.revision + 1;
  const config = replacement === undefined ? undefined : parameters();
  const localSecret = replacement === null ? crypto.randomUUID() : undefined;
  const key = config ? await derive(localSecret ?? replacement!, config) : session.key;
  const validated = bookSchema.parse(book);
  const payload = await seal(key, validated, context(id, revision));
  await db.transaction('rw', db.vault, async () => {
    const current = await db.vault.get(id);
    if (!current || current.payload.iv !== session.versionToken) throw new Error('La bóveda cambió en otra ventana. Bloquea y vuelve a entrar.');
    await db.vault.put({ ...current, revision, payload, localSecret: config ? localSecret : current.localSecret, security: config ? { ...config, failures: 0, retryAfter: 0 } : current.security });
  });
  return { id, revision, versionToken: payload.iv, key, book: validated, automatic: config ? !!localSecret : session.automatic };
}

export async function openLocalProfile(): Promise<Session> {
  const personal = await db.vault.get('personal');
  if (personal?.localSecret) return unlock('personal');
  const id = personal ? 'local' : 'personal';
  if (await db.vault.get(id)) return unlock(id);
  try {
    return await create(id, null, emptyBook());
  } catch (cause) {
    if ((cause as { name?: string })?.name === 'ConstraintError') return unlock(id);
    throw cause;
  }
}
