# Prisma Engines Setup for NixOS

Builds and caches Prisma engine binaries from source for NixOS compatibility.

## What It Does

Prisma's pre-built binaries don't work on NixOS. This script:

- Builds Prisma engines from source using Cargo
- Caches them at `~/.local/share/prisma-engines/{version}`
- Copies engines to your `node_modules` directories
- Validates cached engines before reuse

## Requirements

- Bun runtime
- Git
- Cargo (Rust toolchain)
