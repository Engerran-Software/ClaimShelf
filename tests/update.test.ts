import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALLOWED_EXTERNAL_URLS,
  DISCORD_URL,
  GITHUB_RELEASES_URL,
  LATEST_YML_URL,
  compareVersions,
  isAllowedExternalUrl,
  isNewerVersion,
  parseLatestYmlVersion,
  type UpdateState,
} from '../src/shared/update';
import {
  detectBuildKind,
  UNINSTALLER_FILENAME,
  UPDATE_INTERVAL_MS,
  UPDATE_STARTUP_DELAY_MS,
  UpdateService,
  type UpdateCheckResultLike,
  type UpdateDriver,
} from '../src/main/updater';

class FakeDriver extends EventEmitter {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  quitAndInstall = vi.fn();
  checkForUpdates = vi.fn(async (): Promise<UpdateCheckResultLike | null> => null);
}

const fixedNow = () => new Date('2026-12-26T12:00:00.000Z');

afterEach(() => {
  vi.useRealTimers();
});

describe('update version checks', () => {
  it('compares semantic versions, including v prefixes and prereleases', () => {
    expect(compareVersions('1.1.0', '1.0.1')).toBe(1);
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.1.0', '1.1.0')).toBe(0);
    expect(compareVersions('v1.2.0', '1.1.0')).toBe(1);
    expect(compareVersions('1.2.0-beta.1', '1.1.0')).toBe(1);
    expect(compareVersions('1.2.0-beta.1', '1.2.0')).toBe(-1);
    expect(compareVersions('1.2.0-beta.2', '1.2.0-beta.1')).toBe(1);
    expect(compareVersions('not-a-version', '1.1.0')).toBeNull();

    expect(isNewerVersion('1.2.0', '1.1.0')).toBe(true);
    expect(isNewerVersion('1.1.0', '1.1.0')).toBe(false);
    expect(isNewerVersion('1.0.9', '1.1.0')).toBe(false);
    expect(isNewerVersion('bad', '1.1.0')).toBe(false);
  });

  it('reads the version from latest.yml and rejects a bad feed', () => {
    expect(parseLatestYmlVersion("version: 1.2.0\nfiles:\n  - url: ClaimShelf.exe\n")).toBe('1.2.0');
    expect(parseLatestYmlVersion("version: '1.2.0'\npath: ClaimShelf.exe\n")).toBe('1.2.0');
    expect(parseLatestYmlVersion('files:\n  - url: ClaimShelf.exe\n')).toBeNull();
    expect(parseLatestYmlVersion('version: latest\n')).toBeNull();
    expect(parseLatestYmlVersion(null)).toBeNull();
  });

  it('allows only the Discord invite and GitHub release page in the default browser', () => {
    expect(ALLOWED_EXTERNAL_URLS).toEqual([DISCORD_URL, GITHUB_RELEASES_URL]);
    expect(isAllowedExternalUrl(DISCORD_URL)).toBe(true);
    expect(isAllowedExternalUrl(GITHUB_RELEASES_URL)).toBe(true);
    expect(isAllowedExternalUrl('https://discord.gg.evil.example/JHrJy6KCzk')).toBe(false);
    expect(isAllowedExternalUrl('http://discord.gg/JHrJy6KCzk')).toBe(false);
    expect(isAllowedExternalUrl('https://github.com/Engerran-Software/ClaimShelf/releases')).toBe(false);
    expect(isAllowedExternalUrl('https://example.com')).toBe(false);
    expect(isAllowedExternalUrl(42)).toBe(false);
  });

  it('keeps release feed URLs on HTTPS GitHub Releases', () => {
    expect(LATEST_YML_URL).toBe(
      'https://github.com/Engerran-Software/ClaimShelf/releases/latest/download/latest.yml',
    );
    expect(GITHUB_RELEASES_URL.startsWith('https://github.com/Engerran-Software/ClaimShelf/releases/')).toBe(true);
    expect(DISCORD_URL).toBe('https://discord.gg/JHrJy6KCzk');
  });
});

