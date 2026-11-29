import { encode, hex } from './crypto';

async function vaultKey() {
  const secret = process.env['LICENSE_KEY_ENCRYPTION_SECRET'];
  if (!secret) throw new Error('Private key storage unavailable');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', encode(secret)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptLicenseKey(value: string, account: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode(account) }, await vaultKey(), encode(value));
  return `v1.${hex(iv.buffer)}.${hex(encrypted)}`;
}
export async function decryptLicenseKey(value: string, account: string) {
  const [version, ivHex, ciphertext] = value.split('.');
  if (version !== 'v1' || !ivHex || !ciphertext || !/^[a-f0-9]{24}$/.test(ivHex) || !/^(?:[a-f0-9]{2})+$/.test(ciphertext)) throw new Error('Private key storage unavailable');
  const bytes = (text: string) => Uint8Array.from(text.match(/../g) ?? [], part => parseInt(part, 16));
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(ivHex), additionalData: encode(account) }, await vaultKey(), bytes(ciphertext)));
  } catch { throw new Error('Private key storage unavailable'); }
}