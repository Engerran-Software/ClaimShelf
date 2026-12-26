import type { ReactNode } from 'react';
import {
  FREQUENCY_LABELS,
  FREQUENCY_VALUES,
  STEAM_RATING_OPTIONS,
  type AppState,
  type Frequency,
} from '../../shared/types';
import { describeFrequency } from '../../shared/schedule';
import { formatCountdown, formatRelative } from '../../shared/format';
import type { UpdateState } from '../../shared/update';
import { Icon, type IconName } from '../components/Icon';
import { LogoMark } from '../components/LogoMark';
import { Toggle } from '../components/Toggle';

interface SettingsPageProps {
  state: AppState;
  now: number;
  update: UpdateState;
  onUpdateSettings: (patch: Record<string, unknown>) => void;
  onOpenFolder: () => void;
  onRequestClear: () => void;
  onCheckForUpdates: () => void;
  onRestartToUpdate: () => void;
  onOpenExternal: (url: string) => void;
  restartingUpdate: boolean;
}

interface SettingRowProps {
  icon: IconName;
  title: string;
  desc: string;
  control: ReactNode;
  disabled?: boolean;
}

function hourLabel(hour: number): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(
    new Date(2000, 0, 1, hour, 0, 0),
  );
}

function updateDescription(update: UpdateState, now: number): string {
  const version = update.availableVersion ? ` ${update.availableVersion}` : '';
  switch (update.status) {
    case 'checking':
      return 'Checking GitHub Releases for a newer version…';
    case 'downloading':
      return update.progress !== null
        ? `Downloading ClaimShelf${version} in the background… ${update.progress}%. You can keep using the app.`
        : `Downloading ClaimShelf${version} in the background. You can keep using the app.`;
    case 'ready':
      return `ClaimShelf${version} is downloaded and ready. Restart to install it.`;
    case 'up-to-date':
      return update.lastCheckedAt
        ? `You have the latest version. Last checked ${formatRelative(update.lastCheckedAt, now)}.`
        : 'You have the latest version.';
    case 'available':
      return `ClaimShelf${version} is available. Portable ZIP builds update by downloading the new ZIP from GitHub Releases.`;
    case 'error':
      return update.message ?? 'Could not check for updates. Check your connection and try again.';
    case 'idle':
    default:
      if (update.kind === 'installer') {
        return 'ClaimShelf checks GitHub Releases on startup and every 4 hours. Updates download in the background.';
      }
      if (update.kind === 'portable') {
        return 'Portable ZIP builds do not update themselves. Check here for a new version, then download the new ZIP from GitHub Releases.';
      }
      return 'Update checks run in the installed Windows app.';
  }
}

function SettingRow({ icon, title, desc, control, disabled = false }: SettingRowProps) {
  return (
    <div className={`setting-row${disabled ? ' is-disabled' : ''}`}>
      <div className="setting-icon">
        <Icon name={icon} size={18} />
      </div>
      <div className="setting-text">
        <div className="setting-title">{title}</div>
        <div className="setting-desc">{desc}</div>
      </div>
      <div className="setting-control">{control}</div>
    </div>
  );
}

