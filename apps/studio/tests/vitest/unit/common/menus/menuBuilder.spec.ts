import { describe, it, expect, vi } from "vitest";
import MenuBuilder from "@/common/menus/MenuBuilder";
import { IMenuActionHandler } from "@/common/interfaces/IMenuActionHandler";
import { IGroupedUserSettings } from "@/common/transport/TransportUserSetting";
import { IPlatformInfo } from "@/common/IPlatformInfo";

const mocks = vi.hoisted(() => ({ unlocked: false }));
vi.mock("@/common/edition", () => ({
  get UNLOCKED_EDITION() {
    return mocks.unlocked;
  },
}));

const actionHandler = new Proxy({} as IMenuActionHandler, {
  get: () => vi.fn(),
});

function helpMenuIds(platform: Partial<IPlatformInfo>) {
  const builder = new MenuBuilder(
    {} as IGroupedUserSettings,
    actionHandler,
    platform as IPlatformInfo,
    {} as IBksConfig
  );
  const submenu = builder.helpMenu().submenu as Electron.MenuItemConstructorOptions[];
  return submenu.map((item) => item.id).filter(Boolean);
}

describe("MenuBuilder help menu", () => {
  const windows = { isWindows: true, isMac: false, isLinux: false };

  it("offers update checks and the release channel on Windows", () => {
    mocks.unlocked = false;
    const ids = helpMenuIds({ ...windows, isMsi: false });
    expect(ids).toContain("updatecheck");
    expect(ids).toContain("toggle-beta");
  });

  it("keeps update checks but hides the release channel for MSI installs", () => {
    mocks.unlocked = false;
    const ids = helpMenuIds({ ...windows, isMsi: true });
    expect(ids).toContain("updatecheck");
    expect(ids).not.toContain("toggle-beta");
  });

  it("hides update checks when the edition is unlocked", () => {
    mocks.unlocked = true;
    try {
      const ids = helpMenuIds({ ...windows, isMsi: false });
      expect(ids).not.toContain("updatecheck");
    } finally {
      mocks.unlocked = false;
    }
  });

  it("offers license key management on the licensed edition", () => {
    mocks.unlocked = false;
    const ids = helpMenuIds({ ...windows, isMsi: false });
    expect(ids).toContain("enter-license");
  });

  it("hides license key management when the edition is unlocked", () => {
    mocks.unlocked = true;
    try {
      const ids = helpMenuIds({ ...windows, isMsi: false });
      expect(ids).not.toContain("enter-license");
    } finally {
      mocks.unlocked = false;
    }
  });
});
