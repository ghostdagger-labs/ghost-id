# GhostID Tauri + Vue workbench

This private example is a deliberately thin Tauri 2 shell around the public GhostID packages. It starts with a dedicated configuration window. Opening Ledger Desk creates a separate, production-style application window that contains no workbench controls and initializes the real IndexedDB vault, Kaspa WASM adapter, Argon2 worker, and core flow controllers for create, restore, unlock, share, join, and management. Pairing Lab and Gallery likewise open in their own windows; Pairing Lab runs two isolated, durable device vaults side by side, while Gallery provides deterministic access to individual documented states with published BIP-39 fixtures.

The Vue package remains CSS-free. This example imports `@ghostid/theme-orrery/theme.css`, which bundles both the Ghost foundation/palette and the Orrery theme. The Theme selector chooses Ghost or Orrery independently of light/dark appearance. Ghost uses the existing Lucide adapter; Orrery uses Lucide `0.460.0` through application-owned slots. Neither theme couples icons to `@ghostid/vue`. The native Tauri title bar is the only window chrome; the example does not draw a second simulated status/title bar. The configuration window remains open while example windows run, so settings can be changed and another independently configured window can be launched at any time. After unlock, the Ledger Desk Preferences button—or <kbd>Command</kbd>+<kbd>,</kbd> on macOS / <kbd>Control</kbd>+<kbd>,</kbd> elsewhere—brings that separate configuration window forward. Place verification is the default; Type remains available for applications that choose it.

The macOS acceptance command launches the compiled app twice with an opt-in, fixed-vocabulary test channel. GhostID still runs entirely in the packaged TypeScript/browser layer: the first launch creates a real identity, and the second proves stable-origin IndexedDB persistence, real Argon2 unlock and same-seed restore, Kaspa WASM profile integrity, management writes, provider remounting, WebRTC DataChannel support, camera-denial mapping without microphone access, the permanent paste path, and secret-safe UI diagnostics. A renderer guard and the host runner scan known acceptance canaries across console arguments, stdout, and stderr before success is accepted. The Rust host only selects a stage and prints sanitized pass/fail check names.

From the repository root, run `bun run dev:stack` for a complete interactive native session with the local signaling/coturn stack, or `bun run dev:stack:forced-turn` to require relay candidates. The launcher waits for healthy services, starts Tauri, and removes its containers when Tauri exits. It refuses to replace an existing `ghostid-local` Compose project so separately managed containers are preserved. Live packages is the default experience; choose Pairing Lab to exercise a complete two-device transfer. Select Local direct or Local forced TURN to match the command before opening Ledger Desk.

The example gives successful Connecting, Transferring, and Receiving states a 2.4-second minimum presentation window so their progress and security-stage copy remain legible even on a fast local connection. This smoothing is presentation-only: protocol work, durable import acknowledgement, and teardown continue immediately, while cancellation and failure states bypass the delay.

To run only the workbench, use the root `bun run dev` command for the browser or `bun run dev:tauri` for native macOS. These entry points build the workspace packages before starting the example. Start the local signaling/coturn stack separately before testing device linking.

The endpoint control includes Local direct (`iceTransportPolicy: "all"`), Local forced TURN (`"relay"`), and Custom presets. The two local presets intentionally use the same loopback URL; the forced-TURN choice describes the policy expected from the relay started with the forced-relay Compose overlay. The production CSP permits only bundled resources plus the exact loopback relay and ICE hosts; it contains no scheme-wide STUN/TURN grant. To test a remote relay, add its exact HTTPS/WSS and STUN/TURN source expressions to `src-tauri/tauri.conf.json` before building. TURN credentials are obtained per authorized session from the relay ICE endpoint; no static TURN password belongs in client configuration.

Outbound device links are rendered locally as deterministic SVG QR codes with the pinned, zero-dependency `uqr` encoder. QR scanning uses the web-standard camera API, prefers `BarcodeDetector`, and falls back to the bundled `jsQR` decoder for WebViews without native QR support. It requests no microphone and stops tracks on success, failure, cancellation, or teardown. Pasting the identical `ghostid://` value is always available.

## Orrery preview

Choose **Orrery** in configuration before opening the gallery, Ledger Desk, or pairing lab.
Press **Alt+T** inside an experience window to open appearance controls and switch the theme
or light/dark scheme without restarting the current flow. Theme selection travels in the
`themeName=ghost|orrery` URL parameter; `theme=light|dark` retains its existing meaning.
Terminology uses the selected theme by default and can still be overridden in App configuration.
See [the Orrery package guide](../../packages/theme-orrery/README.md) for the icon-slot recipe,
font provenance, and exact-palette contrast limitations.

## Experience integration

`LivePanel.vue` owns Ledger Desk's workspace, full-page experience placement, and management dialog. Its state describes application surfaces and requested intents. `BrandedExperience.vue` supplies application icon slots to the public `GhostIdExperience`; there is no application-owned GhostID screen switch. The standard management UI supplies Link device. Opening Switch identity leaves the current session unlocked until a different identity is selected; cancelling the picker returns to the workspace.

The dialog owns Escape/backdrop dismissal, focus trapping, and restoration. Its experience can close and reopen without disposing the client. `LiveRuntimeCoordinator` owns client replacement/disposal, so these providers set `disposeOnUnmount=false`. Pairing Lab uses one experience per pane and a separate client for each durable device scope. It preserves copy-based pairing-link handoff, presentation smoothing decorators, and sanitized diagnostics. A handed-off link prefills the new keyed join instance without connecting automatically. Gallery still uses standalone screens for visual inspection.

Client construction uses public package exports and the configured word count. Only pairing presentation needs custom flow factories. Changes to runtime configuration replace clients; presentation settings remain reactive. See the [Vue guide](../../packages/vue/README.md) for standard integration, outcomes, and custom markup, and [ADR 0004](../../docs/adr/0004-identity-experience-ownership.md) for the ownership boundary.
