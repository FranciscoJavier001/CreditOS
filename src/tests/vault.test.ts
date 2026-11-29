import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { commit, create, db, unlock, Vault } from '../database/vault';
import { emptyBook } from '../domain/model';
import { exportBackup, readBackup } from '../services/backup';

afterEach(async () => { await db.vault.clear(); });

describe('Bóveda y respaldos', () => {
  it('recupera datos cifrados al reabrir y rechaza escrituras obsoletas', async () => {
    const original = await create('personal', '123456', emptyBook());
    const next = structuredClone(original.book);
    next.settings.categories.push('secreto verificable');
    await commit(original, next);
    db.close();
    await db.open();
    expect(JSON.stringify(await db.vault.get('personal'))).not.toContain('secreto verificable');
    expect((await unlock('personal','123456')).book.settings.categories).toContain('secreto verificable');
    await expect(commit(original, emptyBook())).rejects.toThrow(/otra ventana/);
    expect((await unlock('personal','123456')).book.settings.categories).toContain('secreto verificable');
  });

  it('rechaza PIN incorrecto y aplica bloqueo progresivo', async () => {
    await create('personal', '123456', emptyBook());
    for (let index = 0; index < 3; index++) await expect(unlock('personal', '000000')).rejects.toThrow(/incorrecto/);
    await expect(unlock('personal', '123456')).rejects.toThrow(/Intenta de nuevo/);
    expect((await db.vault.get('personal'))?.security.failures).toBe(3);
  });

  it('cambia el secreto y rechaza la modificación del cifrado', async () => {
    const session = await create('personal', '123456', emptyBook());
    const changed = await commit(session, session.book, 'contraseña de prueba');
    await expect(unlock('personal', '123456')).rejects.toThrow(/incorrecto/);
    expect((await unlock('personal', 'contraseña de prueba')).revision).toBe(changed.revision);
    const row = (await db.vault.get('personal'))!;
    row.payload.data = (row.payload.data[0] === 'a' ? 'b' : 'a') + row.payload.data.slice(1);
    await db.vault.put(row);
    await expect(unlock('personal', 'contraseña de prueba')).rejects.toThrow(/dañada/);
  });

  it('preserva filas durante la migración de IndexedDB', async () => {
    const legacy = new Dexie('creditos-migration');
    legacy.version(1).stores({ vault: 'id' });
    await legacy.table('vault').add({ id: 'demo', revision: 1, security: { version: 1 }, payload: { iv: 'unchanged' } });
    legacy.close();
    const migrated = new Vault('creditos-migration');
    await expect(migrated.vault.get('demo')).resolves.toMatchObject({ revision: 1, payload: { iv: 'unchanged' }, security: { version: 1, failures: 0, retryAfter: 0 } });
    await migrated.delete();
  });

  it('valida, verifica y restaura respaldos de ambos formatos', async () => {
    const book = emptyBook();
    book.settings.currency = 'USD';
    const encrypted = await exportBackup(book, '123456');
    const clear = await exportBackup(book);
    expect(encrypted).not.toContain('currency');
    await expect(readBackup(encrypted,'000000')).rejects.toThrow();
    await expect(readBackup(clear.replace('USD','MXN'), '')).rejects.toThrow(/verificación/);
    await expect(readBackup('{}','')).rejects.toThrow();
    expect(await readBackup(clear,'')).toEqual(book);
    const session = await create('personal', '123456', emptyBook());
    await commit(session, await readBackup(encrypted,'123456'));
    expect((await unlock('personal', '123456')).book.settings.currency).toBe('USD');
  });
});

it('rechaza duplicados aun cuando el cifrado del archivo sea válido', async () => {
  const book = emptyBook();
  const { accountSchema, stamp } = await import('../domain/model');
  const account = accountSchema.parse({ ...stamp(), name: 'Cuenta', institution: '', notes: '', currency: 'MXN', color: '#112233',
    archived: false, kind: 'Banco', availability: 'Inmediata', opening: 0, balance: 0 });
  book.accounts.push(account, account);
  const backup = await exportBackup(book, '123456');
  await expect(readBackup(backup, '123456')).rejects.toThrow(/duplicados/);
});