describe('build kind detection', () => {
  it('treats unpackaged runs as development builds', () => {
    expect(detectBuildKind({ isPackaged: false, platform: 'win32', exePath: 'C:\\App\\ClaimShelf.exe', exists: () => true }))
      .toBe('development');
  });

  it('detects an installer by the NSIS uninstaller beside the app', () => {
    const seen: string[] = [];
    const kind = detectBuildKind({
      isPackaged: true,
      platform: 'win32',
      exePath: 'C:\\Users\\me\\AppData\\Local\\Programs\\ClaimShelf\\ClaimShelf.exe',
      exists: (filePath) => {
        seen.push(filePath);
        return true;
      },
    });
    expect(kind).toBe('installer');
    expect(seen).toEqual([`C:\\Users\\me\\AppData\\Local\\Programs\\ClaimShelf\\${UNINSTALLER_FILENAME}`]);
  });

  it('detects a portable ZIP build when the uninstaller is absent', () => {
    expect(detectBuildKind({
      isPackaged: true,
      platform: 'win32',
      exePath: 'D:\\Games\\ClaimShelf\\ClaimShelf.exe',
      exists: () => false,
    })).toBe('portable');
  });

  it('treats packaged non-Windows builds as portable and does not check for an uninstaller', () => {
    const exists = vi.fn(() => true);
    expect(detectBuildKind({ isPackaged: true, platform: 'linux', exePath: '/opt/ClaimShelf/claimshelf', exists }))
      .toBe('portable');
    expect(exists).not.toHaveBeenCalled();
  });
});

describe('UpdateService for installed copies', () => {
  it('downloads in the background and becomes ready to restart', async () => {
    const driver = new FakeDriver();
    const states: UpdateState[] = [];
    const service = new UpdateService({
      version: '1.1.0',
      kind: 'installer',
      driver: driver as unknown as UpdateDriver,
      onState: (state) => states.push(state),
      now: fixedNow,
    });
    expect(service.getState().status).toBe('idle');

    expect(driver.autoDownload).toBe(true);
    expect(driver.autoInstallOnAppQuit).toBe(true);
    expect(service.restartToInstall()).toBe(false);

    driver.checkForUpdates.mockImplementation(async () => {
      driver.emit('checking-for-update');
      driver.emit('update-available', { version: '1.2.0' });
      driver.emit('download-progress', { percent: 42.4 });
      expect(service.getState().status).toBe('downloading');
      expect(service.getState().progress).toBe(42);
      driver.emit('update-downloaded', { version: '1.2.0' });
      return { isUpdateAvailable: true, updateInfo: { version: '1.2.0' } };
    });

    const state = await service.checkForUpdates();
    expect(state.status).toBe('ready');
    expect(state.availableVersion).toBe('1.2.0');
    expect(state.progress).toBe(100);
    expect(state.lastCheckedAt).toBe('2026-12-26T12:00:00.000Z');
    expect(states.some((item) => item.status === 'downloading')).toBe(true);

    expect(service.restartToInstall()).toBe(true);
    expect(driver.quitAndInstall).toHaveBeenCalledTimes(1);

    const checks = driver.checkForUpdates.mock.calls.length;
    await service.checkForUpdates();
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(checks);
  });

  it('reports up to date after a check with no newer version', async () => {
    const driver = new FakeDriver();
    const service = new UpdateService({
      version: '1.1.0',
      kind: 'installer',
      driver: driver as unknown as UpdateDriver,
      onState: () => undefined,
      now: fixedNow,
    });
    driver.checkForUpdates.mockImplementation(async () => {
      driver.emit('checking-for-update');
      driver.emit('update-not-available');
      return { isUpdateAvailable: false, updateInfo: { version: '1.1.0' } };
    });

    const state = await service.checkForUpdates();
    expect(state.status).toBe('up-to-date');
    expect(state.availableVersion).toBeNull();
    expect(state.lastCheckedAt).toBe('2026-12-26T12:00:00.000Z');
    expect(service.restartToInstall()).toBe(false);
    expect(driver.quitAndInstall).not.toHaveBeenCalled();
  });

  it('reports a failed verification without offering a restart', async () => {
    const driver = new FakeDriver();
    const service = new UpdateService({
      version: '1.1.0',
      kind: 'installer',
      driver: driver as unknown as UpdateDriver,
      onState: () => undefined,
      now: fixedNow,
    });
    driver.checkForUpdates.mockImplementation(async () => {
      driver.emit('checking-for-update');
      driver.emit('update-available', { version: '1.2.0' });
      driver.emit('error', new Error('sha512 checksum mismatch'));
      return { isUpdateAvailable: true, updateInfo: { version: '1.2.0' } };
    });

    const state = await service.checkForUpdates();
    expect(state.status).toBe('error');
    expect(state.message).toMatch(/could not be verified/i);
    expect(service.restartToInstall()).toBe(false);
    expect(driver.quitAndInstall).not.toHaveBeenCalled();
  });

  it('checks on startup and then every 4 hours until stopped', async () => {
    vi.useFakeTimers();
    const driver = new FakeDriver();
    driver.checkForUpdates.mockResolvedValue({ isUpdateAvailable: false, updateInfo: { version: '1.1.0' } });
    const service = new UpdateService({
      version: '1.1.0',
      kind: 'installer',
      driver: driver as unknown as UpdateDriver,
      onState: () => undefined,
      now: fixedNow,
    });
    expect(UPDATE_STARTUP_DELAY_MS).toBe(5_000);
    expect(UPDATE_INTERVAL_MS).toBe(4 * 60 * 60 * 1000);

    service.start();
    expect(driver.checkForUpdates).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(UPDATE_STARTUP_DELAY_MS);
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS);
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(2);

    service.stop();
    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS);
    expect(driver.checkForUpdates).toHaveBeenCalledTimes(2);
  });
});

