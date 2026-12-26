import { createReadStream, createWriteStream } from "node:fs";
import { access, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { emit } from "./live.ts";
import { UserError } from "./types.ts";

/** The shelf: one ordinary folder that every download lands in, so any AI can be handed the file. */
export const FILES = process.env.HOMEBASE_FILES || path.join(homedir(), "Downloads", "Homebase");
await mkdir(FILES, { recursive: true });

export interface ShelfFile {
  name: string;
  path: string;
  size: number;
  at: string;
}

export async function listFiles(): Promise<ShelfFile[]> {
  const entries = (await readdir(FILES, { withFileTypes: true }).catch(() => [])).filter(
    (entry) => entry.isFile() && !entry.name.startsWith(".") && !entry.name.endsWith(".part"),
  );
  const files = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(FILES, entry.name);
      const info = await stat(full).catch(() => null);
      return info && { name: entry.name, path: full, size: info.size, at: info.mtime.toISOString() };
    }),
  );
  return files.filter((file) => !!file).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
}

/** A name that cannot leave the shelf folder and that both Windows and Mac accept. */
export function safeName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[<>:"|?*\u0000-\u001f]/g, "_").replace(/^\.+/, "").replace(/[. ]+$/, "").slice(-150);
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean)) return `_${clean}`;
  return clean || "file";
}

export async function shelfPath(name: string): Promise<string> {
  const file = path.join(FILES, safeName(name));
  if (!(await stat(file).catch(() => null))?.isFile()) throw new UserError("That file is no longer on the shelf", 404);
  return file;
}

export async function freePath(name: string): Promise<string> {
  const { name: stem, ext } = path.parse(safeName(name));
  for (let n = 1; ; n++) {
    const file = path.join(FILES, n === 1 ? `${stem}${ext}` : `${stem} (${n})${ext}`);
    if (await access(file).then(() => false, () => true)) return file;
  }
}

export async function saveFile(name: string, body: Readable): Promise<string> {
  const file = await freePath(name);
  const part = `${file}.${process.hrtime.bigint()}.part`;
  try {
    await pipeline(body, createWriteStream(part, { flags: "wx" }));
    await rename(part, file);
  } finally {
    await rm(part, { force: true });
  }
  emit({ type: "files" });
  return path.basename(file);
}

export async function removeFile(name: string): Promise<void> {
  await rm(await shelfPath(name));
  emit({ type: "files" });
}
export const openFile = async (name: string) => createReadStream(await shelfPath(name));
