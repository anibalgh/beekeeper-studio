import { describe, it, expect, vi, beforeEach } from "vitest";
import Vuex from "vuex";
import Vue from "vue";
import { GitWorkspacesModule, GitWorkspacesState } from "@/store/modules/GitWorkspacesModule";

Vue.use(Vuex);

const mockSend = vi.fn();
Vue.prototype.$util = { send: mockSend };

function buildStore() {
  return new Vuex.Store<{ gitWorkspaces?: GitWorkspacesState }>({
    state: {},
    modules: {
      gitWorkspaces: GitWorkspacesModule,
    },
  });
}

const OPEN_INFO = {
  repoPath: "/tmp/repo",
  branch: "main",
  remote: null,
  dirty: [],
};

function sendByHandler(responses: Record<string, any>) {
  mockSend.mockImplementation(async (handler: string, args: any) => {
    if (!(handler in responses)) {
      throw new Error(`unexpected handler: ${handler} args=${JSON.stringify(args)}`);
    }
    const value = responses[handler];
    return typeof value === "function" ? value(args) : value;
  });
}

describe("GitWorkspacesModule", () => {
  beforeEach(() => {
    mockSend.mockReset();
    mockSend.mockResolvedValue(null);
  });

  describe("open / close", () => {
    it("opens a repository and loads the root tree", async () => {
      sendByHandler({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": { groups: ["alpha"], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo" });

      expect(mockSend).toHaveBeenNthCalledWith(1, "gitWorkspace/open", {
        repoPath: "/tmp/repo",
      });
      expect(store.state.gitWorkspaces.status).toBe("open");
      expect(store.state.gitWorkspaces.repoPath).toBe("/tmp/repo");
      expect(store.state.gitWorkspaces.branch).toBe("main");
      expect(store.state.gitWorkspaces.tree).toEqual({ groups: ["alpha"], files: [] });
      expect(store.getters["gitWorkspaces/isOpen"]).toBe(true);
    });

    it("initializes a repository in a directory and opens it", async () => {
      sendByHandler({
        "gitWorkspace/initRepo": OPEN_INFO,
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/initRepo", { dir: "/tmp/new-repo" });

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/initRepo", {
        dir: "/tmp/new-repo",
      });
      expect(store.state.gitWorkspaces.status).toBe("open");
    });

    it("close resets the state and notifies the backend", async () => {
      sendByHandler({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
        "gitWorkspace/close": undefined,
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo" });
      await store.dispatch("gitWorkspaces/close");

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/close", {
        repoPath: "/tmp/repo",
      });
      expect(store.state.gitWorkspaces.status).toBe("closed");
      expect(store.state.gitWorkspaces.repoPath).toBeNull();
      expect(store.state.gitWorkspaces.tree).toBeNull();
    });

    it("open failure records the error and leaves the state closed", async () => {
      mockSend.mockRejectedValue(new Error("not a git repository"));

      const store = buildStore();
      await expect(
        store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/not-a-repo" })
      ).rejects.toThrow("not a git repository");

      expect(store.state.gitWorkspaces.status).toBe("closed");
      expect(store.state.gitWorkspaces.error).toBe("not a git repository");
    });
  });

  describe("file operations", () => {
    async function openStore() {
      sendByHandler({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });
      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo" });
      return store;
    }

    it("writeFile sends the handler with repoPath and refreshes the tree", async () => {
      const store = await openStore();
      sendByHandler({
        "gitWorkspace/writeFile": { commit: "abc1234" },
        "gitWorkspace/listTree": { groups: ["alpha"], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 1, behind: 0, dirty: [] },
      });

      const result = await store.dispatch("gitWorkspaces/writeFile", {
        relPath: "alpha/one.sql",
        content: "select 1;",
      });

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/writeFile", {
        repoPath: "/tmp/repo",
        relPath: "alpha/one.sql",
        content: "select 1;",
      });
      expect(result).toEqual({ commit: "abc1234" });
      expect(store.state.gitWorkspaces.tree).toEqual({ groups: ["alpha"], files: [] });
      expect(store.state.gitWorkspaces.ahead).toBe(1);
    });

    it("createFile, deleteFile, renameFile and renameGroup map to their handlers", async () => {
      const store = await openStore();
      sendByHandler({
        "gitWorkspace/createFile": { commit: "aaa1111" },
        "gitWorkspace/deleteFile": { commit: "bbb2222" },
        "gitWorkspace/renameFile": { commit: "ccc3333" },
        "gitWorkspace/renameGroup": { commit: "ddd4444" },
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });

      await store.dispatch("gitWorkspaces/createFile", { relPath: "a.sql", content: "x" });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/createFile", {
        repoPath: "/tmp/repo",
        relPath: "a.sql",
        content: "x",
      });

      await store.dispatch("gitWorkspaces/deleteFile", { relPath: "a.sql" });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/deleteFile", {
        repoPath: "/tmp/repo",
        relPath: "a.sql",
      });

      await store.dispatch("gitWorkspaces/renameFile", { from: "a.sql", to: "b.sql" });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/renameFile", {
        repoPath: "/tmp/repo",
        from: "a.sql",
        to: "b.sql",
      });

      await store.dispatch("gitWorkspaces/renameGroup", { from: "scripts", to: "queries" });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/renameGroup", {
        repoPath: "/tmp/repo",
        from: "scripts",
        to: "queries",
      });
    });

    it("readFile and listDir require an open workspace", async () => {
      const store = buildStore();
      await expect(store.dispatch("gitWorkspaces/readFile", { relPath: "x" })).rejects.toThrow(
        /no git workspace is open/i
      );
      await expect(store.dispatch("gitWorkspaces/listDir", { relDir: "" })).rejects.toThrow(
        /no git workspace is open/i
      );
      expect(mockSend).not.toHaveBeenCalled();
    });

    it("readFile delegates to the backend", async () => {
      const store = await openStore();
      sendByHandler({ "gitWorkspace/readFile": "select 1;" });
      const content = await store.dispatch("gitWorkspaces/readFile", { relPath: "x.sql" });
      expect(content).toBe("select 1;");
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/readFile", {
        repoPath: "/tmp/repo",
        relPath: "x.sql",
      });
    });
  });

  describe("push", () => {
    async function openStore() {
      sendByHandler({
        "gitWorkspace/open": OPEN_INFO,
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });
      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo" });
      return store;
    }

    it("push refreshes status on success", async () => {
      const store = await openStore();
      sendByHandler({
        "gitWorkspace/push": { ok: true },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });

      const result = await store.dispatch("gitWorkspaces/push");
      expect(result).toEqual({ ok: true });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/push", {
        repoPath: "/tmp/repo",
      });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/status", {
        repoPath: "/tmp/repo",
      });
    });

    it("push failure is returned, not thrown", async () => {
      const store = await openStore();
      sendByHandler({ "gitWorkspace/push": { ok: false, error: "no remote" } });

      const result = await store.dispatch("gitWorkspaces/push");
      expect(result).toEqual({ ok: false, error: "no remote" });
    });

    it("push without an open workspace fails gracefully", async () => {
      const store = buildStore();
      const result = await store.dispatch("gitWorkspaces/push");
      expect(result).toEqual({ ok: false, error: "No git workspace is open" });
      expect(mockSend).not.toHaveBeenCalled();
    });
  });

  describe("getters", () => {
    it("workspaceName derives from the repo path", async () => {
      sendByHandler({
        "gitWorkspace/open": { ...OPEN_INFO, repoPath: "/home/user/scripts/" },
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/home/user/scripts/" });
      expect(store.getters["gitWorkspaces/workspaceName"]).toBe("scripts");
      expect(store.getters["gitWorkspaces/isDirty"]).toBe(false);
    });
  });
});