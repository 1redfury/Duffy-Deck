export type DpadDirection = 'up' | 'down' | 'left' | 'right';

export interface TvDpadOptions {
  onBack?: () => boolean;
}

const FOCUSABLE_SELECTOR = [
  'button:not(:disabled)',
  'a[href]',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[role="button"]:not([aria-disabled="true"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function isAndroidTvEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tv') === '1') return true;
  } catch {
    // ignore URL parse errors
  }

  const ua = navigator.userAgent || '';
  if (
    /Android.*(TV|BRAVIA|SHIELD|AFT|GoogleTV|Chromecast|MIBOX|ADT-|MiTV|Nexus Player|SmartTV)/i.test(
      ua
    )
  ) {
    return true;
  }

  // Android devices without touchscreens (e.g. Android TV boxes / Google TV dongles)
  if (/Android/i.test(ua) && (navigator.maxTouchPoints ?? 0) === 0) {
    return true;
  }

  return false;
}

function getActiveScope(): HTMLElement {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
  );
  for (let i = dialogs.length - 1; i >= 0; i -= 1) {
    const dlg = dialogs[i];
    const style = window.getComputedStyle(dlg);
    if (style.display !== 'none' && style.visibility !== 'hidden') {
      return dlg;
    }
  }
  return document.body;
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
    return false;
  }
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
    return false;
  }
  if (el.closest('[aria-hidden="true"], [inert]')) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width >= 2 && rect.height >= 2;
}

function getFocusableElements(scope: HTMLElement): HTMLElement[] {
  const nodes = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => isElementVisible(el));
}

function intervalGap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  if (aEnd < bStart) return bStart - aEnd;
  if (bEnd < aStart) return aStart - bEnd;
  return 0;
}

