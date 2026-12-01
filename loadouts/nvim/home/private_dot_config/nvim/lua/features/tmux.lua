-- ctrl+h/j/k/l between Neovim's splits and the multiplexer's panes (keys on
-- keymaps.lua, which runs the TmuxNavigate* commands). In tmux, or outside any,
-- vim-tmux-navigator defines them. In a Rex terminal they're defined here: from
-- Neovim's edge they move Rex's focus (Rex hands Neovim the key, see
-- ~/.config/rex/init.lua). The plugin is only unloaded there, not dropped from
-- the spec, or lazy would clean it away.
local in_rex = vim.env.REX_BLOCK ~= nil and vim.env.TMUX == nil

if in_rex then
  for name, to in pairs({ Left = { "h", "left" }, Down = { "j", "down" }, Up = { "k", "up" }, Right = { "l", "right" } }) do
    vim.api.nvim_create_user_command("TmuxNavigate" .. name, function()
      local win = vim.api.nvim_get_current_win()
      vim.cmd.wincmd(to[1])
      if vim.api.nvim_get_current_win() == win then
        vim.system({ "rex", "--autostart=false", "focus", to[2], "--wrap" })
      end
    end, { force = true })
  end
end

return {
  {
    "christoomey/vim-tmux-navigator",
    lazy = false,
    cond = not in_rex,
    --NOTE: keys are defined on the keymaps.lua file
  },
}
