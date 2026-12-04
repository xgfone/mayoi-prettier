import { languages, process, settings, workspace } from "mayoi";

function parentDirectory(path) {
  const root =
    path.match(
      /^(?:\/(?:ssh|wsl):[^/]+)?(?:[A-Za-z]:\/|\/\/[^/]+\/[^/]+\/|\/)/,
    )?.[0] ?? "/";
  return path.slice(0, Math.max(path.lastIndexOf("/"), root.length));
}

function pluginSettings(project = {}) {
  const values = {
    path: settings.get("path"),
    args: settings.get("args"),
  };
  for (const key of Object.keys(values)) {
    const value = project[key];
    if (value === undefined) continue;
    const valid =
      key === "args"
        ? Array.isArray(value) && value.every((arg) => typeof arg === "string")
        : typeof value === "string";
    if (!valid)
      throw new Error(
        `Invalid plugins.prettier.${key} in .mayoi/settings.json.`,
      );
    values[key] = value;
  }
  return values;
}

async function projectFor(path) {
  const directory = parentDirectory(path.replace(/\\/g, "/"));
  let packageRoot = "";
  for (let cwd = directory; ; cwd = parentDirectory(cwd)) {
    const base = cwd.replace(/\/$/, "");
    const config = `${base}/.mayoi/settings.json`;
    if ((await workspace.stat(config))?.isDir === false) {
      const project = JSON.parse(await workspace.readFile(config));
      return { cwd, ...pluginSettings(project?.plugins?.prettier ?? {}) };
    }
    if (
      !packageRoot &&
      (await workspace.stat(`${base}/package.json`))?.isDir === false
    )
      packageRoot = cwd;
    // Stay inside this repository when searching for project preferences.
    if (await workspace.stat(`${base}/.git`))
      return { cwd: packageRoot || cwd, ...pluginSettings() };
    if (parentDirectory(cwd) === cwd)
      return { cwd: packageRoot || directory, ...pluginSettings() };
  }
}

languages.registerFormatter("prettier.format", async (document) => {
  if (!document.path)
    throw new Error("Save the document before formatting with Prettier.");
  const filename = document.path.replace(/^\/(ssh|wsl):[^/]+/, "");
  const project = await projectFor(document.path);
  const { cwd } = project;
  let command = project.path;
  if (!command) {
    const local = await workspace.stat(
      `${cwd.replace(/\/$/, "")}/node_modules/.bin/prettier`,
    );
    command =
      local && !local.isDir ? "./node_modules/.bin/prettier" : "prettier";
  }
  const result = await process.run(
    command,
    [...project.args, "--stdin-filepath", filename],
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
