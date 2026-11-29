/** WebView clipboard support with an ordinary browser fallback. */
export async function copyText(text: string): Promise<void> {
  const bridge = (window as unknown as { AndroidApp?: { copyText?: (value: string) => void } }).AndroidApp;
  if (bridge?.copyText) { bridge.copyText(text); return; }
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
  } catch { /* Older WebViews can deny the asynchronous clipboard API. */ }
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  try {
    if (!document.execCommand('copy')) throw new Error('Copy unavailable. Select and copy the displayed value.');
  } finally { field.remove(); }
}