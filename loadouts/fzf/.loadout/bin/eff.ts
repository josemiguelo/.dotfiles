// eff [fzf options]: open what ff picks (#ff) in $EDITOR, a program's name as
// zsh ran it, no arguments of its own. Nothing opens when ff is cancelled.
import { ff } from "#ff";

async function main(args: string[]) {
  const { code, out: file } = await ff(args, { capture: true });
  if (code !== 0) return code;
  if (!file) return 1;
  const editor = process.env.EDITOR;
  if (!editor) {
    console.error("eff: EDITOR isn't set");
    return 1;
  }
  return Bun.spawn([editor, file], { env: process.env, stdio: ["inherit", "inherit", "inherit"] }).exited;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
