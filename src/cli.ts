import { Platform } from "obsidian";

type ExecFile = typeof import("node:child_process").execFile;
type ExistsSync = typeof import("node:fs").existsSync;

function nodeModule<T>(id: string): T | null {
  if (!Platform.isDesktopApp || !Platform.isMacOS) return null;
  const load = (window as unknown as { require?: (id: string) => unknown }).require;
  try {
    return load ? (load(id) as T) : null;
  } catch {
    return null;
  }
}

function findBinary(name: string): string | null {
  const existsSync = nodeModule<{ existsSync: ExistsSync }>("node:fs")?.existsSync;
  const dirs = [`${process.env.HOME}/go/bin`, "/opt/homebrew/bin", "/usr/local/bin"];
  return dirs.map((dir) => `${dir}/${name}`).find((path) => existsSync?.(path)) ?? null;
}

export function runCli(name: string, args: string[], timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const execFile = nodeModule<{ execFile: ExecFile }>("node:child_process")?.execFile;
    if (!execFile) return reject(new Error(`${name} needs Obsidian on macOS desktop`));
    const binary = findBinary(name);
    if (!binary) return reject(new Error(`${name} isn't installed`));
    execFile(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) =>
      err ? reject(err) : resolve(stdout),
    );
  });
}
