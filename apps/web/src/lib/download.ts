/**
 * Déclenche le téléchargement d'un fichier côté navigateur.
 * Fabrique un Blob si besoin, crée un lien temporaire, le clique puis libère l'URL.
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
