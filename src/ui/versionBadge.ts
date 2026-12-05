/** Formats the badge text, e.g. "v0.1.0 · a1b2c3d". */
export function versionLabel(version: string, commit: string): string {
  return `v${version} · ${commit}`;
}

/** Adds a small, low-contrast version badge to the bottom-right of `parent`. */
export function mountVersionBadge(parent: HTMLElement, version: string, commit: string): HTMLElement {
  const badge = document.createElement('div');
  badge.className = 'version-badge';
  badge.textContent = versionLabel(version, commit);
  Object.assign(badge.style, {
    position: 'absolute',
    right: '8px',
    bottom: '6px',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: '12px',
    lineHeight: '1',
    color: 'rgba(200, 210, 225, 0.35)',
    pointerEvents: 'none',
    userSelect: 'none',
    zIndex: '1000',
  } satisfies Partial<CSSStyleDeclaration>);
  parent.appendChild(badge);
  return badge;
}
