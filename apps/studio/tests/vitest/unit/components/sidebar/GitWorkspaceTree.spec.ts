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

const REPO_B = "/tmp/repo-b";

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
  store.commit("gitWorkspaces/setRepoClosed", REPO_B);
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
      // let the repoPath watcher settle before opening the inline input
      await Vue.nextTick();
      wrapper.vm.startNewFile(".");
      wrapper.vm.inputValue = "a.sql";
      await wrapper.vm.commitInput();
      expect(mockNotyError).toHaveBeenCalledWith("File already exists: a.sql");
      // input stays open so the user can fix the name
      expect(wrapper.vm.inputMode).toBe("new");
    });
  });

  describe("multiple repositories", () => {
    function multiRepoSend(listTreeByRepo: Record<string, any> = {}) {
      mockSend.mockImplementation(async (handler: string, args: any) => {
        if (handler === "gitWorkspace/open") {
          return { repoPath: args.repoPath, branch: "main", remote: null, dirty: [] };
        }
        if (handler === "gitWorkspace/listTree") {
          return listTreeByRepo[`${args.repoPath}:${args.relDir ?? "."}`] ?? EMPTY_TREE;
        }
        if (handler === "gitWorkspace/status") {
          return { branch: "main", ahead: 0, behind: 0, dirty: [] };
        }
        throw new Error(`unexpected handler: ${handler}`);
      });
    }

    it("opening a second repository adds it to the picker and activates it", async () => {
      multiRepoSend();
      const wrapper = mountTree();

      pickDir.mockReturnValue([OPEN_INFO.repoPath]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();
      pickDir.mockReturnValue([REPO_B]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();

      expect(store.state.gitWorkspaces.openOrder).toEqual([OPEN_INFO.repoPath, REPO_B]);
      expect(store.state.gitWorkspaces.activeRepoPath).toBe(REPO_B);
      const options = wrapper.findAll(".git-repo-picker option");
      expect(options.length).toBe(2);
      expect(options.at(0).text()).toBe("repo");
      expect(options.at(1).text()).toBe("repo-b");
      // the picker shows the active repo
      expect((wrapper.find(".git-repo-picker select").element as HTMLSelectElement).value).toBe(REPO_B);
    });

    it("re-opening an already open repository does not duplicate its picker entry", async () => {
      multiRepoSend();
      const wrapper = mountTree();

      pickDir.mockReturnValue([OPEN_INFO.repoPath]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();
      await wrapper.vm.openExisting();
      await Vue.nextTick();

      expect(store.state.gitWorkspaces.openOrder).toEqual([OPEN_INFO.repoPath]);
      expect(wrapper.findAll(".git-repo-picker option").length).toBe(1);
    });

    it("switching repos through the picker restores per-repo expansion state", async () => {
      multiRepoSend({
        [`${OPEN_INFO.repoPath}:.`]: { groups: ["alpha"], files: [] },
        [`${OPEN_INFO.repoPath}:alpha`]: { groups: [], files: [{ path: "alpha/one.sql", size: 1, mtimeMs: 0 }] },
      });
      const wrapper = mountTree();

      // open repo A and expand one of its groups
      pickDir.mockReturnValue([OPEN_INFO.repoPath]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();
      await wrapper.vm.toggleGroup("alpha");
      await Vue.nextTick();
      expect(wrapper.vm.expandedDirs).toEqual(["alpha"]);

      // opening repo B makes it active: its tree state starts empty
      pickDir.mockReturnValue([REPO_B]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();
      expect(store.state.gitWorkspaces.activeRepoPath).toBe(REPO_B);
      expect(wrapper.vm.expandedDirs).toEqual([]);

      // switch back to repo A through the picker: expansion state survives
      await wrapper.vm.onRepoSelect({ target: { value: OPEN_INFO.repoPath } } as any);
      await Vue.nextTick();
      expect(store.state.gitWorkspaces.activeRepoPath).toBe(OPEN_INFO.repoPath);
      expect(wrapper.vm.expandedDirs).toEqual(["alpha"]);
      expect(wrapper.vm.rows.map((r: any) => r.relPath)).toContain("alpha/one.sql");

      // and switching to B again leaves it empty
      await wrapper.vm.onRepoSelect({ target: { value: REPO_B } } as any);
      await Vue.nextTick();
      expect(wrapper.vm.expandedDirs).toEqual([]);
    });

    it("closing the active repository falls back to the remaining one", async () => {
      multiRepoSend();
      const wrapper = mountTree();

      pickDir.mockReturnValue([OPEN_INFO.repoPath]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();
      pickDir.mockReturnValue([REPO_B]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();

      await wrapper.vm.closeRepo();
      await Vue.nextTick();

      expect(store.state.gitWorkspaces.openOrder).toEqual([OPEN_INFO.repoPath]);
      expect(store.state.gitWorkspaces.activeRepoPath).toBe(OPEN_INFO.repoPath);
      // the picker still shows the remaining repo (not the empty state)
      expect(wrapper.findAll(".git-repo-picker option").length).toBe(1);
    });

    it("pullRepo dispatches gitWorkspaces/pull and surfaces errors", async () => {
      responses({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": { groups: ["alpha"], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
        "gitWorkspace/pull": { ok: false, error: "Not possible to fast-forward" },
      });
      const wrapper = mountTree();
      pickDir.mockReturnValue([OPEN_INFO.repoPath]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();

      await wrapper.vm.pullRepo();
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/pull", { repoPath: OPEN_INFO.repoPath });
      expect(mockNotyError).toHaveBeenCalledWith("Not possible to fast-forward");
    });

    it("createGroup and deleteGroup dispatch actions and update tree state", async () => {
      responses({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": { groups: ["alpha"], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
        "gitWorkspace/createGroup": undefined,
        "gitWorkspace/deleteGroup": { commit: "abc1234" },
      });
      const wrapper = mountTree();
      pickDir.mockReturnValue([OPEN_INFO.repoPath]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();

      wrapper.vm.startNewGroup(".");
      wrapper.vm.onInput({ target: { value: "analytics" } } as any);
      await wrapper.vm.commitInput();
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/createGroup", {
        repoPath: OPEN_INFO.repoPath,
        relDir: "analytics",
      });

      wrapper.vm.expandedDirs = ["alpha", "alpha/sub"];
      wrapper.vm.selectedFile = "alpha/q.sql";
      await wrapper.vm.deleteGroup("alpha");
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/deleteGroup", {
        repoPath: OPEN_INFO.repoPath,
        relDir: "alpha",
        message: undefined,
      });
      expect(wrapper.vm.expandedDirs).toEqual([]);
      expect(wrapper.vm.selectedFile).toBeNull();
    });

    it("closeRepo emits closeGitRepoTabs with the closed repoPath", async () => {
      responses({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
        "gitWorkspace/close": undefined,
      });
      const wrapper = mountTree();
      const emitted: string[] = [];
      wrapper.vm.$root.$on(AppEvent.closeGitRepoTabs, (p: string) => emitted.push(p));

      pickDir.mockReturnValue([OPEN_INFO.repoPath]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();

      await wrapper.vm.closeRepo();
      expect(emitted).toEqual([OPEN_INFO.repoPath]);
    });

    it("refreshes active repo on window focus with throttling", async () => {
      responses({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });
      const wrapper = mountTree();
      pickDir.mockReturnValue([OPEN_INFO.repoPath]);
      await wrapper.vm.openExisting();
      await Vue.nextTick();

      mockSend.mockClear();
      window.dispatchEvent(new Event("focus"));
      await Vue.nextTick();
      await new Promise((r) => setTimeout(r, 10));

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/listTree", { repoPath: OPEN_INFO.repoPath });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/status", { repoPath: OPEN_INFO.repoPath });

      // Second focus within 2s is throttled
      mockSend.mockClear();
      window.dispatchEvent(new Event("focus"));
      await Vue.nextTick();
      expect(mockSend).not.toHaveBeenCalled();

      wrapper.destroy();
    });
  });
});