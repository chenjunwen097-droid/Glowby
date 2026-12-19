/**
 * Frontend contract conversion layer (Williams 2026-12-19 decision):
 * the backend keeps snake_case fields + Unix whole-second times; the
 * frontend converts at the transport boundary instead of asking the
 * backend to change naming conventions.
 *
 * Only object KEYS are converted. String values (message bodies,
 * nicknames, free text) are never touched. Subtrees whose keys are
 * user-defined can be exempted via `preserveSubtreeKeys`.
 */

export interface ConvertKeysOptions {
  /**
   * Keys (in their original spelling) whose subtree is copied verbatim,
   * e.g. `metadata_json` payloads with user-defined key spaces.
   */
  preserveSubtreeKeys?: readonly string[];
}

export function snakeToCamelKey(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

export function camelToSnakeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function convertKeys(
  value: unknown,
  convertKey: (key: string) => string,
  preserve: ReadonlySet<string>,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => convertKeys(item, convertKey, preserve));
  }
  if (!isPlainRecord(value)) {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    out[convertKey(key)] = preserve.has(key)
      ? child
      : convertKeys(child, convertKey, preserve);
  }
  return out;
}

export function snakeToCamelKeys<T = unknown>(value: unknown, options?: ConvertKeysOptions): T {
  return convertKeys(value, snakeToCamelKey, new Set(options?.preserveSubtreeKeys ?? [])) as T;
}

export function camelToSnakeKeys<T = unknown>(value: unknown, options?: ConvertKeysOptions): T {
  return convertKeys(value, camelToSnakeKey, new Set(options?.preserveSubtreeKeys ?? [])) as T;
}

/** Backend times are Unix whole seconds (UTC); null stays null. */
export function unixSecondsToIso(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined) {
    return null;
  }
  if (!Number.isFinite(seconds)) {
    throw new Error(`Invalid unix seconds: ${seconds}`);
  }
  return new Date(seconds * 1000).toISOString();
}

export function isoToUnixSeconds(iso: string | null | undefined): number | null {
  if (iso === null || iso === undefined) {
    return null;
  }
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid ISO time: ${iso}`);
  }
  return Math.floor(ms / 1000);
}

export function unixSecondsToMs(seconds: number): number {
  if (!Number.isFinite(seconds)) {
    throw new Error(`Invalid unix seconds: ${seconds}`);
  }
  return seconds * 1000;
}

export function msToUnixSeconds(ms: number): number {
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid epoch ms: ${ms}`);
  }
  return Math.floor(ms / 1000);
}
