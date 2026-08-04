import { promises as fileSystem } from "node:fs";
import path from "node:path";

/**
 * JSON file persistence that works both locally and on Vercel.
 *
 * - Local: `process.cwd()/data`
 * - Serverless (Vercel): `/tmp/telos-data` (writable, not durable across instances)
 * - Read/write failures fall back to in-memory so pages never 500 on cold start
 */

const memoryStore = new Map<string, string>();

function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.VERCEL_ENV,
  );
}

export function getDataDirectoryPath(): string {
  if (isServerlessRuntime()) {
    return path.join("/tmp", "telos-data");
  }
  return path.join(process.cwd(), "data");
}

async function ensureDirectory(directoryPath: string): Promise<boolean> {
  try {
    await fileSystem.mkdir(directoryPath, { recursive: true });
    return true;
  } catch (error) {
    console.warn("[json-store] mkdir failed", directoryPath, error);
    return false;
  }
}

export async function readJsonFile<T>(
  fileName: string,
  fallbackValue: T,
): Promise<T> {
  const filePath = path.join(getDataDirectoryPath(), fileName);

  try {
    const fileContents = await fileSystem.readFile(filePath, "utf8");
    memoryStore.set(fileName, fileContents);
    return JSON.parse(fileContents) as T;
  } catch {
    const memoryContents = memoryStore.get(fileName);
    if (memoryContents) {
      try {
        return JSON.parse(memoryContents) as T;
      } catch {
        // fall through to default
      }
    }
    return fallbackValue;
  }
}

export async function writeJsonFile<T>(
  fileName: string,
  value: T,
): Promise<void> {
  const serialized = JSON.stringify(value, null, 2);
  memoryStore.set(fileName, serialized);

  const directoryPath = getDataDirectoryPath();
  const directoryReady = await ensureDirectory(directoryPath);
  if (!directoryReady) {
    console.warn(
      `[json-store] write skipped (no directory): ${fileName} — using memory only`,
    );
    return;
  }

  const filePath = path.join(directoryPath, fileName);
  try {
    await fileSystem.writeFile(filePath, serialized, "utf8");
  } catch (error) {
    console.warn(
      `[json-store] write failed for ${fileName} — using memory only`,
      error,
    );
  }
}
