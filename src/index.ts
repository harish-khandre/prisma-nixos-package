import { $ } from 'bun'
import * as fs from 'node:fs/promises'

async function main() {
  const lib = `${process.env.HOME || '~'}/.local/share/prisma-engines`
  const doesLibExist = await fs
    .stat(lib)
    .then(() => true)
    .catch(() => false)
  if (!doesLibExist) {
    await fs.mkdir(lib, { recursive: true })
  }

  const installedPackage = Bun.file('./node_modules/prisma/package.json')
  if (!installedPackage.exists()) {
    process.exit(0)
  }

  const prismaPackage = await installedPackage.json()
  const exactVersion = prismaPackage.version
  if (!exactVersion) {
    process.exit(0)
  }

  const existingFilePath = `${lib}/${exactVersion}`

  if (await Bun.file(existingFilePath).exists()) {
    await $`
cp ${existingFilePath}/target/release/introspection-engine node_modules/@prisma/cli/introspection-engine-linux-nixos
cp ${existingFilePath}/target/release/migration-engine node_modules/@prisma/cli/migration-engine-linux-nixos
cp ${existingFilePath}/target/release/query-engine node_modules/@prisma/cli/query-engine-linux-nixos
cp ${existingFilePath}/target/release/prisma-fmt node_modules/@prisma/cli/prisma-fmt-linux-nixos

cp ${existingFilePath}/target/release/introspection-engine node_modules/@prisma/sdk/introspection-engine-linux-nixos
cp ${existingFilePath}/target/release/migration-engine node_modules/@prisma/sdk/migration-engine-linux-nixos
cp ${existingFilePath}/target/release/query-engine node_modules/@prisma/sdk/query-engine-linux-nixos
cp ${existingFilePath}/target/release/prisma-fmt node_modules/@prisma/sdk/prisma-fmt-linux-nixos
    `
    process.exit(0)
  }
  await $`git clone --depth 1 --branch ${exactVersion} https://github.com/prisma/prisma-engines ${lib}/${exactVersion}`

  await $`cargo build --release`.cwd(`${lib}/${exactVersion}`)
  await `
  cp ${existingFilePath}/target/release/introspection-engine node_modules/@prisma/cli/introspection-engine-linux-nixos
cp ${existingFilePath}/target/release/migration-engine node_modules/@prisma/cli/migration-engine-linux-nixos
cp ${existingFilePath}/target/release/query-engine node_modules/@prisma/cli/query-engine-linux-nixos
cp ${existingFilePath}/target/release/prisma-fmt node_modules/@prisma/cli/prisma-fmt-linux-nixos

cp ${existingFilePath}/target/release/introspection-engine node_modules/@prisma/sdk/introspection-engine-linux-nixos
cp ${existingFilePath}/target/release/migration-engine node_modules/@prisma/sdk/migration-engine-linux-nixos
cp ${existingFilePath}/target/release/query-engine node_modules/@prisma/sdk/query-engine-linux-nixos
cp ${existingFilePath}/target/release/prisma-fmt node_modules/@prisma/sdk/prisma-fmt-linux-nixos
  `
}

// get the prisma version from package.json
// check if we have same version of the prisma in $HOME/.prisma engine if we do then copy them to procces.cwd() if not then
// get the binaries from prisma
// inject them into node modules based on the github issue (it has older versions folder, get new one)

//  solution :
// git clone git clone --depth 1 https://github.com/prisma/prisma-engines/
// cd prisma-engines
// source .envrc # idk if needed
// cargo build --release
// cd ..

// cp prisma-engines/target/release/introspection-engine node_modules/@prisma/cli/introspection-engine-linux-nixos
// cp prisma-engines/target/release/migration-engine node_modules/@prisma/cli/migration-engine-linux-nixos
// cp prisma-engines/target/release/query-engine node_modules/@prisma/cli/query-engine-linux-nixos
// cp prisma-engines/target/release/prisma-fmt node_modules/@prisma/cli/prisma-fmt-linux-nixos

// cp prisma-engines/target/release/introspection-engine node_modules/@prisma/sdk/introspection-engine-linux-nixos
// cp prisma-engines/target/release/migration-engine node_modules/@prisma/sdk/migration-engine-linux-nixos
// cp prisma-engines/target/release/query-engine node_modules/@prisma/sdk/query-engine-linux-nixos
// cp prisma-engines/target/release/prisma-fmt node_modules/@prisma/sdk/prisma-fmt-linux-nixos
