import fs from 'node:fs';
import { parse as parseYaml } from 'yaml';
import type { OverrideRule } from '../types.js';
import { sha256Hex } from '../layers/utils.js';

function normalizeFilePath(p: string): string {
  return p.trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Load override rules from a YAML file.
 * Accepts either a top-level YAML array or `{ overrides: [...] }`.
 */
export function loadOverridesFile(filePath: string): OverrideRule[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Overrides file not found: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = parseYaml(raw);
  if (!parsed) return [];
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.overrides) ? parsed.overrides : null;
  if (!list) {
    throw new Error(`Invalid overrides YAML format in ${filePath}: expected an array or { overrides: [...] }`);
  }

  return list.map((item: any, idx: number) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`Invalid override rule at index ${idx} in ${filePath}`);
    }
    if (typeof item.file !== 'string' || !item.file.trim()) {
      throw new Error(`Override rule #${idx} missing required "file" field`);
    }
    if (!item.match || (typeof item.match.exact !== 'string' && typeof item.match.excerptSha256 !== 'string')) {
      throw new Error(`Override rule #${idx} (${item.file}) must specify match.exact or match.excerptSha256`);
    }
    if (item.action !== 'replace_latex' && item.action !== 'replace_mdx') {
      throw new Error(`Override rule #${idx} (${item.file}) has invalid action "${item.action}"`);
    }
    if (typeof item.replacement !== 'string') {
      throw new Error(`Override rule #${idx} (${item.file}) missing required "replacement" string`);
    }
    return {
      file: normalizeFilePath(item.file),
      match: {
        exact: item.match.exact,
        excerptSha256: item.match.excerptSha256?.trim().toLowerCase(),
      },
      action: item.action,
      replacement: item.replacement,
      reason: item.reason,
    };
  });
}

/**
 * Apply matching override rules of a given action phase (`replace_latex` or `replace_mdx`) to a file's text.
 * Fails loudly if a rule configured for this file does not match the current source!
 */
export function applyOverridesForFile(params: {
  fileKey: string;
  altFileKey?: string;
  content: string;
  action: 'replace_latex' | 'replace_mdx';
  rules: OverrideRule[];
  matchedRuleIndices?: Set<number>;
}): string {
  const { content, action, rules, matchedRuleIndices } = params;
  const normKey = normalizeFilePath(params.fileKey);
  const normAlt = params.altFileKey ? normalizeFilePath(params.altFileKey) : undefined;

  let current = content;

  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    if (rule.action !== action) continue;
    if (rule.file !== normKey && (!normAlt || rule.file !== normAlt)) continue;

    const { exact, excerptSha256 } = rule.match;

    if (exact !== undefined) {
      if (excerptSha256) {
        const actualHash = sha256Hex(exact);
        if (actualHash !== excerptSha256) {
          throw new Error(
            `[overrides] Rule #${i} for "${rule.file}" failed SHA-256 verification: expected ${excerptSha256}, got ${actualHash}.`,
          );
        }
      }
      if (!current.includes(exact)) {
        throw new Error(
          `[overrides] Rule #${i} (${action}) for "${rule.file}" did not match source: exact excerpt not found.`,
        );
      }
      current = current.replace(exact, () => rule.replacement);
      matchedRuleIndices?.add(i);
      continue;
    }

    if (excerptSha256) {
      // Check whole file, paragraphs (blank-line separated), or individual lines
      if (sha256Hex(current) === excerptSha256) {
        current = rule.replacement;
        matchedRuleIndices?.add(i);
        continue;
      }

      let replaced = false;
      // Try paragraphs
      const paragraphs = current.split(/(\r?\n\s*\r?\n)/);
      for (let p = 0; p < paragraphs.length; p += 2) {
        if (sha256Hex(paragraphs[p]) === excerptSha256 || sha256Hex(paragraphs[p].trim()) === excerptSha256) {
          paragraphs[p] = rule.replacement;
          replaced = true;
          break;
        }
      }
      if (replaced) {
        current = paragraphs.join('');
        matchedRuleIndices?.add(i);
        continue;
      }

      // Try single lines
      const lines = current.split(/\r?\n/);
      for (let l = 0; l < lines.length; l++) {
        if (sha256Hex(lines[l]) === excerptSha256 || sha256Hex(lines[l].trim()) === excerptSha256) {
          lines[l] = rule.replacement;
          replaced = true;
          break;
        }
      }
      if (replaced) {
        current = lines.join('\n');
        matchedRuleIndices?.add(i);
        continue;
      }

      throw new Error(
        `[overrides] Rule #${i} (${action}) for "${rule.file}" failed: no block/line matched excerptSha256=${excerptSha256}.`,
      );
    }
  }

  return current;
}

/**
 * Verify that every configured override rule matched at least once during an import run.
 */
export function assertAllOverridesApplied(
  rules: OverrideRule[],
  matchedRuleIndices: Set<number>,
): void {
  const unmatched = rules
    .map((rule, idx) => ({ rule, idx }))
    .filter(({ idx }) => !matchedRuleIndices.has(idx));

  if (unmatched.length > 0) {
    const details = unmatched
      .map(({ rule, idx }) => `#${idx} (${rule.action} on "${rule.file}")`)
      .join(', ');
    throw new Error(`[overrides] Unmatched override rule(s): ${details}`);
  }
}
