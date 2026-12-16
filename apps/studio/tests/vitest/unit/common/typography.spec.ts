import { describe, it, expect } from "vitest";
import {
  buildTypographyStyle,
  clampFontSize,
  computeRootFontSizePx,
  DEFAULT_FONT_SIZE,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
} from "@/common/typography";

describe("typography helpers", () => {
  it("clamps font sizes to valid bounds", () => {
    expect(clampFontSize(undefined)).toBe(DEFAULT_FONT_SIZE);
    expect(clampFontSize("bad")).toBe(DEFAULT_FONT_SIZE);
    expect(clampFontSize(0)).toBe(DEFAULT_FONT_SIZE);
    expect(clampFontSize(4)).toBe(MIN_FONT_SIZE);
    expect(clampFontSize(60)).toBe(MAX_FONT_SIZE);
    expect(clampFontSize(16.4)).toBe(16);
  });

  it("scales root html font-size proportionally from 14px -> 16px", () => {
    expect(computeRootFontSizePx(14)).toBe("16px");
    expect(computeRootFontSizePx(21)).toBe("24px");
  });

  it("builds style variables without overriding font-family when empty", () => {
    expect(buildTypographyStyle({
      appFontFamily: "",
      appFontSize: 15,
      workspaceFontFamily: "  ",
      editorFontSize: 16,
    })).toEqual({
      "--font-size": "15px",
      "--editor-font-size": "16px",
      "--workspace-font-size": "16px",
    });
  });

  it("sets app and workspace font-family variables when provided", () => {
    expect(buildTypographyStyle({
      appFontFamily: '"Inter", sans-serif',
      appFontSize: 14,
      workspaceFontFamily: '"JetBrains Mono", monospace',
      editorFontSize: 13,
    })).toEqual({
      "--font-size": "14px",
      "--font-family": '"Inter", sans-serif',
      "--editor-font-size": "13px",
      "--workspace-font-size": "13px",
      "--editor-font-family": '"JetBrains Mono", monospace',
      "--workspace-font-family": '"JetBrains Mono", monospace',
    });
  });
});
