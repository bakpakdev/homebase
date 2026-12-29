import { access, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { Model, Provider } from "./types.ts";

const windows = process.platform === "win32";

/** Apps opened from an icon miss what the terminal adds to PATH, so the usual install folders are checked too. */
function folders(): string[] {
  const home = homedir();
  const extra = windows
    ? [
        path.join(home, ".local", "bin"),
        path.join(process.env.LOCALAPPDATA ?? "", "Programs", "OpenAI", "Codex", "bin"),
        path.join(process.env.APPDATA ?? "", "npm"),
      ]
    : [path.join(home, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".npm-global", "bin")];
  return [...(process.env.PATH ?? "").split(path.delimiter), ...extra].filter(Boolean);
}

/** The installed command, or null. On Windows only a real .exe can be started without a shell. */
export async function findTool(provider: Provider): Promise<string | null> {
  const fixed = process.env[provider === "claude" ? "HOMEBASE_CLAUDE" : "HOMEBASE_CODEX"];
  if (fixed) return fixed;
  for (const folder of folders()) {
    const direct = path.join(folder, windows ? `${provider}.exe` : provider);
    if (await access(direct).then(() => true, () => false)) return direct;
  }
  return null;
}

export function toolEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined && !/^(HOMEBASE_|ELECTRON_|CLAUDECODE$|CLAUDE_CODE_ENTRYPOINT$)/.test(key)) env[key] = value;
  env[Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH"] = folders().join(path.delimiter);
  return env;
}

/** Who Claude is signed in as. Reads the name and account number only, never the sign-in keys. */
export async function claudeAccount(): Promise<{ id: string; email: string } | null> {
  const file = process.env.CLAUDE_CONFIG_DIR
    ? path.join(process.env.CLAUDE_CONFIG_DIR, ".claude.json")
    : path.join(homedir(), ".claude.json");
  try {
    const { oauthAccount } = JSON.parse(await readFile(file, "utf8"));
    return oauthAccount?.accountUuid
      ? { id: String(oauthAccount.accountUuid), email: String(oauthAccount.emailAddress ?? "") }
      : null;
  } catch {
    return null;
  }
}

/** Marks the model you get without picking one. It joins the list when it is not in there. */
export function withUsual(models: Model[], wanted: string): Model[] {
  const plain = wanted.replace(/\[\w+\]$/, "");
  const usual = models.find((model) => model.id === wanted) ?? models.find((model) => [model.id, model.full].includes(plain));
  if (usual) return models.map((model) => (model === usual ? { ...model, usual: true } : model));
  return wanted ? [{ id: wanted, name: wanted, usual: true }, ...models] : models;
}
