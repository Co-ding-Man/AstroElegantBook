import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { DiagnosticItem } from '@eb/book-core';
import type { AssetConversionResult, AssetRequest } from '../types.js';

const CANDIDATE_EXTS = ['', '.pdf', '.png', '.jpg', '.jpeg', '.svg', '.webp'];
const GRAPHICS_SEARCH_DIRS = [
  '',
  'figure',
  'figures',
  'image',
  'images',
  'graphics',
  'graphic',
  'pictures',
  'picture',
];

interface WebpJob {
  input: string;
  output: string;
  maxWidth: number;
  quality: number;
  nearLossless: boolean;
  cleanupInput?: boolean;
}

/**
 * Locate the actual source asset file in `srcDir` for a LaTeX `\includegraphics` path
 * (which may omit file extensions or rely on ElegantBook's default `\graphicspath` folders).
 */
export function resolveSourceAssetFile(srcDir: string, rawPath: string): string | null {
  const cleaned = rawPath.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  for (const dir of GRAPHICS_SEARCH_DIRS) {
    const prefix = dir ? `${dir}/` : '';
    for (const ext of CANDIDATE_EXTS) {
      const candidate = path.resolve(srcDir, prefix + cleaned + ext);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
  }
  return null;
}

function runSharpWebpBatch(jobs: WebpJob[]): void {
  if (jobs.length === 0) return;
  const workerScript = `
    import fs from 'node:fs';
    import sharp from 'sharp';
    const jobs = JSON.parse(process.argv[1]);
    await Promise.all(jobs.map(async (job) => {
      await sharp(job.input)
        .rotate()
        .resize({ width: job.maxWidth, withoutEnlargement: true })
        .webp({
          quality: job.quality,
          nearLossless: Boolean(job.nearLossless),
          effort: 5,
        })
        .toFile(job.output);
      if (job.cleanupInput && fs.existsSync(job.input)) {
        fs.unlinkSync(job.input);
      }
    }));
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', workerScript, JSON.stringify(jobs)], {
    stdio: 'pipe',
  });
}

/**
 * Convert `.pdf` figures (via `pdftoppm` + `sharp` near-lossless WebP) and optimize raster
 * images (`.jpg`/`.jpeg`/`.png`) to max-1600px WebP for fast web loading.
 * Skips already up-to-date outputs for fast incremental runs.
 */
export function processBookAssets(params: {
  srcDir: string;
  assetsDir: string;
  requests: AssetRequest[];
  diagnostics: DiagnosticItem[];
}): AssetConversionResult {
  const { srcDir, assetsDir, requests, diagnostics } = params;
  const result: AssetConversionResult = {
    requested: requests.length,
    copied: 0,
    convertedPdf: 0,
    skippedUpToDate: 0,
    missing: [],
  };

  const webpJobs: WebpJob[] = [];
  const seenDest = new Set<string>();

  for (const req of requests) {
    const srcAbs = resolveSourceAssetFile(srcDir, req.rawPath);
    if (!srcAbs) {
      result.missing.push({ rawPath: req.rawPath, sourceLoc: req.sourceLoc });
      diagnostics.push({
        code: 'MISSING_ASSET',
        severity: 'warning',
        message: `Referenced asset "${req.rawPath}" could not be found in "${srcDir}".`,
        sourceLoc: req.sourceLoc,
      });
      continue;
    }

    const srcExt = path.extname(srcAbs).toLowerCase();
    const destAbs = path.resolve(assetsDir, req.outRelPath);
    if (seenDest.has(destAbs)) {
      result.skippedUpToDate += 1;
      continue;
    }
    seenDest.add(destAbs);
    const destExt = path.extname(destAbs).toLowerCase();
    fs.mkdirSync(path.dirname(destAbs), { recursive: true });

    // Skip if destination already exists and is at least as new as source
    if (fs.existsSync(destAbs)) {
      const srcStat = fs.statSync(srcAbs);
      const destStat = fs.statSync(destAbs);
      if (destStat.mtimeMs >= srcStat.mtimeMs && destStat.size > 0) {
        result.skippedUpToDate += 1;
        continue;
      }
    }

    if (srcExt === '.pdf') {
      const tmpPrefix = destAbs.replace(/\.[a-z0-9]+$/i, '.tmp');
      const tmpPng = `${tmpPrefix}.png`;
      try {
        execFileSync('pdftoppm', ['-png', '-r', '200', '-singlefile', srcAbs, tmpPrefix], {
          stdio: 'pipe',
        });
        if (destExt === '.webp') {
          webpJobs.push({
            input: tmpPng,
            output: destAbs,
            maxWidth: 1400,
            quality: 90,
            nearLossless: true,
            cleanupInput: true,
          });
        } else {
          fs.renameSync(tmpPng, destAbs);
        }
        result.convertedPdf += 1;
      } catch (err: any) {
        diagnostics.push({
          code: 'PDF_CONVERT_FAILED',
          severity: 'error',
          message: `Failed to convert PDF asset "${req.rawPath}" via pdftoppm: ${err?.message ?? String(err)}`,
          sourceLoc: req.sourceLoc,
        });
      }
    } else if (destExt === '.webp' && (srcExt === '.jpg' || srcExt === '.jpeg' || srcExt === '.png')) {
      webpJobs.push({
        input: srcAbs,
        output: destAbs,
        maxWidth: 1600,
        quality: 82,
        nearLossless: false,
      });
      result.copied += 1;
    } else {
      fs.copyFileSync(srcAbs, destAbs);
      result.copied += 1;
    }
  }

  if (webpJobs.length > 0) {
    try {
      runSharpWebpBatch(webpJobs);
    } catch (err: any) {
      diagnostics.push({
        code: 'IMAGE_OPTIMIZE_FAILED',
        severity: 'error',
        message: `Failed to optimize ${webpJobs.length} image(s) to WebP via sharp: ${err?.message ?? String(err)}`,
      });
    }
  }

  return result;
}
