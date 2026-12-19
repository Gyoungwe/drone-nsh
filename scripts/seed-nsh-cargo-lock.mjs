#!/usr/bin/env node
/**
 * Seeds nsh's generated Rust workspaces with a committed Cargo.lock before the
 * first `nsh check` / `nsh test` in a fresh checkout.
 *
 * Why: nsh-icon 0.2.5 asks for `nsh-core >=0.7`, so a cold resolve picks
 * nsh-core 0.10.x next to the 0.9.0 that nsh CLI 0.9.0 and drone-host-nshm use,
 * and the generated describe crate fails to compile (two `Registry` types).
 * Cargo keeps the versions an existing lockfile names, so a seed that locks
 * nsh-core 0.9.0 makes the cold resolve match the cached one.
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
  console.log(`seeded ${ws}/Cargo.lock (nsh-core 0.9.0)`);
}
