import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { GitWorkspaceHandlers } from "@/handlers/gitWorkspaceHandlers";

describe("GitWorkspaceHandlers", () => {
  let repoDir: string;

  beforeAll(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-h-"));
    execFileSync("git", ["-C", repoDir, "init", "--initial-branch=main"]);
    execFileSync("git", ["-C", repoDir, "config", "commit.gpgsign", "false"]);
  });

  afterAll(() => {
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  it("opens a repo, performs file ops and closes", async () => {
    const open = await GitWorkspaceHandlers["gitWorkspace/open"]({ repoPath: repoDir });
    expect(open.repoPath).toBe(path.resolve(repoDir));
    expect(open.branch).toBeTruthy();

    const created = await GitWorkspaceHandlers["gitWorkspace/createFile"]({
      repoPath: repoDir,
      relPath: "group/one.sql",
      content: "select 1;",
    });
    expect(created.commit).toBeTruthy();
    expect(fs.readFileSync(path.join(repoDir, "group/one.sql"), "utf8")).toBe("select 1;");

    const tree = await GitWorkspaceHandlers["gitWorkspace/listTree"]({ repoPath: repoDir });
    expect(tree.groups).toEqual(["group"]);

    const nested = await GitWorkspaceHandlers["gitWorkspace/listTree"]({
      repoPath: repoDir,
      relDir: "group",
    });
    expect(nested.files.map((f) => f.path)).toEqual(["group/one.sql"]);

    const content = await GitWorkspaceHandlers["gitWorkspace/readFile"]({
      repoPath: repoDir,
      relPath: "group/one.sql",
    });
    expect(content).toBe("select 1;");

    const status = await GitWorkspaceHandlers["gitWorkspace/status"]({ repoPath: repoDir });
    expect(status.dirty).toEqual([]);

    const push = await GitWorkspaceHandlers["gitWorkspace/push"]({ repoPath: repoDir });
    expect(push.ok).toBe(false); // no remote configured

    await GitWorkspaceHandlers["gitWorkspace/close"]({ repoPath: repoDir });
    // after close, opening again must work (registry entry recreated)
    const reopened = await GitWorkspaceHandlers["gitWorkspace/open"]({ repoPath: repoDir });
    expect(reopened.repoPath).toBe(path.resolve(repoDir));
  });

  it("initRepo initializes and opens a new repository", async () => {
    const dir = path.join(os.tmpdir(), `bks-git-h-init-${Date.now()}`);
    try {
      const info = await GitWorkspaceHandlers["gitWorkspace/initRepo"]({ dir });
      expect(info.repoPath).toBe(path.resolve(dir));
      expect(fs.existsSync(path.join(dir, ".git"))).toBe(true);
      await GitWorkspaceHandlers["gitWorkspace/close"]({ repoPath: info.repoPath });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("open rejects a non-repo directory", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-h-plain-"));
    try {
      await expect(
        GitWorkspaceHandlers["gitWorkspace/open"]({ repoPath: dir })
      ).rejects.toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});