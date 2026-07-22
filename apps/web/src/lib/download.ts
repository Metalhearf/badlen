/**
 * Triggers a file download on the browser side.
 * Builds a Blob if needed, creates a temporary link, clicks it then releases the URL.
 */
export function downloadBlob(filename: string, content: string | Blob, mime?: string): void {
  const blob =
    content instanceof Blob ? content : new Blob([content], mime ? { type: mime } : undefined);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
