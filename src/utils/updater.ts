import { Capacitor } from '@capacitor/core';

export const DEFAULT_REPO = 'YiESan829/dental-expense';
export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';

export type UpdateStatus = 'idle' | 'checking' | 'update-available' | 'up-to-date' | 'offline' | 'error';

export interface UpdateCheckResult {
  status: Exclude<UpdateStatus, 'idle' | 'checking'>;
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  downloadUrl?: string;
  releaseUrl?: string;
  checkedAt: number;
  error?: string;
}

function normalizeVersion(v: string): [number, number, number] {
  const cleaned = v.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function compareSemver(a: string, b: string): number {
  const [aMaj, aMin, aPat] = normalizeVersion(a);
  const [bMaj, bMin, bPat] = normalizeVersion(b);
  if (aMaj !== bMaj) return aMaj - bMaj;
  if (aMin !== bMin) return aMin - bMin;
  return aPat - bPat;
}

function cleanTag(tag: string): string {
  return tag.trim().replace(/^v/i, '');
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubReleasePayload {
  tag_name?: string;
  body?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export async function checkForAppUpdate(options?: {
  currentVersion?: string;
  repo?: string;
  fetchImpl?: typeof fetch;
}): Promise<UpdateCheckResult> {
  const currentVersion = cleanTag(options?.currentVersion ?? APP_VERSION);
  const repo = options?.repo ?? DEFAULT_REPO;
  const fetchFn = options?.fetchImpl ?? fetch;
  const checkedAt = Date.now();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'offline', currentVersion, checkedAt };
  }

  const defaultApkUrl = `https://github.com/${repo}/raw/main/apk/dental-household-budget.apk`;

  try {
    // 1. Prefer GitHub Releases API (supports release notes + versioned APK assets)
    const relRes = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });

    if (relRes.ok) {
      const data = (await relRes.json()) as GitHubReleasePayload;
      if (data.tag_name) {
        const latestVersion = cleanTag(data.tag_name);
        const apkAsset = data.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk'));
        const downloadUrl = apkAsset?.browser_download_url || defaultApkUrl;
        const isNewer = compareSemver(latestVersion, currentVersion) > 0;
        return {
          status: isNewer ? 'update-available' : 'up-to-date',
          currentVersion,
          latestVersion,
          releaseNotes: data.body?.trim() || undefined,
          downloadUrl,
          releaseUrl: data.html_url || `https://github.com/${repo}/releases`,
          checkedAt,
        };
      }
    }

    // 2. Fallback when no GitHub Release tag exists yet: read main branch package.json
    const pkgRes = await fetchFn(
      `https://raw.githubusercontent.com/${repo}/main/package.json`,
      { cache: 'no-store' }
    );
    if (!pkgRes.ok) {
      return {
        status: 'error',
        currentVersion,
        checkedAt,
        error: `Update check failed (HTTP ${pkgRes.status}).`,
      };
    }

    const pkg = (await pkgRes.json()) as { version?: string };
    if (!pkg.version) {
      return {
        status: 'error',
        currentVersion,
        checkedAt,
        error: 'Remote version metadata is missing.',
      };
    }

    const latestVersion = cleanTag(pkg.version);
    const isNewer = compareSemver(latestVersion, currentVersion) > 0;
    return {
      status: isNewer ? 'update-available' : 'up-to-date',
      currentVersion,
      latestVersion,
      downloadUrl: defaultApkUrl,
      releaseUrl: `https://github.com/${repo}`,
      checkedAt,
    };
  } catch (err) {
    return {
      status: 'error',
      currentVersion,
      checkedAt,
      error: err instanceof Error ? err.message : 'Unable to reach GitHub to check for updates.',
    };
  }
}

export async function applyAppUpdate(info: UpdateCheckResult): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const url = info.downloadUrl ?? info.releaseUrl;
    if (!url) return;
    window.open(url, '_system', 'noopener,noreferrer');
    return;
  }

  // Web PWA: trigger Service Worker update check and reload to activate the latest bundle
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update();
      }
    } catch {
      // ignore SW update error and reload anyway
    }
  }
  window.location.reload();
}
