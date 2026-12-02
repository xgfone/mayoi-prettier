import { languages, process, settings, workspace } from "mayoi";

languages.registerFormatter("prettier.format", async (document) => {
  if (!document.path)
    throw new Error("Save the document before formatting with Prettier.");
  const filename = document.path.replace(/^\/(ssh|wsl):[^/]+/, "");
  const cwd = await workspace.root();
  let command = settings.get("path");
  if (!command) {
    const local = cwd
      ? await workspace.stat(
          `${cwd.replace(/\/$/, "")}/node_modules/.bin/prettier`,
        )
      : null;
    command =
      local && !local.isDir ? "./node_modules/.bin/prettier" : "prettier";
  }
  const result = await process.run(
    command,
    [...settings.get("args"), "--stdin-filepath", filename],
    {
      cwd,
      input: await document.text(),
      timeout: 10000,
    },
  );
  if (result.code !== 0) {
    throw new Error(
      result.stderr.trim() || `Prettier exited with code ${result.code}.`,
    );
  }
  return result.stdout;
});
