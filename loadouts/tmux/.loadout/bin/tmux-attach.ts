// tmux-attach [dir]: picks a tmux session, a worktree of dir's repo or a
// zoxide directory in fzf, and goes there (the picker: #tmux/attach). tmux's
// prefix + A runs it with the pane's directory; kitty-tmux-attach runs the
// same picker in a kitty overlay. TMUX_ATTACH_INLINE draws plain fzf here
// instead of fzf-tmux's popup.
import { attach } from "#tmux/attach";

if (import.meta.main) process.exit(await attach(process.argv[2], { inline: !!process.env.TMUX_ATTACH_INLINE }));
