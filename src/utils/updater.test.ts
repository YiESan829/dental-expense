import { describe, it, expect, vi } from 'vitest';
import { compareSemver, checkForAppUpdate } from './updater';

describe('in-app updater', () => {
  it('compares semantic versions accurately including v-prefixes and multi-digit segments', () => {
    expect(compareSemver('1.1.0', '1.0.0')).toBeGreaterThan(0);
    expect(compareSemver('v1.10.0', 'v1.2.0')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', 'v1.0.0')).toBe(0);
    expect(compareSemver('1.0.0', '1.0.1')).toBeLessThan(0);
    expect(compareSemver('2.0.0', '1.9.9')).toBeGreaterThan(0);
  });

  it('detects a newer GitHub Release with attached APK asset', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v1.2.0',
        body: 'Added camera QR scanner and performance boost',
        html_url: 'https://github.com/YiESan829/dental-expense/releases/tag/v1.2.0',
        assets: [
          {
            name: 'dental-household-budget.apk',
            browser_download_url:
              'https://github.com/YiESan829/dental-expense/releases/download/v1.2.0/dental-household-budget.apk',
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const result = await checkForAppUpdate({
      currentVersion: '1.0.0',
      fetchImpl: mockFetch,
    });

    expect(result.status).toBe('update-available');
    expect(result.latestVersion).toBe('1.2.0');
    expect(result.downloadUrl).toContain('v1.2.0/dental-household-budget.apk');
    expect(result.releaseNotes).toContain('QR scanner');
  });

  it('falls back to main branch package.json when no GitHub Release exists yet (404)', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ version: '1.0.5' }),
      }) as unknown as typeof fetch;

    const result = await checkForAppUpdate({
      currentVersion: '1.0.0',
      fetchImpl: mockFetch,
    });

    expect(result.status).toBe('update-available');
    expect(result.latestVersion).toBe('1.0.5');
    expect(result.downloadUrl).toBe(
      'https://github.com/YiESan829/dental-expense/raw/main/apk/dental-household-budget.apk'
    );
  });

  it('reports up-to-date when installed version matches latest', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v1.0.0',
        body: '',
        html_url: 'https://github.com/YiESan829/dental-expense/releases/tag/v1.0.0',
        assets: [],
      }),
    })) as unknown as typeof fetch;

    const result = await checkForAppUpdate({
      currentVersion: '1.0.0',
      fetchImpl: mockFetch,
    });

    expect(result.status).toBe('up-to-date');
    expect(result.latestVersion).toBe('1.0.0');
  });
});
