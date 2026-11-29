import { create } from 'zustand';
import { type Book } from '../domain/model';
import { today } from '../domain/value';
import { commit, type Session } from '../database/vault';
import { recordSnapshot } from '../services/planning';

type State = {
  session: Session | null; busy: boolean;
  open: (session: Session) => void; lock: () => void;
  save: (operation: (book: Book) => void, secret?: string) => Promise<void>;
};
let generation = 0;
export const useVault = create<State>((set, get) => ({
  session: null, busy: false,
  open: session => { generation++; set({ session }); },
  lock: () => { generation++; set({ session: null }); },
  save: async (operation, secret) => {
    const { session, busy } = get();
    if (!session || busy) throw new Error('Espera a que termine la operación actual.');
    const token = generation;
    set({ busy: true });
    try {
      const book = structuredClone(session.book);
      operation(book);
      recordSnapshot(book, today(book.settings.timezone));
      const next = await commit(session, book, secret);
      if (token === generation) set({ session: next });
    } finally { set({ busy: false }); }
  },
}));
export const currentBook = () => {
  const session = useVault.getState().session;
  if (!session) throw new Error('La bóveda está bloqueada.');
  return session.book;
};
