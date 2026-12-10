// How gclone (loadouts/repos/.loadout/bin/gclone.ts) reads what it's given:
// a repo URL as host, owner and repo, and git clone's arguments the way git
// does. Nothing here clones or prints, so tests/gclone.test.ts calls it
// directly.

/** Hosts' short names, the folder under ~/Repos; any other host keeps its own. */
export const HOSTS: Record<string, string> = {
  "github.com": "gh",
  "gitlab.com": "gl",
  "bitbucket.org": "bb",
  "codeberg.org": "cb",
  "git.sr.ht": "srht",
};

// git clone's long options come from git itself (--git-completion-helper-all,
// hidden ones too), so they can't go stale. Its short options that take a
// value aren't listed there: these come from `git clone -h`, and
// tests/gclone.test.ts fails when that changes.
export const VALUE_SHORT = "jobuc";

// Aliases git lists as options of their own: a shortened name matching both
// an option and its alias isn't ambiguous to git, so it isn't to gclone.
export const ALIASES: Record<string, string> = {
  "--naked": "--bare",
  "--no-naked": "--no-bare",
  "--recursive": "--recurse-submodules",
  "--no-recursive": "--no-recurse-submodules",
};

/** A repo URL, read: host, its short name (or the host itself), owner and repo. */
export type Repo = { host: string; short: string; owner: string; repo: string };

/** The URL read as a repo, or undefined when it isn't a repo URL. */
export function parse(url: string): Repo | undefined {
  let host: string;
  let rpath: string;
  if (url.includes("://")) {
    // scheme://[user@]host[:port]/path
    const rest = url.slice(url.indexOf("://") + 3);
    if (!rest.includes("/")) return;
    host = rest.slice(0, rest.indexOf("/"));
    rpath = rest.slice(rest.indexOf("/") + 1);
    host = host.slice(host.lastIndexOf("@") + 1);
    host = host.split(":")[0];
  } else if (/^[^/]+:/.test(url)) {
    // scp-style [user@]host:path
    host = url.slice(0, url.indexOf(":"));
    host = host.slice(host.lastIndexOf("@") + 1);
    rpath = url.slice(url.indexOf(":") + 1);
  } else {
    return;
  }

  host = host.toLowerCase().replace(/^www\./, "");
  if (!host) return;

  rpath = rpath.replace(/[?#].*$/, "").replace(/^\/+/, "").replace(/\/+$/, "");
  // A GitLab page URL separates the project from the page with /-/.
  const page = rpath.indexOf("/-/");
  if (page >= 0) rpath = rpath.slice(0, page);
  let parts = rpath.split("/").filter(Boolean);
  // Hosts whose project paths are always owner/repo: whatever follows is a
  // browser page (tree/main/src, blob/..., src/..., pull/1).
  if (["github.com", "bitbucket.org", "codeberg.org", "git.sr.ht"].includes(host)) parts = parts.slice(0, 2);
  if (parts.length < 2) return;
  let [owner, repo] = parts.slice(-2);
  repo = repo.replace(/\.git$/, "");
  owner = owner.replace(/^~/, "");
  for (const p of [owner, repo]) if (!p || p === "." || p === "..") return;

  return { host, short: HOSTS[host] ?? host, owner, repo };
}

/** The same repo, whatever the URL form: host/owner/repo, case-insensitive. */
export function identity(url: string) {
  const r = parse(url);
  return r && `${r.host}/${r.owner}/${r.repo}`.toLowerCase();
}

/** git clone's long options, as git lists them (a trailing = when one takes a value). */
export function cloneOptions() {
  return Bun.spawnSync(["git", "clone", "--git-completion-helper-all"], { env: process.env, stderr: "ignore" }).stdout.toString();
}

/** What gclone needs to know of git clone's arguments. */
export type Args = {
  /** The URL, then the folder if given. */
  positional: string[];
  bare: boolean;
  mirror: boolean;
  /** Only one branch is cloned. */
  single: boolean;
  help: boolean;
};

/**
 * git clone's arguments read the way git clone does, shortened long options
 * included (--dep is --depth); the last of --x/--no-x wins. An option git
 * would reject as unknown or ambiguous is an error: gum log's arguments
 * saying so. options is git's list (cloneOptions()).
 */
export function readArgs(args: string[], options = cloneOptions()): Args | { error: string[] } {
  // Each long option, alias or not, mapped to the option it is, with a
  // trailing = if it takes a value.
  const canon = new Map<string, string>();
  for (const o of options.split(/\s+/)) {
    if (!o || o === "--") continue;
    const n = o.replace(/=$/, "");
    canon.set(n, (ALIASES[n] ?? n) + o.slice(n.length));
  }

  const out: Args = { positional: [], bare: false, mirror: false, single: false, help: false };
  let narrow = false;
  let wide = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const more = i + 1 < args.length;
    if (a === "--") {
      out.positional.push(...args.slice(i + 1));
      break;
    } else if (a === "-h" || a === "--help") {
      out.help = true;
    } else if (/^--./.test(a)) {
      const name = a.split("=")[0];
      let o = canon.get(name);
      if (o === undefined) {
        const found = [...new Set([...canon].filter(([n]) => n.startsWith(name)).map(([, c]) => c))];
        if (found.length !== 1) {
          return found.length
            ? { error: ["Ambiguous git clone option:", "option", name, "could be", found.map((f) => f.replace(/=$/, "")).sort().join(", ")] }
            : { error: ["Unknown git clone option:", "option", name] };
        }
        o = found[0];
      }
      // Its value is the next argument unless it came with =.
      if (o.endsWith("=") && !a.includes("=") && more) i++;
      switch (o) {
        case "--bare": out.bare = true; break;
        case "--no-bare": out.bare = false; break;
        case "--mirror": out.mirror = true; break;
        case "--no-mirror": out.mirror = false; break;
        case "--single-branch": out.single = true; wide = false; break;
        case "--no-single-branch": out.single = false; wide = true; break;
        case "--depth=": case "--shallow-since=": case "--shallow-exclude=": narrow = true; break;
      }
    } else if (/^-./.test(a)) {
      // A bundle of short flags (-qb main, -bmain): a letter that takes a
      // value takes the rest of the bundle, or the next argument.
      for (let c = 1; c < a.length; c++) {
        if (VALUE_SHORT.includes(a[c])) {
          if (c === a.length - 1 && more) i++;
          break;
        }
      }
    } else {
      out.positional.push(a);
    }
  }
  // --depth and the other shallow options imply --single-branch.
  if (narrow && !wide) out.single = true;
  return out;
}
