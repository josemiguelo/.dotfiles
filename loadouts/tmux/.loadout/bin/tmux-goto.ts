// tmux-goto <session>: switches the current client to a session; from inside
// a floating scratch session (the popup), the client that OPENED the popup
// instead, and closes the popup, so the scratchpad isn't hijacked into
// another session. Outside tmux, a plain attach. tmux-attach and
// tmux-session-cycle share it in-process (#tmux/session's goto).
import { goto } from "#tmux/session";

if (import.meta.main) process.exit(await goto(process.argv[2] ?? ""));
