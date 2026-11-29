// Typechecks the web app's tests that import the Sync client straight from sync/ (`*.sync-client.test.ts`), with
// app/web/tsconfig.sync-client-tests.json. The web app's own typecheck leaves them out (app/web/tsconfig.json), so it
// passes where the checkout has no sync/, as the public repository doesn't. Where sync/ is here, they're checked too,
// and Vitest runs them (app/web/vite.config.ts).
//
// Usage, from app/web (its `typecheck` script): node ../../build_tools/webapp/papeliz-webapp-typecheck-sync-client-tests.mjs
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const webappDirectory = path.join(repositoryRootDirectory, 'app', 'web')
const syncClientEngineCoreFile = path.join(repositoryRootDirectory, 'sync', 'papeliz-sync-client', 'src', 'papeliz-sync-engine-core.ts')
const syncClientTestsTypeScriptConfigFile = path.join(webappDirectory, 'tsconfig.sync-client-tests.json')

if (!existsSync(syncClientEngineCoreFile)) {
  console.log('No sync/ in this checkout: the tests that import the Sync client are left out.')
  process.exit(0)
}

// The web app's own TypeScript, run by Node itself, so no shell or .cmd file is needed on Windows.
const typeScriptCompilerFile = createRequire(path.join(webappDirectory, 'package.json')).resolve('typescript/bin/tsc')
const typeCheckResult = spawnSync(process.execPath, [typeScriptCompilerFile, '--noEmit', '-p', syncClientTestsTypeScriptConfigFile], {
  cwd: webappDirectory,
  stdio: 'inherit',
})
process.exit(typeCheckResult.status ?? 1)
