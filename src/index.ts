import { $ } from 'bun'
import * as fs from 'node:fs/promises'
import { homedir } from 'node:os'

const PRISMA_ENGINES = [
  'introspection-engine',
  'migration-engine',
  'query-engine',
  'prisma-fmt',
] as const

const DESTINATIONS = [
  'node_modules/@prisma/cli',
  'node_modules/@prisma/sdk',
] as const

const RETRY_ATTEMPTS = 3
const RETRY_DELAY_MS = 2000
const BUILD_TIMEOUT_MS = 10 * 60 * 1000 // 10 minutes

const args = process.argv.slice(2)
const forceRebuild = args.includes('--force-rebuild')

;(async function main(): Promise<void> {
  let enginePath: string | null = null

  try {
    const enginesCacheDir = `${homedir()}/.local/share/prisma-engines`
    await fs.mkdir(enginesCacheDir, { recursive: true })

    const version = await getPrismaVersion()
    if (!version) {
      process.exit(0)
    }

    console.log(`Setting up Prisma engines for version ${version}`)
    if (forceRebuild) {
      console.log('Force rebuild flag detected, skipping cache...')
    }

    enginePath = `${enginesCacheDir}/${version}`

    if (!forceRebuild && (await enginesExist(enginePath))) {
      console.log('Using cached engine binaries')

      // Validate cached engines are executable
      if (await validateCachedEngines(enginePath)) {
        await copyEngines(enginePath)
        console.log('✓ Engines setup complete')
        process.exit(0)
      } else {
        console.log('Cached engines failed validation, rebuilding...')
        await fs.rm(enginePath, { recursive: true, force: true })
      }
    }

    console.log('Checking for cargo installation...')
    const cargoAvailable = await checkCargoAvailable()

    if (!cargoAvailable) {
      console.error('✗ Cargo is not installed or not available in PATH')
      console.error('\nTo install Cargo (Rust toolchain), run:')
      console.error(
        "  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
      )
      console.error('\nOr visit: https://rustup.rs/')
      console.error('\nCannot build Prisma engines without Cargo')
      process.exit(1)
    }

    console.log('✓ Cargo is available')
    await buildEngines(enginePath, version)

    try {
      await verifyBuild(enginePath)
      console.log('✓ Build verification successful')
    } catch (error) {
      console.error('✗ Build verification failed')
      // Clean up failed build
      await fs.rm(enginePath, { recursive: true, force: true })
      throw error
    }

    await copyEngines(enginePath)
    console.log('✓ Engines built and setup complete')
    process.exit(0)
  } catch (error) {
    console.error('✗ Failed to setup Prisma engines:')

    if (error instanceof Error) {
      console.error(error.message)

      if (error.stack) {
        console.error('\nStack trace:')
        console.error(error.stack)
      }
    } else {
      console.error(String(error))
    }

    // Cleanup partial build on failure
    if (enginePath) {
      try {
        console.log('\nCleaning up partial build...')
        await fs.rm(enginePath, { recursive: true, force: true })
        console.log('✓ Cleanup complete')
      } catch (cleanupError) {
        console.error('✗ Cleanup failed:', cleanupError)
      }
    }

    process.exit(1)
  }
})()

async function checkCargoAvailable(): Promise<boolean> {
  try {
    await $`cargo --version`.quiet()
    return true
  } catch (error) {
    return false
  }
}

async function copyEngines(sourcePath: string): Promise<void> {
  console.log('Copying engine binaries...')
  const copyPromises: Promise<void>[] = []

  for (const dest of DESTINATIONS) {
    try {
      await fs.access(dest)
    } catch {
      throw new Error(
        `Destination directory does not exist: ${dest}. Have you run 'bun install'?`
      )
    }

    for (const engine of PRISMA_ENGINES) {
      const source = `${sourcePath}/target/release/${engine}`
      const target = `${dest}/${engine}-linux-nixos`

      copyPromises.push(
        (async () => {
          try {
            if (!(await Bun.file(source).exists())) {
              throw new Error(`Source binary not found: ${source}`)
            }

            await $`cp ${source} ${target}`
            await $`chmod +x ${target}`

            console.log(`  ✓ Copied ${engine} to ${dest}`)
          } catch (error) {
            const errorMessage =
              error instanceof Error ? error.message : String(error)
            throw new Error(
              `Failed to copy ${engine} to ${dest}: ${errorMessage}`
            )
          }
        })()
      )
    }
  }

  await Promise.allSettled(copyPromises)
  console.log('✓ All engines copied successfully')
}

