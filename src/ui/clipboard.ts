// Copying text for the player (save codes, tuning JSON). The modern clipboard
// API needs a secure page and permission; when it is missing or refuses, the
// text is selected in `field` and copied the old way, and it stays selected
// there so Ctrl+C still works.

/** Copies `text`. Returns true when it reached the clipboard. */
export async function copyText(text: string, field?: HTMLTextAreaElement | HTMLInputElement): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the old way
  }
  if (!field) return false;
  field.value = text;
  field.hidden = false;
  field.focus({ preventScroll: true });
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  }
}
