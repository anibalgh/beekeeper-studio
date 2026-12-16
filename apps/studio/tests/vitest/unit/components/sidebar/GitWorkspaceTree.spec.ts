import { describe, it, expect, vi, beforeEach } from "vitest";
import Vue from "vue";
import { mount } from "@vue/test-utils";
import GitWorkspaceTree from "@/components/sidebar/core/GitWorkspaceTree.vue";
import store from "@/store";
import { AppEvent } from "@/common/AppEvent";

const mockSend = vi.fn();
Vue.prototype.$util = { send: mockSend };

const mockNotyError = vi.fn();
const mockNoty = Object.assign(vi.fn(), { error: mockNotyError });

const pickDir = vi.fn();
const openMenu = vi.fn();

const OPEN_INFO = {
  repoPath: "/tmp/repo",
  branch: "main",
  remote: null,
  dirty: [],
};

const EMPTY_TREE = { groups: [], files: [] };

function responses(map: Record<string, any>) {
  mockSend.mockImplementation(async (handler: string) => {
    if (!(handler in map)) throw new Error(`unexpected handler: ${handler}`);
    return map[handler];
  });
}

function mountTree() {
  return mount(GitWorkspaceTree, {
    store,
    directives: {
      tooltip: () => {},
    },
    mocks: {
      $native: { dialog: { showOpenDialogSync: pickDir } },
      $noty: mockNoty,
      $bks: { openMenu },
    },
  });
}

function resetStore() {
  store.commit("gitWorkspaces/clearError");
  store.commit("gitWorkspaces/setRepoClosed", OPEN_INFO.repoPath);
  store.commit("gitWorkspaces/setActiveRepo", null);
}

