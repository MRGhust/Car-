export type AssistPresetName = 'beginner' | 'normal' | 'pro';

export interface UrlParams {
  readonly debug: boolean;
  readonly shot: number | null;
  readonly autodrive: boolean;
  readonly seed: number;
  readonly assists: AssistPresetName;
}

const DEFAULT_SEED = 1337;

function parseSeed(raw: string | null): number {
  if (raw === null || raw.trim() === '') {
    return DEFAULT_SEED;
  }
  const asNum = Number(raw);
  if (Number.isInteger(asNum) && asNum >= 0 && asNum <= 0xffffffff) {
    return asNum >>> 0;
  }
  // FNV-1a 32-bit hash for string seeds so any seed label is deterministic.
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function parseShot(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') {
    return null;
  }
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 1 && n <= 5) {
    return n;
  }
  return null;
}

function parseAssists(raw: string | null): AssistPresetName {
  if (raw === 'beginner' || raw === 'normal' || raw === 'pro') {
    return raw;
  }
  return 'normal';
}

export function parseUrlParams(search: string): UrlParams {
  const params = new URLSearchParams(search);
  return {
    debug: params.get('debug') === '1',
    shot: parseShot(params.get('shot')),
    autodrive: params.get('autodrive') === '1',
    seed: parseSeed(params.get('seed')),
    assists: parseAssists(params.get('assists')),
  };
}
