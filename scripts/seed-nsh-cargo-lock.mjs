#!/usr/bin/env node
/**
 * Seeds nsh's generated Rust workspaces with a committed Cargo.lock before the
 * first `nsh check` / `nsh test` in a fresh checkout.
 *
 * Why: nsh-icon 0.2.5 asks for `nsh-core >=0.7` / `nsh-engine >=0.7`. The pinned nsh CLI
 * (official release `v0.11.0`, commit `02c8f4f`) links crates.io `nsh-*` `0.11.0` and rewrites
 * app/nshm crates' `nsh-core` constraints to `=0.11.0`. Cargo keeps the versions an existing
 * lockfile names, so this seed (the cold resolve of the pinned CLI, every `nsh-*` crate at
 * `0.11.0`) keeps CI and fresh checkouts on one `nsh-core` even if crates.io publishes a newer
 * semver-incompatible release later.
 * Regenerate it whenever the nsh toolchain pin changes: delete `.nsh/`, run `nsh check`
 * without this script, then copy `.nsh/rust-describe/Cargo.lock` to `scripts/nsh-cargo-seed.lock`.
 *
 * A workspace that already has a Cargo.lock is left alone.
 * Usage: node scripts/seed-nsh-cargo-lock.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SEED = path.join(__dirname, "nsh-cargo-seed.lock");
const WORKSPACES = [".nsh/rust-describe", ".nsh/rust"];

for (const ws of WORKSPACES) {
  const lock = path.join(ROOT, ws, "Cargo.lock");
  if (fs.existsSync(lock)) {
    console.log(`kept ${ws}/Cargo.lock`);
    continue;
  }
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.copyFileSync(SEED, lock);
  console.log(`seeded ${ws}/Cargo.lock`);
}
