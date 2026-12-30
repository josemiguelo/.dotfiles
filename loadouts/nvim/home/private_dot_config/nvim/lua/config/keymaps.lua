local del = vim.keymap.del

-- H and L are Vim's (screen top and bottom), not LazyVim's buffer cycling
-- ([b and ]b still do that)
del("n", "<S-h>")
del("n", "<S-l>")
