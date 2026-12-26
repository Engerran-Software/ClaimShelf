import path from 'node:path';
import {
  initialUpdateState,
  isNewerVersion,
  parseLatestYmlVersion,
  type BuildKind,
  type UpdateState,
} from '../shared/update';

export const UPDATE_STARTUP_DELAY_MS = 5_000;
export const UPDATE_INTERVAL_MS = 4 * 60 * 60 * 1000;
export const UNINSTALLER_FILENAME = 'Uninstall ClaimShelf.exe';

export interface UpdateCheckResultLike {
  isUpdateAvailable: boolean;
  updateInfo: { version: string };
}

/** The small part of electron-updater that UpdateService uses. */
export interface UpdateDriver {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: 'checking-for-update', listener: () => void): unknown;
  on(event: 'update-available', listener: (info: { version: string }) => void): unknown;
  on(event: 'download-progress', listener: (info: { percent: number }) => void): unknown;
  on(event: 'update-downloaded', listener: (info: { version: string }) => void): unknown;
  on(event: 'update-not-available', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  checkForUpdates(): Promise<UpdateCheckResultLike | null>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface DetectBuildKindOptions {
  isPackaged: boolean;
  platform?: NodeJS.Platform;
  exePath: string;
  exists: (filePath: string) => boolean;
}

/**
 * NSIS installs put "Uninstall ClaimShelf.exe" next to ClaimShelf.exe.
 * A portable ZIP has no uninstaller, so it must update by hand.
 */
export function detectBuildKind(options: DetectBuildKindOptions): BuildKind {
  if (!options.isPackaged) return 'development';
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32') return 'portable';
  return options.exists(path.win32.join(path.win32.dirname(options.exePath), UNINSTALLER_FILENAME))
    ? 'installer'
    : 'portable';
}

export interface UpdateServiceOptions {
  version: string;
  kind: BuildKind;
  driver?: UpdateDriver | null;
  fetchLatestYml?: () => Promise<string>;
  onState: (state: UpdateState) => void;
  startupDelayMs?: number;
  intervalMs?: number;
  now?: () => Date;
}

export class UpdateService {
  private state: UpdateState;
  private readonly version: string;
  private readonly kind: BuildKind;
  private readonly driver: UpdateDriver | null;
  private checkPromise: Promise<UpdateState> | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private started = false;

  constructor(private readonly options: UpdateServiceOptions) {
    this.version = options.version;
    this.kind = options.kind;
    this.driver = options.driver ?? null;
    this.state = initialUpdateState(options.kind, options.version);
    if (this.kind === 'installer' && this.driver) this.bindInstallerEvents(this.driver);
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  start(): void {
    if (this.started || this.kind === 'development') return;
    this.started = true;
    const startupDelay = this.options.startupDelayMs ?? UPDATE_STARTUP_DELAY_MS;
    const interval = this.options.intervalMs ?? UPDATE_INTERVAL_MS;
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.checkForUpdates();
    }, startupDelay);
    this.intervalTimer = setInterval(() => {
      void this.checkForUpdates();
    }, interval);
    this.startupTimer.unref?.();
    this.intervalTimer.unref?.();
  }

  stop(): void {
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.intervalTimer) clearInterval(this.intervalTimer);
    this.startupTimer = null;
    this.intervalTimer = null;
    this.started = false;
  }

  async checkForUpdates(): Promise<UpdateState> {
    if (this.kind === 'development') return this.getState();
    if (this.checkPromise) return this.checkPromise;

    const task = this.kind === 'installer' ? this.checkInstaller() : this.checkPortable();
    this.checkPromise = task;
    try {
      return await task;
    } finally {
      if (this.checkPromise === task) this.checkPromise = null;
    }
  }

  restartToInstall(): boolean {
    if (this.kind !== 'installer' || this.state.status !== 'ready' || !this.driver) return false;
    this.driver.quitAndInstall();
    return true;
  }

  private nowIso(): string {
    return (this.options.now?.() ?? new Date()).toISOString();
  }

  private setState(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    this.options.onState(this.getState());
  }

  private fail(error: unknown): void {
    const raw = error instanceof Error ? error.message : String(error ?? '');
    const verificationFailed = /sha512|checksum|signature/i.test(raw);
    const wasDownloading = this.state.status === 'downloading';
    const message = verificationFailed
      ? 'The update file could not be verified. Nothing was installed.'
      : wasDownloading
        ? 'The update could not be downloaded. Check your connection and try again.'
        : 'Could not check for updates. Check your connection and try again.';
    this.setState({ status: 'error', progress: null, message, lastCheckedAt: this.nowIso() });
  }

  private bindInstallerEvents(driver: UpdateDriver): void {
    driver.autoDownload = true;
    driver.autoInstallOnAppQuit = true;

    driver.on('checking-for-update', () => {
      if (this.state.status === 'downloading' || this.state.status === 'ready') return;
      this.setState({ status: 'checking', message: null, progress: null });
    });
    driver.on('update-available', (info) => {
      this.handleUpdateAvailable(info.version);
    });
    driver.on('download-progress', (info) => {
      const percent = Math.max(0, Math.min(100, Math.round(Number(info.percent) || 0)));
      this.setState({ status: 'downloading', progress: percent, message: null });
    });
    driver.on('update-downloaded', (info) => {
      this.setState({
        status: 'ready',
        availableVersion: info.version,
        progress: 100,
        message: null,
        lastCheckedAt: this.nowIso(),
      });
    });
    driver.on('update-not-available', () => {
      this.handleUpdateNotAvailable();
    });
    driver.on('error', (error) => {
      this.fail(error);
    });
  }

  private handleUpdateAvailable(version: string): void {
    const clean = typeof version === 'string' && version.trim() ? version.trim() : null;
    this.setState({
      status: 'downloading',
      availableVersion: clean,
      progress: null,
      message: null,
      lastCheckedAt: this.nowIso(),
    });
  }

  private handleUpdateNotAvailable(): void {
    if (this.state.status === 'downloading' || this.state.status === 'ready') return;
    this.setState({
      status: 'up-to-date',
      availableVersion: null,
      progress: null,
      message: null,
      lastCheckedAt: this.nowIso(),
    });
  }

  private async checkInstaller(): Promise<UpdateState> {
    if (this.state.status === 'downloading' || this.state.status === 'ready') return this.getState();
    if (!this.driver) {
      this.fail(new Error('No update driver is configured.'));
      return this.getState();
    }

    this.setState({ status: 'checking', message: null, progress: null });
    try {
      const result = await this.driver.checkForUpdates();
      if (this.state.status === 'checking') {
        if (result === null) this.fail(new Error('Updates are not available for this build.'));
        else if (result.isUpdateAvailable) this.handleUpdateAvailable(result.updateInfo.version);
        else this.handleUpdateNotAvailable();
      }
    } catch (error) {
      if (this.state.status === 'checking') this.fail(error);
    }
    return this.getState();
  }

  private async checkPortable(): Promise<UpdateState> {
    this.setState({ status: 'checking', availableVersion: null, progress: null, message: null });
    try {
      if (!this.options.fetchLatestYml) throw new Error('No update feed is configured.');
      const raw = await this.options.fetchLatestYml();
      const latest = parseLatestYmlVersion(raw);
      if (!latest) throw new Error('The update feed did not include a version.');
      const checkedAt = this.nowIso();
      if (isNewerVersion(latest, this.version)) {
        this.setState({
          status: 'available',
          availableVersion: latest,
          progress: null,
          message: null,
          lastCheckedAt: checkedAt,
        });
      } else {
        this.setState({
          status: 'up-to-date',
          availableVersion: null,
          progress: null,
          message: null,
          lastCheckedAt: checkedAt,
        });
      }
    } catch {
      this.setState({
        status: 'error',
        availableVersion: null,
        progress: null,
        lastCheckedAt: this.nowIso(),
        message: 'Could not check for updates. Check your connection and try again.',
      });
    }
    return this.getState();
  }
}
