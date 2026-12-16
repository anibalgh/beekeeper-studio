import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";
import rawLog from "@bksLogger";

const log = rawLog.scope("GitWorkspaceService");
const execFileAsync = promisify(execFile);

const MAX_BUFFER = 10 * 1024 * 1024;

export class GitError extends Error {
  constructor(message: string, public stderr?: string) {
    super(message);
    this.name = "GitError";
  }
}

export interface GitFileEntry {
  /** Path relative to the repo root, posix separators */
  path: string;
  size: number;
  mtimeMs: number;
}

export interface GitTreeListing {
  /** Subdirectories of relDir, basenames */
  groups: string[];
  files: GitFileEntry[];
}

export interface GitStatus {
  branch: string | null;
  ahead: number;
  behind: number;
  /** Porcelain status lines */
  dirty: string[];
}

export interface GitOpenInfo {
  repoPath: string;
  branch: string | null;
  remote: string | null;
  dirty: string[];
}

export interface GitCommitResult {
  /** Commit hash, or null when the operation left nothing to commit */
  commit: string | null;
}

export interface GitWorkspaceServiceOptions {
  /** Commit author name; falls back to the repo/global git config */
  userName?: string;
  userEmail?: string;
}

const DEFAULT_USER_NAME = "Beekeeper Studio";
const DEFAULT_USER_EMAIL = "beekeeper-studio@localhost";

/**
 * Git-backed script workspaces: groups are directories, scripts are files.
 * Every mutating operation stages its path and commits it; push is opt-in and
 * delegates credentials to the system git (credential helper / ssh-agent).
 *
 * Lives in the utility process. All git operations are serialized through a
 * promise queue so two windows committing to the same repo cannot interleave
 * index writes.
 */
export class GitWorkspaceService {
  private repoPath: string;
  private userName?: string;
  private userEmail?: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(repoPath: string, options: GitWorkspaceServiceOptions = {}) {
    this.repoPath = path.resolve(repoPath);
    this.userName = options.userName;
    this.userEmail = options.userEmail;
  }

  getRoot(): string {
    return this.repoPath;
  }

  /** Serialize git operations: one at a time, in order. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    // Keep the queue alive regardless of this operation's outcome
    this.queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async git(args: string[], opts: { allowFailure?: boolean } = {}): Promise<string> {
    try {
      const { stdout } = await execFileAsync(
        "git",
        ["-C", this.repoPath, ...args],
        { maxBuffer: MAX_BUFFER }
      );
      return stdout;
    } catch (error: any) {
      const stderr = String(error.stderr ?? error.message ?? "").trim();
      if (opts.allowFailure) return "";
      log.debug("git", args.join(" "), "failed:", stderr);
      throw new GitError(stderr || `git ${args[0]} failed`, stderr);
    }
  }

  private async gitConfig(key: string): Promise<string> {
    const out = await this.git(["config", "--get", key], { allowFailure: true });
    return out.trim();
  }

  /** Commit, respecting repo/global git config and falling back to defaults when unset. */
  private async commit(message: string): Promise<GitCommitResult> {
    const name = this.userName ?? ((await this.gitConfig("user.name")) || DEFAULT_USER_NAME);
    const email = this.userEmail ?? ((await this.gitConfig("user.email")) || DEFAULT_USER_EMAIL);
    const out = await this.git([
      "-c", `user.name=${name}`,
      "-c", `user.email=${email}`,
      "commit",
      "-m", message,
    ]);
    const match = out.match(/^\[[^\]]+\s+([0-9a-f]{7,})/m);
    return { commit: match ? match[1] : null };
  }

  /** Resolve a repo-relative path and refuse anything escaping the repo. */
  private resolveRel(relPath: string): string {
    const cleaned = (relPath ?? "").replace(/^[/\\]+/, "");
    const abs = path.resolve(this.repoPath, cleaned);
    const within =
      abs === this.repoPath || abs.startsWith(this.repoPath + path.sep);
    if (!within) throw new GitError(`Path escapes the repository: ${relPath}`);
    return abs;
  }

  private async hasChanges(relPath?: string): Promise<boolean> {
    const args = ["status", "--porcelain", "--"];
    if (relPath) args.push(relPath);
    const out = await this.git(args);
    return out.trim().length > 0;
  }

  // ---- repo lifecycle -------------------------------------------------

  static async isGitRepo(dir: string): Promise<boolean> {
    try {
      const { stdout } = await execFileAsync(
        "git",
        ["-C", path.resolve(dir), "rev-parse", "--is-inside-work-tree"],
        { maxBuffer: MAX_BUFFER }
      );
      return stdout.trim() === "true";
    } catch {
      return false;
    }
  }

  static async init(dir: string): Promise<string> {
    const resolved = path.resolve(dir);
    fs.mkdirSync(resolved, { recursive: true });
    await execFileAsync("git", ["init", resolved], { maxBuffer: MAX_BUFFER });
    return resolved;
  }

