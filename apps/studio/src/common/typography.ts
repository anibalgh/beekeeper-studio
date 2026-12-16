export const DEFAULT_FONT_SIZE = 14;
export const MIN_FONT_SIZE = 10;
export const MAX_FONT_SIZE = 28;

export const CURATED_APP_FONTS: string[] = [
  'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  '"Inter", system-ui, sans-serif',
  '"Roboto", system-ui, sans-serif',
  '"Noto Sans", system-ui, sans-serif',
  '"Ubuntu", system-ui, sans-serif',
  '"Segoe UI", system-ui, sans-serif',
  'Arial, Helvetica, sans-serif',
];

export const CURATED_WORKSPACE_FONTS: string[] = [
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  '"JetBrains Mono", monospace',
  '"Fira Code", monospace',
  '"Source Code Pro", monospace',
  '"Cascadia Code", monospace',
  '"IBM Plex Mono", monospace',
  'Consolas, "Courier New", monospace',
];

export function clampFontSize(raw: unknown, fallback = DEFAULT_FONT_SIZE): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(num)));
}

/**
 * Scale the document root `html` font-size proportionally from the 14px app
 * baseline (where 1rem = 16px) so rem-based layout rules scale with appFontSize.
 */
export function computeRootFontSizePx(appFontSize: number): string {
  const clamped = clampFontSize(appFontSize);
  const scaled = Math.round(((clamped / DEFAULT_FONT_SIZE) * 16) * 100) / 100;
  return `${scaled}px`;
}

export interface TypographyInput {
  appFontFamily?: string | null;
  appFontSize?: number | null;
  workspaceFontFamily?: string | null;
  editorFontSize?: number | null;
}

export function buildTypographyStyle(input: TypographyInput): Record<string, string> {
  const appSize = clampFontSize(input.appFontSize);
  const wsSize = clampFontSize(input.editorFontSize);
  const style: Record<string, string> = {
    '--font-size': `${appSize}px`,
    '--editor-font-size': `${wsSize}px`,
    '--workspace-font-size': `${wsSize}px`,
  };

  const appFamily = typeof input.appFontFamily === 'string' ? input.appFontFamily.trim() : '';
  if (appFamily) {
    style['--font-family'] = appFamily;
  }

  const wsFamily = typeof input.workspaceFontFamily === 'string' ? input.workspaceFontFamily.trim() : '';
  if (wsFamily) {
    style['--editor-font-family'] = wsFamily;
    style['--workspace-font-family'] = wsFamily;
  }

  return style;
}
