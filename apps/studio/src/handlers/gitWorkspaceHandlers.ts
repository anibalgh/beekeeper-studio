import path from "path";
import {
  GitCommitResult,
  GitOpenInfo,
  GitStatus,
  GitTreeListing,
  GitWorkspaceService,
} from "@/backend/lib/git/GitWorkspaceService";

/**
 * IPC surface for git-backed script workspaces (see GIT-WORKSPACES-DESIGN.md).
 *
 * Runs in the utility process. One GitWorkspaceService per repository path is
 * kept in a module-level registry: the utility process is shared by all
 * windows, so two windows opening the same repo share the serialized queue.
 *
 * Every call carries `repoPath` explicitly; nothing is keyed by the session id,
 * so handlers stay stateless apart from the registry.
 */
export interface IGitWorkspaceHandlers {
  "gitWorkspace/open": ({ repoPath }: { repoPath: string }) => Promise<GitOpenInfo>,
  "gitWorkspace/close": ({ repoPath }: { repoPath: string }) => Promise<void>,
  "gitWorkspace/initRepo": ({ dir }: { dir: string }) => Promise<GitOpenInfo>,
  "gitWorkspace/listTree": ({ repoPath, relDir }: { repoPath: string, relDir?: string }) => Promise<GitTreeListing>,
  "gitWorkspace/readFile": ({ repoPath, relPath }: { repoPath: string, relPath: string }) => Promise<string>,
  "gitWorkspace/createFile": ({ repoPath, relPath, content, message }: { repoPath: string, relPath: string, content: string, message?: string }) => Promise<GitCommitResult>,
  "gitWorkspace/writeFile": ({ repoPath, relPath, content, message }: { repoPath: string, relPath: string, content: string, message?: string }) => Promise<GitCommitResult>,
  "gitWorkspace/deleteFile": ({ repoPath, relPath, message }: { repoPath: string, relPath: string, message?: string }) => Promise<GitCommitResult>,
  "gitWorkspace/renameFile": ({ repoPath, from, to, message }: { repoPath: string, from: string, to: string, message?: string }) => Promise<GitCommitResult>,
  "gitWorkspace/renameGroup": ({ repoPath, from, to, message }: { repoPath: string, from: string, to: string, message?: string }) => Promise<GitCommitResult>,
  "gitWorkspace/createGroup": ({ repoPath, relDir }: { repoPath: string, relDir: string }) => Promise<void>,
  "gitWorkspace/deleteGroup": ({ repoPath, relDir, message }: { repoPath: string, relDir: string, message?: string }) => Promise<GitCommitResult>,
  "gitWorkspace/status": ({ repoPath }: { repoPath: string }) => Promise<GitStatus>,
  "gitWorkspace/push": ({ repoPath }: { repoPath: string }) => Promise<{ ok: boolean, error?: string }>,
  "gitWorkspace/fetch": ({ repoPath }: { repoPath: string }) => Promise<{ ok: boolean, error?: string }>,
  "gitWorkspace/pull": ({ repoPath }: { repoPath: string }) => Promise<{ ok: boolean, error?: string }>,
}

const services = new Map<string, GitWorkspaceService>();

function serviceFor(repoPath: string): GitWorkspaceService {
  const key = path.resolve(repoPath);
  let service = services.get(key);
  if (!service) {
    service = new GitWorkspaceService(key);
    services.set(key, service);
  }
  return service;
}

export const GitWorkspaceHandlers: IGitWorkspaceHandlers = {
  "gitWorkspace/open": async ({ repoPath }) => {
    const service = serviceFor(repoPath);
    // open() validates the directory is a work tree and reports branch/remote/dirty
    return service.open();
  },

  "gitWorkspace/close": async ({ repoPath }) => {
    services.delete(path.resolve(repoPath));
  },

  "gitWorkspace/initRepo": async ({ dir }) => {
    const repoPath = await GitWorkspaceService.init(dir);
    services.set(repoPath, new GitWorkspaceService(repoPath));
    return services.get(repoPath).open();
  },

  "gitWorkspace/listTree": async ({ repoPath, relDir }) => {
    return serviceFor(repoPath).listTree(relDir);
  },

  "gitWorkspace/readFile": async ({ repoPath, relPath }) => {
    return serviceFor(repoPath).readFile(relPath);
  },

  "gitWorkspace/createFile": async ({ repoPath, relPath, content, message }) => {
    return serviceFor(repoPath).createFile(relPath, content, message);
  },

  "gitWorkspace/writeFile": async ({ repoPath, relPath, content, message }) => {
    return serviceFor(repoPath).writeFile(relPath, content, message);
  },

  "gitWorkspace/deleteFile": async ({ repoPath, relPath, message }) => {
    return serviceFor(repoPath).deleteFile(relPath, message);
  },

  "gitWorkspace/renameFile": async ({ repoPath, from, to, message }) => {
    return serviceFor(repoPath).renameFile(from, to, message);
  },
  "gitWorkspace/renameGroup": async ({ repoPath, from, to, message }) => {
    return serviceFor(repoPath).renameGroup(from, to, message);
  },

  "gitWorkspace/createGroup": async ({ repoPath, relDir }) => {
    return serviceFor(repoPath).createGroup(relDir);
  },

  "gitWorkspace/deleteGroup": async ({ repoPath, relDir, message }) => {
    return serviceFor(repoPath).deleteGroup(relDir, message);
  },

  "gitWorkspace/status": async ({ repoPath }) => {
    return serviceFor(repoPath).status();
  },

  "gitWorkspace/push": async ({ repoPath }) => {
    return serviceFor(repoPath).push();
  },

  "gitWorkspace/fetch": async ({ repoPath }) => {
    return serviceFor(repoPath).fetch();
  },

  "gitWorkspace/pull": async ({ repoPath }) => {
    return serviceFor(repoPath).pull();
  },
};