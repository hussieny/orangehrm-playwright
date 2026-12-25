import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Scans runner output for the actual secret values used in a run (admin password, generated passwords). Values are
// compared in plain, URL-encoded, JSON-escaped and base64 forms (Playwright stores attachments base64-encoded).
// This is a text scan: it cannot see text rendered inside images, so image/video/trace artifacts must be prevented at
// source and are reported separately. Returns file paths and counts only, never the values.
export const MIN = 6;
export type ScanResult = { scanned: number; files: string[]; hits: { file: string; forms: string[] }[]; unscannable: number };

export function forms(value: string): Record<string, string> {
  return { plain: value, url: encodeURIComponent(value), json: JSON.stringify(value).slice(1, -1), base64: Buffer.from(value).toString('base64').replace(/=+$/, '') };
}

export function scanText(text: string, values: string[]): string[] {
  const found = new Set<string>();
  for (const v of values) for (const [k, f] of Object.entries(forms(v))) if (f.length >= MIN && text.includes(f)) found.add(k);
  return [...found];
}

export function scanDir(dir: string, values: string[]): ScanResult {
  const usable = values.filter(v => v && v.length >= MIN);
  const result: ScanResult = { scanned: 0, files: [], hits: [], unscannable: values.filter(v => v && v.length < MIN).length };
  const walk = (d: string) => {
    let entries: string[] = [];
    try { entries = readdirSync(d); } catch { return; }
    for (const name of entries) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      result.scanned++; result.files.push(p);
      const hit = scanText(readFileSync(p).toString('latin1'), usable);
      if (hit.length) result.hits.push({ file: p, forms: hit });
    }
  };
  walk(dir);
  return result;
}
