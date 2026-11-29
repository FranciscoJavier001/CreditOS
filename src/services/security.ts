import { z } from 'zod';
export const encryptedSchema = z.object({ iv: z.string().regex(/^[\da-f]{24}$/), data: z.string().regex(/^(?:[\da-f]{2}){16,}$/) });
export const parametersSchema = z.object({
  version: z.literal(1), salt: z.string().regex(/^[\da-f]{32}$/),
  iterations: z.number().int().min(600000).max(1500000),
});
export type Encrypted = z.infer<typeof encryptedSchema>;
export type Parameters = z.infer<typeof parametersSchema>;
export const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const bytes = (value: string) => new Uint8Array(value.match(/../g)?.map(byte => Number.parseInt(byte, 16)) ?? []);
const encode = new TextEncoder();
export const parameters = (): Parameters => ({ version: 1, salt: hex(crypto.getRandomValues(new Uint8Array(16))), iterations: 600000 });
export const validateSecret = (secret: string) => {
  if (!/^\d{6}$/.test(secret) && (secret.length < 12 || secret.length > 256)) throw new Error('Usa un PIN de seis dígitos o una contraseña de 12 a 256 caracteres.');
};
export async function derive(secret: string, config: Parameters) {
  validateSecret(secret);
  const material = await crypto.subtle.importKey('raw', encode.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: bytes(config.salt), iterations: config.iterations, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(key: CryptoKey, value: unknown, context: string): Promise<Encrypted> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const result = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode.encode(context) }, key, encode.encode(JSON.stringify(value)));
  return { iv: hex(iv), data: hex(new Uint8Array(result)) };
}
export async function unseal(key: CryptoKey, payload: Encrypted, context: string): Promise<unknown> {
  const result = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(payload.iv), additionalData: encode.encode(context) }, key, bytes(payload.data));
  return JSON.parse(new TextDecoder().decode(result));
}
