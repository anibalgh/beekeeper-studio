import { describe, it, expect, vi, beforeEach } from "vitest";
import Vue from "vue";
import Vuex from "vuex";
import { mount } from "@vue/test-utils";
import TypographyConfig from "@/components/common/modals/TypographyConfig.vue";

Vue.use(Vuex);

describe("TypographyConfig.vue", () => {
  let saveMock: ReturnType<typeof vi.fn>;
  let store: any;

  beforeEach(() => {
    saveMock = vi.fn().mockResolvedValue(undefined);
    store = new Vuex.Store({
      modules: {
        settings: {
          namespaced: true,
          state: {
            settings: {
              appFontFamily: { value: '"Inter", sans-serif' },
              appFontSize: { value: 15 },
              workspaceFontFamily: { value: '"JetBrains Mono", monospace' },
              editorFontSize: { value: 16 },
            },
          },
          actions: {
            save: saveMock,
          },
        },
      },
    });
  });

  it("renders current app and workspace typography values", () => {
    const wrapper = mount(TypographyConfig, { store });
    expect(wrapper.text()).toContain("Application & Components");
    expect(wrapper.text()).toContain("Query Editor, Results & Left Sidebar");
    expect(wrapper.text()).toContain("(15px)");
    expect(wrapper.text()).toContain("-- 16px");
  });

  it("dispatches clamped font sizes and resets both profiles", async () => {
    const wrapper = mount(TypographyConfig, { store });
    await (wrapper.vm as any).saveAppSize(99);
    expect(saveMock).toHaveBeenCalledWith(expect.anything(), { key: "appFontSize", value: 28 });

    await (wrapper.vm as any).saveWorkspaceSize(6);
    expect(saveMock).toHaveBeenCalledWith(expect.anything(), { key: "editorFontSize", value: 10 });

    saveMock.mockClear();
    await (wrapper.vm as any).resetAppTypography();
    expect(saveMock).toHaveBeenCalledWith(expect.anything(), { key: "appFontFamily", value: "" });
    expect(saveMock).toHaveBeenCalledWith(expect.anything(), { key: "appFontSize", value: 14 });

    saveMock.mockClear();
    await (wrapper.vm as any).resetWorkspaceTypography();
    expect(saveMock).toHaveBeenCalledWith(expect.anything(), { key: "workspaceFontFamily", value: "" });
    expect(saveMock).toHaveBeenCalledWith(expect.anything(), { key: "editorFontSize", value: 14 });
  });
});