function findNextCandidate(
  current: HTMLElement,
  candidates: HTMLElement[],
  direction: DpadDirection
): HTMLElement | null {
  const cur = current.getBoundingClientRect();
  const curCx = cur.left + cur.width / 2;
  const curCy = cur.top + cur.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    if (candidate === current) continue;
    const rect = candidate.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let inDirection = false;
    let primaryDist = 0;
    let crossGap = 0;
    let crossCenterDist = 0;

    switch (direction) {
      case 'right':
        inDirection = cx > curCx + 2 && rect.left >= cur.left + 2;
        primaryDist = Math.max(0, rect.left - cur.right);
        if (rect.left < cur.right) {
          primaryDist = (cx - curCx) * 0.5;
        }
        crossGap = intervalGap(cur.top, cur.bottom, rect.top, rect.bottom);
        crossCenterDist = Math.abs(cy - curCy);
        break;

      case 'left':
        inDirection = cx < curCx - 2 && rect.right <= cur.right - 2;
        primaryDist = Math.max(0, cur.left - rect.right);
        if (rect.right > cur.left) {
          primaryDist = (curCx - cx) * 0.5;
        }
        crossGap = intervalGap(cur.top, cur.bottom, rect.top, rect.bottom);
        crossCenterDist = Math.abs(cy - curCy);
        break;

      case 'down':
        inDirection = cy > curCy + 2 && rect.top >= cur.top + 2;
        primaryDist = Math.max(0, rect.top - cur.bottom);
        if (rect.top < cur.bottom) {
          primaryDist = (cy - curCy) * 0.5;
        }
        crossGap = intervalGap(cur.left, cur.right, rect.left, rect.right);
        crossCenterDist = Math.abs(cx - curCx);
        break;

      case 'up':
        inDirection = cy < curCy - 2 && rect.bottom <= cur.bottom - 2;
        primaryDist = Math.max(0, cur.top - rect.bottom);
        if (rect.bottom > cur.top) {
          primaryDist = (curCy - cy) * 0.5;
        }
        crossGap = intervalGap(cur.left, cur.right, rect.left, rect.right);
        crossCenterDist = Math.abs(cx - curCx);
        break;
    }

    if (!inDirection) continue;

    // Heavily prefer elements overlapping on the cross axis (same row/column), then nearest distance
    const score = primaryDist + crossGap * 2.8 + crossCenterDist * 0.18;
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

export function focusInitialControl(scopeRoot?: HTMLElement | null): boolean {
  const scope = scopeRoot ?? getActiveScope();
  const candidates = getFocusableElements(scope);
  if (candidates.length === 0) return false;

  const preferred =
    scope.querySelector<HTMLElement>(
      'button[aria-label="Play"], button[aria-label="Pause"], main button:not(:disabled), input:not(:disabled)'
    ) ?? candidates[0];

  const target = isElementVisible(preferred) ? preferred : candidates[0];
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
  return true;
}

function getDpadDirection(e: KeyboardEvent): DpadDirection | null {
  if (e.key === 'ArrowUp' || e.key === 'Up' || e.keyCode === 19 || e.keyCode === 38) return 'up';
  if (e.key === 'ArrowDown' || e.key === 'Down' || e.keyCode === 20 || e.keyCode === 40) return 'down';
  if (e.key === 'ArrowLeft' || e.key === 'Left' || e.keyCode === 21 || e.keyCode === 37) return 'left';
  if (e.key === 'ArrowRight' || e.key === 'Right' || e.keyCode === 22 || e.keyCode === 39) return 'right';
  return null;
}

function isDpadSelectKey(e: KeyboardEvent): boolean {
  return e.key === 'Select' || e.key === 'Accept' || e.key === 'Execute' || e.keyCode === 23;
}

export function initTvDpadNavigation(options?: TvDpadOptions): () => void {
  const root = document.documentElement;
  const tvDevice = isAndroidTvEnvironment();
  if (tvDevice) {
    root.dataset.tvDevice = 'true';
    root.dataset.tvDpad = 'true';
  }

  let lastMouseX = -1;
  let lastMouseY = -1;

  const enableDpadMode = () => {
    if (root.dataset.tvDpad !== 'true') {
      root.dataset.tvDpad = 'true';
    }
  };

  const onMouseMove = (e: MouseEvent) => {
    if (tvDevice) return;
    if (lastMouseX >= 0 && Math.hypot(e.clientX - lastMouseX, e.clientY - lastMouseY) > 6) {
      delete root.dataset.tvDpad;
    }
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  };

  const onTouchStart = (e: TouchEvent) => {
    if (!tvDevice && e.touches.length > 0) {
      delete root.dataset.tvDpad;
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return;

    // Android TV hardware Back / BrowserBack support
    if (e.key === 'GoBack' || e.key === 'BrowserBack') {
      if (options?.onBack?.()) {
        e.preventDefault();
        return;
      }
    }

    const active = document.activeElement as HTMLElement | null;
    const activeTag = active?.tagName;

    if (isDpadSelectKey(e)) {
      enableDpadMode();
      if (!active || active === document.body) {
        e.preventDefault();
        focusInitialControl();
        return;
      }
      if (
        activeTag === 'BUTTON' ||
        activeTag === 'A' ||
        active.getAttribute('role') === 'button' ||
        (activeTag === 'INPUT' &&
          ['checkbox', 'radio', 'button', 'submit'].includes(
            (active as HTMLInputElement).type
          ))
      ) {
        e.preventDefault();
        active.click();
      }
      return;
    }

    // Enter on custom role="button" elements
    if (e.key === 'Enter' && active?.getAttribute('role') === 'button' && activeTag !== 'BUTTON') {
      enableDpadMode();
      e.preventDefault();
      active.click();
      return;
    }

    const direction = getDpadDirection(e);
    if (!direction) return;

    enableDpadMode();

    // Let Left/Right work natively on sliders and text inputs
    if (activeTag === 'INPUT') {
      const inputType = (active as HTMLInputElement).type;
      if (inputType === 'range') {
        if (direction === 'left' || direction === 'right') {
          return;
        }
      } else if (
        ['text', 'search', 'url', 'password', 'email', 'number'].includes(inputType) &&
        (direction === 'left' || direction === 'right')
      ) {
        return;
      }
    }
    if (activeTag === 'TEXTAREA' && (direction === 'left' || direction === 'right')) {
      return;
    }
    if (activeTag === 'SELECT' && (direction === 'up' || direction === 'down')) {
      return;
    }

    const scope = getActiveScope();
    const candidates = getFocusableElements(scope);
    if (candidates.length === 0) return;

    if (!active || active === document.body || !scope.contains(active) || !isElementVisible(active)) {
      e.preventDefault();
      focusInitialControl(scope);
      return;
    }

    const next = findNextCandidate(active, candidates, direction);
    if (next) {
      e.preventDefault();
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('mousemove', onMouseMove, { passive: true });
  window.addEventListener('touchstart', onTouchStart, { passive: true });

  // Focus initial control automatically on TV after initial mount
  let initialTimer: number | undefined;
  if (tvDevice) {
    initialTimer = window.setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) {
        focusInitialControl();
      }
    }, 180);
  }

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('touchstart', onTouchStart);
    if (initialTimer !== undefined) {
      window.clearTimeout(initialTimer);
    }
  };
}
