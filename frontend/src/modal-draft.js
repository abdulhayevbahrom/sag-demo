import { useEffect, useRef } from 'react';
import { useAuth } from './auth.js';

const drafts = new Map();

function draftKey(title) {
  return `${window.location.pathname}:${title}`;
}

function fields(root) {
  return [...root.querySelectorAll('input:not([type="hidden"]):not([type="file"]), textarea, select')];
}

function snapshot(root) {
  return {
    fields: fields(root).map(field => ({ value: field.value, checked: field.checked })),
    pressed: [...root.querySelectorAll('button[aria-pressed]')].map(button => button.getAttribute('aria-pressed')),
  };
}

function restore(root, saved) {
  fields(root).forEach((field, index) => {
    const value = saved.fields?.[index];
    if (!value) return;
    if (field.type === 'checkbox' || field.type === 'radio') {
      if (field.checked !== value.checked) field.click();
      return;
    }
    if (field.value === value.value) return;
    const setter = Object.getOwnPropertyDescriptor(
      field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
        : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(field, value.value);
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  [...root.querySelectorAll('button[aria-pressed]')].forEach((button, index) => {
    if (saved.pressed?.[index] === 'true' && button.getAttribute('aria-pressed') !== 'true') button.click();
  });
}

export function useModalDraft(title, draftId = '') {
  const root = useRef(null);
  const { user } = useAuth();
  const keyRef = useRef(null);
  if (!keyRef.current) keyRef.current = draftKey(`${user?._id ?? ''}:${title}:${draftId}`);
  const key = keyRef.current;
  const submitted = useRef(false);
  const cancelled = useRef(false);
  useEffect(() => {
    const node = root.current;
    const saved = drafts.get(key);
    if (node && saved) {
      const frame = requestAnimationFrame(() => restore(node, saved));
      return () => {
        cancelAnimationFrame(frame);
        if (submitted.current || cancelled.current) drafts.delete(key);
      };
    }
    return () => { if (submitted.current || cancelled.current) drafts.delete(key); };
  }, [key]);
  function save() {
    if (root.current && !submitted.current) drafts.set(key, snapshot(root.current));
  }
  function change() {
    submitted.current = false;
    save();
  }
  function discard() {
    drafts.delete(key);
    submitted.current = false;
    cancelled.current = true;
  }
  function close(onClose) {
    if (cancelled.current) discard();
    else if (submitted.current && root.current?.querySelector('[role="alert"]')) {
      submitted.current = false;
      save();
    } else if (submitted.current) discard();
    else save();
    onClose();
  }
  function onClickCapture(event) {
    if (event.target.closest('button')?.textContent?.trim() === 'Bekor qilish') discard();
    else requestAnimationFrame(save);
  }
  return { root, save, discard, close, onClickCapture, onChangeCapture: change, onInputCapture: change,
    onSubmitCapture: () => { submitted.current = true; } };
}