  open(): Promise<GitOpenInfo> {
    return this.enqueue(async () => {
      const inside = await this.git(["rev-parse", "--is-inside-work-tree"]);
      if (inside.trim() !== "true") {
        throw new GitError(`Not a git repository: ${this.repoPath}`);
      }
      const [branch, remote, status] = await Promise.all([
        this.currentBranch(),
        this.remoteUrl(),
        this.porcelainStatus(),
      ]);
      return {
        repoPath: this.repoPath,
        branch,
        remote,
        dirty: status,
      };
    });
  }

  private async currentBranch(): Promise<string | null> {
    // symbolic-ref reads the HEAD ref itself, so it works on a fresh repo with
    // no commits yet (unborn HEAD), where rev-parse would fail. Detached HEAD
    // has no symbolic ref and reports null.
    const out = await this.git(["symbolic-ref", "--short", "HEAD"], {
      allowFailure: true,
    });
    return out.trim() || null;
  }

  private async remoteUrl(): Promise<string | null> {
    const out = await this.git(["remote", "get-url", "origin"], {
      allowFailure: true,
    });
    const url = out.trim();
    return url || null;
  }

  private async porcelainStatus(): Promise<string[]> {
    const out = await this.git(["status", "--porcelain"]);
    return out
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }

  // ---- tree -----------------------------------------------------------

