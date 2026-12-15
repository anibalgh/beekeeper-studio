import { Module } from "vuex";
import { State as RootState } from "../index";
import Vue from "vue";
import type {
  GitCommitResult,
  GitStatus,
  GitTreeListing,
} from "@/backend/lib/git/GitWorkspaceService";

export type GitWorkspaceStatus = "closed" | "opening" | "open";

export interface GitWorkspacesState {
  status: GitWorkspaceStatus;
  repoPath: string | null;
  branch: string | null;
  remote: string | null;
  /** Porcelain status lines of the open repository */
  dirty: string[];
  ahead: number;
  behind: number;
  /** Root-level listing of the open repository; null when closed */
  tree: GitTreeListing | null;
  error: string | null;
}

/**
 * Git-backed script workspaces: groups are directories, scripts are files.
 * One repository is open per window at a time; the backend (utility process)
 * serializes git operations per repository, so this module only tracks state.
 */
export const GitWorkspacesModule: Module<GitWorkspacesState, RootState> = {
  namespaced: true,
  state: (): GitWorkspacesState => ({
    status: "closed",
    repoPath: null,
    branch: null,
    remote: null,
    dirty: [],
    ahead: 0,
    behind: 0,
    tree: null,
    error: null,
  }),
  getters: {
    isOpen(state): boolean {
      return state.status === "open";
    },
    workspaceName(state): string {
      if (!state.repoPath) return "";
      const parts = state.repoPath.replace(/[/\\]+$/, "").split(/[/\\]/);
      return parts[parts.length - 1] || state.repoPath;
    },
    isDirty(state): boolean {
      return state.dirty.length > 0;
    },
  },
  mutations: {
    setOpening(state) {
      state.status = "opening";
      state.error = null;
    },
    setOpened(state, { repoPath, branch, remote, dirty }) {
      state.status = "open";
      state.repoPath = repoPath;
      state.branch = branch;
      state.remote = remote;
      state.dirty = dirty;
      state.error = null;
    },
    setClosed(state) {
      state.status = "closed";
      state.repoPath = null;
      state.branch = null;
      state.remote = null;
      state.dirty = [];
      state.ahead = 0;
      state.behind = 0;
      state.tree = null;
      state.error = null;
    },
    setError(state, error: string) {
      state.error = error;
      if (state.status === "opening") state.status = "closed";
    },
    setTree(state, tree: GitTreeListing) {
      state.tree = tree;
    },
    setStatus(state, status: GitStatus) {
      state.branch = status.branch;
      state.ahead = status.ahead;
      state.behind = status.behind;
      state.dirty = status.dirty;
    },
  },
  actions: {
    /** Open a git repository as the active workspace and load its root tree. */
    async open(context, { repoPath }: { repoPath: string }): Promise<void> {
      context.commit("setOpening");
      try {
        const info = await Vue.prototype.$util.send("gitWorkspace/open", { repoPath });
        context.commit("setOpened", info);
        await context.dispatch("refreshTree");
      } catch (error: any) {
        context.commit("setError", error?.message ?? String(error));
        throw error;
      }
    },

    /** Initialize a new git repository in `dir` and open it. */
    async initRepo(context, { dir }: { dir: string }): Promise<void> {
      context.commit("setOpening");
      try {
        const info = await Vue.prototype.$util.send("gitWorkspace/initRepo", { dir });
        context.commit("setOpened", info);
        await context.dispatch("refreshTree");
      } catch (error: any) {
        context.commit("setError", error?.message ?? String(error));
        throw error;
      }
    },

    /** Close the open repository (the repository itself is left on disk). */
    async close(context): Promise<void> {
      const { repoPath } = context.state;
      if (repoPath) {
        try {
          await Vue.prototype.$util.send("gitWorkspace/close", { repoPath });
        } catch (error) {
          // closing is best-effort; state resets regardless
        }
      }
      context.commit("setClosed");
    },

    /** Re-read the root-level listing after a commit or external change. */
    async refreshTree(context): Promise<void> {
      const { repoPath } = context.state;
      if (!repoPath) return;
      const tree = await Vue.prototype.$util.send("gitWorkspace/listTree", { repoPath });
      context.commit("setTree", tree);
      await context.dispatch("refreshStatus");
    },

    /** List one directory level (groups + files) on demand. */
    async listDir(context, { relDir }: { relDir?: string }): Promise<GitTreeListing> {
      const { repoPath } = context.state;
      if (!repoPath) throw new Error("No git workspace is open");
      return Vue.prototype.$util.send("gitWorkspace/listTree", { repoPath, relDir });
    },

    async refreshStatus(context): Promise<void> {
      const { repoPath } = context.state;
      if (!repoPath) return;
      const status = await Vue.prototype.$util.send("gitWorkspace/status", { repoPath });
      context.commit("setStatus", status);
    },

    async readFile(context, { relPath }: { relPath: string }): Promise<string> {
      const { repoPath } = context.state;
      if (!repoPath) throw new Error("No git workspace is open");
      return Vue.prototype.$util.send("gitWorkspace/readFile", { repoPath, relPath });
    },

    /** Write + commit helper shared by the file actions. */
    async commitOp(context, { handler, args }): Promise<GitCommitResult> {
      const { repoPath } = context.state;
      if (!repoPath) throw new Error("No git workspace is open");
      const result = await Vue.prototype.$util.send(`gitWorkspace/${handler}`, {
        repoPath,
        ...args,
      });
      await context.dispatch("refreshTree");
      return result;
    },

    createFile(context, { relPath, content, message }: { relPath: string, content: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { handler: "createFile", args: { relPath, content, message } });
    },

    writeFile(context, { relPath, content, message }: { relPath: string, content: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { handler: "writeFile", args: { relPath, content, message } });
    },

    deleteFile(context, { relPath, message }: { relPath: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { handler: "deleteFile", args: { relPath, message } });
    },

    renameFile(context, { from, to, message }: { from: string, to: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { handler: "renameFile", args: { from, to, message } });
    },

    renameGroup(context, { from, to, message }: { from: string, to: string, message?: string }): Promise<GitCommitResult> {
      return context.dispatch("commitOp", { handler: "renameGroup", args: { from, to, message } });
    },

    /** Push to origin; credentials are resolved by the system git. */
    async push(context): Promise<{ ok: boolean, error?: string }> {
      const { repoPath } = context.state;
      if (!repoPath) return { ok: false, error: "No git workspace is open" };
      const result = await Vue.prototype.$util.send("gitWorkspace/push", { repoPath });
      if (result.ok) await context.dispatch("refreshStatus");
      return result;
    },
  },
};