/** Starts a file download in the browser (works for any Blob). */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before freeing the URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** sayadscan-cheques-2026-12-07-1030.xlsx (time in UTC). */
export function exportFileName(extension: string): string {
  const stamp = new Date()
    .toISOString()
    .slice(0, 16)
    .replace("T", "-")
    .replace(":", "");
  return `sayadscan-cheques-${stamp}.${extension}`;
}