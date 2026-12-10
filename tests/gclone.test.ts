// Tests gclone (loadouts/repos/.loadout/bin/gclone.ts), its reading of URLs
// and git clone's arguments (#gclone), and the zsh function that cds into
// what it prints (zsh/plugins/repos). $HOME is a fixture in a fresh mkdtemp
// directory (so ~/Repos is too), and git's url.<base>.insteadOf (in a
// throwaway global config) redirects the GitHub URLs to local repos, so
// clones are real but never touch the network. gum is the real binary except
// `confirm`, which needs a terminal: a stand-in answers it from
// $GCLONE_TEST_CONFIRM (yes/no). Every removal stays inside the fixture.
// Run: loadout bun test tests/gclone.test.ts
import { afterAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ALIASES, VALUE_SHORT, parse, readArgs } from "#gclone";
import { command, REPO, shim } from "./command-fixture.ts";

const PLUGIN = join(REPO, "loadouts/zsh/home/private_dot_config/zsh/plugins/repos/repos.plugin.zsh");
const REAL_GUM = Bun.which("gum")!;

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "gclone-test-")));
const H = `${WORK}/home`;
const REPOS = `${H}/Repos`;
// A clone through gum's spinner takes ~1.5s here and longer on a busy Mac:
// bun's 5s default cut real clones short.
setDefaultTimeout(30_000);
const TARGET = `${REPOS}/gh/acme/widget`;
const FAKEBIN = `${WORK}/fakebin`;
const GITCONFIG = `${WORK}/gitconfig`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

/** Removes a path, only inside the fixture. */
function fixtureRm(path: string) {
  if (!path.startsWith(`${WORK}/`)) throw new Error(`refusing to remove ${path}: outside ${WORK}`);
  rmSync(path, { recursive: true, force: true });
}

const env = (extra: Record<string, string> = {}) => ({
  HOME: H,
  PATH: `${FAKEBIN}:${process.env.PATH}`,
  GIT_CONFIG_GLOBAL: GITCONFIG,
  GIT_CONFIG_NOSYSTEM: "1",
  TERM: "dumb",
  ...extra,
});

