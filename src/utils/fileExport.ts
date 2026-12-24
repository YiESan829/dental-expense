import { Capacitor } from '@capacitor/core';

export interface ExportFileOptions {
  filename: string;
  content: string;
  mimeType: string;
  shareTitle?: string;
  shareText?: string;
  preferShare?: boolean;
}

export type ExportOutcome = 'shared' | 'downloaded' | 'cancelled';

/**
 * Exports a text file cleanly across Android Capacitor APK, iOS Safari, and desktop browsers.
 * - On native Android/iOS (Capacitor): writes to Cache directory and opens the native Share sheet.
 * - On Web with preferShare: tries navigator.share({ files }) first (ignoring AbortError), falling back to DOM download.
 * - On Web download: appends <a> to document.body and defers URL.revokeObjectURL by 10s so iOS Safari never aborts.
 */
export async function exportOrShareTextFile(options: ExportFileOptions): Promise<ExportOutcome> {
  const { filename, content, mimeType, shareTitle, shareText, preferShare = false } = options;

  // Native Android/iOS Capacitor APK path
  if (Capacitor.isNativePlatform()) {
    try {
      const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
        import('@capacitor/filesystem'),
        import('@capacitor/share'),
      ]);
      const written = await Filesystem.writeFile({
        path: filename,
        data: content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({
        title: shareTitle ?? filename,
        text: shareText,
        url: written.uri,
        dialogTitle: shareTitle ?? `Share ${filename}`,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && /cancel|abort/i.test(err.message)) {
        return 'cancelled';
      }
      throw err;
    }
  }

  // Web Share API path (when requested and supported)
  if (preferShare && typeof navigator !== 'undefined' && typeof File !== 'undefined') {
    const file = new File([content], filename, { type: mimeType });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: shareTitle ?? filename,
          text: shareText,
          files: [file],
        });
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall through to browser download if Web Share fails (e.g. NotAllowedError)
      }
    }
  }

  // Standard browser download with deferred revokeObjectURL for iOS Safari safety
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
