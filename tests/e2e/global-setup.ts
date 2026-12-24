import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** E2E 启动前统一构建主进程、预加载与渲染产物，保证测试针对最新代码。 */
export default function globalSetup(): void {
  const appDir = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const electronViteBin = path.join(
    appDir,
    'node_modules',
    'electron-vite',
    'bin',
    'electron-vite.js',
  );
  const result = spawnSync(process.execPath, [electronViteBin, 'build'], {
    cwd: appDir,
    stdio: 'inherit',
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`E2E precondition build failed with exit code ${String(result.status)}`);
  }
}
