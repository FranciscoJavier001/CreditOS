import { useId, useRef, useState, type ComponentPropsWithoutRef, type FormEvent, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { useVault } from './session';
import { formatMoney } from '../domain/value';

export function Amount({ value, currency }: { value: number | null; currency?: string }) {
  const settings = useVault(state => state.session?.book.settings);
  return <span>{settings?.hidden ? '••••••' : value === null ? 'Sin determinar' : formatMoney(value, currency ?? settings?.currency ?? 'MXN')}</span>;
}
export function Page({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return <><div className="page-heading"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{action}</div>{children}</>;
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export function Add({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button className="primary" onClick={onClick}><Plus size={18} />{children}</button>;
}
export type Field = { key: string; label: string; type?: string; value?: string | number; options?: readonly (string | [string, string])[]; optional?: boolean; min?: number; max?: number; maxLength?: number; pattern?: string };
export function MoneyInput({ label, onClear, ...props }: ComponentPropsWithoutRef<'input'> & { label: string; onClear?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="money-input">
    <input {...props} ref={input} type="text" inputMode="decimal" />
    <button type="button" className="icon-button" aria-label={`Borrar ${label}`} onClick={() => {
      const element = input.current;
      if (!element) return;
      if (onClear) onClear();
      else {
        element.setRangeText('', 0, element.value.length);
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }
      element.focus();
    }}><X size={18} aria-hidden="true" /></button>
  </div>;
}
export function Editor({ title, fields, onSave, onClose, children, button = 'Guardar' }: {
  title: string; fields: Field[]; onSave: (data: FormData) => Promise<void>; onClose?: () => void; children?: ReactNode; button?: string;
}) {
  const prefix = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const form = event.currentTarget;
    try {
      await onSave(new FormData(form));
      for (const input of form.querySelectorAll<HTMLInputElement>('input[type=password], input[type=file]')) input.value = '';
      onClose?.();
    }
    catch (cause) {
      setError(cause instanceof Error ? (cause.name === 'ZodError' ? 'Revisa los campos y los valores ingresados.' : cause.message) : 'Ocurrió un error.');
    } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="panel editor">
    <h2>{title}</h2>{children}
    <div className="fields">{fields.map(field => <div className="form-field" key={field.key}><label htmlFor={prefix + field.key}>{field.label}</label>
      {field.options ? <select id={prefix + field.key} name={field.key} defaultValue={field.value ?? ''} required={!field.optional}>
        {field.optional && <option value="">Sin seleccionar</option>}
        {field.options.map(option => typeof option === 'string' ? <option key={option}>{option}</option> : <option key={option[0]} value={option[0]}>{option[1]}</option>)}
      </select> : field.type === 'textarea' ? <textarea id={prefix + field.key} name={field.key} defaultValue={field.value} required={!field.optional} /> :
      field.type === 'money' ? <MoneyInput id={prefix + field.key} name={field.key} label={field.label} defaultValue={field.value} required={!field.optional} /> :
        <input id={prefix + field.key} name={field.key} type={field.type ?? 'text'}
          autoComplete={field.type === 'password' ? 'off' : undefined} defaultValue={field.value} required={!field.optional} maxLength={field.maxLength} pattern={field.pattern} min={field.min} max={field.max} />}
    </div>)}</div>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions"><button disabled={busy} className="primary">{busy ? 'Guardando…' : button}</button>{onClose && <button type="button" onClick={onClose} disabled={busy}>Cancelar</button>}</div>
  </form>;
}
export const field = (key: string, label: string, value?: string | number, optional = false): Field => ({ key, label, value, optional });
export const numberField = (key: string, label: string, value: number, min = 0, max?: number): Field => ({ key, label, value, min, max, type: 'number' });
export const choice = (key: string, label: string, options: Field['options'], value?: string, optional = false): Field => ({ key, label, options, value, optional });
export const get = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
export const getSecret = (data: FormData, key: string) => String(data.get(key) ?? '');
export const currencies = ['MXN', 'USD', 'EUR'] as const;
export const dateField = (key: string, label: string, value?: string, optional = false): Field => ({ key, label, value, optional, type: 'date' });
