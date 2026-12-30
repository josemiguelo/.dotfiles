// Tests #home-session (loadouts/claude/.loadout/lib/home-session.ts) through
// its two launchers, start-dotfiles-change (loadout-hq, LOADOUT_HQ_*) and
// start-t2-change (omarchy-t2-hq, T2_HQ_*), separate homes sharing only it:
// the Herdr space it opens the session as, from any terminal, in loadout-hq,
// with what it tells the agent (agy, or claude or codex with -a), the
// conversation it starts or resumes, the names it refuses, the name it asks for
// on a terminal, a prompt for a session already open, what --agent-of says of a
// name, and the state files of sessions from before Herdr was the only
// multiplexer.
// `herdr-app`, `hc` and `ps` are fakes (so are `tmux` and `rex`, which nothing
// may call) that log their arguments, in a throwaway $HOME, so no real session
// is touched; git is the real one, with a throwaway origin and bare clone of
// loadout-hq, so the session's worktree, its branch and the fetch before it are
// real.
// Run: loadout bun test tests/start-home-session.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command, LOADOUT, REPO } from "./command-fixture.ts";
import { onPty } from "./pty.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "start-home-session-")));
const H = `${WORK}/home`;
const BIN = `${WORK}/bin`;
const BARE = `${H}/Repos/gh/josemiguelo/loadout-hq`;
const HQ = `${BARE}/all_worktrees/my-change`;
const STATE = `${H}/.local/state/loadout-hq`;
const ORIGIN = `${WORK}/origin`;
/** A home's rules for agy: a path under ~ with a folder named *, and rules that stay as they are. */
const RULES = JSON.stringify({
  allow: ["read_file(~/Repos)", "command(git push)"],
  ask: ["command(git push --force)", "write_file(~/Repos/gh/josemiguelo/*/config)"],
  deny: ["write_file(~/Repos/gh/josemiguelo/*/all_worktrees/main)", "write_file(~/none/*/x)", "write_file(/etc)"],
});
const CODEX_RULES = JSON.stringify({
  filesystem: { "~/Repos/gh/josemiguelo": "write", "~/Repos/gh/josemiguelo/*/all_worktrees/main": "read" },
});
/** agy as a session of loadout-hq's runs it. */
const AGY = `agy --settings ${STATE}/my-change.agy-settings.json`;
const PATH = `${H}/.local/bin:${BIN}:${process.env.PATH}`;

