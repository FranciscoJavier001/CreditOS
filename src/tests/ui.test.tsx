// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Editor } from '../app/ui';

afterEach(cleanup);

it('muestra errores del formulario y permite corregirlos', async () => {
  const save = vi.fn(async (data: FormData) => {
    if (data.get('amount') !== '15') throw new Error('Importe inválido');
  });
  const close = vi.fn();
  render(<Editor title="Nueva cuenta" fields={[{ key: 'amount', label: 'Importe', type: 'money', value: '0' }]} onSave={save} onClose={close} />);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Importe inválido');
  fireEvent.change(screen.getByLabelText('Importe'), { target: { value: '15' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});


it('vacía y enfoca solamente el importe asociado a la tacha', () => {
  const save = vi.fn(async () => {});
  render(<Editor title="Importes" fields={[
    { key: 'total', label: 'Total', type: 'money', value: '0.00' },
    { key: 'advance', label: 'Anticipo', type: 'money', value: '5.00' },
  ]} onSave={save} />);
  const total = screen.getByLabelText('Total') as HTMLInputElement;
  fireEvent.click(screen.getByRole('button', { name: 'Borrar Total' }));
  expect(total.value).toBe('');
  expect(document.activeElement).toBe(total);
  expect((screen.getByLabelText('Anticipo') as HTMLInputElement).value).toBe('5.00');
  expect(save).not.toHaveBeenCalled();
});