export function SettingsPage({
  state,
  now,
  update,
  onUpdateSettings,
  onOpenFolder,
  onRequestClear,
  onCheckForUpdates,
  onRestartToUpdate,
  onOpenExternal,
  restartingUpdate,
}: SettingsPageProps) {
  const { settings, security } = state;
  const nextMs = state.nextRunAt ? Date.parse(state.nextRunAt) : null;
  const nextLabel = state.nextRunAt ? formatCountdown(nextMs, now) : 'Not scheduled';
  const scheduleNote = settings.autoClaim
    ? `Next check ${nextLabel}. Schedule: ${describeFrequency(settings)}.${state.lastRunAt ? ` Last check ${formatRelative(state.lastRunAt, now)}.` : ' No check has run yet.'}`
    : `Automatic checks are off. You can still use Claim now at any time.${state.lastRunAt ? ` Last check ${formatRelative(state.lastRunAt, now)}.` : ''}`;

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            Preferences
          </div>
          <h1 className="page-title">Settings</h1>
          <p className="page-sub">
            Tune when ClaimShelf checks, what it claims and how it keeps your data safe.
          </p>
        </div>
      </header>

      <div className="settings-stack">
        <section className="panel settings-panel">
          <div className="panel-heading">
            <h2>Automatic claiming</h2>
            <p>Choose when ClaimShelf checks your stores and whether it claims for you.</p>
          </div>
          <div className="setting-rows">
            <SettingRow
              icon="bolt"
              title="Auto-claim free games"
              desc="Run checks on your schedule and claim every eligible free game for you."
              control={
                <Toggle
                  checked={settings.autoClaim}
                  onChange={(next) => onUpdateSettings({ autoClaim: next })}
                  label="Auto-claim free games"
                />
              }
            />
            <SettingRow
              icon="calendar"
              title="How often"
              desc="The first automatic check waits 30 minutes after your first launch. Missed checks catch up soon after the app starts."
              disabled={!settings.autoClaim}
              control={
                <div className="select-wrap">
                  <select
                    className="select"
                    aria-label="Check frequency"
                    value={settings.frequency}
                    disabled={!settings.autoClaim}
                    onChange={(event) =>
                      onUpdateSettings({ frequency: event.target.value as Frequency })
                    }
                  >
                    {FREQUENCY_VALUES.map((value) => (
                      <option key={value} value={value}>
                        {FREQUENCY_LABELS[value]}
                      </option>
                    ))}
                  </select>
                  <Icon name="chevronDown" size={15} />
                </div>
              }
            />
            {settings.frequency === 'daily' ? (
              <SettingRow
                icon="clock"
                title="Time of day"
                desc="The daily check runs at this local time. If the PC is off then, it catches up when ClaimShelf next starts."
                disabled={!settings.autoClaim}
                control={
                  <div className="select-wrap">
                    <select
                      className="select"
                      aria-label="Daily check time"
                      value={settings.dailyHour}
                      disabled={!settings.autoClaim}
                      onChange={(event) =>
                        onUpdateSettings({ dailyHour: Number(event.target.value) })
                      }
                    >
                      {Array.from({ length: 24 }, (_, hour) => (
                        <option key={hour} value={hour}>
                          {hourLabel(hour)}
                        </option>
                      ))}
                    </select>
                    <Icon name="chevronDown" size={15} />
                  </div>
                }
              />
            ) : null}
            <SettingRow
              icon="list"
              title="List-only mode"
              desc="Show free games without claiming anything automatically. The Claim button on each game still works by hand."
              control={
                <Toggle
                  checked={settings.listOnly}
                  onChange={(next) => onUpdateSettings({ listOnly: next })}
                  label="List-only mode"
                />
              }
            />
          </div>
          <div className="panel-footnote">
            <Icon name="clock" size={15} />
            <span>{scheduleNote}</span>
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-heading">
            <h2>Steam review rule</h2>
            <p>Keep low-rated Steam games out of automatic claims. Nothing is hidden from you.</p>
          </div>
          <div className="setting-rows">
            <SettingRow
              icon="star"
              title="Skip Steam games below this review score"
              desc="Games with no reviews yet are skipped while a minimum is set. Skipped games stay in the list with a note and can still be claimed by hand."
              control={
                <div className="select-wrap">
                  <select
                    className="select"
                    aria-label="Minimum Steam review score"
                    value={settings.steamMinRating === null ? '' : String(settings.steamMinRating)}
                    onChange={(event) =>
                      onUpdateSettings({
                        steamMinRating: event.target.value === '' ? null : Number(event.target.value),
                      })
                    }
                  >
                    {STEAM_RATING_OPTIONS.map((option) => (
                      <option key={option.label} value={option.value === null ? '' : String(option.value)}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <Icon name="chevronDown" size={15} />
                </div>
              }
            />
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-heading">
            <h2>Windows &amp; notifications</h2>
            <p>Decide how ClaimShelf behaves while you use your PC.</p>
          </div>
          <div className="setting-rows">
            <SettingRow
              icon="bell"
              title="Notify me about new games"
              desc="Show a Windows notification when a check finds a free game that was not listed before."
              control={
                <Toggle
                  checked={settings.notifyNewGames}
                  onChange={(next) => onUpdateSettings({ notifyNewGames: next })}
                  label="Notify me about new games"
                />
              }
            />
            <SettingRow
              icon="tray"
              title="Keep running in the tray"
              desc="Closing the window hides ClaimShelf in the system tray so scheduled checks keep working. Quit from the tray menu to close it fully."
              control={
                <Toggle
                  checked={settings.closeToTray}
                  onChange={(next) => onUpdateSettings({ closeToTray: next })}
                  label="Keep running in the tray"
                />
              }
            />
            <SettingRow
              icon="monitor"
              title="Start with Windows"
              desc="Launch ClaimShelf quietly in the tray when you sign in to Windows. ClaimShelf only claims while it is running."
              control={
                <Toggle
                  checked={settings.startWithWindows}
                  onChange={(next) => onUpdateSettings({ startWithWindows: next })}
                  label="Start with Windows"
                />
              }
            />
          </div>
          <div className="panel-footnote">
            <Icon name="info" size={15} />
            <span>
              {state.security.persistent
                ? `Signed in and ready. Your vault is protected by ${security.label}.`
                : 'Secure storage is unavailable, so this build runs in memory only.'}
            </span>
          </div>
        </section>

        <section className="panel settings-panel security-panel">
          <div className="panel-heading">
            <h2>Data &amp; privacy</h2>
            <p>Everything ClaimShelf needs stays inside the app, on this PC.</p>
          </div>

          {!security.persistent ? (
            <div className="alert-banner alert-warning">
              <Icon name="alert" size={19} />
              <div>
                <strong>Secure storage is unavailable on this PC.</strong>
                <p>
                  ClaimShelf runs in memory only. Settings, history and sign-ins will be lost when it
                  closes. {security.detail}
                </p>
              </div>
            </div>
          ) : (
            <div className="vault-hero">
              <div className="vault-hero-icon">
                <Icon name="lock" size={26} />
              </div>
              <div className="vault-hero-text">
                <div className="vault-hero-title">
                  Your vault is sealed
                  <span className="vault-pill">{security.label}</span>
                </div>
                <p>{security.detail}</p>
              </div>
              <span className="vault-seal">
                <Icon name="shield" size={18} />
              </span>
            </div>
          )}

          {security.loadError ? (
            <div className="alert-banner alert-warning">
              <Icon name="alert" size={19} />
              <div>
                <strong>The old vault could not be read.</strong>
                <p>{security.loadError} ClaimShelf started with fresh data.</p>
              </div>
            </div>
          ) : null}

          {security.saveError ? (
            <div className="alert-banner alert-error">
              <Icon name="alert" size={19} />
              <div>
                <strong>The vault could not be saved.</strong>
                <p>{security.saveError}</p>
              </div>
            </div>
          ) : null}

          <div className="data-rows">
            <div className="data-row">
              <div className="data-row-text">
                <strong>Vault location</strong>
                <span className="mono">{security.dataPath}</span>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenFolder}>
                <Icon name="folder" size={15} />
                Open folder
              </button>
            </div>
            <div className="data-row">
              <div className="data-row-text">
                <strong>Sign-ins</strong>
                <span>
                  Kept in a private local browser profile for each store inside ClaimShelf&rsquo;s data folder,
                  so you stay signed in between runs. Cookies are also saved in your encrypted vault.
                </span>
              </div>
            </div>
            <div className="data-row">
              <div className="data-row-text">
                <strong>Passwords</strong>
                <span>Never seen or stored. You type them on the store&rsquo;s own page.</span>
              </div>
            </div>
            <div className="data-row">
              <div className="data-row-text">
                <strong>History, settings and game list</strong>
                <span>
                  Stored in the same vault on this PC. There is no ClaimShelf account, no analytics and no
                  telemetry.
                </span>
              </div>
            </div>
          </div>

          <div className="danger-zone">
            <div className="danger-text">
              <strong>Clear all ClaimShelf data</strong>
              <p>
                Erase saved sign-ins, local store profiles, settings, history and the vault from this PC.
                Your store accounts are not changed.
              </p>
            </div>
            <button type="button" className="btn btn-danger btn-sm" onClick={onRequestClear}>
              <Icon name="trash" size={15} />
              Clear all data
            </button>
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-heading">
            <h2>Updates</h2>
            <p>Installer copies update automatically. Portable ZIP copies update by hand.</p>
          </div>
          <div className="setting-rows">
            <SettingRow
              icon="download"
              title={`Current version: ${state.version}`}
              desc={updateDescription(update, now)}
              control={
                <div className="update-actions">
                  {update.kind === 'portable' && update.status === 'available' ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onOpenExternal(update.releaseUrl)}
                    >
                      <Icon name="external" size={14} />
                      View release
                    </button>
                  ) : null}
                  {update.kind === 'installer' && update.status === 'ready' ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={onRestartToUpdate}
                      disabled={restartingUpdate}
                    >
                      {restartingUpdate ? <span className="spinner spinner-xs" /> : <Icon name="refresh" size={14} />}
                      {restartingUpdate ? 'Restarting…' : 'Restart to install'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={onCheckForUpdates}
                      disabled={
                        update.kind === 'development' ||
                        update.status === 'checking' ||
                        update.status === 'downloading'
                      }
                    >
                      {update.status === 'checking' ? (
                        <span className="spinner spinner-xs" />
                      ) : (
                        <Icon name="refresh" size={14} />
                      )}
                      {update.status === 'checking'
                        ? 'Checking…'
                        : update.status === 'downloading'
                          ? 'Downloading…'
                          : 'Check for updates'}
                    </button>
                  )}
                </div>
              }
            />
          </div>
          <div className="panel-footnote">
            <Icon name="info" size={15} />
            <span>
              {update.kind === 'installer'
                ? 'Updates come from GitHub Releases over HTTPS. ClaimShelf checks on startup and every 4 hours.'
                : update.kind === 'portable'
                  ? 'Portable ZIP builds cannot install updates themselves. Use View release to download the new ZIP.'
                  : 'Update checks run in the installed Windows app.'}
            </span>
          </div>
        </section>

        <section className="panel settings-panel about-panel">
          <div className="about-mark">
            <LogoMark size={46} />
          </div>
          <div className="about-text">
            <div className="about-title">
              <h2>ClaimShelf</h2>
              <span className="about-version">Version {state.version}</span>
            </div>
            <p>
              A private, standalone free-game keeper for Epic Games, Steam, GOG and IndieGala. Inspired by
              the Free Game Claimer add-on. Prime Gaming is not included in version 1.
            </p>
            <p className="about-fine">
              Free software under GPL-3.0. Store names and artwork belong to their owners. ClaimShelf is not
              affiliated with any store.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
