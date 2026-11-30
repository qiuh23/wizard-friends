import { dialogCloseButton, restoreDialogFocus, showWizardDialog } from './dialog.js';

export async function copyShareValue(value, {
  name = '邀请链接', trigger, fallback, clipboard = globalThis.navigator?.clipboard, document = globalThis.document,
} = {}) {
  try {
    if (!clipboard?.writeText) throw new Error('Clipboard unavailable');
    await clipboard.writeText(value);
    return true;
  } catch {
    if (document.querySelector('#share-link-dialog')) return false;
    const dialog = document.createElement('dialog');
    dialog.id = 'share-link-dialog';
    dialog.className = 'modal';
    dialog.setAttribute('aria-labelledby', 'share-link-title');
    const heading = document.createElement('h2');
    heading.id = 'share-link-title'; heading.textContent = name;
    const help = document.createElement('p');
    help.textContent = `自动复制不可用，请手动复制下方的${name}。`;
    const input = document.createElement('input');
    input.id = 'share-link-text'; input.readOnly = true; input.value = value;
    input.setAttribute('aria-labelledby', heading.id);
    input.addEventListener('click', () => input.select());
    const close = dialogCloseButton(document, '关闭手动复制');
    dialog.append(close, heading, help, input);
    document.body.append(dialog);
    showWizardDialog(dialog, {initial:input, onClose:() => {
      dialog.remove();
      restoreDialogFocus(trigger, fallback, '#table-menu', '[data-lobby-navigation]');
    }});
    input.select();
    return false;
  }
}
