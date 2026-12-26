# ClaimShelf

[![Listed in the NKS Hub catalog](https://img.shields.io/badge/listed%20in-NKS%20Hub%20catalog-101828)](https://katalog.nks-hub.cz/en/entries/claimshelf)

ClaimShelf is a standalone Windows desktop app that finds free games and adds them to your
library on **Epic Games Store, Steam, GOG and IndieGala**. It is a private alternative to the
browser add-on [Free Game Claimer: Epic, Steam, GOG, Prime](https://addons.mozilla.org/en-US/firefox/addon/free-game-claime-steam-epic/):
your sign-ins, settings and claim history stay inside the app, in an encrypted vault and private local
store profiles on your PC.

![ClaimShelf overview](docs/preview-overview.png)

## What it does

- Shows every live and upcoming giveaway from the stores you turn on.
- Claims free games automatically on a schedule, or by hand with **Claim now** and the **Claim**
  button on each game.
- Saves each store sign-in in a private local browser profile and an encrypted vault, so claims
  never depend on your web browser.
- Keeps a claim history with **Export CSV**, and remembers which games are already in your library.
- Runs quietly in the system tray, can start with Windows, and can notify you about new games.

**Supported in version 1.1.0:** Epic Games Store, Steam, GOG and IndieGala.

**Not included in version 1:** Prime Gaming. Its freebies need an Amazon Prime / Luna account and
often arrive as codes that must be redeemed on other stores. That is a separate flow, so Prime
Gaming was left out instead of being shipped half-working.

## Get started (Windows 10/11, 64-bit)

Choose one download from the [latest GitHub release](https://github.com/Engerran-Software/ClaimShelf/releases/latest):

- **Setup file:** run `ClaimShelf-1.1.0-win-x64-setup.exe`. By default it installs ClaimShelf for your
  Windows user only (the setup also offers an all-users install, which needs administrator rights),
  creates Desktop and Start menu shortcuts, and adds an entry in Windows Settings → Apps.
- **Portable ZIP:** extract `ClaimShelf-1.1.0-win-x64.zip` and run `ClaimShelf.exe`.
- **Updates:** installer builds get automatic updates from GitHub Releases and show a notice when a
  restart is ready. Portable ZIP builds cannot update themselves; download the newest ZIP from the
  [releases page](https://github.com/Engerran-Software/ClaimShelf/releases/latest) to update.

Then:

1. Run `ClaimShelf.exe` (or the new ClaimShelf shortcut).
2. Open **Stores** and sign in to each store you want to use. A separate store window opens; you
   type your password only on the store's own page. ClaimShelf closes the window by itself when it
   sees that you are signed in.
3. Go back to **Overview** and press **Claim now**. The first automatic check waits 30 minutes;
   after that ClaimShelf follows the schedule in **Settings**.

The setup file does not remove your ClaimShelf data when you uninstall it. Use **Settings → Clear
all data** first if you want to remove saved sign-ins, profiles, settings and history.

The build is **not code-signed**. Windows SmartScreen may show "Windows protected your PC". Choose
**More info → Run anyway** if you trust the file you built or downloaded.

- Close button: hides the app in the tray (you can change this in Settings).
- Quit: right-click the ClaimShelf tray icon → **Quit ClaimShelf**.
- Data folder: `%APPDATA%\ClaimShelf` (contains `vault.bin` and per-store profiles under `Partitions`).
  **Settings → Clear all data** removes saved sign-ins, store profiles, settings, history and the vault.

## Features

### Stores and claims

| Store | How ClaimShelf gets games | How a claim works |
| --- | --- | --- |
| Epic Games Store | Public promotions feed | A separate hidden window, signed in with your Epic session, clicks **Get** or **Add to library**. Before it confirms an order, ClaimShelf requires proof that the checkout total is $0.00 (or that Epic says the order is free). If Epic shows a security check, a region gate or a paid item, ClaimShelf stops and shows the window so you can finish by hand. |
| Steam | Store search for 100% off free-to-keep games | Reads the free-license form on the game page and sends the same request as **Add to Account**. Login redirects and result code 9 are handled. |
| GOG | Giveaway shown on the GOG homepage | Calls GOG's giveaway claim endpoint with your GOG session. |
| IndieGala | Freebies page | Reads the product id and CSRF token from the product page, then sends the add-to-library request. |

- **Auto-claim** runs on startup, hourly, every 6 or 12 hours, or daily at a chosen local hour.
  Missed checks catch up soon after the app starts.
- **List-only mode** keeps automatic checks from claiming; manual Claim buttons still work.
- **Steam review rule** skips Steam games below a minimum review score (or with no reviews yet).
  Skipped games stay in the list with a note and can still be claimed by hand.
- **Epic $0 total check.** ClaimShelf reads every Total / Order Total row before it clicks **Add to
  library** or accepts checkout terms. It proceeds only when the total is $0.00 or Free (or the
  checkout says the order is free) and no paid button is present. A paid or unreadable total stops
  the claim with nothing ordered.
- A game is treated as owned only when the store reports it or when ClaimShelf has a claim for the
  current session. History alone is not ownership, so signing out and using another account works.
- **Export CSV** writes title, store, claim time and store page. Cells that start like a
  spreadsheet formula are guarded.

### Windows integration

- Tray icon with **Open ClaimShelf**, **Check now** and **Quit ClaimShelf**.
- Optional start with Windows (starts hidden in the tray).
- Optional notifications for newly listed games.
- Single-instance lock: starting ClaimShelf again focuses the existing window.
- **Automatic updates** for installed copies: checks GitHub Releases on startup and every 4 hours,
  downloads in the background, then shows **Update ready - restart to install**. Portable ZIP builds
  show **New version available** with a link to the release page instead.
- **Join our Discord** in the sidebar opens [Engerran's Software Discord](https://discord.gg/JHrJy6KCzk)
  in your default browser.

## Security and privacy

- **Everything needed is kept inside the app.** Settings, claim history, known games and encrypted
  session snapshots go into `%APPDATA%\ClaimShelf\vault.bin`. Each store also has its own browser
  profile inside `%APPDATA%\ClaimShelf\Partitions`, separate from your normal browser.
- **Encrypted at rest.** On Windows, Electron's `safeStorage` uses DPAPI, so the vault can be
  decrypted only by the same Windows user on the same PC. Writes are atomic (temp file + rename).
  If secure encryption is not available, ClaimShelf refuses to write the vault, runs in memory
  only and shows a warning.
- **Passwords are never seen or stored.** You sign in on the store's own page in a separate window.
- **Persistent local browser profiles.** With secure storage available, each store uses its own
  persistent Chromium profile in `%APPDATA%\ClaimShelf\Partitions`. This keeps sign-in cookies,
  local storage and cache between runs, so you do not have to sign in again every run and store
  security checks such as Epic captchas are less frequent. ClaimShelf also copies cookies for that
  store's own domains and local storage into the encrypted vault. If secure storage is unavailable,
  all store sessions stay in memory only. Signing out clears that store's profile and vault
  snapshot; **Clear all data** clears every profile and the vault.
- **Locked-down UI.** The main window is sandboxed with context isolation, no Node.js access and
  no remote content. The built page is served from a private `app://claimshelf` scheme with a
  strict Content Security Policy (`connect-src 'none'`), navigation and pop-ups are blocked, and
  every IPC call is checked to come from the main frame of the ClaimShelf window. The UI talks to
  the main process only through a fixed preload bridge.
- **Store windows are sandboxed too**, get a preload only for the matching store, and can open at
  most two levels of pop-up windows over HTTPS.
- **No telemetry, no analytics, no ClaimShelf account.** Store pages and giveaway images are
  loaded from the stores themselves. External game links open in your default browser and only
  after checking that they are HTTPS pages on that store's domains.

**What the vault protects:** anyone who copies `vault.bin` to another PC or Windows account cannot
read it. The local store profiles also hold sign-in data for those stores. Anyone who can use your
unlocked Windows account can still run ClaimShelf, and the saved store sessions can act as your
login on those stores. Keep your Windows account protected.

## Notes and current limits

- **Real store claims were not tested with live accounts in this build environment.** The store
  feeds, search, giveaway parsing and claim request formats follow the stores' public pages and
  requests (and the reference add-on's flows), and the app logic was tested with unit tests and a
  browser preview. The Windows executable was built but not run in this Linux environment.
  Signing in and claiming for real may need small fixes if a store changes its page or request
  format.
- Store giveaways depend on region and account. Epic may require an interactive security check;
  ClaimShelf shows the Epic window when that happens. The persistent store profiles make this less
  frequent, but a check can still appear.
- ClaimShelf only claims while it is running. A scheduled check needs the PC to be on and the app
  to be running (for example from the tray or with **Start with Windows**).
- Only one check or manual claim runs at a time. A full check can take a while for Epic, because
  each Epic claim uses a hidden browser window with a 16-minute limit.
- Prime Gaming is not supported yet (see above).
- Not affiliated with Epic Games, Valve/Steam, GOG, IndieGala or Mozilla. Store names, logos and
  artwork belong to their owners.

## Build from source

Requirements: Node.js 22 or newer with npm, and Windows 10/11 x64 for running the app. Linux was
used for the build below.

```bash
npm install
npm test                         # unit tests (Vitest)
npm run typecheck
npm run build                    # main process, preloads and renderer
npm run dev                      # browser preview at http://localhost:3000 with sample data
npm start                        # Electron app (needs a desktop session)
npm run dist:win                 # release/win-unpacked via electron-builder (x64, unsigned)
npm run setup:win                # release/ClaimShelf-<version>-win-x64-setup.exe (NSIS installer)
npm run package:win              # release/ClaimShelf-<version>-win-x64.zip
npm run release:win              # build unpacked app, setup file and portable ZIP
npm run icon                     # rebuild build/icon.png and build/icon.ico
```

- `npm run dev` serves only the UI; it uses a local mock of the desktop bridge and never touches
  real accounts. The packaged app never loads the mock.
- `electron-builder` edits the Windows executable icon and version info with `resedit` (pure
  JavaScript), and code signing is skipped, so the `dir` target does not need Wine. The NSIS
  setup file builds natively on Windows. On Linux it needs Wine, because electron-builder runs
  the temporary installer to extract the uninstaller. The setup file defaults to the current
  user and can be updated by running a newer setup file. The zip is made by
  `scripts/package-win.mjs` and contains `ClaimShelf.exe` and its runtime files.
- Automatic updates use `electron-updater` with the GitHub Releases publish config for
  `Engerran-Software/ClaimShelf`. Installed copies check on startup and every 4 hours, download in
  the background, verify the update against the SHA-512 value in `latest.yml` over HTTPS, and show
  **Update ready - restart to install**. Portable ZIP builds check `latest.yml` for a newer version
  and link to the release page instead of self-updating. ClaimShelf is not code-signed yet, so the
  updater skips the Windows publisher signature check for now; remove that override once releases
  are code-signed. Publish the NSIS setup file, its `.blockmap` file and `latest.yml` together in
  each GitHub release.
- The packaged app's `resources` folder includes `LICENSE`, `NOTICE`, `README.md` and the font
  licenses from `licenses/`.

### Project layout

```text
src/
  shared/       types, store metadata and validation, schedule math, CSV, formatting
  main/         Electron main process: vault, DPAPI cipher, session snapshots, store adapters,
                Epic claim window, AppController, IPC and window setup
  preloads/     guarded bridges for the UI, store windows and the Epic claim window, plus the
                $0 checkout total check
  renderer/     React UI: Overview, Free games, Claimed, Stores, Settings
scripts/        build-main.mjs, make-icon.mjs, package-win.mjs
tests/          Vitest tests for store parsing/validation, Epic order totals, profile partitions,
                schedule and CSV logic
```

## Community and support

- Questions, ideas, and feature requests: [GitHub Discussions](https://github.com/Engerran-Software/ClaimShelf/discussions)
- Bug reports: [GitHub Issues](https://github.com/Engerran-Software/ClaimShelf/issues)
- Chat and help from other users: [Engerran's Software Discord](https://discord.gg/JHrJy6KCzk)

## Credits and license

ClaimShelf is free software under the **GNU General Public License v3.0 only** (`GPL-3.0-only`);
see [LICENSE](LICENSE). It was inspired by the flows and labeling of
[spin311/epic-free-games-claim](https://github.com/spin311/epic-free-games-claim) (the Free Game
Claimer add-on, GPL-3.0). See [NOTICE](NOTICE) for credits and third-party components, including
the bundled Fraunces and Manrope fonts under the SIL Open Font License 1.1.
