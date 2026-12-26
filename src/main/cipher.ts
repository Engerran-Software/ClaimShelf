import { safeStorage } from 'electron';
import type { VaultCipher } from './vault';

/**
 * OS-backed encryption for the vault. On Windows this is the Data Protection API (DPAPI):
 * only the same Windows user on the same PC can decrypt the vault.
 *
 * On Linux, Electron can fall back to a hard-coded "basic_text" key when no keyring is
 * available. That is not encryption, so we treat it as unavailable and keep data in memory only.
 */
export function createSafeStorageCipher(): VaultCipher {
  const isAvailable = (): boolean => {
    try {
      if (!safeStorage.isEncryptionAvailable()) return false;
      if (process.platform === 'linux') {
        const backend = safeStorage.getSelectedStorageBackend();
        return backend !== 'basic_text' && backend !== 'unknown';
      }
      return true;
    } catch {
      return false;
    }
  };

  const available = isAvailable();
  const label = process.platform === 'win32'
    ? 'Windows DPAPI'
    : process.platform === 'darwin'
      ? 'macOS Keychain'
      : 'System keyring';
  const accountTerm = process.platform === 'win32' ? 'Windows users' : 'OS users';

  return {
    persistent: available,
    label,
    detail: available
      ? `Settings, claim history and sign-in snapshots are encrypted for this user account. Other ${accountTerm} cannot read them.`
      : 'No secure system encryption is available. Nothing is written to disk and changes are lost when the app closes.',
    encrypt(plain: string): string {
      if (!isAvailable()) throw new Error('Secure storage is not available.');
      return safeStorage.encryptString(plain).toString('base64');
    },
    decrypt(encoded: string): string {
      if (!isAvailable()) throw new Error('Secure storage is not available.');
      return safeStorage.decryptString(Buffer.from(encoded, 'base64'));
    },
  };
}