async function verifyBuild(buildPath: string): Promise<void> {
  console.log('Verifying build outputs...')

  for (const binary of PRISMA_ENGINES) {
    const binaryPath = `${buildPath}/target/release/${binary}`

    if (!(await Bun.file(binaryPath).exists())) {
      throw new Error(`Missing required binary: ${binary}`)
    }

    try {
      await fs.access(binaryPath, fs.constants.X_OK)
    } catch {
      throw new Error(`Binary is not executable: ${binary}`)
    }

    console.log(`  ✓ Verified ${binary}`)
  }
}

async function validateCachedEngines(enginePath: string): Promise<boolean> {
  console.log('Validating cached engines...')

  try {
    for (const binary of PRISMA_ENGINES) {
      const binaryPath = `${enginePath}/target/release/${binary}`

      if (!(await Bun.file(binaryPath).exists())) {
        console.log(`  ✗ Missing: ${binary}`)
        return false
      }

      try {
        await fs.access(binaryPath, fs.constants.X_OK)
      } catch {
        console.log(`  ✗ Not executable: ${binary}`)
        return false
      }

      const stats = await fs.stat(binaryPath)
      if (stats.size < 1024 * 1024) {
        console.log(`  ✗ File too small (possibly corrupt): ${binary}`)
        return false
      }

      console.log(`  ✓ ${binary}`)
    }

    console.log('✓ All cached engines validated')
    return true
  } catch (error) {
    console.log('✗ Cache validation failed:', error)
    return false
  }
}

type PrismaPackageJson = {
  version?: string
  [key: string]: unknown
}

async function getPrismaVersion(): Promise<string | null> {
  const packageFile = Bun.file('./node_modules/prisma/package.json')

  if (!(await packageFile.exists())) {
    console.log('Prisma not installed, skipping engine setup')
    return null
  }

  const packageJson = (await packageFile.json()) as PrismaPackageJson

  if (!packageJson.version) {
    console.error('Could not determine Prisma version from package.json')
    return null
  }

  return packageJson.version
}

async function enginesExist(enginePath: string): Promise<boolean> {
  const queryEnginePath = `${enginePath}/target/release/query-engine`
  return await Bun.file(queryEnginePath).exists()
}

async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  operationName: string,
  attempts: number = RETRY_ATTEMPTS
): Promise<T> {
  let lastError: Error | unknown

  for (let i = 0; i < attempts; i++) {
    try {
      if (i > 0) {
        console.log(
          `Retry attempt ${i + 1}/${attempts} for ${operationName}...`
        )
      }
      return await operation()
    } catch (error) {
      lastError = error
      if (i < attempts - 1) {
        const delay = RETRY_DELAY_MS * Math.pow(2, i) // Exponential backoff
        console.log(`${operationName} failed, retrying in ${delay}ms...`)
        await new Promise((resolve) => setTimeout(resolve, delay))
      }
    }
  }

  throw new Error(
    `${operationName} failed after ${attempts} attempts: ${lastError}`
  )
}

async function buildEngines(
  enginePath: string,
  version: string
): Promise<void> {
  console.log(`Building Prisma engines v${version} from source...`)
  console.log('This may take several minutes...')

  // Clone with retry logic
  await retryWithBackoff(
    async () => {
      console.log('Cloning Prisma engines repository...')
      await $`git clone --depth 1 --branch ${version} https://github.com/prisma/prisma-engines ${enginePath}`
      console.log('✓ Repository cloned successfully')
    },
    'Git clone',
    RETRY_ATTEMPTS
  )

  // Build with timeout and better error handling
  console.log('Building engines (this will take 10-20 minutes)...')
  console.log('Progress: Running cargo build --release')

  try {
    const buildProcess = $`cargo build --release`.cwd(enginePath)

    // Set up timeout
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(
          new Error(
            `Build timed out after ${BUILD_TIMEOUT_MS / 1000 / 60} minutes`
          )
        )
      }, BUILD_TIMEOUT_MS)
    })

    // Race between build and timeout
    await Promise.race([buildProcess, timeoutPromise])

    console.log('✓ Build completed successfully')
  } catch (error) {
    console.error('✗ Cargo build failed')

    if (error instanceof Error) {
      console.error('\nBuild error details:')
      console.error(error.message)

      console.error('\nPossible issues:')
      console.error('  - Insufficient disk space')
      console.error('  - Missing system dependencies')
      console.error('  - Network issues during dependency download')
      console.error('  - Incompatible Rust version')
      console.error('\nTry running: cargo build --release manually in:')
      console.error(`  ${enginePath}`)
    }

    throw error
  }
}
