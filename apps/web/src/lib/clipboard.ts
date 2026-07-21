/**
 * Copie du texte dans le presse-papiers.
 * Renvoie true en cas de succès, false sinon (mêmes garanties que navigator.clipboard).
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
