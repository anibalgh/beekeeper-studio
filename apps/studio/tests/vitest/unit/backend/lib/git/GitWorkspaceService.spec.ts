import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { GitWorkspaceService, GitError } from "@/backend/lib/git/GitWorkspaceService";

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
}

describe("GitWorkspaceService", () => {
  let repoDir: string;
  let remoteDir: string;
  let svc: GitWorkspaceService;

  beforeAll(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-ws-"));
    remoteDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-remote-"));
    git(repoDir, "init", "--initial-branch=main");
    git(repoDir, "config", "commit.gpgsign", "false");
    svc = new GitWorkspaceService(repoDir);
  });

  afterAll(() => {
    fs.rmSync(repoDir, { recursive: true, force: true });
    fs.rmSync(remoteDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    // clean tracked + untracked state between tests (repo may have no commits yet)
    try {
      git(repoDir, "rm", "-rq", "--", ".");
    } catch {
      // nothing tracked yet
    }
    git(repoDir, "clean", "-fdx");
  });

  describe("repo lifecycle", () => {
    it("detects git repos", async () => {
      expect(await GitWorkspaceService.isGitRepo(repoDir)).toBe(true);
      expect(await GitWorkspaceService.isGitRepo(os.tmpdir())).toBe(false);
    });

    it("init() creates a repo", async () => {
      const dir = path.join(os.tmpdir(), `bks-git-init-${Date.now()}`);
      try {
        const created = await GitWorkspaceService.init(dir);
        expect(await GitWorkspaceService.isGitRepo(created)).toBe(true);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it("open() reports branch and dirty state", async () => {
      await svc.writeFile("scripts/hello.sql", "select 1;");
      const info = await svc.open();
      expect(info.repoPath).toBe(path.resolve(repoDir));
      expect(info.branch).toBeTruthy();
      expect(info.remote).toBeNull();
      expect(info.dirty).toEqual([]);
    });
  });

  describe("file operations", () => {
    it("createFile writes and commits", async () => {
      const result = await svc.createFile("group-a/one.sql", "select 1;");
      expect(result.commit).toBeTruthy();
      expect(fs.readFileSync(path.join(repoDir, "group-a/one.sql"), "utf8")).toBe("select 1;");
      const log = git(repoDir, "log", "--format=%s");
      expect(log).toContain("Add group-a/one.sql");
    });

    it("createFile refuses to overwrite", async () => {
      await svc.createFile("dup.sql", "a");
      await expect(svc.createFile("dup.sql", "b")).rejects.toThrow(GitError);
      expect(fs.readFileSync(path.join(repoDir, "dup.sql"), "utf8")).toBe("a");
    });

    it("writeFile updates and commits; identical content is a no-op", async () => {
      await svc.writeFile("note.txt", "v1");
      const updated = await svc.writeFile("note.txt", "v2");
      expect(updated.commit).toBeTruthy();
      expect(fs.readFileSync(path.join(repoDir, "note.txt"), "utf8")).toBe("v2");

      const same = await svc.writeFile("note.txt", "v2");
      expect(same.commit).toBeNull();
    });

    it("deleteFile removes and commits", async () => {
      await svc.writeFile("gone.sql", "x");
      const result = await svc.deleteFile("gone.sql");
      expect(result.commit).toBeTruthy();
      expect(fs.existsSync(path.join(repoDir, "gone.sql"))).toBe(false);
      const log = git(repoDir, "log", "--format=%s");
      expect(log).toContain("Delete gone.sql");
    });

    it("deleteFile fails on missing file", async () => {
      await expect(svc.deleteFile("nope.sql")).rejects.toThrow(/not found/i);
    });

    it("renameFile moves and commits", async () => {
      await svc.writeFile("old-name.sql", "select 2;");
      const result = await svc.renameFile("old-name.sql", "new-name.sql");
      expect(result.commit).toBeTruthy();
      expect(fs.existsSync(path.join(repoDir, "old-name.sql"))).toBe(false);
      expect(fs.readFileSync(path.join(repoDir, "new-name.sql"), "utf8")).toBe("select 2;");
    });

    it("renameFile refuses to clobber an existing target", async () => {
      await svc.writeFile("src-a.txt", "a");
      await svc.writeFile("src-b.txt", "b");
      await expect(svc.renameFile("src-a.txt", "src-b.txt")).rejects.toThrow(GitError);
    });

    it("renameGroup moves a directory and commits tracked files", async () => {
      await svc.writeFile("scripts/one.sql", "select 1;");
      const result = await svc.renameGroup("scripts", "queries");
      expect(result.commit).toBeTruthy();
      expect(fs.existsSync(path.join(repoDir, "scripts"))).toBe(false);
      expect(fs.readFileSync(path.join(repoDir, "queries/one.sql"), "utf8")).toBe("select 1;");
      const log = git(repoDir, "log", "--format=%s");
      expect(log).toContain("Rename group scripts → queries");
    });

    it("renameGroup moves an empty untracked group without committing", async () => {
      fs.mkdirSync(path.join(repoDir, "empty-group"));
      const result = await svc.renameGroup("empty-group", "renamed-group");
      expect(result.commit).toBeNull();
      expect(fs.existsSync(path.join(repoDir, "renamed-group"))).toBe(true);
      expect(fs.existsSync(path.join(repoDir, "empty-group"))).toBe(false);
    });

    it("renameGroup leaves untracked files untracked", async () => {
      fs.mkdirSync(path.join(repoDir, "loose"));
      fs.writeFileSync(path.join(repoDir, "loose/untracked.sql"), "select 1;");
      const result = await svc.renameGroup("loose", "renamed");
      expect(result.commit).toBeNull();
      expect(fs.readFileSync(path.join(repoDir, "renamed/untracked.sql"), "utf8")).toBe("select 1;");
      const status = git(repoDir, "status", "--porcelain");
      expect(status).toContain("?? renamed/");
    });

    it("renameGroup refuses a missing source", async () => {
      await expect(svc.renameGroup("nope", "other")).rejects.toThrow(GitError);
    });

    it("renameGroup refuses to clobber an existing target", async () => {
      fs.mkdirSync(path.join(repoDir, "group-a"));
      fs.mkdirSync(path.join(repoDir, "group-b"));
      await expect(svc.renameGroup("group-a", "group-b")).rejects.toThrow(GitError);
    });

    it("createGroup creates a directory and refuses duplicates", async () => {
      await svc.createGroup("queries/nested");
      expect(fs.statSync(path.join(repoDir, "queries/nested")).isDirectory()).toBe(true);
      await expect(svc.createGroup("queries/nested")).rejects.toThrow(GitError);
    });

    it("deleteGroup commits removal of tracked files and removes untracked dirs", async () => {
      await svc.writeFile("grp/one.sql", "select 1;");
      const res = await svc.deleteGroup("grp");
      expect(res.commit).toBeTruthy();
      expect(fs.existsSync(path.join(repoDir, "grp"))).toBe(false);
      expect(git(repoDir, "log", "-1", "--format=%s")).toContain("Delete group grp");

      await svc.createGroup("empty-grp");
      const emptyRes = await svc.deleteGroup("empty-grp");
      expect(emptyRes.commit).toBeNull();
      expect(fs.existsSync(path.join(repoDir, "empty-grp"))).toBe(false);
    });

    it("readFile returns text content", async () => {
      await svc.writeFile("read-me.txt", "hola");
      expect(await svc.readFile("read-me.txt")).toBe("hola");
    });

    it("readFile refuses binary files", async () => {
      const abs = path.join(repoDir, "blob.bin");
      fs.writeFileSync(abs, Buffer.from([0x00, 0x01, 0x02]));
      await expect(svc.readFile("blob.bin")).rejects.toThrow(/[Bb]inary/);
      fs.rmSync(abs);
    });

    it("readFile fails on missing file", async () => {
      await expect(svc.readFile("missing.sql")).rejects.toThrow(/not found/i);
    });

    it("rejects paths that escape the repo", async () => {
      await expect(svc.readFile("../../etc/passwd")).rejects.toThrow(/escapes/i);
      await expect(svc.writeFile("../outside.txt", "x")).rejects.toThrow(/escapes/i);
    });
  });

  describe("tree listing", () => {
    it("lists groups and files per directory", async () => {
      await svc.writeFile("alpha/one.sql", "1");
      await svc.writeFile("alpha/two.sql", "2");
      await svc.writeFile("beta/three.sql", "3");
      await svc.writeFile("root.txt", "r");

      const root = await svc.listTree();
      expect(root.groups.sort()).toEqual(["alpha", "beta"]);
      expect(root.files.map((f) => f.path)).toEqual(["root.txt"]);

      const alpha = await svc.listTree("alpha");
      expect(alpha.groups).toEqual([]);
      expect(alpha.files.map((f) => f.path).sort()).toEqual(["alpha/one.sql", "alpha/two.sql"]);
    });

    it("missing directory lists empty", async () => {
      const listing = await svc.listTree("no-such-dir");
      expect(listing).toEqual({ groups: [], files: [] });
    });
  });

  describe("status and push", () => {
    const removeOrigin = () => {
      try {
        git(repoDir, "remote", "remove", "origin");
      } catch {
        // no origin configured
      }
    };

    it("status reports clean state", async () => {
      await svc.writeFile("committed.sql", "x");
      const status = await svc.status();
      expect(status.dirty).toEqual([]);
      expect(status.ahead).toBe(0);
      expect(status.behind).toBe(0);
    });

    it("push updates a remote", async () => {
      removeOrigin();
      git(os.tmpdir(), "init", "--bare", remoteDir);
      git(repoDir, "remote", "add", "origin", remoteDir);

      await svc.writeFile("pushed.sql", "select 3;");
      const result = await svc.push();
      expect(result.ok).toBe(true);

      const remoteLog = git(remoteDir, "log", "--format=%s", "main");
      expect(remoteLog).toContain("Add pushed.sql");

      removeOrigin();
    });

    it("status reports ahead and behind counts accurately when diverged", async () => {
      const bareDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-bare-"));
      const peerDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-peer-"));
      try {
        removeOrigin();
        git(os.tmpdir(), "init", "--bare", "--initial-branch=main", bareDir);
        git(repoDir, "remote", "add", "origin", bareDir);

        await svc.writeFile("base.sql", "select 0;");
        expect((await svc.push()).ok).toBe(true);

        // Create 1 remote commit via a peer clone and fetch it
        git(os.tmpdir(), "clone", "-b", "main", bareDir, peerDir);
        git(peerDir, "config", "user.name", "Peer");
        git(peerDir, "config", "user.email", "peer@localhost");
        git(peerDir, "config", "commit.gpgsign", "false");
        fs.writeFileSync(path.join(peerDir, "remote.sql"), "select 99;");
        git(peerDir, "add", "remote.sql");
        git(peerDir, "commit", "-m", "Remote commit");
        git(peerDir, "push", "origin", "main");
        git(repoDir, "fetch", "origin");

        // Create 2 local commits not yet pushed
        await svc.writeFile("local-1.sql", "select 1;");
        await svc.writeFile("local-2.sql", "select 2;");

        const status = await svc.status();
        expect(status.ahead).toBe(2);
        expect(status.behind).toBe(1);
      } finally {
        removeOrigin();
        fs.rmSync(bareDir, { recursive: true, force: true });
        fs.rmSync(peerDir, { recursive: true, force: true });
      }
    });

    it("push failure is reported, not thrown", async () => {
      removeOrigin();
      git(repoDir, "remote", "add", "origin", "/nonexistent/remote/path.git");
      const result = await svc.push();
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
      removeOrigin();
    });

    it("fetch updates behind count and pull fast-forwards new commits", async () => {
      const bareDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-pull-bare-"));
      const peerDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-pull-peer-"));
      try {
        removeOrigin();
        git(os.tmpdir(), "init", "--bare", "--initial-branch=main", bareDir);
        git(repoDir, "remote", "add", "origin", bareDir);

        await svc.writeFile("init.sql", "select 1;");
        expect((await svc.push()).ok).toBe(true);

        git(os.tmpdir(), "clone", "-b", "main", bareDir, peerDir);
        git(peerDir, "config", "user.name", "Peer");
        git(peerDir, "config", "user.email", "peer@localhost");
        git(peerDir, "config", "commit.gpgsign", "false");
        fs.writeFileSync(path.join(peerDir, "from-peer.sql"), "select 42;");
        git(peerDir, "add", "from-peer.sql");
        git(peerDir, "commit", "-m", "Add from-peer.sql");
        git(peerDir, "push", "origin", "main");

        const fetchRes = await svc.fetch();
        expect(fetchRes.ok).toBe(true);
        const beforePull = await svc.status();
        expect(beforePull.behind).toBe(1);

        const pullRes = await svc.pull();
        expect(pullRes.ok).toBe(true);
        expect(await svc.readFile("from-peer.sql")).toBe("select 42;");
        const afterPull = await svc.status();
        expect(afterPull.behind).toBe(0);

        // Diverged branch: pull --ff-only refuses instead of creating a merge commit
        fs.writeFileSync(path.join(peerDir, "from-peer-2.sql"), "select 43;");
        git(peerDir, "add", "from-peer-2.sql");
        git(peerDir, "commit", "-m", "Peer diverge");
        git(peerDir, "push", "origin", "main");

        await svc.writeFile("local-diverge.sql", "select 99;");
        const diverged = await svc.pull();
        expect(diverged.ok).toBe(false);
        expect(diverged.error).toBeTruthy();
      } finally {
        removeOrigin();
        fs.rmSync(bareDir, { recursive: true, force: true });
        fs.rmSync(peerDir, { recursive: true, force: true });
      }
    });
  });

  describe("serialization", () => {
    it("concurrent writes to the same repo all land", async () => {
      const writes = Array.from({ length: 8 }, (_, i) =>
        svc.writeFile(`parallel/file-${i}.sql`, `select ${i};`)
      );
      const results = await Promise.all(writes);
      expect(results.every((r) => r.commit)).toBe(true);
      const listing = await svc.listTree("parallel");
      expect(listing.files).toHaveLength(8);
    });
  });

  describe("commit author resolution", () => {
    it("uses repo/global git config when configured", async () => {
      const customDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-author-"));
      try {
        git(customDir, "init", "--initial-branch=main");
        git(customDir, "config", "commit.gpgsign", "false");
        git(customDir, "config", "user.name", "Ada Lovelace");
        git(customDir, "config", "user.email", "ada@example.com");

        const customSvc = new GitWorkspaceService(customDir);
        await customSvc.createFile("hello.sql", "select 1;");
        const author = git(customDir, "log", "-1", "--format=%an <%ae>").trim();
        expect(author).toBe("Ada Lovelace <ada@example.com>");
      } finally {
        fs.rmSync(customDir, { recursive: true, force: true });
      }
    });

    it("falls back to default author when git config is absent", async () => {
      const noCfgDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-git-noauth-"));
      const prevGlobal = process.env.GIT_CONFIG_GLOBAL;
      const prevSystem = process.env.GIT_CONFIG_SYSTEM;
      try {
        process.env.GIT_CONFIG_GLOBAL = "/dev/null";
        process.env.GIT_CONFIG_SYSTEM = "/dev/null";
        git(noCfgDir, "init", "--initial-branch=main");
        git(noCfgDir, "config", "commit.gpgsign", "false");

        const noCfgSvc = new GitWorkspaceService(noCfgDir);
        await noCfgSvc.createFile("fallback.sql", "select 1;");
        const author = git(noCfgDir, "log", "-1", "--format=%an <%ae>").trim();
        expect(author).toBe("Beekeeper Studio <beekeeper-studio@localhost>");
      } finally {
        if (prevGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
        else process.env.GIT_CONFIG_GLOBAL = prevGlobal;
        if (prevSystem === undefined) delete process.env.GIT_CONFIG_SYSTEM;
        else process.env.GIT_CONFIG_SYSTEM = prevSystem;
        fs.rmSync(noCfgDir, { recursive: true, force: true });
      }
    });
  });
});