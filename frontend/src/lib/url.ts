/**
 * Restricts external/user-supplied URLs to http(s) schemes to block `javascript:`,
 * `vbscript:`, and arbitrary `data:` XSS sinks on `<a href>`.
 */
export function sanitizeHttpUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    /* ignore malformed URLs */
  }
  return undefined;
}

/**
 * Allows safe http(s) URLs or verified PDF/raster-image data URLs (blocks `text/html`,
 * `image/svg+xml`, `javascript:`, etc.) for uploaded leave documents.
 */
export function sanitizeAttachmentUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return sanitizeHttpUrl(trimmed);
}
