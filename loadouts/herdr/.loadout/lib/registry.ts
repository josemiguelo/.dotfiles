// herdr-commands reads the registry (~/.config/command-palette/commands
// and commands.local). Each line defines one command with tab-separated fields.
//   name, description, command (empty: the name), mode, questions
// Mode is `no-args`, `steps` or anything else (it asks once for arguments).
// The fifth field is `Question|Question` (it wins over the fourth) or, after
// `steps`, a JSON object:
//   {"prompts": [{"id", "ask"} | {"id", "choose", "from"}, …], "args": […]}
// Each prompt is typed (`ask`, its label) or picked (`choose`, its label, one
// of `from`). `skipIf` is arguments for the command itself: run with them, exit
// 0 skips the prompt, 1 asks it, anything else is an error. `args` is the
// command's arguments: a literal word, `$id` (an answer) or {"flag", "value":
// "$id"}, the flag and the answer, or nothing when that prompt was skipped.
// A malformed `steps` line is an error naming its file and line.

export type StepPrompt =
  | { id: string; ask: string; skipIf?: string[] }
  | { id: string; choose: string; from: string[]; skipIf?: string[] };

export type ArgSpec = string | { flag: string; value: string };

export type StepsSpec = { prompts: StepPrompt[]; args: ArgSpec[] };

export type Answers = Record<string, string>;

export type RegistryEntry =
  | { name: string; description: string; command: string; mode: "args" | "no-args" | "ask"; questions: string[] }
  | { name: string; description: string; command: string; mode: "steps"; prompts: StepPrompt[]; args: ArgSpec[] };

/** s as one zsh word, as bash's printf %q quotes it. */
export function quote(s: string) {
  if (s === "") return "''";
  if (/[\x00-\x1f\x7f]/.test(s)) {
    const esc: Record<string, string> = { "\n": "\\n", "\t": "\\t", "\r": "\\r", "\\": "\\\\", "'": "\\'" };
    return `$'${s.replace(/[\x00-\x1f\x7f\\']/g, (c) => esc[c] ?? `\\${c.charCodeAt(0).toString(8).padStart(3, "0")}`)}'`;
  }
  return s.replace(/[^A-Za-z0-9_./:@%+=,\-\u0080-\uffff]/g, "\\$&");
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const has = (o: object, key: string) => Object.hasOwn(o, key);

/** The id a `$id` word names; undefined for a literal. One inside a longer word would never be replaced: an error. */
function reference(word: string, where: string): string | undefined {
  const id = word.match(/^\$([A-Za-z_][A-Za-z0-9_]*)$/)?.[1];
  if (id === undefined && /\$[A-Za-z_]/.test(word)) throw new Error(`${where}: '${word}': a $id is a whole word`);
  return id;
}

/** No argv or zsh word holds a NUL byte, so nothing in v may. */
const hasNul = (v: unknown): boolean =>
  typeof v === "string" ? v.includes("\0") : typeof v === "object" && v !== null && Object.entries(v).some(([k, x]) => k.includes("\0") || hasNul(x));

/** o has the keys `required` and may have `optional`, nothing else. */
function checkKeys(o: Record<string, unknown>, required: string[], optional: string[], where: string) {
  for (const key of required) if (!has(o, key)) throw new Error(`${where}: no "${key}"`);
  for (const key of Object.keys(o)) if (![...required, ...optional].includes(key)) throw new Error(`${where}: unknown "${key}"`);
}

function checkPrompt(prompt: unknown, earlier: string[], where: string): StepPrompt {
  if (!isObject(prompt)) throw new Error(`${where}: not an object`);
  const kind = has(prompt, "choose") ? "choose" : "ask";
  checkKeys(prompt, kind === "choose" ? ["id", "choose", "from"] : ["id", "ask"], ["skipIf"], where);
  const { id, from, skipIf } = prompt;
  if (typeof id !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) throw new Error(`${where}: "id" isn't an identifier`);
  if (earlier.includes(id)) throw new Error(`${where}: a second '${id}'`);
  if (!isText(prompt[kind])) throw new Error(`${where}: "${kind}" is its label, not blank`);
  if (kind === "choose") {
    if (!Array.isArray(from) || !from.length || !from.every(isText)) throw new Error(`${where}: "from" is a list of choices, none blank`);
    if (new Set(from).size !== from.length) throw new Error(`${where}: "from" has a choice twice`);
  }
  if (skipIf !== undefined) {
    if (!Array.isArray(skipIf) || !skipIf.length || !skipIf.every((w) => typeof w === "string")) throw new Error(`${where}: "skipIf" is a list of words`);
    for (const word of skipIf) {
      const ref = reference(word, `${where}: "skipIf"`);
      if (ref !== undefined && !earlier.includes(ref)) throw new Error(`${where}: "skipIf" names '$${ref}', not an earlier prompt`);
    }
  }
  return prompt as StepPrompt;
}

function checkArg(arg: unknown, ids: string[], where: string): ArgSpec {
  const declared = (ref: string) => {
    if (!ids.includes(ref)) throw new Error(`${where}: '$${ref}' is no prompt's`);
  };
  if (typeof arg === "string") {
    const ref = reference(arg, where);
    if (ref !== undefined) declared(ref);
    return arg;
  }
  if (!isObject(arg)) throw new Error(`${where}: neither a word nor a {"flag", "value"}`);
  checkKeys(arg, ["flag", "value"], [], where);
  if (!isText(arg.flag)) throw new Error(`${where}: "flag" is blank`);
  const ref = typeof arg.value === "string" ? reference(arg.value, where) : undefined;
  if (ref === undefined) throw new Error(`${where}: "value" is a prompt's $id`);
  declared(ref);
  return arg as ArgSpec;
}

/** value as a steps spec, or an error saying what's wrong with it. */
export function validateStepsSpec(value: unknown): StepsSpec {
  if (!isObject(value)) throw new Error("steps: not a JSON object");
  checkKeys(value, ["prompts", "args"], [], "steps");
  if (hasNul(value)) throw new Error("steps: a NUL byte");
  const { prompts, args } = value;
  if (!Array.isArray(prompts) || !prompts.length) throw new Error('steps: "prompts" is a list, not empty');
  if (!Array.isArray(args) || !args.length) throw new Error('steps: "args" is a list, not empty');
  const ids: string[] = [];
  const checked = prompts.map((prompt, i) => {
    const ok = checkPrompt(prompt, ids, `steps: prompt ${i + 1}`);
    ids.push(ok.id);
    return ok;
  });
  return { prompts: checked, args: args.map((arg, i) => checkArg(arg, ids, `steps: argument ${i + 1}`)) };
}

/** text's JSON; what names it in the error. */
export function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${what}: not JSON (${error instanceof Error ? error.message : String(error)})`);
  }
}

/** The commands text lists, '#' comments and blank lines skipped; source is its file, for errors. */
export function parseRegistryFile(text: string, source: string): RegistryEntry[] {
  return text.split("\n").flatMap((line, i): RegistryEntry[] => {
    if (/^\s*(#|$)/.test(line)) return [];
    const [name = "", description = "", cmd = "", mode = "", ...rest] = line.split("\t");
    const command = cmd || name;
    if (mode === "steps") {
      try {
        if (!isText(command)) throw new Error("steps: no name or command");
        return [{ name, description, command, mode, ...validateStepsSpec(parseJson(rest.join("\t"), "steps")) }];
      } catch (error) {
        throw new Error(`${source}:${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const questions = (rest[0] ?? "").split("|").filter(Boolean);
    return [{ name, description, command, mode: questions.length ? "ask" : mode === "no-args" ? "no-args" : "args", questions }];
  });
}

