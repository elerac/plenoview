import type { Disposable } from '../lifecycle';

export function bindDialogBackdropDismiss(
  backdrop: HTMLElement,
  onDismiss: () => void
): Disposable {
  let mousePressStartedOnBackdrop: boolean | null = null;

  const onMouseDown = (event: MouseEvent): void => {
    mousePressStartedOnBackdrop = event.target === backdrop;
  };

  const onClick = (event: MouseEvent): void => {
    if (event.target !== backdrop) {
      mousePressStartedOnBackdrop = null;
      return;
    }

    if (mousePressStartedOnBackdrop === false) {
      mousePressStartedOnBackdrop = null;
      return;
    }

    mousePressStartedOnBackdrop = null;
    onDismiss();
  };

  backdrop.addEventListener('mousedown', onMouseDown);
  backdrop.addEventListener('click', onClick);

  return {
    dispose(): void {
      backdrop.removeEventListener('mousedown', onMouseDown);
      backdrop.removeEventListener('click', onClick);
    }
  };
}

// Preserve native tab order inside a dialog. Only intercept Tab when focus would
// leave it, including when the previous control was removed or disabled.
export function containTabFocus(event: KeyboardEvent, container: HTMLElement): void {
  const candidates = container.querySelectorAll<HTMLElement>(
    'button, input, select, textarea, a[href], [tabindex]'
  );
  const controls = Array.from(candidates).filter((control) =>
    control.tabIndex >= 0 &&
    !control.matches(':disabled') &&
    !control.closest('[hidden], .hidden, [inert]') &&
    control.checkVisibility?.({ visibilityProperty: true }) !== false
  );
  const activeIndex = controls.findIndex((control) => control === document.activeElement);
  if (activeIndex < 0 || activeIndex === (event.shiftKey ? 0 : controls.length - 1)) {
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }
}
