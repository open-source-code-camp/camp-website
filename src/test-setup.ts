import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
afterEach(() => cleanup());
Object.defineProperty(window, 'scrollTo', { value: () => {}, writable: true });
Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value() {}, writable: true });
Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
  value() {
    this.setAttribute('open', '');
  },
});
Object.defineProperty(HTMLDialogElement.prototype, 'close', {
  value() {
    this.removeAttribute('open');
  },
});