  listTree(relDir = "."): Promise<GitTreeListing> {
    return this.enqueue(async () => {
      const abs = this.resolveRel(relDir);
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(abs, { withFileTypes: true });
      } catch (error: any) {
        if (error.code === "ENOENT") return { groups: [], files: [] };
        throw new GitError(`Cannot list ${relDir}: ${error.message}`);
      }
      const groups: string[] = [];
      const files: GitFileEntry[] = [];
      for (const entry of entries) {
        if (entry.name === ".git") continue;
        if (entry.isDirectory()) {
          groups.push(entry.name);
        } else if (entry.isFile()) {
          const stat = await fs.promises.stat(path.join(abs, entry.name));
          files.push({
            path: path
              .join(relDir === "." ? "" : relDir, entry.name)
              .split(path.sep)
              .join("/"),
            size: stat.size,
            mtimeMs: stat.mtimeMs,
          });
        }
      }
      groups.sort((a, b) => a.localeCompare(b));
      files.sort((a, b) => a.path.localeCompare(b.path));
      return { groups, files };
    });
  }

  // ---- files ----------------------------------------------------------

  async readFile(relPath: string): Promise<string> {
    return this.enqueue(async () => {
      const abs = this.resolveRel(relPath);
      let content: Buffer;
      try {
        content = await fs.promises.readFile(abs);
      } catch (error: any) {
        throw new GitError(
          error.code === "ENOENT"
            ? `File not found: ${relPath}`
            : `Cannot read ${relPath}: ${error.message}`
        );
      }
      // NUL byte in the first 8KiB: treat as binary, refuse
      const head = content.subarray(0, 8192);
      if (head.includes(0)) {
        throw new GitError(`Binary file, not editable as text: ${relPath}`);
      }
      return content.toString("utf8");
    });
  }

  /** Create a new file and commit it. Fails when it already exists. */
  createFile(relPath: string, content: string, message?: string): Promise<GitCommitResult> {
    return this.enqueue(async () => {
      const abs = this.resolveRel(relPath);
      if (fs.existsSync(abs)) {
        throw new GitError(`File already exists: ${relPath}`);
      }
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      await fs.promises.writeFile(abs, content, "utf8");
      await this.git(["add", "--", relPath]);
      if (!(await this.hasChanges(relPath))) return { commit: null };
      return this.commit(message ?? `Add ${relPath}`);
    });
  }

  /** Write (create or overwrite) a file and commit it. */
  writeFile(relPath: string, content: string, message?: string): Promise<GitCommitResult> {
    return this.enqueue(async () => {
      const abs = this.resolveRel(relPath);
      const existed = fs.existsSync(abs);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      await fs.promises.writeFile(abs, content, "utf8");
      await this.git(["add", "--", relPath]);
      if (!(await this.hasChanges(relPath))) return { commit: null };
      return this.commit(message ?? `${existed ? "Update" : "Add"} ${relPath}`);
    });
  }

  /** Delete a file (and empty parent dirs are left alone) and commit it. */
  deleteFile(relPath: string, message?: string): Promise<GitCommitResult> {
    return this.enqueue(async () => {
      const abs = this.resolveRel(relPath);
      if (!fs.existsSync(abs)) {
        throw new GitError(`File not found: ${relPath}`);
      }
      await fs.promises.unlink(abs);
      await this.git(["add", "-A", "--", relPath]);
      if (!(await this.hasChanges(relPath))) return { commit: null };
      return this.commit(message ?? `Delete ${relPath}`);
    });
  }

  /** Rename/move a file within the repo and commit it. */
  renameFile(from: string, to: string, message?: string): Promise<GitCommitResult> {
    return this.enqueue(async () => {
      const fromAbs = this.resolveRel(from);
      const toAbs = this.resolveRel(to);
      if (!fs.existsSync(fromAbs)) {
        throw new GitError(`File not found: ${from}`);
      }
      if (fs.existsSync(toAbs)) {
        throw new GitError(`Target already exists: ${to}`);
      }
      fs.mkdirSync(path.dirname(toAbs), { recursive: true });
      await this.git(["mv", "--", from, to]);
      if (!(await this.hasChanges(from)) && !(await this.hasChanges(to))) {
        return { commit: null };
      }
      return this.commit(message ?? `Rename ${from} → ${to}`);
    });
  }

  /** Rename/move a group (directory) within the repo and commit tracked changes.
   * Git tracks files, not directories, so an empty/untracked group rename is a
   * plain filesystem move with no commit. */
  renameGroup(from: string, to: string, message?: string): Promise<GitCommitResult> {
    return this.enqueue(async () => {
      const fromAbs = this.resolveRel(from);
      const toAbs = this.resolveRel(to);
      if (!fs.existsSync(fromAbs) || !fs.statSync(fromAbs).isDirectory()) {
        throw new GitError(`Group not found: ${from}`);
      }
      if (fs.existsSync(toAbs)) {
        throw new GitError(`Target already exists: ${to}`);
      }
      // Git tracks files, not directories: only tracked content produces a
      // commit. `git add` fatals on pathspecs matching nothing, so stage only
      // when the group had tracked files; untracked content stays untracked.
      const tracked = await this.git(["ls-files", "--", `${from}/`], { allowFailure: true });
      fs.mkdirSync(path.dirname(toAbs), { recursive: true });
      fs.renameSync(fromAbs, toAbs);
      if (!tracked.trim()) return { commit: null };
      // Stage the move: deletions under `from`, additions under `to`.
      await this.git(["add", "-A", "--", from, to]);
      if (!(await this.hasChanges(from)) && !(await this.hasChanges(to))) {
        return { commit: null };
      }
      return this.commit(message ?? `Rename group ${from} → ${to}`);
    });
  }

  /** Create an empty group (directory) on disk. Git does not track empty dirs,
   * so it commits once the first file inside is created. */
  createGroup(relDir: string): Promise<void> {
    return this.enqueue(async () => {
      const abs = this.resolveRel(relDir);
      if (fs.existsSync(abs)) {
        throw new GitError(`Group already exists: ${relDir}`);
      }
      fs.mkdirSync(abs, { recursive: true });
    });
  }

  /** Delete a group (directory) and commit removals for any tracked files inside. */
  deleteGroup(relDir: string, message?: string): Promise<GitCommitResult> {
    return this.enqueue(async () => {
      const abs = this.resolveRel(relDir);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
        throw new GitError(`Group not found: ${relDir}`);
      }
      const tracked = await this.git(["ls-files", "--", `${relDir}/`], { allowFailure: true });
      await fs.promises.rm(abs, { recursive: true, force: true });
      if (!tracked.trim()) return { commit: null };
      await this.git(["add", "-A", "--", relDir]);
      if (!(await this.hasChanges(relDir))) return { commit: null };
      return this.commit(message ?? `Delete group ${relDir}`);
    });
  }

  // ---- sync -------------------------------------------------------------

  async status(): Promise<GitStatus> {
    return this.enqueue(async () => {
      const [branch, dirty] = await Promise.all([
        this.currentBranch(),
        this.porcelainStatus(),
      ]);
      let ahead = 0;
      let behind = 0;
      const counts = await this.git(
        ["rev-list", "--count", "--left-right", "@{upstream}...HEAD"],
        { allowFailure: true }
      );
      // `rev-list --left-right @{upstream}...HEAD` outputs "<behind>\t<ahead>"
      const [behindStr, aheadStr] = counts.trim().split("\t");
      behind = parseInt(behindStr ?? "0", 10) || 0;
      ahead = parseInt(aheadStr ?? "0", 10) || 0;
      return { branch, ahead, behind, dirty };
    });
  }

  /** Push to origin. Credentials are resolved by the system git. */
  async push(): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(async () => {
      try {
        // A branch that has never been pushed has no upstream: plain `git push`
        // refuses it, so set the upstream on the first push.
        const upstream = await this.git(
          ["rev-parse", "--abbrev-ref", "@{upstream}"],
          { allowFailure: true }
        );
        const args = upstream.trim() ? ["push"] : ["push", "-u", "origin", "HEAD"];
        await this.git(args);
        return { ok: true };
      } catch (error: any) {
        return { ok: false, error: error.stderr || error.message };
      }
    });
  }

  /** Fetch remote refs and prune deleted tracking branches. */
  async fetch(): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(async () => {
      try {
        await this.git(["fetch", "--prune"]);
        return { ok: true };
      } catch (error: any) {
        return { ok: false, error: error.stderr || error.message };
      }
    });
  }

  /** Fast-forward pull from the configured upstream; refuses divergent merges. */
  async pull(): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(async () => {
      try {
        await this.git(["pull", "--ff-only"]);
        return { ok: true };
      } catch (error: any) {
        return { ok: false, error: error.stderr || error.message };
      }
    });
  }
}