function sh(argv: string[], opts: { cwd?: string; env?: Record<string, string> } = {}) {
  const p = Bun.spawnSync(argv, { cwd: opts.cwd, env: opts.env ?? env(), stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString().replace(/\n+$/, ""), err: p.stderr.toString() };
}
const git = (...args: string[]) => sh(["git", ...args]).out;

/** gclone as its shim runs it, from cwd, answering gum confirm with confirm. */
const gclone = (args: string[], { cwd = WORK, confirm = "no" } = {}) =>
  sh(command("repos", "gclone", ...args), { cwd, env: env({ GCLONE_TEST_CONFIRM: confirm }) });

/** The zsh function: where the shell is after it, and its status. */
function viaShell(args: string[], confirm = "no") {
  const p = sh(["zsh", "-fc", 'source "$PLUGIN"; gclone "$@"; s=$?; print -r -- "$PWD"; exit $s', "_", ...args], {
    cwd: WORK,
    env: env({ GCLONE_TEST_CONFIRM: confirm, PLUGIN, PATH: `${H}/.local/bin:${FAKEBIN}:${process.env.PATH}` }),
  });
  return { code: p.code, pwd: p.out.split("\n").at(-1) };
}

describe("URL parsing", () => {
  const p = (url: string) => {
    const r = parse(url);
    return r ? `${r.short}/${r.owner}/${r.repo}` : "REJECTED";
  };
  const cases: [string, string, string][] = [
    ["git@github.com:ai-hero-dev/ai-coding-crash-course.git", "gh/ai-hero-dev/ai-coding-crash-course", "ssh scp-style, .git dropped"],
    ["https://github.com/ai-hero-dev/ai-coding-crash-course", "gh/ai-hero-dev/ai-coding-crash-course", "https"],
    ["ssh://git@github.com:22/owner/repo.git", "gh/owner/repo", "ssh:// with a port"],
    ["https://github.com/owner/repo/tree/main/src", "gh/owner/repo", "browser URL keeps owner/repo"],
    ["https://github.com/owner/repo/", "gh/owner/repo", "trailing slash"],
    ["https://github.com/o/r?tab=readme", "gh/o/r", "query string"],
    ["https://WWW.GitHub.com/Owner/Repo.git", "gh/Owner/Repo", "www. and host case; repo case kept"],
    ["https://gitlab.com/group/sub/repo.git", "gl/sub/repo", "GitLab subgroup keeps only sub/repo"],
    ["https://gitlab.com/group/sub/repo/-/blob/main/README.md", "gl/sub/repo", "GitLab page URL"],
    ["https://bitbucket.org/team/repo/src/main/", "bb/team/repo", "Bitbucket"],
    ["https://codeberg.org/u/r.git", "cb/u/r", "Codeberg"],
    ["https://git.sr.ht/~user/tool", "srht/user/tool", "sr.ht, ~ dropped"],
    ["https://git.example.com/team/tool.git", "git.example.com/team/tool", "unknown host keeps its name"],
    ["https://github.com/onlyowner", "REJECTED", "owner without repo rejected"],
    ["notaurl", "REJECTED", "not a URL rejected"],
    ["https://github.com/../x", "REJECTED", "dot segments rejected"],
  ];
  for (const [url, want, what] of cases) test(what, () => expect(p(url)).toBe(want));
});

describe("reading git clone's arguments", () => {
  const options = Bun.spawnSync(["git", "clone", "--git-completion-helper-all"]).stdout.toString();
  const a = (...args: string[]) => {
    const r = readArgs(args, options);
    if ("error" in r) return `error: ${r.error.join(" ")}`;
    const f = (b: boolean) => (b ? "1" : "");
    return `${r.positional.join("|")} bare=${f(r.bare)} mirror=${f(r.mirror)} single=${f(r.single)} help=${f(r.help)}`;
  };
  const cases: [string[], string, string][] = [
    [["--bare", "u"], "u bare=1 mirror= single= help=", "--bare before the URL"],
    [["u", "--bare"], "u bare=1 mirror= single= help=", "--bare after the URL"],
    [["--bare", "--no-bare", "u"], "u bare= mirror= single= help=", "the last of --bare/--no-bare wins"],
    [["-b", "main", "u"], "u bare= mirror= single= help=", "-b takes the next argument"],
    [["--branch", "main", "u", "d"], "u|d bare= mirror= single= help=", "--branch takes the next argument; then URL and folder"],
    [["--branch=main", "u"], "u bare= mirror= single= help=", "--branch=value"],
    [["-qb", "main", "u"], "u bare= mirror= single= help=", "a short bundle ending in -b takes the next argument"],
    [["-bmain", "u"], "u bare= mirror= single= help=", "-bvalue"],
    [["-c", "core.x=y", "-o", "up", "u"], "u bare= mirror= single= help=", "-c and -o take the next argument"],
    [["--depth", "1", "u"], "u bare= mirror= single=1 help=", "--depth implies --single-branch"],
    [["--depth", "1", "--no-single-branch", "u"], "u bare= mirror= single= help=", "--no-single-branch overrides that"],
    [["--single-branch", "u"], "u bare= mirror= single=1 help=", "--single-branch"],
    [["--mirror", "u"], "u bare= mirror=1 single= help=", "--mirror"],
    [["--", "--bare", "d"], "--bare|d bare= mirror= single= help=", "after --, everything is positional"],
    [["u", "-h"], "u bare= mirror= single= help=1", "-h anywhere"],
    [["--dep", "1", "u"], "u bare= mirror= single=1 help=", "shortened --dep is --depth, with its value"],
    [["--ba", "u"], "u bare=1 mirror= single= help=", "shortened --ba is --bare"],
    [["--no-sing", "--dep", "1", "u"], "u bare= mirror= single= help=", "shortened --no-sing is --no-single-branch"],
    [["--naked", "u"], "u bare=1 mirror= single= help=", "--naked, git's hidden alias of --bare"],
    [["--rec", "u"], "u bare= mirror= single= help=", "--rec matches an option and its alias: not ambiguous"],
  ];
  for (const [args, want, what] of cases) test(what, () => expect(a(...args)).toBe(want));

  test("an ambiguous option fails, as in git, naming the candidates", () => {
    expect(a("--ref", "x", "u")).toStartWith("error: Ambiguous");
    expect(a("--ref", "x", "u")).toMatch(/could be.*--ref-format/);
  });
  test("an unknown option fails, as in git", () => expect(a("--zzz", "u")).toStartWith("error: Unknown"));

  // Short options taking a value aren't in git's completion list, so they're
  // kept by hand: they must still match git clone -h. The aliases must still
  // be options git knows.
  test("short options taking a value match git clone -h", () => {
    const help = Bun.spawnSync(["git", "clone", "-h"], { stderr: "pipe" });
    const text = help.stdout.toString() + help.stderr.toString();
    const short = [...text.matchAll(/^\s+-([A-Za-z0-9]),\s+--(?:\[no-\])?[A-Za-z0-9-]+\s+</gm)].map((m) => m[1]);
    expect(short.sort().join("")).toBe([...VALUE_SHORT].sort().join(""));
  });
  const helper = ` ${options.trim()} `;
  for (const [alias, option] of Object.entries(ALIASES)) {
    test(`git still knows ${alias} and ${option}`, () => {
      expect(helper).toContain(` ${alias} `);
      expect(helper).toContain(` ${option} `);
    });
  }
});

describe("gclone", () => {
  // Local repos the GitHub URLs are redirected to. The identity comes first:
  // with $HOME moved, git has none, and a fixture without its commit has no
  // branch for gclone's worktree.
  mkdirSync(H, { recursive: true });
  mkdirSync(`${H}/.local/bin`, { recursive: true });
  // What the shell finds as `command gclone`: the command's shim.
  shim(`${H}/.local/bin`, "repos", "gclone");
  writeFileSync(GITCONFIG, "");
  git("config", "--global", "user.name", "test");
  git("config", "--global", "user.email", "test@example.com");
  git("init", "-q", `${WORK}/widget`);
  git("-C", `${WORK}/widget`, "commit", "-q", "--allow-empty", "-m", "init");
  git("config", "--global", `url.${WORK}/widget.insteadOf`, "git@github.com:acme/widget.git");
  git("config", "--global", "--add", `url.${WORK}/widget.insteadOf`, "https://github.com/acme/widget");
  const DEFAULT = git("-C", `${WORK}/widget`, "branch", "--show-current");
  const BASELINE = readFileSync(GITCONFIG, "utf8");

  // Each case starts from the same state, whatever ran before it (or failed
  // halfway): no ~/Repos, no folders of the cases' own, the global config as
  // set up above.
  beforeEach(() => {
    for (const path of [REPOS, `${WORK}/here`, `${WORK}/real`, `${WORK}/link`]) fixtureRm(path);
    writeFileSync(GITCONFIG, BASELINE);
  });

  /** A plain clone of acme/widget at TARGET, made by git, not gclone. */
  function cloneTarget(...opts: string[]) {
    mkdirSync(dirname(TARGET), { recursive: true });
    git("clone", "-q", ...opts, "git@github.com:acme/widget.git", TARGET);
  }

  // gum stand-in: answers `confirm` from $GCLONE_TEST_CONFIRM, the rest is real.
  mkdirSync(FAKEBIN, { recursive: true });
  writeFileSync(
    `${FAKEBIN}/gum`,
    `#!/bin/sh\nif [ "$1" = confirm ]; then [ "$GCLONE_TEST_CONFIRM" = yes ]; exit; fi\nexec "${REAL_GUM}" "$@"\n`,
  );
  chmodSync(`${FAKEBIN}/gum`, 0o755);

  test("cloning: prints the new clone, under ~/Repos/gh/acme/widget", () => {
    const r = gclone(["git@github.com:acme/widget.git"]);
    expect(r.code).toBe(0);
    expect(r.out).toBe(TARGET);
    expect(existsSync(`${TARGET}/.git`)).toBe(true);
  });

  test("the zsh function cds into it", () => {
    expect(viaShell(["git@github.com:acme/widget.git"], "no")).toEqual({ code: 0, pwd: TARGET });
  });

  test("existing clone of the same repo: yes prints it, by another URL form too", () => {
    cloneTarget();
    const r = gclone(["https://github.com/acme/widget"], { confirm: "yes" });
    expect(r.code).toBe(0);
    expect(r.out).toBe(TARGET);
  });

  test("existing clone: no prints nothing, and the shell stays put", () => {
    cloneTarget();
    const r = gclone(["git@github.com:acme/widget.git"], { confirm: "no" });
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
    expect(viaShell(["git@github.com:acme/widget.git"], "no")).toEqual({ code: 0, pwd: WORK });
  });

  test("folder holds another repo: an error, the repo left alone", () => {
    cloneTarget();
    git("-C", TARGET, "remote", "set-url", "origin", "https://github.com/someone/else.git");
    const r = gclone(["git@github.com:acme/widget.git"]);
    expect(r.code).toBe(1);
    expect(r.out).toBe("");
    expect(git("-C", TARGET, "remote", "get-url", "origin")).toBe("https://github.com/someone/else.git");
    expect(viaShell(["git@github.com:acme/widget.git"])).toEqual({ code: 1, pwd: WORK });
  });

  test("folder isn't a repo: an error, its files left alone", () => {
    mkdirSync(TARGET, { recursive: true });
    writeFileSync(`${TARGET}/notes.txt`, "");
    expect(gclone(["git@github.com:acme/widget.git"]).code).toBe(1);
    expect(existsSync(`${TARGET}/notes.txt`) && !existsSync(`${TARGET}/.git`)).toBe(true);
  });

  test("bare repo already there: a bare clone of the same repo counts as cloned", () => {
    cloneTarget("--bare");
    expect(gclone(["git@github.com:acme/widget.git"], { confirm: "yes" }).out).toBe(TARGET);
  });

  test("bare repo with one worktree: offers it", () => {
    cloneTarget("--bare");
    git("-C", TARGET, "worktree", "add", "-q", `${TARGET}/all_worktrees/${DEFAULT}`, DEFAULT);
    expect(gclone(["git@github.com:acme/widget.git"], { confirm: "yes" }).out).toBe(`${TARGET}/all_worktrees/${DEFAULT}`);
  });

  test("failed clone: exit 1, no empty folders left behind", () => {
    const r = gclone(["git@github.com:acme/missing.git"]);
    expect(r.code).toBe(1);
    expect(r.out).toBe("");
    expect(existsSync(REPOS)).toBe(false);
  });

  test("failed clone: keeps folders it didn't create", () => {
    mkdirSync(`${REPOS}/gh/acme/keep`, { recursive: true });
    gclone(["git@github.com:acme/missing.git"]);
    expect(existsSync(`${REPOS}/gh/acme/keep`)).toBe(true);
    expect(existsSync(`${REPOS}/gh/acme/missing`)).toBe(false);
  });

  test("--bare, anywhere: bare without asking, with the default branch's worktree", () => {
    const r = gclone(["--bare", "git@github.com:acme/widget.git"], { confirm: "no" });
    expect(r.code).toBe(0);
    expect(git("-C", TARGET, "rev-parse", "--is-bare-repository")).toBe("true");
    expect(r.out).toBe(`${TARGET}/all_worktrees/${DEFAULT}`);
    expect(git("-C", TARGET, "config", "remote.origin.fetch")).toBe("+refs/heads/*:refs/remotes/origin/*");
    expect(git("-C", `${TARGET}/all_worktrees/${DEFAULT}`, "rev-parse", "--abbrev-ref", "@{u}")).toBe(`origin/${DEFAULT}`);
  });

  test("no --bare: asks, and yes clones bare, with the worktree", () => {
    const r = gclone(["git@github.com:acme/widget.git"], { confirm: "yes" });
    expect(git("-C", TARGET, "rev-parse", "--is-bare-repository")).toBe("true");
    expect(r.out).toBe(`${TARGET}/all_worktrees/${DEFAULT}`);
  });

  test("--origin: the refspec and tracking use the given remote name", () => {
    gclone(["-o", "upstream", "--bare", "git@github.com:acme/widget.git"]);
    expect(git("-C", TARGET, "config", "remote.upstream.fetch")).toBe("+refs/heads/*:refs/remotes/upstream/*");
    expect(git("-C", `${TARGET}/all_worktrees/${DEFAULT}`, "rev-parse", "--abbrev-ref", "@{u}")).toBe(`upstream/${DEFAULT}`);
    // A clone with another remote name still counts as cloned.
    expect(gclone(["git@github.com:acme/widget.git"], { confirm: "yes" }).out).toBe(`${TARGET}/all_worktrees/${DEFAULT}`);
  });

  test("--mirror: its own refspec, no worktree, prints the mirror", () => {
    const r = gclone(["git@github.com:acme/widget.git", "--mirror"], { confirm: "yes" });
    expect(git("-C", TARGET, "config", "remote.origin.fetch")).toBe("+refs/*:refs/*");
    expect(existsSync(`${TARGET}/all_worktrees`)).toBe(false);
    expect(r.out).toBe(TARGET);
  });

  test("an explicit folder: relative to where gclone runs, nothing under ~/Repos", () => {
    mkdirSync(`${WORK}/here`, { recursive: true });
    expect(gclone(["git@github.com:acme/widget.git", "there"], { cwd: `${WORK}/here` }).out).toBe(`${WORK}/here/there`);
    expect(existsSync(REPOS)).toBe(false);
    expect(gclone(["--bare", "git@github.com:acme/widget.git", "bare"], { cwd: `${WORK}/here` }).out).toBe(
      `${WORK}/here/bare/all_worktrees/${DEFAULT}`,
    );
  });

  test("an explicit folder from a linked folder: under the folder as the shell names it, not the link's target", () => {
    mkdirSync(`${WORK}/real`, { recursive: true });
    symlinkSync(`${WORK}/real`, `${WORK}/link`);
    const r = sh(command("repos", "gclone", "git@github.com:acme/widget.git", "there"), {
      cwd: `${WORK}/link`,
      env: env({ GCLONE_TEST_CONFIRM: "no", PWD: `${WORK}/link` }),
    });
    expect(r.code).toBe(0);
    expect(r.out).toBe(`${WORK}/link/there`);
    expect(existsSync(`${WORK}/real/there/.git`)).toBe(true);
  });

  test("shortened options reach git as given: --ba clones bare, with the worktree", () => {
    expect(gclone(["--ba", "git@github.com:acme/widget.git"], { confirm: "no" }).out).toBe(`${TARGET}/all_worktrees/${DEFAULT}`);
  });

  test("an unknown option stops before cloning, creating nothing", () => {
    const r = gclone(["--zzz", "git@github.com:acme/widget.git"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("Unknown git clone option");
    expect(existsSync(REPOS)).toBe(false);
  });

  test("git clone options pass through", () => {
    // A shallow clone needs a file:// URL; a plain path ignores --depth.
    git("config", "--global", "--unset-all", `url.${WORK}/widget.insteadOf`);
    git("config", "--global", "protocol.file.allow", "always");
    git("config", "--global", `url.file://${WORK}/widget.insteadOf`, "git@github.com:acme/widget.git");
    gclone(["git@github.com:acme/widget.git", "--depth", "1"]);
    expect(git("-C", TARGET, "rev-parse", "--is-shallow-repository")).toBe("true");
    fixtureRm(REPOS);
    gclone(["--depth", "1", "--bare", "git@github.com:acme/widget.git"]);
    expect(git("-C", TARGET, "config", "remote.origin.fetch")).toBe(`+refs/heads/${DEFAULT}:refs/remotes/origin/${DEFAULT}`);
  });

  test("usage", () => {
    const none = gclone([]);
    expect(none.code).toBe(1);
    expect(none.out).toBe("");
    expect(none.err).toContain("gclone [git clone options] <url>");
    expect(none.err).toContain("--bare");
    expect(none.err).not.toContain("Usage: gum");
    const h = gclone(["--help"]);
    expect(h.code).toBe(0);
    expect(h.out).toBe("");
    expect(gclone(["notaurl"]).code).toBe(1);
    const bare = gclone(["--bare"]);
    expect(bare.code).toBe(1);
    expect(bare.err).toContain("Not a repository URL");
    expect(bare.err).not.toContain("Usage: gum");
  });
});
