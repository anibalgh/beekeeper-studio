import { Module } from "vuex";
import { State as RootState } from "../index";
import Vue from "vue";
import type {
  GitCommitResult,
  GitOpenInfo,
  GitStatus,
  GitTreeListing,
} from "@/backend/lib/git/GitWorkspaceService";

/** Per-repository state; one entry per open repository, keyed by resolved repoPath. */
export interface GitRepoState {
  repoPath: string;
  branch: string | null;
  remote: string | null;
  /** Porcelain status lines of the repository */
  dirty: string[];
  ahead: number;
  behind: number;
  /** Root-level listing; null until the tree is loaded */
  tree: GitTreeListing | null;
  error: string | null;
}

export interface GitWorkspacesState {
  /** Open repositories in opening order (explicit: Record key order is not a contract) */
  openOrder: string[];
  repos: Record<string, GitRepoState>;
  activeRepoPath: string | null;
  /** Last open/init failure, surfaced in the empty state */
  error: string | null;
}

/**
 * Git-backed script workspaces: groups are directories, scripts are files.
 * Multiple repositories can be open per window. The backend (utility process)
 * keeps one serialized GitWorkspaceService per repository path, shared by all
 * windows, so this module only tracks state; every repo-scoped action carries
 * an explicit repoPath.
 */
