# Desktop installers (Windows, macOS, Linux)

The desktop app is the same offline toolkit as the phone apps, packaged with Electron. It needs no internet connection, no account and no server.

| OS | Installer | Notes |
|---|---|---|
| Windows 10/11 (x64, ARM64) | `I-despise-pdf-<ver>-windows-<arch>-setup.exe` | Lets you pick the install folder; adds Start-menu and desktop shortcuts; uninstall from Settings › Apps |
| macOS 11+ (Intel and Apple Silicon) | `I-despise-pdf-<ver>-macos-universal.dmg` | Drag I-despise-pdf to Applications |
| Linux (x64, ARM64) | `I-despise-pdf-<ver>-linux-<arch>.AppImage` | Portable: `chmod +x` and run, no install needed |
| Debian / Ubuntu / Mint | `I-despise-pdf-<ver>-linux-<arch>.deb` | `sudo apt install ./I-despise-pdf-*.deb` |

## Where to download

- **Every push:** GitHub › Actions › *Desktop installers* › latest run › *Artifacts*.
- **Releases:** tag a version (`git tag v1.0.0 && git push origin v1.0.0`). The workflow then publishes a GitHub Release with every installer attached.

## First launch on unsigned builds

Until you add code-signing certificates, the operating system warns on first launch:

- **Windows:** "Windows protected your PC" › *More info* › *Run anyway*.
- **macOS:** right-click (or Control-click) I-despise-pdf in Applications › *Open* › *Open*. Without a Developer ID certificate, macOS may say the app "is damaged". If so, run `xattr -dr com.apple.quarantine /Applications/I-despise-pdf.app` once.
- **Linux:** no warning.

## Code signing (optional, removes the warnings)

Add these repository secrets and the workflow signs automatically:

| Secret | Purpose |
|---|---|
| `MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD` | "Developer ID Application" certificate, exported as .p12 then base64-encoded |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarization with Apple (same developer account as the iOS app) |
| `WIN_CERT_PFX_BASE64`, `WIN_CERT_PASSWORD` | Windows code-signing certificate (.pfx). Azure Trusted Signing or an OV/EV certificate from a CA |

## Security design

- The window loads only the app's own files, from a private `app://` origin. It cannot navigate elsewhere, and external links open in your browser.
- **Offline is enforced:** every network request that isn't for the app's own files is cancelled in the main process, on top of the page's Content-Security-Policy.
- The page runs sandboxed with context isolation and no Node.js. The only bridge to the computer is a native *Save as…* dialog.
- Only the app's own page may ask for the camera or microphone (the recorder, webcam photo and QR scanner tools), and only when you start one. The screen recorder shows a native list of screens and windows to choose from. Every other permission (location, notifications, clipboard reading, USB, MIDI…) is always denied. There is no auto-updater and no telemetry.
- Electron fuses are hardened: no `RunAsNode`, no `NODE_OPTIONS` or `--inspect`, and the app archive is integrity-checked and must be loaded from it.

## Build locally

```bash
npm ci && npm run build        # web app (repo root)
cd desktop && npm ci
npm start                      # run without packaging
npm run dist:linux             # or dist:win / dist:mac (each on its own OS)
```

Output goes to `desktop/release/`. Windows installers must be built on Windows, and the macOS dmg on a Mac. The CI workflow does both.
