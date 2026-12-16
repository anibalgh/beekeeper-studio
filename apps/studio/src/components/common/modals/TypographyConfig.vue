<template>
  <div class="config-page-content typography-config">
    <div class="typography-section">
      <div class="section-header">
        <div>
          <h3>Application &amp; Components</h3>
          <p class="section-desc">
            Font family and size used across menus, modals, tabs, and UI controls.
          </p>
        </div>
        <button
          type="button"
          class="btn btn-flat btn-small"
          @click="resetAppTypography"
        >
          Reset
        </button>
      </div>

      <control-row title="Font">
        <div class="font-controls">
          <select
            class="form-control"
            :value="appSelectValue"
            @change="onAppSelectChange($event.target.value)"
          >
            <option value="">System default</option>
            <option
              v-for="font in appFontOptions"
              :key="`app-${font}`"
              :value="font"
            >
              {{ font }}
            </option>
            <option value="__custom__">Custom…</option>
          </select>
          <input
            type="text"
            class="form-control"
            :value="appFontFamily"
            placeholder="system-ui, sans-serif"
            @change="saveSetting('appFontFamily', $event.target.value.trim())"
          >
        </div>
      </control-row>

      <control-row title="Size">
        <div class="size-controls">
          <input
            type="range"
            :min="minSize"
            :max="maxSize"
            :value="appFontSize"
            @input="saveAppSize($event.target.value)"
          >
          <input
            type="number"
            class="form-control size-number"
            :min="minSize"
            :max="maxSize"
            :value="appFontSize"
            @change="saveAppSize($event.target.value)"
          >
        </div>
      </control-row>

      <div
        class="typography-preview"
        :style="appPreviewStyle"
      >
        Application UI preview — Connection, Toolbar, and Dialog text ({{ appFontSize }}px)
      </div>
    </div>

    <hr>

    <div class="typography-section">
      <div class="section-header">
        <div>
          <h3>Query Editor, Results &amp; Left Sidebar</h3>
          <p class="section-desc">
            Font family and size for the SQL editor, query results grid, and left sidebar lists.
          </p>
        </div>
        <button
          type="button"
          class="btn btn-flat btn-small"
          @click="resetWorkspaceTypography"
        >
          Reset
        </button>
      </div>

      <control-row title="Font">
        <div class="font-controls">
          <select
            class="form-control"
            :value="workspaceSelectValue"
            @change="onWorkspaceSelectChange($event.target.value)"
          >
            <option value="">Default (monospace editor / app UI)</option>
            <option
              v-for="font in workspaceFontOptions"
              :key="`ws-${font}`"
              :value="font"
            >
              {{ font }}
            </option>
            <option value="__custom__">Custom…</option>
          </select>
          <input
            type="text"
            class="form-control"
            :value="workspaceFontFamily"
            placeholder="ui-monospace, monospace"
            @change="saveSetting('workspaceFontFamily', $event.target.value.trim())"
          >
        </div>
      </control-row>

      <control-row title="Size">
        <div class="size-controls">
          <input
            type="range"
            :min="minSize"
            :max="maxSize"
            :value="editorFontSize"
            @input="saveWorkspaceSize($event.target.value)"
          >
          <input
            type="number"
            class="form-control size-number"
            :min="minSize"
            :max="maxSize"
            :value="editorFontSize"
            @change="saveWorkspaceSize($event.target.value)"
          >
        </div>
      </control-row>

      <div
        class="typography-preview typography-preview-mono"
        :style="workspacePreviewStyle"
      >
        SELECT id, name FROM users WHERE active = 1; -- {{ editorFontSize }}px
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import Vue from "vue";
import ControlRow from "@/components/common/ControlRow.vue";
import {
  CURATED_APP_FONTS,
  CURATED_WORKSPACE_FONTS,
  DEFAULT_FONT_SIZE,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  clampFontSize,
} from "@/common/typography";

