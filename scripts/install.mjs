import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PLUGIN_NAME = 'baay-desk';
const INSTALL_ITEMS = [
  'plugin.json',
  'hooks.json',
  'mcp_config.json',
  'assets',
  'skills',
  'scripts',
  'src',
  'dist',
  'tests',
];

export function resolvePluginTargetDir(targetBaseDir) {
  const base = targetBaseDir || path.join(os.homedir(), '.gemini', 'config', 'plugins');
  return path.join(base, PLUGIN_NAME);
}

export async function installPlugin({ sourceDir, targetBaseDir } = {}) {
  const srcRoot = sourceDir || path.resolve(import.meta.dirname, '..');
  const destDir = resolvePluginTargetDir(targetBaseDir);

  await fs.mkdir(destDir, { recursive: true });
  for (const item of INSTALL_ITEMS) {
    const srcPath = path.join(srcRoot, item);
    const destPath = path.join(destDir, item);
    await fs.cp(srcPath, destPath, { recursive: true, force: true });
  }
  return destDir;
}

export async function uninstallPlugin({ targetBaseDir } = {}) {
  const destDir = resolvePluginTargetDir(targetBaseDir);
  await fs.rm(destDir, { recursive: true, force: true });
  return destDir;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const targetArg = process.argv.find((a) => a.startsWith('--target='));
  const targetBaseDir = targetArg ? targetArg.slice('--target='.length) : undefined;

  if (args.has('--uninstall')) {
    const removed = await uninstallPlugin({ targetBaseDir });
    console.log(`Uninstalled Baay_Desk from ${removed}`);
    return;
  }

  const installed = await installPlugin({ targetBaseDir });
  console.log(`Installed Baay_Desk to ${installed}`);
  console.log('Restart Antigravity / Antigravity IDE (or reload MCP servers) to activate.');
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('install.mjs')) {
  main().catch((err) => {
    console.error('Baay_Desk install failed:', err.message);
    process.exit(1);
  });
}
