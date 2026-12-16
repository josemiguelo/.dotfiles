// What default-files.ts takes: compile runs this file, so nothing else goes in it.
export type Options = {
  /** Flea for other apps' Open and Save dialogs too; false leaves them to Folio. */
  dialogs: boolean;
  /** The view Flea starts with on a machine where it has never run. */
  firstView: "list" | "columns" | "grid";
};

export const validate = () => undefined;
