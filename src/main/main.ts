import { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, net, protocol, session, shell, type IpcMainInvokeEvent } from 'electron';
import { autoUpdater, type NsisUpdater } from 'electron-updater';
import { existsSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { isStoreId, type AppState, type StoreId } from '../shared/types';
import type { ToastMessage } from '../shared/api';
import { isAllowedExternalUrl, LATEST_YML_URL, type UpdateState } from '../shared/update';
import { createSafeStorageCipher } from './cipher';
import { Vault } from './vault';
import { AppController } from './controller';
import { STORE_USER_AGENT } from './user-agent';
import { detectBuildKind, UpdateService, type UpdateDriver } from './updater';

function createInstallerUpdateDriver(): UpdateDriver {
  const updater = autoUpdater as unknown as NsisUpdater;
  // ClaimShelf is not code-signed yet. Skip the Windows publisher signature check so
  // unsigned GitHub releases can install updates. electron-updater still downloads over
  // HTTPS and verifies the installer against the sha512 value in latest.yml.
  // Remove this override once ClaimShelf releases are code-signed.
  updater.verifyUpdateCodeSignature = async () => null;
  return updater as unknown as UpdateDriver;
}

async function fetchLatestYml(): Promise<string> {
  const response = await net.fetch(LATEST_YML_URL, {
    headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
  });
  if (!response.ok) throw new Error(`The update feed returned HTTP ${response.status}.`);
  return response.text();
}

app.setName('ClaimShelf');
app.userAgentFallback = STORE_USER_AGENT;
if (process.platform === 'win32') app.setAppUserModelId('com.claimshelf.app');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'app',
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
    },
  ]);

  const UI_PARTITION = 'claimshelf-ui';
  let mainWindow: BrowserWindow | null = null;
  let tray: Tray | null = null;
  let controller: AppController | null = null;
  let updateService: UpdateService | null = null;
  let isQuitting = false;
  let quitFlushed = false;
  let quitting = false;
  const startHidden = process.argv.includes('--hidden');

  const iconPath = path.join(__dirname, 'icon.png');
  const rendererDir = path.join(__dirname, '..', 'dist', 'renderer');
  const rendererUrl = process.env.CLAIMSHELF_RENDERER_URL && !app.isPackaged
    ? process.env.CLAIMSHELF_RENDERER_URL
    : 'app://claimshelf/index.html';

  function showMainWindow(): void {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  }

  function emitState(state: AppState): void {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('state:changed', state);
    }
  }

  function emitToast(toast: ToastMessage): void {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('toast', toast);
    }
  }

  function emitUpdate(state: UpdateState): void {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('update:changed', state);
    }
  }

  function notify(title: string, body: string): void {
    try {
      if (!Notification.isSupported()) return;
      const notification = new Notification({
        title,
        body,
        ...(existsSync(iconPath) ? { icon: iconPath } : {}),
      });
      notification.on('click', showMainWindow);
      notification.show();
    } catch {
      // A notification is optional; a failed one must not affect the claim run.
    }
  }

  function buildTray(): void {
    if (!existsSync(iconPath)) return;
    try {
      const image = nativeImage.createFromPath(iconPath);
      if (image.isEmpty()) return;
      tray = new Tray(image.resize({ width: 16, height: 16 }));
      tray.setToolTip('ClaimShelf');
      const menu = Menu.buildFromTemplate([
        { label: 'Open ClaimShelf', click: showMainWindow },
        {
          label: 'Check now',
          click: () => {
            showMainWindow();
            controller?.requestRun('manual');
          },
        },
        { type: 'separator' },
        {
          label: 'Quit ClaimShelf',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ]);
      tray.setContextMenu(menu);
      tray.on('click', showMainWindow);
      tray.on('double-click', showMainWindow);
    } catch {
      tray = null;
    }
  }

  function buildMainWindow(): void {
    const win = new BrowserWindow({
      width: 1340,
      height: 880,
      minWidth: 1040,
      minHeight: 700,
      show: false,
      title: 'ClaimShelf',
      backgroundColor: '#0b0d12',
      autoHideMenuBar: true,
      ...(existsSync(iconPath) ? { icon: iconPath } : {}),
      webPreferences: {
        partition: UI_PARTITION,
        preload: path.join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
      },
    });
    mainWindow = win;
    win.setMenu(null);
    win.setMenuBarVisibility(false);

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, url) => {
      if (url !== rendererUrl) event.preventDefault();
    });
    win.webContents.on('will-attach-webview', (event) => event.preventDefault());

    win.once('ready-to-show', () => {
      if (!startHidden || !tray) showMainWindow();
    });
    win.on('close', (event) => {
      if (isQuitting) return;
      if (controller?.getState().settings.closeToTray && tray) {
        event.preventDefault();
        win.hide();
      }
    });
    win.on('closed', () => {
      if (mainWindow === win) mainWindow = null;
    });

    // The page itself only loads local files. It has no remote content and no network access.
    const uiSession = session.fromPartition(UI_PARTITION);
    uiSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    uiSession.setPermissionCheckHandler(() => false);
  }

  async function loadRenderer(): Promise<void> {
    if (!mainWindow) return;
    await mainWindow.loadURL(rendererUrl);
  }

  /**
   * The built page is served from app://claimshelf/. Only files inside dist/renderer are reachable,
   * and the page gets a real, secure origin for its content security policy.
   */
  function registerAppProtocol(): void {
    const root = path.resolve(rendererDir);
    const mimeTypes: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
    };
    // The window uses its own session, so the handler must be registered on that session.
    // protocol.handle() alone would only serve the default session and the page would fail to load.
    session.fromPartition(UI_PARTITION).protocol.handle('app', async (request) => {
      try {
        if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
        const url = new URL(request.url);
        if (url.host !== 'claimshelf') return new Response('Not found', { status: 404 });
        const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
        const filePath = path.resolve(root, `.${pathname}`);
        if (filePath !== root && !filePath.startsWith(root + path.sep)) {
          return new Response('Not found', { status: 404 });
        }
        const data = await fs.readFile(filePath);
        const contentType = mimeTypes[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
        return new Response(data, {
          status: 200,
          headers: { 'content-type': contentType, 'cache-control': 'no-store' },
        });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    });
  }

  function assertTrusted(event: IpcMainInvokeEvent): void {
    if (
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender !== mainWindow.webContents ||
      event.senderFrame !== mainWindow.webContents.mainFrame
    ) {
      throw new Error('This request did not come from the ClaimShelf window.');
    }
  }

  function getController(): AppController {
    if (!controller) throw new Error('ClaimShelf is still starting.');
    return controller;
  }

  function getUpdateService(): UpdateService {
    if (!updateService) throw new Error('ClaimShelf is still starting.');
    return updateService;
  }

  function registerIpc(): void {
    ipcMain.handle('state:get', (event) => {
      assertTrusted(event);
      return getController().getState();
    });

    ipcMain.handle('settings:update', async (event, patch: unknown) => {
      assertTrusted(event);
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid settings.');
      return getController().updateSettings(patch);
    });

    ipcMain.handle('run:now', (event) => {
      assertTrusted(event);
      return getController().requestRun('manual');
    });

    ipcMain.handle('claim:game', async (event, gameId: unknown) => {
      assertTrusted(event);
      return getController().claimGame(gameId);
    });

    ipcMain.handle('store:sign-in', async (event, store: unknown) => {
      assertTrusted(event);
      if (!isStoreId(store)) throw new Error('Unknown store.');
      await getController().signIn(store);
    });

    ipcMain.handle('store:sign-out', async (event, store: unknown) => {
      assertTrusted(event);
      if (!isStoreId(store)) throw new Error('Unknown store.');
      await getController().signOut(store);
    });

    ipcMain.handle('app:open-game', async (event, gameId: unknown) => {
      assertTrusted(event);
      await getController().openGame(gameId);
    });

    ipcMain.handle('app:export-csv', async (event) => {
      assertTrusted(event);
      return getController().exportCsv();
    });

    ipcMain.handle('app:open-data-folder', async (event) => {
      assertTrusted(event);
      await getController().openDataFolder();
    });

    ipcMain.handle('settings:clear-all', async (event) => {
      assertTrusted(event);
      await getController().clearAllData();
    });

    ipcMain.handle('update:get', (event) => {
      assertTrusted(event);
      return getUpdateService().getState();
    });

    ipcMain.handle('update:check', async (event) => {
      assertTrusted(event);
      return getUpdateService().checkForUpdates();
    });

    ipcMain.handle('update:restart', (event) => {
      assertTrusted(event);
      return getUpdateService().restartToInstall();
    });

    ipcMain.handle('app:open-external', async (event, url: unknown) => {
      assertTrusted(event);
      if (!isAllowedExternalUrl(url)) throw new Error('That link is not allowed.');
      await shell.openExternal(url);
    });

    // These two channels come from our sandboxed store preloads, not from the main UI.
    ipcMain.on('session:ls:get', (event, payload: unknown) => {
      try {
        const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
        const store = record?.store;
        const origin = record?.origin;
        if (!controller || !isStoreId(store) || typeof origin !== 'string') {
          event.returnValue = {};
          return;
        }
        event.returnValue = controller.sessionSeedForWindow(event.sender.id, store as StoreId, origin);
      } catch {
        event.returnValue = {};
      }
    });

    ipcMain.on('session:ls:set', (event, payload: unknown) => {
      try {
        const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
        const store = record?.store;
        const origin = record?.origin;
        if (!controller || !isStoreId(store) || typeof origin !== 'string') return;
        controller.sessionUpdateFromWindow(event.sender.id, store as StoreId, origin, record?.data);
      } catch {
        // Malformed or oversized storage reports are ignored.
      }
    });
  }

  async function boot(): Promise<void> {
    registerAppProtocol();
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    const cipher = createSafeStorageCipher();
    const vault = new Vault(path.join(app.getPath('userData'), 'vault.bin'), cipher);
    const loaded = await vault.load();

    buildMainWindow();
    buildTray();

    const buildKind = detectBuildKind({
      isPackaged: app.isPackaged,
      platform: process.platform,
      exePath: app.getPath('exe'),
      exists: existsSync,
    });
    updateService = new UpdateService({
      version: app.getVersion(),
      kind: buildKind,
      driver: buildKind === 'installer' ? createInstallerUpdateDriver() : null,
      fetchLatestYml,
      onState: emitUpdate,
    });

    controller = new AppController({
      vault,
      cipher,
      initialData: loaded.data,
      loadError: loaded.error,
      version: app.getVersion(),
      emitState,
      emitToast,
      emitNotification: notify,
      showMainWindow,
      getMainWindow: () => mainWindow,
    });

    registerIpc();
    await loadRenderer();
    updateService.start();
    void controller.start().catch(() => {
      emitToast({ kind: 'error', message: 'ClaimShelf could not finish starting. Try restarting the app.' });
    });
  }

  app.on('second-instance', () => {
    showMainWindow();
  });

  app.on('before-quit', (event) => {
    if (!controller || quitFlushed) return;
    event.preventDefault();
    isQuitting = true;
    if (quitting) return;
    quitting = true;
    updateService?.stop();
    void controller.shutdown()
      .catch(() => undefined)
      .finally(() => {
        quitFlushed = true;
        app.quit();
      });
  });

  app.on('window-all-closed', () => {
    if (isQuitting) return;
    if (!controller?.getState().settings.closeToTray || !tray) app.quit();
  });

  app.on('activate', () => {
    showMainWindow();
  });

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  app.whenReady()
    .then(boot)
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      try {
        dialog.showErrorBox('ClaimShelf could not start', message);
      } catch {
        // No window system is available.
      }
      app.quit();
    });
}