/** value as answers to prompts: known ids, each a possible answer. A missing one is expandStepsArgs' to refuse. */
export function validateAnswers(prompts: StepPrompt[], value: unknown): Answers {
  if (!isObject(value)) throw new Error("answers: not a JSON object");
  for (const [id, answer] of Object.entries(value)) {
    const prompt = prompts.find((p) => p.id === id);
    if (!prompt) throw new Error(`answers: no prompt '${id}'`);
    if (!isText(answer) || answer.includes("\0")) throw new Error(`answers: '${id}' is blank or holds a NUL byte`);
    if ("choose" in prompt && !prompt.from.includes(answer)) throw new Error(`answers: '${answer}' isn't one of ${prompt.id}'s: ${prompt.from.join(", ")}`);
  }
  return value as Answers;
}

const answerTo = (id: string, answers: Answers) => {
  if (!has(answers, id)) throw new Error(`answers: none for '${id}'`);
  return answers[id]!;
};

/** The words of a prompt's skipIf, each $id replaced by its answer: arguments as they are, never through a shell. */
export function resolveSkipArgs(prompt: StepPrompt, answers: Answers): string[] {
  return (prompt.skipIf ?? []).map((word) => {
    const ref = reference(word, "skipIf");
    return ref === undefined ? word : answerTo(ref, answers);
  });
}

/**
 * Whether prompt is skipped: command, on process.env's PATH, run with its
 * skipIf words. Exit 0 skips it (`reason` is what the command printed), 1 asks
 * it; anything else, or a command that isn't one program's name, is an error.
 */
export function probeStep(command: string, prompt: StepPrompt, answers: Answers): { skip: false } | { skip: true; reason: string } {
  if (!prompt.skipIf) return { skip: false };
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.+-]*$/.test(command)) throw new Error(`'${command}': skipIf needs a command that is one program's name`);
  const args = resolveSkipArgs(prompt, answers);
  // Bun.spawn alone would search the PATH this process started with.
  const bin = Bun.which(command, { PATH: process.env.PATH ?? "" });
  if (!bin) throw new Error(`${command}: command not found`);
  const p = Bun.spawnSync([bin, ...args], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  if (p.exitCode === 0) return { skip: true, reason: p.stdout.toString().trim() };
  if (p.exitCode === 1) return { skip: false };
  const how = p.signalCode ? `ended by ${p.signalCode}` : `exited ${p.exitCode}`;
  throw new Error(p.stderr.toString().trim() || `${[command, ...args].join(" ")} ${how}`);
}

/** The command's arguments for these answers, quoted for zsh. */
export function expandStepsArgs(spec: StepsSpec, answers: Answers): string {
  validateAnswers(spec.prompts, answers);
  for (const prompt of spec.prompts) if (!prompt.skipIf) answerTo(prompt.id, answers);
  return spec.args
    .flatMap((arg) => {
      if (typeof arg === "string") {
        const ref = reference(arg, "args");
        return [quote(ref === undefined ? arg : answerTo(ref, answers))];
      }
      const ref = reference(arg.value, "args")!;
      return has(answers, ref) ? [quote(arg.flag), quote(answerTo(ref, answers))] : [];
    })
    .join(" ");
}