export const GitWorkspacesModule: Module<GitWorkspacesState, RootState> = {
  namespaced: true,
  state: (): GitWorkspacesState => ({
    openOrder: [],
    repos: {},
    activeRepoPath: null,
    error: null,
  }),
  getters: {
    activeRepo(state): GitRepoState | null {
      if (!state.activeRepoPath) return null;
      return state.repos[state.activeRepoPath] ?? null;
    },
    openRepos(state): GitRepoState[] {
      return state.openOrder
        .map((repoPath) => state.repos[repoPath])
        .filter(Boolean);
    },
    isOpen(_state, getters): boolean {
      return !!getters.activeRepo;
    },
    workspaceName(_state, getters): string {
      const repo = getters.activeRepo as GitRepoState | null;
      if (!repo?.repoPath) return "";
      const parts = repo.repoPath.replace(/[/\\]+$/, "").split(/[/\\]/);
      return parts[parts.length - 1] || repo.repoPath;
    },
    isDirty(_state, getters): boolean {
      const repo = getters.activeRepo as GitRepoState | null;
      return !!repo && repo.dirty.length > 0;
    },
  },
  mutations: {
    setActiveRepo(state, repoPath: string | null) {
      state.activeRepoPath = repoPath;
    },
    setRepoOpened(state, info: GitOpenInfo) {
      const repoPath = info.repoPath;
      const existing = state.repos[repoPath];
      if (existing) {
        // Re-opening syncs the entry with the backend's current view
        existing.branch = info.branch;
        existing.remote = info.remote;
        existing.dirty = info.dirty;
      } else {
        state.repos = {
          ...state.repos,
          [repoPath]: {
            repoPath,
            branch: info.branch,
            remote: info.remote,
            dirty: info.dirty,
            ahead: 0,
            behind: 0,
            tree: null,
            error: null,
          },
        };
        state.openOrder = [...state.openOrder, repoPath];
      }
      state.activeRepoPath = repoPath;
      state.error = null;
    },
    setRepoClosed(state, repoPath: string) {
      if (!state.repos[repoPath]) return;
      const repos = { ...state.repos };
      delete repos[repoPath];
      state.repos = repos;
      state.openOrder = state.openOrder.filter((p) => p !== repoPath);
      if (state.activeRepoPath === repoPath) {
        state.activeRepoPath = state.openOrder[0] ?? null;
      }
    },
    setRepoError(state, { repoPath, error }: { repoPath: string, error: string }) {
      const repo = state.repos[repoPath];
      if (repo) repo.error = error;
    },
    setRepoTree(state, { repoPath, tree }: { repoPath: string, tree: GitTreeListing }) {
      const repo = state.repos[repoPath];
      if (repo) repo.tree = tree;
    },
    setRepoStatus(state, { repoPath, status }: { repoPath: string, status: GitStatus }) {
      const repo = state.repos[repoPath];
      if (!repo) return;
      repo.branch = status.branch;
      repo.ahead = status.ahead;
      repo.behind = status.behind;
      repo.dirty = status.dirty;
    },
    /** Open/init failure: kept module-level for the empty state. */
    setError(state, error: string) {
      state.error = error;
    },
    clearError(state) {
      state.error = null;
    },
  },
  actions: {
    /** Make an already-open repository the active one. */
    async setActive(context, { repoPath }: { repoPath: string }): Promise<void> {
      if (!context.state.repos[repoPath]) {
        throw new Error(`Git workspace is not open: ${repoPath}`);
      }
      context.commit("setActiveRepo", repoPath);
    },

    /** Open a git repository as an active workspace and load its root tree.
     *  Opening an already-open repository just makes it active. */
    async open(context, { repoPath }: { repoPath: string }): Promise<void> {
      if (context.state.repos[repoPath]) {
        context.commit("setActiveRepo", repoPath);
        return;
      }
      context.commit("clearError");
      try {
        const info = await Vue.prototype.$util.send("gitWorkspace/open", { repoPath });
        context.commit("setRepoOpened", info);
        await context.dispatch("refreshTree", { repoPath: info.repoPath });
      } catch (error: any) {
        context.commit("setError", error?.message ?? String(error));
        throw error;
      }
    },

    /** Initialize a new git repository in `dir` and open it. */
    async initRepo(context, { dir }: { dir: string }): Promise<void> {
      context.commit("clearError");
      try {
        const info = await Vue.prototype.$util.send("gitWorkspace/initRepo", { dir });
        context.commit("setRepoOpened", info);
        await context.dispatch("refreshTree", { repoPath: info.repoPath });
      } catch (error: any) {
        context.commit("setError", error?.message ?? String(error));
        throw error;
      }
    },

    /** Close an open repository (the repository itself is left on disk). */
    async close(context, { repoPath }: { repoPath: string }): Promise<void> {
      try {
        await Vue.prototype.$util.send("gitWorkspace/close", { repoPath });
      } catch (error) {
        // closing is best-effort; state resets regardless
      }
      context.commit("setRepoClosed", repoPath);
    },

    /** Re-read the root-level listing after a commit or external change. */
    async refreshTree(context, { repoPath }: { repoPath: string }): Promise<void> {
      if (!context.state.repos[repoPath]) {
        throw new Error(`Git workspace is not open: ${repoPath}`);
      }
      const tree = await Vue.prototype.$util.send("gitWorkspace/listTree", { repoPath });
      context.commit("setRepoTree", { repoPath, tree });
      await context.dispatch("refreshStatus", { repoPath });
    },

    /** List one directory level (groups + files) on demand. */
    async listDir(context, { repoPath, relDir }: { repoPath: string, relDir?: string }): Promise<GitTreeListing> {
      if (!context.state.repos[repoPath]) {
        throw new Error(`Git workspace is not open: ${repoPath}`);
      }
      return Vue.prototype.$util.send("gitWorkspace/listTree", { repoPath, relDir });
    },

    async refreshStatus(context, { repoPath }: { repoPath: string }): Promise<void> {
      if (!context.state.repos[repoPath]) {
        throw new Error(`Git workspace is not open: ${repoPath}`);
      }
      const status = await Vue.prototype.$util.send("gitWorkspace/status", { repoPath });
      context.commit("setRepoStatus", { repoPath, status });
    },

    async readFile(context, { repoPath, relPath }: { repoPath: string, relPath: string }): Promise<string> {
      if (!context.state.repos[repoPath]) {
        throw new Error(`Git workspace is not open: ${repoPath}`);
      }
      return Vue.prototype.$util.send("gitWorkspace/readFile", { repoPath, relPath });
    },

    /** Write + commit helper shared by the file actions. */
    async commitOp(context, { repoPath, handler, args }): Promise<GitCommitResult> {
      if (!context.state.repos[repoPath]) {
        throw new Error(`Git workspace is not open: ${repoPath}`);
      }
      const result = await Vue.prototype.$util.send(`gitWorkspace/${handler}`, {
        repoPath,
        ...args,
      });
      await context.dispatch("refreshTree", { repoPath });
      return result;
    },

    createFile(context, { repoPath, relPath, content, message }: { repoPath: string, relPath: string, content: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { repoPath, handler: "createFile", args: { relPath, content, message } });
    },

    writeFile(context, { repoPath, relPath, content, message }: { repoPath: string, relPath: string, content: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { repoPath, handler: "writeFile", args: { relPath, content, message } });
    },

    deleteFile(context, { repoPath, relPath, message }: { repoPath: string, relPath: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { repoPath, handler: "deleteFile", args: { relPath, message } });
    },

    renameFile(context, { repoPath, from, to, message }: { repoPath: string, from: string, to: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { repoPath, handler: "renameFile", args: { from, to, message } });
    },

    renameGroup(context, { repoPath, from, to, message }: { repoPath: string, from: string, to: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { repoPath, handler: "renameGroup", args: { from, to, message } });
    },

    /** Push to origin; credentials are resolved by the system git. */
    async push(context, { repoPath }: { repoPath: string }): Promise<{ ok: boolean, error?: string }> {
      if (!context.state.repos[repoPath]) {
        return { ok: false, error: `Git workspace is not open: ${repoPath}` };
      }
      const result = await Vue.prototype.$util.send("gitWorkspace/push", { repoPath });
      if (result.ok) await context.dispatch("refreshStatus", { repoPath });
      return result;
    },
  },
};