describe("GitWorkspaceTree.vue", () => {
  beforeEach(() => {
    mockSend.mockReset();
    mockSend.mockResolvedValue(null);
    mockNotyError.mockReset();
    pickDir.mockReset();
    pickDir.mockReturnValue(["/tmp/repo"]);
    openMenu.mockReset();
    resetStore();
  });

  describe("closed state", () => {
    it("shows the open/init empty state", () => {
      const wrapper = mountTree();
      expect(wrapper.text()).toContain("Git Scripts");
      expect(wrapper.text()).toContain("No Git repository open");
      expect(wrapper.text()).toContain("Open repository…");
      expect(wrapper.text()).toContain("Initialize repository…");
    });

    it("opening a repository loads the tree", async () => {
      responses({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": { groups: ["alpha"], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });
      pickDir.mockReturnValue(["/tmp/repo"]);

      const wrapper = mountTree();
      await wrapper.vm.openExisting();
      await Vue.nextTick();

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/open", { repoPath: "/tmp/repo" });
      expect(wrapper.vm.isOpen).toBe(true);
      expect(wrapper.text()).toContain("alpha");
      expect(wrapper.text()).toContain("main");
    });

    it("initializing a repository opens it", async () => {
      responses({
        "gitWorkspace/initRepo": OPEN_INFO,
        "gitWorkspace/listTree": EMPTY_TREE,
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });
      pickDir.mockReturnValue(["/tmp/new"]);

      const wrapper = mountTree();
      await wrapper.vm.initNew();
      await Vue.nextTick();

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/initRepo", { dir: "/tmp/new" });
      expect(wrapper.vm.isOpen).toBe(true);
    });

    it("surfaces open errors via noty", async () => {
      mockSend.mockRejectedValue(new Error("not a git repository"));
      const wrapper = mountTree();
      await wrapper.vm.openExisting();
      expect(mockNotyError).toHaveBeenCalledWith("not a git repository");
      expect(wrapper.vm.isOpen).toBe(false);
    });
  });

  describe("open state", () => {
    beforeEach(async () => {
      responses({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": {
          groups: ["alpha"],
          files: [{ path: "root.sql", size: 1, mtimeMs: 0 }],
        },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });
      const wrapper = mountTree();
      await wrapper.vm.openExisting();
      await Vue.nextTick();
    });

    it("renders root groups and files", () => {
      const wrapper = mountTree();
      // rows are computed from store state; re-mount to pick up the open state
      expect(wrapper.vm.rows.map((r: any) => r.kind)).toContain("group");
      expect(wrapper.vm.rows.map((r: any) => r.kind)).toContain("file");
      expect(wrapper.text()).toContain("root.sql");
    });

    it("expanding a group lazily loads its listing", async () => {
      mockSend.mockImplementation(async (handler: string, args: any) => {
        if (handler === "gitWorkspace/listTree") {
          // the root listing vs. the expanded group listing, keyed by relDir
          if (args?.relDir === "alpha") {
            return { groups: [], files: [{ path: "alpha/one.sql", size: 1, mtimeMs: 0 }] };
          }
          return { groups: ["alpha"], files: [] };
        }
        if (handler === "gitWorkspace/status") {
          return { branch: "main", ahead: 0, behind: 0, dirty: [] };
        }
        if (handler === "gitWorkspace/open") return OPEN_INFO;
        throw new Error(`unexpected handler: ${handler}`);
      });

      const wrapper = mountTree();
      await wrapper.vm.toggleGroup("alpha");
      await Vue.nextTick();

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/listTree", {
        repoPath: "/tmp/repo",
        relDir: "alpha",
      });
      expect(wrapper.vm.rows.map((r: any) => r.relPath)).toContain("alpha/one.sql");
    });

    it("closing resets to the empty state", async () => {
      const wrapper = mountTree();
      await wrapper.vm.closeRepo();
      await Vue.nextTick();
      expect(wrapper.vm.isOpen).toBe(false);
      expect(wrapper.text()).toContain("No Git repository open");
    });

    it("push action is only offered with a remote", async () => {
      const wrapper = mountTree();
      expect(wrapper.vm.remote).toBeNull();
      expect(wrapper.find('[title="Push to origin"]').exists()).toBe(false);

      store.commit("gitWorkspaces/setRepoOpened", {
        ...OPEN_INFO,
        remote: "git@example.com:repo.git",
      });
      await Vue.nextTick();
      expect(wrapper.find('[title="Push to origin"]').exists()).toBe(true);
    });
  });

  describe("file operations", () => {
    async function openTree() {
      mockSend.mockImplementation(async (handler: string) => {
        if (handler === "gitWorkspace/open") return OPEN_INFO;
        if (handler === "gitWorkspace/listTree") return EMPTY_TREE;
        if (handler === "gitWorkspace/status") {
          return { branch: "main", ahead: 0, behind: 0, dirty: [] };
        }
        if (handler === "gitWorkspace/createFile") return { commit: "abc1234" };
        if (handler === "gitWorkspace/renameFile") return { commit: "def5678" };
        if (handler === "gitWorkspace/renameGroup") return { commit: "mno7890" };
        if (handler === "gitWorkspace/deleteFile") return { commit: "ghi9012" };
        if (handler === "gitWorkspace/writeFile") return { commit: "jkl3456" };
        if (handler === "gitWorkspace/listDir") return EMPTY_TREE;
        throw new Error(`unexpected handler: ${handler}`);
      });
      const wrapper = mountTree();
      await wrapper.vm.openExisting();
      await Vue.nextTick();
      return wrapper;
    }

    it("creates a top-level file through the inline input", async () => {
      const wrapper = await openTree();
      wrapper.vm.startNewFile(".");
      await Vue.nextTick();

      wrapper.vm.inputValue = "scripts/one.sql";
      await wrapper.vm.commitInput();
      await Vue.nextTick();

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/createFile", {
        repoPath: "/tmp/repo",
        relPath: "scripts/one.sql",
        content: "",
      });
    });

    it("renames a file through the inline input", async () => {
      const wrapper = await openTree();
      wrapper.vm.startRename("old.sql");
      wrapper.vm.inputValue = "new.sql";
      await wrapper.vm.commitInput();
      await Vue.nextTick();

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/renameFile", {
        repoPath: "/tmp/repo",
        from: "old.sql",
        to: "new.sql",
      });
    });

    it("renames a group through the inline input", async () => {
      const wrapper = await openTree();
      wrapper.vm.startRenameGroup("scripts");
      wrapper.vm.inputValue = "queries";
      await wrapper.vm.commitInput();
      await Vue.nextTick();

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/renameGroup", {
        repoPath: "/tmp/repo",
        from: "scripts",
        to: "queries",
      });
    });

    it("relocates local tree state after a group rename", async () => {
      const wrapper = await openTree();
      wrapper.vm.expandedDirs = ["scripts", "scripts/sub", "other"];
      wrapper.vm.selectedFile = "scripts/one.sql";
      wrapper.vm.dirListings = { scripts: { groups: [], files: [] } };
      wrapper.vm.relocateSubtreeState("scripts", "queries");

      expect(wrapper.vm.expandedDirs).toEqual(["queries", "queries/sub", "other"]);
      expect(wrapper.vm.selectedFile).toBe("queries/one.sql");
      expect(Object.keys(wrapper.vm.dirListings)).toEqual(["queries"]);
    });

    it("group context menu offers rename", async () => {
      const wrapper = await openTree();
      wrapper.vm.groupMenu({} as MouseEvent, {
        key: "group:scripts",
        kind: "group",
        depth: 0,
        name: "scripts",
        relPath: "scripts",
        expanded: false,
      } as any);

      const options = openMenu.mock.calls[0][0].options;
      expect(options.map((o: any) => o.name)).toContain("Rename…");
    });

    it("deletes a file", async () => {
      const wrapper = await openTree();
      await wrapper.vm.deleteFile("gone.sql");
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/deleteFile", {
        repoPath: "/tmp/repo",
        relPath: "gone.sql",
      });
    });

    it("double-clicking a file emits the openGitFile event", async () => {
      const wrapper = await openTree();
      // seed a file row directly through the store tree state
      store.commit("gitWorkspaces/setRepoTree", {
        repoPath: OPEN_INFO.repoPath,
        tree: {
          groups: [],
          files: [{ path: "alpha/one.sql", size: 1, mtimeMs: 0 }],
        },
      });
      await Vue.nextTick();

      const emitted: any[] = [];
      const listener = (payload: any) => emitted.push(payload);
      wrapper.vm.$root.$on(AppEvent.openGitFile, listener);

      wrapper.vm.openFile({ relPath: "alpha/one.sql" } as any);
      expect(emitted).toEqual([{ repoPath: "/tmp/repo", relPath: "alpha/one.sql" }]);

      wrapper.vm.$root.$off(AppEvent.openGitFile, listener);
    });

    it("createFile errors surface via noty", async () => {
      mockSend.mockImplementation(async (handler: string) => {
        if (handler === "gitWorkspace/createFile") throw new Error("File already exists: a.sql");
        throw new Error(`unexpected handler: ${handler}`);
      });
      const wrapper = mountTree();
      store.commit("gitWorkspaces/setRepoOpened", OPEN_INFO);
      wrapper.vm.startNewFile(".");
      wrapper.vm.inputValue = "a.sql";
      await wrapper.vm.commitInput();
      expect(mockNotyError).toHaveBeenCalledWith("File already exists: a.sql");
      // input stays open so the user can fix the name
      expect(wrapper.vm.inputMode).toBe("new");
    });
  });
});