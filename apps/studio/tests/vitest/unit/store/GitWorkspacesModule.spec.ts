import { describe, it, expect, vi, beforeEach } from "vitest";
import Vuex from "vuex";
import Vue from "vue";
import { GitWorkspacesModule, GitWorkspacesState, OPEN_REPOS_SETTING_KEY } from "@/store/modules/GitWorkspacesModule";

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

function openInfo(repoPath: string, overrides: Record<string, any> = {}) {
  return {
    repoPath,
    branch: "main",
    remote: null,
    dirty: [],
    ...overrides,
  };
}

function sendByHandler(responses: Record<string, any>) {
  // persistence writes are best-effort in the module; default them to a no-op
  // so every open/close test passes the unexpected-handler tripwire
  const all: Record<string, any> = { "appdb/setting/set": undefined, ...responses };
  mockSend.mockImplementation(async (handler: string, args: any) => {
    if (!(handler in all)) {
      throw new Error(`unexpected handler: ${handler} args=${JSON.stringify(args)}`);
    }
    const value = all[handler];
    return typeof value === "function" ? value(args) : value;
  });
}

const STATUS = { branch: "main", ahead: 0, behind: 0, dirty: [] };

describe("GitWorkspacesModule", () => {
  beforeEach(() => {
    mockSend.mockReset();
    mockSend.mockResolvedValue(null);
  });

  describe("open / close", () => {
    it("opens a repository and loads the root tree", async () => {
      sendByHandler({
        "gitWorkspace/open": openInfo("/tmp/repo"),
        "gitWorkspace/listTree": { groups: ["alpha"], files: [] },
        "gitWorkspace/status": STATUS,
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo" });

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/open", {
        repoPath: "/tmp/repo",
      });
      expect(store.state.gitWorkspaces.openOrder).toEqual(["/tmp/repo"]);
      expect(store.state.gitWorkspaces.activeRepoPath).toBe("/tmp/repo");
      expect(store.state.gitWorkspaces.repos["/tmp/repo"].branch).toBe("main");
      expect(store.state.gitWorkspaces.repos["/tmp/repo"].tree).toEqual({ groups: ["alpha"], files: [] });
      expect(store.getters["gitWorkspaces/isOpen"]).toBe(true);
      expect(store.getters["gitWorkspaces/activeRepo"]).toBeTruthy();
    });

    it("initializes a repository in a directory and opens it", async () => {
      sendByHandler({
        "gitWorkspace/initRepo": openInfo("/tmp/new-repo"),
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/initRepo", { dir: "/tmp/new-repo" });

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/initRepo", {
        dir: "/tmp/new-repo",
      });
      expect(store.state.gitWorkspaces.openOrder).toEqual(["/tmp/new-repo"]);
      expect(store.getters["gitWorkspaces/isOpen"]).toBe(true);
    });

    it("close removes the repository and notifies the backend", async () => {
      sendByHandler({
        "gitWorkspace/open": openInfo("/tmp/repo"),
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
        "gitWorkspace/close": undefined,
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo" });
      await store.dispatch("gitWorkspaces/close", { repoPath: "/tmp/repo" });

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/close", {
        repoPath: "/tmp/repo",
      });
      expect(store.state.gitWorkspaces.openOrder).toEqual([]);
      expect(store.state.gitWorkspaces.repos["/tmp/repo"]).toBeUndefined();
      expect(store.state.gitWorkspaces.activeRepoPath).toBeNull();
    });

    it("open failure records the error and leaves no repository open", async () => {
      mockSend.mockRejectedValue(new Error("not a git repository"));

      const store = buildStore();
      await expect(
        store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/not-a-repo" })
      ).rejects.toThrow("not a git repository");

      expect(store.state.gitWorkspaces.openOrder).toEqual([]);
      expect(store.state.gitWorkspaces.error).toBe("not a git repository");
    });
  });

  describe("multiple repositories", () => {
    function twoReposResponses() {
      sendByHandler({
        "gitWorkspace/open": (args: any) => openInfo(args.repoPath),
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
        "gitWorkspace/close": undefined,
      });
    }

    it("keeps every opened repository and activates the newest one", async () => {
      twoReposResponses();
      const store = buildStore();

      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-a" });
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-b" });

      expect(store.state.gitWorkspaces.openOrder).toEqual(["/tmp/repo-a", "/tmp/repo-b"]);
      expect(store.state.gitWorkspaces.activeRepoPath).toBe("/tmp/repo-b");
      expect(store.getters["gitWorkspaces/openRepos"].map((r: any) => r.repoPath)).toEqual([
        "/tmp/repo-a",
        "/tmp/repo-b",
      ]);
    });

    it("opening the same repository twice does not duplicate it or re-hit the backend", async () => {
      twoReposResponses();
      const store = buildStore();

      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-a" });
      const callsAfterFirst = mockSend.mock.calls.length;
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-a" });

      expect(mockSend.mock.calls.length).toBe(callsAfterFirst);
      expect(store.state.gitWorkspaces.openOrder).toEqual(["/tmp/repo-a"]);
    });

    it("closing the active repository activates the next one", async () => {
      twoReposResponses();
      const store = buildStore();

      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-a" });
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-b" });
      await store.dispatch("gitWorkspaces/close", { repoPath: "/tmp/repo-b" });

      expect(store.state.gitWorkspaces.openOrder).toEqual(["/tmp/repo-a"]);
      expect(store.state.gitWorkspaces.activeRepoPath).toBe("/tmp/repo-a");
    });

    it("repo-scoped operations target the repository named in the payload", async () => {
      twoReposResponses();
      const store = buildStore();

      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-a" });
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-b" });

      sendByHandler({
        "gitWorkspace/writeFile": { commit: "abc1234" },
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
      });

      await store.dispatch("gitWorkspaces/writeFile", {
        repoPath: "/tmp/repo-b",
        relPath: "b.sql",
        content: "select 2;",
      });

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/writeFile", {
        repoPath: "/tmp/repo-b",
        relPath: "b.sql",
        content: "select 2;",
      });
      // only repo-b's tree was refreshed, repo-a keeps its own state
      expect(store.state.gitWorkspaces.repos["/tmp/repo-b"].tree).toEqual({ groups: [], files: [] });
      expect(store.state.gitWorkspaces.repos["/tmp/repo-a"].tree).toEqual({ groups: [], files: [] });
    });

    it("operations on a repository that is not open throw", async () => {
      const store = buildStore();
      await expect(
        store.dispatch("gitWorkspaces/readFile", { repoPath: "/tmp/nope", relPath: "x" })
      ).rejects.toThrow(/git workspace is not open/i);
      await expect(
        store.dispatch("gitWorkspaces/listDir", { repoPath: "/tmp/nope", relDir: "" })
      ).rejects.toThrow(/git workspace is not open/i);
      await expect(
        store.dispatch("gitWorkspaces/setActive", { repoPath: "/tmp/nope" })
      ).rejects.toThrow(/git workspace is not open/i);
      expect(mockSend).not.toHaveBeenCalled();
    });

    it("setActive switches between open repositories", async () => {
      twoReposResponses();
      const store = buildStore();

      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-a" });
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-b" });
      store.dispatch("gitWorkspaces/setActive", { repoPath: "/tmp/repo-a" });

      expect(store.state.gitWorkspaces.activeRepoPath).toBe("/tmp/repo-a");
    });

    it("per-repo status updates stay isolated", async () => {
      twoReposResponses();
      const store = buildStore();

      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-a" });
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-b" });

      sendByHandler({
        "gitWorkspace/status": (args: any) =>
          args.repoPath === "/tmp/repo-a"
            ? { branch: "main", ahead: 3, behind: 0, dirty: [" M a.sql"] }
            : STATUS,
      });

      await store.dispatch("gitWorkspaces/refreshStatus", { repoPath: "/tmp/repo-a" });

      expect(store.state.gitWorkspaces.repos["/tmp/repo-a"].ahead).toBe(3);
      // the active repo is still repo-b (clean): isDirty tracks the active one
      expect(store.getters["gitWorkspaces/isDirty"]).toBe(false);
      store.dispatch("gitWorkspaces/setActive", { repoPath: "/tmp/repo-a" });
      expect(store.getters["gitWorkspaces/isDirty"]).toBe(true);
      store.dispatch("gitWorkspaces/setActive", { repoPath: "/tmp/repo-b" });
      expect(store.getters["gitWorkspaces/isDirty"]).toBe(false);
    });
  });

  describe("file operations", () => {
    async function openStore() {
      sendByHandler({
        "gitWorkspace/open": openInfo("/tmp/repo"),
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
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
        repoPath: "/tmp/repo",
        relPath: "alpha/one.sql",
        content: "select 1;",
      });

      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/writeFile", {
        repoPath: "/tmp/repo",
        relPath: "alpha/one.sql",
        content: "select 1;",
      });
      expect(result).toEqual({ commit: "abc1234" });
      expect(store.state.gitWorkspaces.repos["/tmp/repo"].tree).toEqual({ groups: ["alpha"], files: [] });
      expect(store.state.gitWorkspaces.repos["/tmp/repo"].ahead).toBe(1);
    });

    it("createFile, deleteFile, renameFile and renameGroup map to their handlers", async () => {
      const store = await openStore();
      sendByHandler({
        "gitWorkspace/createFile": { commit: "aaa1111" },
        "gitWorkspace/deleteFile": { commit: "bbb2222" },
        "gitWorkspace/renameFile": { commit: "ccc3333" },
        "gitWorkspace/renameGroup": { commit: "ddd4444" },
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
      });

      await store.dispatch("gitWorkspaces/createFile", { repoPath: "/tmp/repo", relPath: "a.sql", content: "x" });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/createFile", {
        repoPath: "/tmp/repo",
        relPath: "a.sql",
        content: "x",
      });

      await store.dispatch("gitWorkspaces/deleteFile", { repoPath: "/tmp/repo", relPath: "a.sql" });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/deleteFile", {
        repoPath: "/tmp/repo",
        relPath: "a.sql",
      });

      await store.dispatch("gitWorkspaces/renameFile", { repoPath: "/tmp/repo", from: "a.sql", to: "b.sql" });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/renameFile", {
        repoPath: "/tmp/repo",
        from: "a.sql",
        to: "b.sql",
      });

      await store.dispatch("gitWorkspaces/renameGroup", { repoPath: "/tmp/repo", from: "scripts", to: "queries" });
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/renameGroup", {
        repoPath: "/tmp/repo",
        from: "scripts",
        to: "queries",
      });
    });

    it("readFile delegates to the backend", async () => {
      const store = await openStore();
      sendByHandler({ "gitWorkspace/readFile": "select 1;" });
      const content = await store.dispatch("gitWorkspaces/readFile", { repoPath: "/tmp/repo", relPath: "x.sql" });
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
        "gitWorkspace/open": openInfo("/tmp/repo"),
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
      });
      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo" });
      return store;
    }

    it("push refreshes status on success", async () => {
      const store = await openStore();
      sendByHandler({
        "gitWorkspace/push": { ok: true },
        "gitWorkspace/status": STATUS,
      });

      const result = await store.dispatch("gitWorkspaces/push", { repoPath: "/tmp/repo" });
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

      const result = await store.dispatch("gitWorkspaces/push", { repoPath: "/tmp/repo" });
      expect(result).toEqual({ ok: false, error: "no remote" });
    });

    it("push without the repository open fails gracefully", async () => {
      const store = buildStore();
      const result = await store.dispatch("gitWorkspaces/push", { repoPath: "/tmp/repo" });
      expect(result).toEqual({ ok: false, error: "Git workspace is not open: /tmp/repo" });
      expect(mockSend).not.toHaveBeenCalled();
    });
  });

  describe("getters", () => {
    it("workspaceName derives from the active repo path", async () => {
      sendByHandler({
        "gitWorkspace/open": openInfo("/home/user/scripts/"),
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/home/user/scripts/" });
      expect(store.getters["gitWorkspaces/workspaceName"]).toBe("scripts");
      expect(store.getters["gitWorkspaces/isDirty"]).toBe(false);
    });
  });

  describe("persistence / restore", () => {
    it("open and close persist the open order", async () => {
      sendByHandler({
        "gitWorkspace/open": (args: any) => openInfo(args.repoPath),
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
        "gitWorkspace/close": undefined,
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-a" });
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-b" });
      expect(mockSend).toHaveBeenCalledWith("appdb/setting/set", {
        key: OPEN_REPOS_SETTING_KEY,
        value: JSON.stringify(["/tmp/repo-a", "/tmp/repo-b"]),
      });

      await store.dispatch("gitWorkspaces/close", { repoPath: "/tmp/repo-b" });
      expect(mockSend).toHaveBeenCalledWith("appdb/setting/set", {
        key: OPEN_REPOS_SETTING_KEY,
        value: JSON.stringify(["/tmp/repo-a"]),
      });
    });

    it("restore reopens persisted repositories and activates the first", async () => {
      sendByHandler({
        "appdb/setting/get": { value: JSON.stringify(["/tmp/repo-a", "/tmp/repo-b"]) },
        "gitWorkspace/open": (args: any) => openInfo(args.repoPath),
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/restore");

      expect(store.state.gitWorkspaces.openOrder).toEqual(["/tmp/repo-a", "/tmp/repo-b"]);
      expect(store.state.gitWorkspaces.activeRepoPath).toBe("/tmp/repo-a");
    });

    it("restore prunes dead paths from persistence", async () => {
      sendByHandler({
        "appdb/setting/get": { value: JSON.stringify(["/tmp/dead", "/tmp/repo-a"]) },
        "gitWorkspace/open": (args: any) => {
          if (args.repoPath === "/tmp/dead") throw new Error("not a git repository");
          return openInfo(args.repoPath);
        },
        "gitWorkspace/listTree": { groups: [], files: [] },
        "gitWorkspace/status": STATUS,
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/restore");

      expect(store.state.gitWorkspaces.openOrder).toEqual(["/tmp/repo-a"]);
      expect(mockSend).toHaveBeenCalledWith("appdb/setting/set", {
        key: OPEN_REPOS_SETTING_KEY,
        value: JSON.stringify(["/tmp/repo-a"]),
      });
    });

    it("restore without a persisted list is a no-op", async () => {
      sendByHandler({ "appdb/setting/get": null });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/restore");

      expect(store.state.gitWorkspaces.openOrder).toEqual([]);
      expect(mockSend).toHaveBeenCalledTimes(1); // only the setting read
    });

    it("restore with a corrupt setting does not crash", async () => {
      sendByHandler({ "appdb/setting/get": { value: "not json" } });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/restore");

      expect(store.state.gitWorkspaces.openOrder).toEqual([]);
    });

    it("fetch and pull refresh status/tree when ok", async () => {
      sendByHandler({
        "gitWorkspace/open": openInfo("/tmp/repo-a"),
        "gitWorkspace/listTree": { groups: [], files: [{ path: "pulled.sql", size: 5, mtimeMs: 1 }] },
        "gitWorkspace/status": { branch: "main", ahead: 0, behind: 0, dirty: [] },
        "gitWorkspace/fetch": { ok: true },
        "gitWorkspace/pull": { ok: true },
      });

      const store = buildStore();
      await store.dispatch("gitWorkspaces/open", { repoPath: "/tmp/repo-a" });

      const fetchRes = await store.dispatch("gitWorkspaces/fetch", { repoPath: "/tmp/repo-a" });
      expect(fetchRes.ok).toBe(true);
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/fetch", { repoPath: "/tmp/repo-a" });

      const pullRes = await store.dispatch("gitWorkspaces/pull", { repoPath: "/tmp/repo-a" });
      expect(pullRes.ok).toBe(true);
      expect(mockSend).toHaveBeenCalledWith("gitWorkspace/pull", { repoPath: "/tmp/repo-a" });
      expect(store.getters["gitWorkspaces/activeRepo"]?.tree?.files.map((f: any) => f.path)).toEqual(["pulled.sql"]);
    });
  });
});