export default Vue.extend({
  name: "TypographyConfig",
  components: { ControlRow },
  data() {
    return {
      minSize: MIN_FONT_SIZE,
      maxSize: MAX_FONT_SIZE,
      localFonts: [] as string[],
    };
  },
  computed: {
    appFontFamily(): string {
      return String(this.$store.state.settings?.settings?.appFontFamily?.value || "");
    },
    appFontSize(): number {
      return clampFontSize(this.$store.state.settings?.settings?.appFontSize?.value);
    },
    workspaceFontFamily(): string {
      return String(this.$store.state.settings?.settings?.workspaceFontFamily?.value || "");
    },
    editorFontSize(): number {
      return clampFontSize(this.$store.state.settings?.settings?.editorFontSize?.value);
    },
    appFontOptions(): string[] {
      return Array.from(new Set([...CURATED_APP_FONTS, ...this.localFonts]));
    },
    workspaceFontOptions(): string[] {
      return Array.from(new Set([...CURATED_WORKSPACE_FONTS, ...this.localFonts]));
    },
    appSelectValue(): string {
      if (!this.appFontFamily) return "";
      return this.appFontOptions.includes(this.appFontFamily) ? this.appFontFamily : "__custom__";
    },
    workspaceSelectValue(): string {
      if (!this.workspaceFontFamily) return "";
      return this.workspaceFontOptions.includes(this.workspaceFontFamily) ? this.workspaceFontFamily : "__custom__";
    },
    appPreviewStyle(): Record<string, string> {
      return {
        fontFamily: this.appFontFamily || "var(--font-family)",
        fontSize: `${this.appFontSize}px`,
      };
    },
    workspacePreviewStyle(): Record<string, string> {
      return {
        fontFamily: this.workspaceFontFamily || "var(--font-family-mono)",
        fontSize: `${this.editorFontSize}px`,
      };
    },
  },
  mounted() {
    this.loadLocalFonts();
  },
  methods: {
    async loadLocalFonts() {
      const queryLocalFonts = (window as any).queryLocalFonts;
      if (typeof queryLocalFonts !== "function") return;
      try {
        const fonts = await queryLocalFonts();
        const families = new Set<string>();
        for (const f of fonts) {
          if (f?.family) families.add(`"${f.family}"`);
        }
        this.localFonts = Array.from(families).sort((a, b) => a.localeCompare(b));
      } catch {
        // Local Font Access API may be unavailable or denied in headless/sandboxed contexts
      }
    },
    async saveSetting(key: string, value: string | number) {
      await this.$store.dispatch("settings/save", { key, value });
    },
    onAppSelectChange(value: string) {
      if (value === "__custom__") return;
      this.saveSetting("appFontFamily", value);
    },
    onWorkspaceSelectChange(value: string) {
      if (value === "__custom__") return;
      this.saveSetting("workspaceFontFamily", value);
    },
    saveAppSize(raw: string | number) {
      this.saveSetting("appFontSize", clampFontSize(raw));
    },
    saveWorkspaceSize(raw: string | number) {
      this.saveSetting("editorFontSize", clampFontSize(raw));
    },
    async resetAppTypography() {
      await this.saveSetting("appFontFamily", "");
      await this.saveSetting("appFontSize", DEFAULT_FONT_SIZE);
    },
    async resetWorkspaceTypography() {
      await this.saveSetting("workspaceFontFamily", "");
      await this.saveSetting("editorFontSize", DEFAULT_FONT_SIZE);
    },
  },
});
</script>

<style lang="scss" scoped>
.typography-section {
  padding: 0.25rem 0;
}

.section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding-inline: 0.5rem;
  margin-bottom: 0.5rem;

  h3 {
    margin-bottom: 0.25rem;
    padding-inline: 0;
  }

  .section-desc {
    margin: 0;
    font-size: 0.85rem;
    color: var(--text-muted);
  }
}

.typography-config ::v-deep .control-row {
  padding-inline: 0.5rem;
  margin-bottom: 0.75rem;
  align-items: flex-start;

  .control-info {
    padding-top: 0.45rem;
  }

  .control {
    flex: 0 0 22rem;
    width: 22rem;
    max-width: 100%;
  }
}

.font-controls {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  width: 100%;
  min-width: 0;

  select.form-control,
  input.form-control {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    text-overflow: ellipsis;
  }
}

.size-controls {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;

  input[type="range"] {
    flex: 1 1 auto;
    min-width: 0;
  }

  .size-number {
    width: 4.5rem;
    flex: 0 0 auto;
    box-sizing: border-box;
  }
}

.typography-preview {
  margin: 0.5rem;
  padding: 0.75rem 1rem;
  border-radius: 4px;
  border: 1px solid var(--border-subtle);
  background: var(--query-editor-bg, var(--theme-bg));
  color: var(--text-dark);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
