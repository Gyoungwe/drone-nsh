# Security Policy

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Report security issues privately via GitHub's [private vulnerability reporting](https://github.com/Gyoungwe/drone-nsh/security/advisories/new) (or through the main repository [`Gyoungwe/Drone`](https://github.com/Gyoungwe/Drone/security/advisories/new)).

You can expect an initial response within a few days. Once confirmed, we will coordinate a fix and credit you in the release notes if you wish.

## Security Boundaries & Design Guarantees

`drone-nsh` is the native desktop shell for Drone and enforces the following trust boundaries:

1. **Private, Bounded Local Stdio Pipe (`HostPipe`)**:
   - Communication between the native shell and the local Drone Node.js host uses a private, newline-delimited JSON (NDJSON) stdio pipe with strict per-frame size limits (8 MiB read / 1 MiB write) and process-group teardown on close.
   - No local HTTP/WebSocket port is opened by the launcher for desktop IPC, and `nsh.json` does **not** grant generic `process.execute` capability to the JS layer.
2. **Pre-spawn SHA-256 Verification (Fail-Closed)**:
   - In packaged and release builds, `ext/drone-host-nshm/src/launcher.rs` rejects symlinked or non-regular host entry files, computes a bounded streaming SHA-256 digest of `nsh-host.mjs`, and performs constant-time comparison against the compile-time pinned `DRONE_NSH_HOST_SHA256` and `host-manifest.json` (`entrySha256`) before spawning Node.
   - Release builds never fall back to development/source-tree execution.
3. **Environment Isolation**:
   - Child host processes are spawned with `env_clear()` and a strict per-platform environment allowlist, stripping injection variables such as `NODE_OPTIONS`, `LD_PRELOAD`, and `DYLD_INSERT_LIBRARIES`.
4. **Local Secret Storage (Zero Keychain Prompts)**:
   - Credentials and OAuth tokens are stored locally using `0600` atomic file writes under user-private directories (avoiding macOS Keychain prompts) and are never bundled into releases or logged to the UI.
   - When submitting bug reports, please redact API keys, OAuth tokens, and personal data from logs or screenshots.

If you identify a bypass of the pre-spawn SHA-256 check, symlink/path traversal in native modules, environment-variable smuggling, or credential leakage into logs/UI, it is in scope and we welcome your report.
