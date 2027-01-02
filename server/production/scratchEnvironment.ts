import { join } from 'node:path'

// The shell and its child tools must agree on one disposable writable directory.
// Keep login, PATH, package credentials and existing dependency resolution intact.
// Never put these caches inside the proposed change or reuse them across roles.
export function scratchEnvironment(root: string): Record<string, string> {
  const cache = (tool: string) => join(root, 'cache', tool)
  return {
    TMPDIR: root,
    TMP: root,
    TEMP: root,
    GIT_OPTIONAL_LOCKS: '0',
    // pnpm 12 takes its operation lock in /tmp even with TMPDIR and a
    // private store. mkdtemp gives each worker an owner-only runtime root.
    XDG_RUNTIME_DIR: root,
    pnpm_config_store_dir: cache('pnpm-store'),
    XDG_CACHE_HOME: join(root, 'cache'),
    NODE_COMPILE_CACHE: cache('node'),
    npm_config_cache: cache('npm'),
    YARN_CACHE_FOLDER: cache('yarn'),
    PIP_CACHE_DIR: cache('pip'),
    UV_CACHE_DIR: cache('uv'),
    PYTHONPYCACHEPREFIX: cache('pycache'),
    GOCACHE: cache('go-build'),
    GRADLE_USER_HOME: cache('gradle'),
    CARGO_TARGET_DIR: cache('cargo-target'),
    CLANG_MODULE_CACHE_PATH: cache('clang'),
    SWIFTPM_MODULECACHE_OVERRIDE: cache('swift'),
    DOTNET_CLI_HOME: cache('dotnet'),
    BUN_INSTALL_CACHE_DIR: cache('bun'),
  }
}
