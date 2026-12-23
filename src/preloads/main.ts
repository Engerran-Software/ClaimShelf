import { contextBridge, ipcRenderer } from 'electron';
import type { ClaimShelfApi, ToastMessage } from '../shared/api';
import type { AppState, StoreId } from '../shared/types';

const api: ClaimShelfApi = {
  getState: () => ipcRenderer.invoke('state:get'),
  onState(callback: (state: AppState) => void) {
    const listener = (_event: Electron.IpcRendererEvent, state: AppState) => callback(state);
    ipcRenderer.on('state:changed', listener);
    return () => ipcRenderer.removeListener('state:changed', listener);
  },
  onToast(callback: (toast: ToastMessage) => void) {
    const listener = (_event: Electron.IpcRendererEvent, toast: ToastMessage) => callback(toast);
    ipcRenderer.on('toast', listener);
    return () => ipcRenderer.removeListener('toast', listener);
  },
  updateSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:update', patch),
  runNow: () => ipcRenderer.invoke('run:now'),
  claimGame: (gameId: string) => ipcRenderer.invoke('claim:game', gameId),
  signIn: (store: StoreId) => ipcRenderer.invoke('store:sign-in', store),
  signOut: (store: StoreId) => ipcRenderer.invoke('store:sign-out', store),
  openGame: (gameId: string) => ipcRenderer.invoke('app:open-game', gameId),
  exportCsv: () => ipcRenderer.invoke('app:export-csv'),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  clearAllData: () => ipcRenderer.invoke('settings:clear-all'),
};

contextBridge.exposeInMainWorld('claimShelf', api);