function sh(argv: string[], cwd?: string) {
  const p = Bun.spawnSync(argv, { cwd, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString().replace(/\n+$/, "") };
}
const g = (...args: string[]) => {
  const p = sh(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", ...args]);
  if (p.code !== 0) throw new Error(`git ${args.join(" ")} failed`);
  return p.out;
};
const git = (...args: string[]) => sh(["git", ...args]).out;
const cat = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const log = () => cat(`${WORK}/log`).replace(/\n+$/, "");
/** The command of the last agent tab a space was made with, as its shell gets it. */
const agentTab = () => {
  const argv = [...log().matchAll(/^herdr-app do space\.new .* --argv (\[.*\]) --focus true$/gm)].at(-1)?.[1];
  return argv ? (JSON.parse(argv) as string[])[2]! : "";
};
const touch = (file: string) => writeFileSync(file, "");
const put = (file: string, text: string) => writeFileSync(file, `${text}\n`);
const exe = (file: string, text: string) => {
  writeFileSync(file, text);
  chmodSync(file, 0o755);
};

beforeAll(() => {
  mkdirSync(`${H}/.local/bin`, { recursive: true });
  mkdirSync(BIN);
  // loadout-hq's origin, and its bare clone as bare-repos makes it.
  g("init", "-q", ORIGIN);
  put(`${ORIGIN}/AGENTS.md`, "agents");
  mkdirSync(`${ORIGIN}/.agents`);
  put(`${ORIGIN}/.agents/permissions.json`, RULES);
  mkdirSync(`${ORIGIN}/.codex`);
  put(`${ORIGIN}/.codex/permissions.json`, CODEX_RULES);
  g("-C", ORIGIN, "add", "-A");
  g("-C", ORIGIN, "commit", "-qm", "one");
  g("clone", "-q", "--bare", ORIGIN, BARE);
  g("-C", BARE, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
  g("-C", BARE, "worktree", "add", "-q", `${BARE}/all_worktrees/main`, "main");
  // A commit origin has and the clone hasn't fetched: a new worktree starts there.
  writeFileSync(`${ORIGIN}/AGENTS.md`, "agents\nmore\n");
  g("-C", ORIGIN, "commit", "-qam", "two");
  for (const mux of ["tmux", "rex"]) exe(`${BIN}/${mux}`, `#!/bin/sh\nprintf '%s\\n' "${mux} $*" >> ${WORK}/log\n`);
  // herdr-app: `ls` answers $WORK/herdr-ls (JSON), `do space.new` an id, anything
  // else {"ok":true}; all of them fail when $WORK/no-window exists. hc: `ls --json`
  // answers $WORK/hc-ls, `get` a pid, `send` is logged. ps: the agent
  // $WORK/running names is a child of that pid.
  exe(
    `${BIN}/herdr-app`,
    `#!/bin/sh
printf '%s\\n' "herdr-app $*" >> ${WORK}/log
[ -e ${WORK}/no-window ] && { echo "no Herdr window" >&2; exit 1; }
case "$1" in
ls) cat ${WORK}/herdr-ls 2>/dev/null || echo '{"spaces":[]}' ;;
do) case "$2" in space.new) echo '{"space":"sp1","tab":"tb1"}' ;; *) echo '{"ok":true}' ;; esac ;;
esac
`,
  );
  exe(
    `${BIN}/hc`,
    `#!/bin/sh
printf '%s\\n' "hc $*" >> ${WORK}/log
case "$1" in
ls) cat ${WORK}/hc-ls 2>/dev/null || echo '{"terminals":[]}' ;;
get) echo '{"pid":4321}' ;;
esac
`,
  );
  exe(`${BIN}/ps`, `#!/bin/sh\necho "4321 1 /bin/zsh"\n[ -e ${WORK}/running ] && echo "4400 4321 /usr/local/bin/$(cat ${WORK}/running)"\nexit 0\n`);
  for (const agent of ["agy", "claude", "codex"]) exe(`${BIN}/${agent}`, `#!/bin/sh
printf '%s\\n' "${agent} $*" >> ${WORK}/agent-log
printf '%s %s\\n' "$LOADOUT_HQ_SESSION" "\${LOADOUT_HQ_MUX-unset}" >> ${WORK}/agent-log
cat ${STATE}/my-change.session.json > ${WORK}/during.json
`);
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

function reset() {
  for (const f of ["log", "running", "herdr-ls", "hc-ls", "no-window", "agent-log", "during.json"]) rmSync(`${WORK}/${f}`, { force: true });
  rmSync(STATE, { recursive: true, force: true });
  rmSync(`${H}/.local/state/home-sessions`, { recursive: true, force: true });
  if (existsSync(`${WORK}/origin-away`)) renameSync(`${WORK}/origin-away`, ORIGIN);
  for (const line of git("-C", BARE, "worktree", "list", "--porcelain").split("\n")) {
    const wt = line.startsWith("worktree ") ? line.slice(9) : "";
    if (wt.startsWith(`${BARE}/all_worktrees/`) && !wt.endsWith("/main")) g("-C", BARE, "worktree", "remove", "--force", wt);
  }
  g("-C", BARE, "worktree", "prune");
  for (const b of git("-C", BARE, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n"))
    if (b && b !== "main") g("-C", BARE, "branch", "-qD", b);
  touch(`${WORK}/log`);
}
const clearLog = () => touch(`${WORK}/log`);

let out = "";
type Env = Record<string, string>;
/** A Herdr terminal's marker. */
const HERDR: Env = { HC_TERMINAL_ID: "t1" };
/** The launcher in a fresh process, in the terminal `env`'s markers name, its stdout and stderr in `out`; its exit code. */
function launch(launcher: string, env: Env, ...args: string[]) {
  const p = Bun.spawnSync(command("claude", launcher, ...args), {
    env: { HOME: H, PATH, SHELL: "/bin/zsh", ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  out = p.stdout.toString() + p.stderr.toString();
  return p.exitCode;
}
const runIn = (env: Env, ...args: string[]) => launch("start-dotfiles-change", env, ...args);
const run = (...args: string[]) => runIn(HERDR, ...args);
const runT2 = (...args: string[]) => launch("start-t2-change", HERDR, ...args);
/** Herdr's window has one space, `name`, in `folder`, with an agent tab. */
const openSpace = (folder: string, name = "my-change") =>
  put(`${WORK}/herdr-ls`, JSON.stringify({ spaces: [{ id: "sp5", name, folder, tabs: [{ id: "tb5", name: "agent" }] }] }));
/** hc has my-change's agent tab as the terminal t9. */
const agentTerminal = () => put(`${WORK}/hc-ls`, JSON.stringify({ terminals: [{ address: "t9", where: "my-change / agent" }] }));

/** start-dotfiles-change with no name on a pseudo-terminal, input typed once it asks; its exit code. */
async function runTty(input: string) {
  const r = await onPty(command("claude", "start-dotfiles-change"), {
    env: { HOME: H, PATH, SHELL: "/bin/zsh", TERM: "xterm-256color", ...HERDR },
    input,
    after: "Session name",
  });
  out = r.out;
  return r.code;
}

describe("names", () => {
  test("no name, no terminal: refused with the usage", () => {
    reset();
    expect(run()).toBe(1);
    expect(out).toContain("usage:");
  });
  for (const bad of ["a.b", "a:b", "a/b", "a b"])
    test(`'${bad}': refused, nothing opened`, () => {
      reset();
      run(bad);
      expect(out).toContain("can't hold");
      expect(log()).toBe("");
    });
  test("'x~y': refused, git takes no such branch", () => {
    reset();
    run("x~y");
    expect(out).toContain("not a name git takes");
  });
  test("'main': refused, it's loadout-hq's default branch; nothing opened", () => {
    reset();
    run("main");
    expect(out).toContain("default branch, never a session's");
    expect(log()).toBe("");
  });
  test("no loadout-hq: says to clone it", () => {
    reset();
    renameSync(BARE, `${WORK}/bare-away`);
    try {
      run("my-change");
      expect(out).toContain("clone it first");
    } finally {
      renameSync(`${WORK}/bare-away`, BARE);
    }
  });
});

describe("no name, on a terminal: it asks", () => {
  test("asks for the name, opens the session it's given", async () => {
    reset();
    await runTty("asked-name\r");
    expect(out).toContain("Session name: ");
    expect(log()).toContain("herdr-app do space.new --name asked-name ");
  });
  test("an empty answer: not a failure, nothing opened", async () => {
    reset();
    expect(await runTty("\r")).toBe(0);
    expect(log()).not.toContain("space.new");
  });
  test("Ctrl-C: nothing opened, not a failure", async () => {
    reset();
    expect(await runTty("half\x03")).toBe(0);
    expect(log()).not.toContain("space.new");
  });
  test("an answer it refuses: says why, nothing opened", async () => {
    reset();
    await runTty("a.b\r");
    expect(out).toContain("can't hold");
    expect(log()).not.toContain("space.new");
  });
});

describe("the session's worktree", () => {
  test("a new session: its own worktree, on a branch of its name, from origin/main fetched first, tracking nothing", () => {
    reset();
    run("my-change");
    expect(git("-C", HQ, "branch", "--show-current")).toBe("my-change");
    expect(git("-C", HQ, "rev-parse", "HEAD")).toBe(git("-C", ORIGIN, "rev-parse", "HEAD"));
    expect(sh(["git", "-C", HQ, "rev-parse", "--abbrev-ref", "@{u}"]).code).not.toBe(0);
    expect(git("-C", `${BARE}/all_worktrees/main`, "rev-parse", "HEAD")).toBe(git("-C", BARE, "rev-parse", "main"));
  });
  test("its worktree is there: no fetch needed, offline is fine", () => {
    reset();
    run("my-change");
    clearLog();
    renameSync(ORIGIN, `${WORK}/origin-away`);
    run("my-change");
    expect(log()).toContain("herdr-app do space.new --name my-change ");
  });
  test("only its branch is left: put back on it, its commits kept", () => {
    reset();
    run("my-change");
    writeFileSync(`${HQ}/AGENTS.md`, "mine\n", { flag: "a" });
    g("-C", HQ, "commit", "-qam", "mine");
    const mine = git("-C", HQ, "rev-parse", "HEAD");
    g("-C", BARE, "worktree", "remove", HQ);
    clearLog();
    run("my-change");
    expect(git("-C", HQ, "rev-parse", "HEAD")).toBe(mine);
  });
  test("its folder deleted by hand: forgotten, then put back on its branch, and the session opens", () => {
    reset();
    run("my-change");
    rmSync(HQ, { recursive: true, force: true });
    clearLog();
    run("my-change");
    expect(git("-C", HQ, "branch", "--show-current")).toBe("my-change");
    expect(log()).toContain("herdr-app do space.new --name my-change ");
  });
  test("a new session, origin unreachable: refused, says so, nothing opened, no worktree", () => {
    reset();
    renameSync(ORIGIN, `${WORK}/origin-away`);
    expect(run("my-change")).toBe(1);
    expect(out).toContain("can't fetch");
    expect(log()).not.toContain("space.new");
    expect(existsSync(HQ)).toBe(false);
  });
});

describe("the agent: its conversation, prompt and permissions", () => {
  test("a prompt: agy reads it, staying in the conversation, from the state file, nothing written into its worktree", () => {
    reset();
    run("-p", "first line\nsecond", "my-change");
    expect(agentTab()).toBe(`export LOADOUT_HQ_SESSION=my-change; ${AGY} -i "$(cat ${STATE}/my-change.prompt)"; exec /bin/zsh`);
    expect(cat(`${STATE}/my-change.prompt`).replace(/\n+$/, "")).toBe("first line\nsecond");
    expect(git("-C", HQ, "status", "--porcelain")).toBe("");
  });
  test("a claude session: a new session resumes its conversation by name, no second one", () => {
    reset();
    mkdirSync(STATE, { recursive: true });
    touch(`${STATE}/my-change.claude`);
    run("my-change");
    expect(agentTab()).toBe("export LOADOUT_HQ_SESSION=my-change; claude --resume my-change; exec /bin/zsh");
  });
  test("resumed with a prompt: the prompt is its next message", () => {
    reset();
    mkdirSync(STATE, { recursive: true });
    touch(`${STATE}/my-change.claude`);
    run("-p", "go on", "my-change");
    expect(agentTab()).toContain(`claude --resume my-change "$(cat ${STATE}/my-change.prompt)"`);
  });
  test("a new conversation: remembered", () => {
    reset();
    run("my-change");
    expect(existsSync(`${STATE}/my-change.session.json`)).toBe(true);
    clearLog();
    run("my-change");
    expect(agentTab()).toBe(`export LOADOUT_HQ_SESSION=my-change; ${AGY} --continue; exec /bin/zsh`);
    clearLog();
    run("-p", "go on", "my-change");
    expect(agentTab()).toContain(`${AGY} --continue -i "$(cat ${STATE}/my-change.prompt)"`);
  });
  test("agy's permissions: loadout-hq's rules, ~ and * as absolute paths, written anew each time", () => {
    reset();
    mkdirSync(`${BARE}/../other/all_worktrees/main`, { recursive: true });
    const rules = () => JSON.parse(cat(`${STATE}/my-change.agy-settings.json`)).permissions;
    const repos = `${H}/Repos/gh/josemiguelo`;
    run("my-change");
    expect(rules().allow).toEqual([`read_file(${H}/Repos)`, "command(git push)"]);
    expect(rules().ask).toContain("command(git push --force)");
    expect(rules().ask).toContain(`write_file(${repos}/loadout-hq/config)`);
    expect(rules().deny).toContain(`write_file(${repos}/loadout-hq/all_worktrees/main)`);
    expect(rules().deny).toContain(`write_file(${repos}/other/all_worktrees/main)`);
    expect(rules().deny).toContain("write_file(/etc)");
    expect(rules().deny.join()).not.toMatch(/[*~]/);
    rmSync(`${BARE}/../other`, { recursive: true });
    run("my-change");
    expect(rules().deny.join()).not.toContain("/other/");
  });
  test("agy's permissions merge global ~/.gemini/antigravity-cli/settings.json permissions without duplicates", () => {
    reset();
    mkdirSync(`${H}/.gemini/antigravity-cli`, { recursive: true });
    put(
      `${H}/.gemini/antigravity-cli/settings.json`,
      JSON.stringify({
        agentMode: "auto",
        permissions: {
          allow: ["read_file(/opt/homebrew)", "command(hc)", "command(git push)"],
          ask: ["command(rm -rf)"],
          deny: ["write_file(/etc)", "command(sudo)"],
        },
      }),
    );
    try {
      expect(run("my-change")).toBe(0);
      const rules = JSON.parse(cat(`${STATE}/my-change.agy-settings.json`)).permissions;
      expect(rules.allow).toEqual(["read_file(/opt/homebrew)", "command(hc)", "command(git push)", `read_file(${H}/Repos)`]);
      expect(rules.ask).toContain("command(rm -rf)");
      expect(rules.ask).toContain("command(git push --force)");
      expect(rules.deny).toContain("command(sudo)");
      expect(rules.deny.filter((r: string) => r === "write_file(/etc)")).toHaveLength(1);
    } finally {
      rmSync(`${H}/.gemini`, { recursive: true, force: true });
    }
  });
  test("no permissions file in its worktree: no agy session, says so; claude needs none", () => {
    reset();
    run("my-change");
    rmSync(`${HQ}/.agents`, { recursive: true });
    clearLog();
    expect(run("my-change")).toBe(1);
    expect(out).toContain(`can't give agy its permissions from ${HQ}/.agents/permissions.json`);
    expect(log()).not.toContain("space.new");
    rmSync(`${STATE}/my-change.session.json`);
    expect(run("-a", "claude", "my-change")).toBe(0);
    expect(agentTab()).toContain("claude --name my-change");
  });
  test("-a codex: its permissions as a profile of absolute paths; resumed, with the prompt, without -a", () => {
    reset();
    const codex = (resume: string) =>
      `export LOADOUT_HQ_SESSION=my-change; codex --no-daemon${resume} -c default_permissions=home-session -c "$(cat ${STATE}/my-change.codex-permissions)"`;
    run("-a", "codex", "my-change");
    expect(agentTab()).toBe(`${codex("")}; exec /bin/zsh`);
    const repos = `${H}/Repos/gh/josemiguelo`;
    const [key, profile] = cat(`${STATE}/my-change.codex-permissions`).split(/=(.*)/s) as [string, string];
    expect(key).toBe("permissions.home-session");
    expect(Bun.TOML.parse(`profile = ${profile}`)).toEqual({
      profile: { extends: ":workspace", filesystem: { [repos]: "write", [`${repos}/loadout-hq/all_worktrees/main`]: "read" } },
    });
    clearLog();
    run("-p", "go on", "my-change");
    expect(agentTab()).toBe(`${codex(" resume --last")} "$(cat ${STATE}/my-change.prompt)"; exec /bin/zsh`);
    rmSync(`${HQ}/.codex`, { recursive: true });
    expect(run("my-change")).toBe(1);
    expect(out).toContain(`can't give codex its permissions from ${HQ}/.codex/permissions.json`);
  });
  for (const flag of ["-a", "--agent"])
    test(`${flag} claude: a new session runs claude, and keeps it without the option`, () => {
      reset();
      run(flag, "claude", "my-change");
      expect(agentTab()).toBe("export LOADOUT_HQ_SESSION=my-change; claude --name my-change; exec /bin/zsh");
      expect(existsSync(`${STATE}/my-change.agy`)).toBe(false);
      clearLog();
      run("my-change");
      expect(agentTab()).toContain("claude --resume my-change; exec /bin/zsh");
    });
  test("-a with another agent than the session's: refused, nothing opened", () => {
    reset();
    run("my-change");
    clearLog();
    expect(run("-a", "claude", "my-change")).toBe(1);
    expect(out).toContain("'my-change' is a session of agy's, not claude's");
    expect(log()).toBe("");
  });
  test("-a with no agent, or one it doesn't know: refused", () => {
    reset();
    expect(run("-a", "gemini", "my-change")).toBe(1);
    expect(out).toContain("-a takes agy, claude, codex, not 'gemini'");
    expect(run("my-change", "-a")).toBe(1);
    expect(out).toContain("-a takes agy, claude, codex");
    expect(log()).toBe("");
  });
});

/** -a <agent> -- <name>, what the command palette runs for a new session, and -- <name> for one there is. */
describe("the command palette's arguments", () => {
  for (const agent of ["agy", "claude", "codex"])
    test(`-a ${agent} -- <name>: a new session of its; -- <name> goes back to it`, () => {
      reset();
      expect(run("-a", agent, "--", "my-change")).toBe(0);
      expect(agentTab()).toContain(`my-change; ${agent} `);
      clearLog();
      expect(run("--", "my-change")).toBe(0);
      expect(agentTab()).toContain(`my-change; ${agent} `);
      expect(agentTab()).toMatch(/--resume my-change|--continue|resume --last/);
    });
  test("a name that looks like an option: refused as a name, not taken as one", () => {
    reset();
    expect(run("-a", "agy", "--", "--list")).toBe(1);
    expect(out).toContain("'--list': not a name git takes");
    expect(log()).toBe("");
  });
  test("a name the shell would read: claude gets it as one word, new and resumed", () => {
    reset();
    const name = "it's;$(x)";
    for (const flag of ["--name", "--resume"]) {
      clearLog();
      expect(run("-a", "claude", "--", name)).toBe(0);
      const line = agentTab().match(/; (claude .*); exec \/bin\/zsh$/)![1]!;
      expect(sh(["sh", "-c", `printf '[%s]' ${line}`]).out).toBe(`[claude][${flag}][${name}]`);
    }
  });
});

describe("--agent-of", () => {
  const stateFile = `${STATE}/my-change.session.json`;
  test("a session, closed or open: its active agent, exit 0", () => {
    reset();
    run("-a", "codex", "my-change");
    clearLog();
    expect(run("--agent-of", "my-change")).toBe(0);
    expect(out).toBe("codex\n");
    openSpace(HQ);
    expect(run("--agent-of", "my-change")).toBe(0);
    expect(out).toBe("codex\n");
    expect(log()).toBe("");
  });
  test("a swapped session: the agent it was swapped to", () => {
    reset();
    run("my-change");
    expect(run("--swap", "claude", "my-change")).toBe(0);
    expect(run("--agent-of", "my-change")).toBe(0);
    expect(out).toBe("claude\n");
  });
  test("a session from before session.json: its marker's agent, nothing migrated", () => {
    reset();
    mkdirSync(STATE, { recursive: true });
    touch(`${STATE}/my-change.claude`);
    expect(run("--agent-of", "my-change")).toBe(0);
    expect(out).toBe("claude\n");
    expect(existsSync(stateFile)).toBe(false);
  });
  test("no such session, or a name none can have: nothing printed, exit 1, nothing made", () => {
    reset();
    for (const name of ["my-change", "main", "--list", "a.b", "a:b", "../x", "a b"]) {
      expect(run("--agent-of", name)).toBe(1);
      expect(out).toBe("");
    }
    expect(existsSync(STATE)).toBe(false);
    expect(existsSync(HQ)).toBe(false);
    expect(log()).toBe("");
  });
  test("a state it can't read, or conflicting markers: the error, exit 2", () => {
    reset();
    mkdirSync(STATE, { recursive: true });
    for (const bad of ["{", "null", '{"version":1}']) {
      put(stateFile, bad);
      expect(run("--agent-of", "my-change")).toBe(2);
      expect(out).toContain("start-dotfiles-change: ");
    }
    rmSync(stateFile);
    touch(`${STATE}/my-change.claude`);
    touch(`${STATE}/my-change.agy`);
    expect(run("--agent-of", "my-change")).toBe(2);
    expect(out).toContain("conflicting legacy");
  });
  test("no name, or anything else with it: the usage, exit 2", () => {
    reset();
    for (const args of [["--agent-of"], ["--agent-of", ""], ["--agent-of", "x", "--list"], ["--drop", "--agent-of", "x"], ["--finish", "--agent-of", "x"], ["--swap", "agy", "--agent-of", "x"],
      ["--handoff", "--agent-of", "x"], ["--agent-of", "x", "-a", "agy"], ["--agent-of", "x", "y"], ["--agent-of", "x", "--bogus"]]) {
      expect(run(...args)).toBe(2);
      expect(out).toMatch(/usage: start-dotfiles-change --agent-of <name>|bad option: --bogus/);
    }
  });
  test("each launcher answers for its own home", () => {
    reset();
    run("my-change");
    expect(runT2("--agent-of", "my-change")).toBe(1);
    expect(run("--agent-of", "my-change")).toBe(0);
  });
});

describe("--list and --drop", () => {
  test("--list, no sessions: says so", () => {
    reset();
    run("--list");
    expect(out).toBe("no sessions in loadout-hq\n");
  });
  test("--list: each session, its state", () => {
    reset();
    run("clean-one");
    run("dirty-one");
    run("ahead-one");
    writeFileSync(`${BARE}/all_worktrees/dirty-one/AGENTS.md`, "wip\n", { flag: "a" });
    writeFileSync(`${BARE}/all_worktrees/ahead-one/AGENTS.md`, "new\n", { flag: "a" });
    g("-C", `${BARE}/all_worktrees/ahead-one`, "commit", "-qam", "ahead");
    run("--list");
    const line = (name: string) => out.split("\n").find((l) => l.startsWith(name)) ?? "";
    expect(out).toContain("clean-one");
    expect(out.split("\n").filter((l) => l.startsWith("main ")).length).toBe(0);
    expect(line("clean-one")).toContain("closed  0 commit(s) origin/main lacks");
    expect(line("dirty-one")).toContain("uncommitted changes");
    expect(line("ahead-one")).toContain("1 commit(s) origin/main lacks");
    openSpace(`${BARE}/all_worktrees/clean-one`, "clean-one");
    run("--list");
    expect(line("clean-one")).toContain(" open ");
    expect(line("dirty-one")).toContain(" closed ");
  });
  test("--drop: worktree, branch and state gone, says so and that other repos' worktrees stay", () => {
    reset();
    run("clean-one");
    mkdirSync(STATE, { recursive: true });
    touch(`${STATE}/clean-one.claude`);
    expect(run("--drop", "clean-one")).toBe(0);
    expect(out).toContain("dropped 'clean-one'");
    expect(existsSync(`${BARE}/all_worktrees/clean-one`)).toBe(false);
    expect(sh(["git", "-C", BARE, "show-ref", "--verify", "--quiet", "refs/heads/clean-one"]).code).not.toBe(0);
    expect(existsSync(`${STATE}/clean-one.claude`)).toBe(false);
    expect(out).toContain("other repos stay");
  });
  /** dirty-one with uncommitted changes, ahead-one with a commit origin/main lacks. */
  const unfinished = () => {
    reset();
    run("dirty-one");
    run("ahead-one");
    writeFileSync(`${BARE}/all_worktrees/dirty-one/AGENTS.md`, "wip\n", { flag: "a" });
    writeFileSync(`${BARE}/all_worktrees/ahead-one/AGENTS.md`, "new\n", { flag: "a" });
    g("-C", `${BARE}/all_worktrees/ahead-one`, "commit", "-qam", "ahead");
  };
  test("--drop, uncommitted changes or commits origin/main lacks: refused, listed, kept", () => {
    unfinished();
    expect(run("--drop", "dirty-one")).toBe(1);
    expect(out).toContain("AGENTS.md");
    expect(existsSync(`${BARE}/all_worktrees/dirty-one`)).toBe(true);
    expect(run("--drop", "ahead-one")).toBe(1);
    expect(out).toContain("ahead");
    expect(existsSync(`${BARE}/all_worktrees/ahead-one`)).toBe(true);
  });
  test("--drop --force: dropped anyway", () => {
    unfinished();
    expect(run("--drop", "--force", "ahead-one")).toBe(0);
    expect(existsSync(`${BARE}/all_worktrees/ahead-one`)).toBe(false);
    expect(run("--drop", "--force", "dirty-one")).toBe(0);
    expect(existsSync(`${BARE}/all_worktrees/dirty-one`)).toBe(false);
  });
  test("--drop, session open: refused", () => {
    reset();
    run("open-one");
    openSpace(`${BARE}/all_worktrees/open-one`, "open-one");
    expect(run("--drop", "open-one")).toBe(1);
    expect(out).toContain("close its session first");
    expect(existsSync(`${BARE}/all_worktrees/open-one`)).toBe(true);
  });
  test("--drop, no such session: says so", () => {
    reset();
    expect(run("--drop", "nothing-here")).toBe(1);
    expect(out).toContain("no session named 'nothing-here'");
  });
  test("--drop main: refused, main's worktree kept", () => {
    reset();
    expect(run("--drop", "main")).toBe(1);
    expect(existsSync(`${BARE}/all_worktrees/main`)).toBe(true);
  });
});

describe("--finish", () => {
  test("open space in its worktree: worktree, branch, state gone and the space closed", () => {
    reset();
    run("done-one");
    openSpace(`${BARE}/all_worktrees/done-one`, "done-one");
    clearLog();
    expect(run("--finish", "done-one")).toBe(0);
    expect(existsSync(`${BARE}/all_worktrees/done-one`)).toBe(false);
    expect(sh(["git", "-C", BARE, "show-ref", "--verify", "--quiet", "refs/heads/done-one"]).code).not.toBe(0);
    expect(existsSync(`${STATE}/done-one.session.json`)).toBe(false);
    expect(log()).toContain("herdr-app do space.close --id sp5 --confirmed true");
  });
  test("a space of that name in another folder: worktree removed, the unrelated space untouched", () => {
    reset();
    run("done-one");
    openSpace("/elsewhere", "done-one");
    clearLog();
    expect(run("--finish", "done-one")).toBe(0);
    expect(existsSync(`${BARE}/all_worktrees/done-one`)).toBe(false);
    expect(log()).not.toContain("space.close");
  });
  test("Herdr's window closed: worktree, branch and state still removed", () => {
    reset();
    run("done-one");
    touch(`${WORK}/no-window`);
    expect(run("--finish", "done-one")).toBe(0);
    expect(existsSync(`${BARE}/all_worktrees/done-one`)).toBe(false);
    expect(existsSync(`${STATE}/done-one.session.json`)).toBe(false);
  });
  test("uncommitted changes or unpushed commits: refused, nothing removed or closed", () => {
    reset();
    run("dirty-one");
    run("ahead-one");
    writeFileSync(`${BARE}/all_worktrees/dirty-one/AGENTS.md`, "wip\n", { flag: "a" });
    writeFileSync(`${BARE}/all_worktrees/ahead-one/AGENTS.md`, "new\n", { flag: "a" });
    g("-C", `${BARE}/all_worktrees/ahead-one`, "commit", "-qam", "ahead");
    openSpace(`${BARE}/all_worktrees/dirty-one`, "dirty-one");
    clearLog();
    expect(run("--finish", "dirty-one")).toBe(1);
    expect(out).toContain("AGENTS.md");
    expect(existsSync(`${BARE}/all_worktrees/dirty-one`)).toBe(true);
    expect(existsSync(`${STATE}/dirty-one.session.json`)).toBe(true);
    expect(log()).not.toContain("space.close");
    expect(run("--finish", "ahead-one")).toBe(1);
    expect(out).toContain("ahead");
    expect(existsSync(`${BARE}/all_worktrees/ahead-one`)).toBe(true);
  });
  test("--finish --force, main, bad names, unknown session: all refused", () => {
    reset();
    run("done-one");
    expect(run("--finish", "--force", "done-one")).toBe(1);
    expect(out).toContain("--finish never takes --force");
    expect(run("--finish", "main")).toBe(1);
    expect(run("--finish", "../main")).toBe(1);
    expect(run("--finish", "nothing-here")).toBe(1);
    expect(existsSync(`${BARE}/all_worktrees/done-one`)).toBe(true);
    expect(existsSync(`${BARE}/all_worktrees/main`)).toBe(true);
  });
});

describe("startHomeSession's own arguments", () => {
  for (const args of [["loadout-hq", "start-dotfiles-change", ""], ["loadout-hq", "start-dotfiles-change", "lower"],
    ["loadout-hq", "start-dotfiles-change", "9X"], ["loadout-hq", "start-dotfiles-change", "A-B"]])
    test(`'${args.join(" ")}': no valid variable prefix, refused`, () => {
      const code = `import { startHomeSession } from "#home-session";
process.exit(await startHomeSession(${args.map((a) => JSON.stringify(a)).join(", ")}, ["--list"]));`;
      const p = Bun.spawnSync([LOADOUT, "bun", "-e", code], { cwd: REPO, env: { HOME: H, PATH }, stdout: "pipe", stderr: "pipe" });
      expect(p.exitCode).toBe(1);
      expect(p.stderr.toString()).toContain("usage: startHomeSession");
    });
  test("an unknown option: refused", () => {
    reset();
    expect(run("-x", "my-change")).toBe(1);
    expect(out).toContain("bad option: -x");
    expect(log()).toBe("");
  });
  for (const flag of ["-h", "--help"])
    test(`${flag}: prints usage for the caller's command and home, exits 0, opens nothing`, () => {
      reset();
      expect(run(flag)).toBe(0);
      expect(out).toContain("start-dotfiles-change --finish <name>");
      expect(out).toContain("loadout-hq (LOADOUT_HQ_SESSION)");
      expect(log()).toBe("");
      expect(runT2(flag)).toBe(0);
      expect(out).toContain("start-t2-change --finish <name>");
      expect(out).toContain("omarchy-t2-hq (T2_HQ_SESSION)");
      expect(log()).toBe("");
    });
});

describe("a second home: start-t2-change", () => {
  const BARE2 = `${H}/Repos/gh/josemiguelo/omarchy-t2-hq`;
  const STATE2 = `${H}/.local/state/omarchy-t2-hq`;
  const ORIGIN2 = `${WORK}/origin2`;
  /** No omarchy-t2-hq: no clone, no origin, no state; each test starts from here. */
  const noT2 = () => {
    for (const dir of [BARE2, ORIGIN2, STATE2]) rmSync(dir, { recursive: true, force: true });
  };
  test("no omarchy-t2-hq: its own command and home named", () => {
    reset();
    noT2();
    runT2("t2-topic");
    expect(out).toContain("start-t2-change: no bare clone of omarchy-t2-hq");
  });
  test("opens in its own home, apart from loadout-hq", () => {
    noT2();
    const origin2 = ORIGIN2;
    g("init", "-q", origin2);
    put(`${origin2}/AGENTS.md`, "t2");
    mkdirSync(`${origin2}/.agents`);
    put(`${origin2}/.agents/permissions.json`, RULES);
    g("-C", origin2, "add", "-A");
    g("-C", origin2, "commit", "-qm", "one");
    g("clone", "-q", "--bare", origin2, BARE2);
    g("-C", BARE2, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
    g("-C", BARE2, "worktree", "add", "-q", `${BARE2}/all_worktrees/main`, "main");
    reset();
    runT2("t2-topic");
    expect(log()).toContain(`herdr-app do space.new --name t2-topic --folder ${BARE2}/all_worktrees/t2-topic --tab agent --argv`);
    expect(agentTab()).toBe(`export T2_HQ_SESSION=t2-topic; agy --settings ${STATE2}/t2-topic.agy-settings.json; exec /bin/zsh`);
    expect(git("-C", `${BARE2}/all_worktrees/t2-topic`, "branch", "--show-current")).toBe("t2-topic");
    expect(existsSync(`${STATE2}/t2-topic.session.json`)).toBe(true);
    expect(existsSync(`${STATE}/t2-topic.agy`)).toBe(false);
    expect(existsSync(`${BARE}/all_worktrees/t2-topic`)).toBe(false);
    expect(log()).not.toContain("LOADOUT_HQ_");
    runT2("--list");
    expect(out).toContain("t2-topic");
    run("--list");
    expect(out).not.toContain("t2-topic");
    openSpace(`${BARE2}/all_worktrees/t2-topic`, "t2-topic");
    run("t2-topic");
    expect(out).toContain("start-dotfiles-change: a Herdr space named 't2-topic' is open, not in its loadout-hq worktree");
  });
});

describe("the session's Herdr space", () => {
  test("a new session: its worktree, then a space named for it with an agent tab running agy, shown", () => {
    reset();
    expect(run("my-change")).toBe(0);
    expect(existsSync(HQ)).toBe(true);
    expect(log()).toContain(`herdr-app do space.new --name my-change --folder ${HQ} --tab agent --argv`);
    expect(agentTab()).toBe(`export LOADOUT_HQ_SESSION=my-change; ${AGY}; exec /bin/zsh`);
    expect(log()).toContain("herdr-app do space.select --id sp1");
    expect(log()).toContain("herdr-app do tab.select --id tb1");
    expect(log()).not.toContain("T2_HQ_");
  });
  test.each([
    ["a Herdr terminal", HERDR],
    ["kitty", { KITTY_WINDOW_ID: "2" }],
    ["a kitty started from Herdr", { ...HERDR, KITTY_WINDOW_ID: "2" }],
    ["tmux", { TMUX: "fake", TMUX_PANE: "%3" }],
    ["tmux inside Herdr", { ...HERDR, TMUX: "fake", TMUX_PANE: "%3" }],
    ["a Rex terminal", { REX_BLOCK: "block:1" }],
    ["a terminal with no marker", {}],
  ] as [string, Env][])("from %s: a Herdr space, no tmux or Rex, and no multiplexer variable", (_name, env) => {
    reset();
    expect(runIn(env, "my-change")).toBe(0);
    expect(agentTab()).toBe(`export LOADOUT_HQ_SESSION=my-change; ${AGY}; exec /bin/zsh`);
    expect(log()).toContain("herdr-app do space.select --id sp1");
    expect(log()).not.toContain("_MUX");
    expect(log()).not.toMatch(/^(tmux|rex) /m);
  });
  test("an open session: shown again, no second space or worktree work", () => {
    reset();
    run("my-change");
    openSpace(HQ);
    for (const env of [HERDR, { KITTY_WINDOW_ID: "2" }] as Env[]) {
      clearLog();
      expect(runIn(env, "my-change")).toBe(0);
      expect(log()).not.toContain("space.new");
      expect(log()).not.toContain("hc send");
      expect(log()).toContain("herdr-app do space.select --id sp5");
      expect(log()).toContain("herdr-app do tab.select --id tb5");
    }
  });
  test("an open session, with -p: pasted into its terminal while agy runs there", () => {
    reset();
    run("my-change");
    openSpace(HQ);
    agentTerminal();
    put(`${WORK}/running`, "agy");
    clearLog();
    expect(run("-p", "more\nwork", "my-change")).toBe(0);
    expect(log()).toContain("hc get t9");
    expect(log()).toContain("hc send t9 more\nwork");
  });
  test("an open session, with -p, agy not running (nothing is, or another agent): warned, nothing pasted", () => {
    reset();
    run("my-change");
    openSpace(HQ);
    agentTerminal();
    for (const running of [undefined, "claude"]) {
      if (running) put(`${WORK}/running`, running);
      clearLog();
      expect(run("-p", "more work", "my-change")).toBe(0);
      expect(out).toContain("agy isn't running in my-change's agent tab -- prompt not sent");
      expect(log()).not.toContain("hc send");
    }
  });
  test("a space of that name in another folder: refused", () => {
    reset();
    openSpace("/elsewhere");
    expect(run("my-change")).toBe(1);
    expect(out).toContain("a Herdr space named 'my-change' is open, not in its loadout-hq worktree -- pick another name");
    expect(log()).not.toContain("space.new");
    expect(log()).not.toContain("space.select");
  });
  test.each([["Herdr", HERDR], ["kitty", { KITTY_WINDOW_ID: "2" }]] as [string, Env][])("no Herdr window, from %s: an error, no worktree or branch made", (_name, env) => {
    reset();
    touch(`${WORK}/no-window`);
    expect(runIn(env, "my-change")).toBe(1);
    expect(out).toContain("is Herdr's window open?");
    expect(existsSync(HQ)).toBe(false);
    expect(git("-C", BARE, "branch", "--list", "my-change")).toBe("");
  });
});

describe("a session from before Herdr was the only multiplexer", () => {
  const stateFile = `${STATE}/my-change.session.json`;
  /** my-change, its state saying it ran in `mux`, with a target there and a Rex session's id. */
  const old = (mux: string) => {
    reset();
    run("my-change");
    const target = { mux, id: mux === "tmux" ? "%3" : "block:7" };
    put(stateFile, JSON.stringify({ ...JSON.parse(cat(stateFile)), mux, target }));
    put(`${STATE}/my-change.rex-session`, "session:old");
    clearLog();
  };
  for (const mux of ["tmux", "rex"]) {
    test(`${mux}: opens as a Herdr space, its conversation resumed, its state now Herdr's`, () => {
      old(mux);
      expect(run("my-change")).toBe(0);
      expect(agentTab()).toBe(`export LOADOUT_HQ_SESSION=my-change; ${AGY} --continue; exec /bin/zsh`);
      const state = JSON.parse(cat(stateFile));
      expect(state.mux).toBe("herdr");
      expect(state.target).toBeUndefined();
      expect(log()).not.toMatch(/^(tmux|rex) /m);
    });
    test(`${mux}: a prompt goes to the space's agent tab, never the stale target`, () => {
      old(mux);
      openSpace(HQ);
      agentTerminal();
      put(`${WORK}/running`, "agy");
      expect(run("-p", "more work", "my-change")).toBe(0);
      expect(log()).toContain("hc send t9 more work");
      expect(log()).not.toMatch(/%3|block:7/);
    });
    test(`${mux}: --list shows it, and --handoff finds it`, () => {
      old(mux);
      expect(run("--list")).toBe(0);
      expect(out).toMatch(/my-change\s+closed/);
      expect(run("--handoff", "my-change")).toBe(0);
      expect(out.trim()).toBe(`${STATE}/my-change.handoff.md`);
    });
    for (const action of ["--drop", "--finish"])
      test(`${mux}: ${action} removes its worktree, branch and state, <name>.rex-session too; tmux and Rex left alone`, () => {
        old(mux);
        expect(run(action, "my-change")).toBe(0);
        expect(existsSync(HQ)).toBe(false);
        expect(git("-C", BARE, "branch", "--list", "my-change")).toBe("");
        expect(existsSync(stateFile)).toBe(false);
        expect(existsSync(`${STATE}/my-change.rex-session`)).toBe(false);
        expect(log()).not.toMatch(/^(tmux|rex) /m);
      });
  }
  test("a multiplexer there never was: refused", () => {
    old("screen");
    expect(run("my-change")).toBe(1);
    expect(out).toContain("invalid session state");
    expect(log()).not.toContain("space.new");
  });
});

describe("session state, swapping and handoff", () => {
  test("handoff and swap resolve an indexed worktree without a session variable", () => {
    reset(); run("my-change");
    const call = (env: Record<string, string>, ...args: string[]) => {
      const p = Bun.spawnSync(command("claude", "start-dotfiles-change", ...args), {
        cwd: HQ, env: { HOME: H, PATH, ...env }, stdout: "pipe", stderr: "pipe",
      });
      out = p.stdout.toString() + p.stderr.toString();
      return p.exitCode;
    };
    expect(call({}, "--handoff")).toBe(0);
    expect(out.trim()).toBe(`${STATE}/my-change.handoff.md`);
    expect(call({ LOADOUT_HQ_SESSION: "" }, "--swap", "claude")).toBe(0);
    expect(cat(`${WORK}/agent-log`)).toContain("claude --name my-change");
  });
  test("handoff and swap report their own usage outside a registered worktree", () => {
    reset();
    const call = (...args: string[]) => {
      const p = Bun.spawnSync(command("claude", "start-dotfiles-change", ...args), {
        cwd: H, env: { HOME: H, PATH }, stdout: "pipe", stderr: "pipe",
      });
      out = p.stdout.toString() + p.stderr.toString();
      return p.exitCode;
    };
    expect(call("--handoff")).toBe(1);
    expect(out).toContain("usage: start-dotfiles-change --handoff [--clear] <name>");
    expect(call("--swap", "agy")).toBe(1);
    expect(out).toContain("usage: start-dotfiles-change --swap <agy|claude|codex> [--fresh] [--no-handoff] <name>");
  });
  test("a binding for another home or launcher does not match", () => {
    reset(); run("my-change");
    const indexFile = `${H}/.local/state/home-sessions/worktrees.json`;
    const original = JSON.parse(cat(indexFile));
    const path = realpathSync(HQ);
    const call = (...args: string[]) => {
      const p = Bun.spawnSync(command("claude", "start-dotfiles-change", ...args), {
        cwd: HQ, env: { HOME: H, PATH }, stdout: "pipe", stderr: "pipe",
      });
      out = p.stdout.toString() + p.stderr.toString();
      return p.exitCode;
    };
    for (const mismatch of [
      { home: "omarchy-t2-hq", prefix: "T2_HQ", command: "start-t2-change" },
      { home: "omarchy-t2-hq" }, { prefix: "T2_HQ" }, { command: "start-t2-change" },
    ]) {
      writeFileSync(indexFile, JSON.stringify({ [path]: { ...original[path], ...mismatch } }));
      expect(call("--handoff")).toBe(1);
      expect(out).toContain("usage: start-dotfiles-change --handoff");
      expect(call("--swap", "agy")).toBe(1);
      expect(out).toContain("usage: start-dotfiles-change --swap");
    }
  });
  test("creates state and migrates one marker, rejecting conflicts", () => {
    reset(); run("my-change");
    let state = JSON.parse(cat(`${STATE}/my-change.session.json`));
    expect(state.activeAgent).toBe("agy"); expect(state.startedAgents).toEqual(["agy"]);
    expect(state.worktree).toBe(realpathSync(HQ));
    rmSync(`${STATE}/my-change.session.json`); touch(`${STATE}/my-change.claude`);
    expect(run("my-change")).toBe(0);
    state = JSON.parse(cat(`${STATE}/my-change.session.json`));
    expect(state.activeAgent).toBe("claude");
    rmSync(`${STATE}/my-change.session.json`); touch(`${STATE}/my-change.agy`);
    expect(run("my-change")).toBe(1); expect(out).toContain("conflicting legacy");
  });
  test("swaps agents, resumes each, passes checkpoint and clears target", () => {
    reset(); run("my-change");
    put(`${STATE}/my-change.handoff.md`, "context");
    const swap = (...args: string[]) => runIn({ HC_TERMINAL_ID: "t99", LOADOUT_HQ_SESSION: "my-change" }, ...args);
    expect(swap("--handoff")).toBe(0); expect(out.trim()).toBe(`${STATE}/my-change.handoff.md`);
    expect(swap("--swap", "codex")).toBe(0);
    expect(cat(`${WORK}/agent-log`)).toContain("codex --no-daemon -c default_permissions=home-session");
    expect(cat(`${WORK}/agent-log`)).toContain("Read the private session handoff at");
    expect(cat(`${WORK}/agent-log`)).toContain("my-change unset");
    expect(JSON.parse(cat(`${WORK}/during.json`)).target).toEqual({ mux: "herdr", id: "t99" });
    expect(JSON.parse(cat(`${STATE}/my-change.session.json`)).target).toBeUndefined();
    touch(`${WORK}/agent-log`);
    expect(swap("--swap", "claude", "--no-handoff")).toBe(0);
    expect(cat(`${WORK}/agent-log`)).not.toContain("private session handoff");
    expect(swap("--swap", "agy")).toBe(0);
    expect(cat(`${WORK}/agent-log`)).toContain("--continue -i Read the private session handoff");
    expect(swap("--swap", "codex", "--fresh", "-p", "explicit")).toBe(0);
    expect(cat(`${WORK}/agent-log`)).toContain("explicit");
    touch(`${WORK}/agent-log`);
    expect(swap("--swap", "codex", "-p", "")).toBe(0);
    expect(cat(`${WORK}/agent-log`)).toContain("resume --last");
    expect(cat(`${WORK}/agent-log`)).not.toContain("private session handoff");
    expect(swap("--handoff", "--clear")).toBe(0);
    expect(existsSync(`${STATE}/my-change.handoff.md`)).toBe(false);
  });
  test.each([
    ["kitty", { KITTY_WINDOW_ID: "2" }],
    ["a terminal with empty HC_TERMINAL_ID", { HC_TERMINAL_ID: "" }],
    ["a terminal with no marker", {}],
  ] as [string, Env][])("swap in %s: in place, no target, codex with its daemon", (_name, env) => {
    reset(); run("my-change");
    expect(runIn(env, "--swap", "codex", "my-change")).toBe(0);
    expect(cat(`${WORK}/agent-log`)).toContain("codex -c default_permissions=home-session");
    expect(cat(`${WORK}/agent-log`)).toContain("my-change unset");
    const during = JSON.parse(cat(`${WORK}/during.json`));
    expect(during.activeAgent).toBe("codex");
    expect(during.mux).toBe("herdr");
    expect(during.target).toBeUndefined();
  });
  test("hq-agent uses index and explicit session; refuses outside", () => {
    reset(); run("my-change");
    const call = (cwd: string, ...args: string[]) => {
      const p = Bun.spawnSync(command("claude", "hq-agent", ...args), { cwd, env: { HOME: H, PATH, HC_TERMINAL_ID: "t99" }, stdout: "pipe", stderr: "pipe" });
      out = p.stdout.toString() + p.stderr.toString(); return p.exitCode;
    };
    expect(call(HQ, "codex")).toBe(0);
    expect(call(H, "claude", "--session", "my-change")).toBe(0);
    expect(call(H, "--help")).toBe(0); expect(out).toContain("usage: hq-agent");
    expect(call(H, "agy")).toBe(1); expect(out).toContain("registered HQ worktree");
  });
  test("drop and finish remove handoff, state and index entry", () => {
    for (const action of ["--drop", "--finish"]) {
      reset(); run("my-change"); put(`${STATE}/my-change.handoff.md`, "context");
      expect(run(action, "my-change")).toBe(0);
      expect(existsSync(`${STATE}/my-change.session.json`)).toBe(false);
      expect(existsSync(`${STATE}/my-change.handoff.md`)).toBe(false);
      expect(JSON.parse(cat(`${H}/.local/state/home-sessions/worktrees.json`))[HQ]).toBeUndefined();
    }
  });
});