describe('UpdateService for portable ZIP builds', () => {
  it('shows a new version when latest.yml has a newer release', async () => {
    const driver = new FakeDriver();
    const fetchLatestYml = vi.fn(async () => 'version: 1.2.0\nfiles:\n  - url: ClaimShelf-1.2.0-win-x64-setup.exe\n');
    const service = new UpdateService({
      version: '1.1.0',
      kind: 'portable',
      driver: driver as unknown as UpdateDriver,
      fetchLatestYml,
      onState: () => undefined,
      now: fixedNow,
    });

    const state = await service.checkForUpdates();
    expect(fetchLatestYml).toHaveBeenCalledTimes(1);
    expect(state.status).toBe('available');
    expect(state.availableVersion).toBe('1.2.0');
    expect(state.releaseUrl).toBe(GITHUB_RELEASES_URL);
    expect(state.lastCheckedAt).toBe('2026-12-26T12:00:00.000Z');
    expect(driver.autoDownload).toBe(false);
    expect(service.restartToInstall()).toBe(false);
    expect(driver.quitAndInstall).not.toHaveBeenCalled();
  });

  it('reports up to date when the latest release is the same or older', async () => {
    const service = new UpdateService({
      version: '1.1.0',
      kind: 'portable',
      fetchLatestYml: async () => 'version: 1.1.0\n',
      onState: () => undefined,
      now: fixedNow,
    });
    const state = await service.checkForUpdates();
    expect(state.status).toBe('up-to-date');
    expect(state.availableVersion).toBeNull();
  });

  it('reports a feed error and a bad feed without throwing', async () => {
    const failing = new UpdateService({
      version: '1.1.0',
      kind: 'portable',
      fetchLatestYml: async () => {
        throw new Error('offline');
      },
      onState: () => undefined,
      now: fixedNow,
    });
    const failedState = await failing.checkForUpdates();
    expect(failedState.status).toBe('error');
    expect(failedState.message).toMatch(/could not check for updates/i);

    const invalid = new UpdateService({
      version: '1.1.0',
      kind: 'portable',
      fetchLatestYml: async () => 'files: []\n',
      onState: () => undefined,
      now: fixedNow,
    });
    expect((await invalid.checkForUpdates()).status).toBe('error');
  });

  it('does not check for updates in development builds', async () => {
    const fetchLatestYml = vi.fn(async () => 'version: 9.9.9\n');
    const service = new UpdateService({
      version: '1.1.0',
      kind: 'development',
      fetchLatestYml,
      onState: () => undefined,
      now: fixedNow,
    });
    service.start();
    const state = await service.checkForUpdates();
    expect(fetchLatestYml).not.toHaveBeenCalled();
    expect(state.status).toBe('idle');
    expect(state.kind).toBe('development');
  });
});
