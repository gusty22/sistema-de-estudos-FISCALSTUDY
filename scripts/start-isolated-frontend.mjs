import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const frontend = fileURLToPath(new URL('../frontend/', import.meta.url));
const requireFrontend = createRequire(new URL('../frontend/package.json', import.meta.url));

/** Keep the normal Vite config; override only this isolated process's listener and API target. */
export async function startIsolatedFrontend({ backendPort = 18080, uiPort = 15173, dependenciesDir, cacheDir } = {}) {
  if (!Number.isInteger(backendPort) || backendPort < 1024 || backendPort > 65535) {
    throw new Error('backendPort must be an integer between 1024 and 65535');
  }
  if (!Number.isInteger(uiPort) || uiPort < 0 || uiPort > 65535) {
    throw new Error('uiPort must be an integer between 0 and 65535');
  }
  const resolver = dependenciesDir ? createRequire(join(resolve(dependenciesDir), 'package.json')) : requireFrontend;
  const { createServer } = await import(pathToFileURL(resolver.resolve('vite')).href);
  const externalConfig = dependenciesDir ? {
    configFile: false,
    plugins: [(await import(pathToFileURL(resolver.resolve('@vitejs/plugin-react')).href)).default()],
    resolve: { alias: ['react', 'react-dom', 'lucide-react'].map(name => ({
      find: name, replacement: join(resolve(dependenciesDir), 'node_modules', name),
    })) },
  } : { configLoader: 'runner' };
  const server = await createServer({
    root: frontend,
    ...externalConfig,
    cacheDir: cacheDir ?? await mkdtemp(join(tmpdir(), 'fiscalstudy-vite-')),
    server: {
      host: '127.0.0.1', port: uiPort, strictPort: true,
      proxy: { '/api': { target: `http://127.0.0.1:${backendPort}`, changeOrigin: true } },
    },
  });
  try {
    await server.listen();
    return server;
  } catch (error) {
    await server.close();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const server = await startIsolatedFrontend({
      backendPort: Number(process.argv[2] ?? 18080),
      uiPort: Number(process.argv[3] ?? 15173),
      dependenciesDir: process.argv[4] || undefined,
      cacheDir: process.argv[5] || undefined,
    });
    console.log(`Isolated API: ${server.config.server.proxy['/api'].target}`);
    server.printUrls();
    // The owning supervisor closes stdin to request a graceful Vite shutdown.
    if (process.argv[4]) {
      process.stdin.resume();
      process.stdin.on('end', async () => { await server.close(); process.exitCode = 0; });
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
