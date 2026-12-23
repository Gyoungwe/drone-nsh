# Drone NSH (`drone-nsh`)

Native desktop frontend shell for **[Drone](https://github.com/Gyoungwe/Drone)** — an AI-assisted scientific research workbench built on [NSH](https://github.com/longbridge/nsh) (native AppKit / Win32 UI + QuickJS) and a hardened Rust native extension (`drone-host-nshm`), with **zero Electron / Chromium overhead**.

> **中文简介**：`drone-nsh` 是 [Drone](https://github.com/Gyoungwe/Drone) 科研工作台的原生桌面前端壳，基于 NSH 原生 UI 框架与加固 Rust 原生扩展（`drone-host-nshm`）构建，面向 macOS 与 Windows 提供低内存占用、零 Chromium 依赖的本地桌面体验。

## Relationship to `Gyoungwe/Drone`

- **`Gyoungwe/Drone`** is the main repository containing the scientific research backend, Node.js `nsh-host` stdio JSON-RPC host, agent harness, skills, release workflows, and packaging scripts.
- **`Gyoungwe/drone-nsh`** (this repository) provides the native desktop shell (`src/`) and Rust native extension (`ext/drone-host-nshm`) that spawns and communicates with the Drone host over a private, bounded stdio NDJSON pipe.

## Architecture & Security Model

All host launch policy and cryptographic verification live in Rust (`ext/drone-host-nshm/src/launcher.rs` and `ext/drone-host-nshm/src/host_pipe.rs`), keeping the JS UI layer free of generic process-execution capabilities (`nsh.json` intentionally omits `process.execute`):

1. **Portable Bundle Resolution**:
   - **macOS (`.app`)**: resolves `<exe>/../Resources/runtime/node` and `<exe>/../Resources/host/nsh-host.mjs`.
   - **Windows (portable directory)**: resolves `<exe_dir>/resources/runtime/node.exe` and `<exe_dir>/resources/host/nsh-host.mjs`.
   - **Development fallback**: strictly gated to `cfg!(debug_assertions)` builds; release builds are fail-closed and never fall back to source-tree execution.
2. **Pre-spawn SHA-256 Verification (Fail-Closed)**:
   - Before spawning the host process in packaged/release mode, the Rust launcher verifies `nsh-host.mjs` is a regular, non-symlink file within bounded size limits, computes its streaming SHA-256 digest with `sha2`, and performs a constant-time comparison against the compile-time pinned `DRONE_NSH_HOST_SHA256` (as well as `host-manifest.json`'s `entrySha256` when present).
   - Missing, malformed, symlinked, or mismatched host entries are rejected before `spawn()`.
3. **Minimal Environment Allowlist**:
   - The child environment is cleared (`env_clear()`) before applying a strict per-OS allowlist (`HOME`, `LANG`, `LC_ALL`, `TMPDIR` + safe `PATH` on Unix/macOS; `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `TEMP`, `TMP`, `SystemRoot`, `ComSpec`, `HOMEDRIVE`, `HOMEPATH`, `PATHEXT` + safe `PATH` on Windows), blocking environment injection vectors such as `NODE_OPTIONS`, `LD_PRELOAD`, and `DYLD_INSERT_LIBRARIES`.
4. **Native OS Integration (`drone-host-nshm`)**:
   - `0600` atomic secret file I/O (zero macOS Keychain prompts) and native PDF page rasterization (`PdfNative`).

## Local Build & Verification

Prerequisites:
- [NSH CLI](https://github.com/longbridge/nsh) `v0.11.0 (02c8f4f)`: matching `nsh-core = "0.11.0"` in `ext/drone-host-nshm/Cargo.toml` (CI installs it from the official `longbridge/nsh` release pinned in `.github/workflows/ci.yml`)
- Rust toolchain (Edition 2024)

Run the full verification suite:

```bash
# 1. Rust native extension unit tests (launcher SHA-256, portable layout, env allowlist, OS integration)
cargo test --manifest-path ext/drone-host-nshm/Cargo.toml

# 2. NSH typecheck and native module check
#    (a fresh checkout seeds .nsh/ with a lockfile that keeps a single nsh-core at the toolchain version)
node scripts/seed-nsh-cargo-lock.mjs
nsh check

# 3. Full NSH test suite
nsh test
```

## Security & Code Signing Transparency

- Please review [SECURITY.md](./SECURITY.md) for vulnerability disclosure guidelines and security boundaries.
- Release builds are produced transparently from public GitHub Actions workflows in [`Gyoungwe/Drone`](https://github.com/Gyoungwe/Drone) with published `SHA256SUMS` manifests, aligned with [SignPath Foundation](https://signpath.org/) open-source code signing transparency requirements.

## License

This project is licensed under the [MIT License](./LICENSE) (`Copyright (c) 2026 Gyoungwe`).
