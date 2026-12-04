import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  readFile,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { documentFor, loadPlugin, rootFor } from "./host.js";

const root = rootFor(import.meta.url);

test("Prettier receives the buffer, literal arguments and project cwd", async () => {
  const host = await loadPlugin(root);
  host.values.args = ["--config", "config with spaces.json"];
  const document = documentFor();
  assert.equal(
    await host.formatters.get("prettier.format")(document),
    "formatted\n",
  );
  assert.deepEqual(JSON.parse(JSON.stringify(host.calls[0])), [
    "./node_modules/.bin/prettier",
    ["--config", "config with spaces.json", "--stdin-filepath", document.path],
    { cwd: "/project", input: await document.text(), timeout: 10000 },
  ]);
  assert.equal(host.manifest.contributes.languageServers, undefined);
});

test("syntax/process failures reject partial output; untitled files do not execute", async () => {
  const host = await loadPlugin(root, {
    run: async () => ({
      code: 2,
      stdout: "partial output",
      stderr: "SyntaxError",
    }),
  });
  await assert.rejects(
    host.formatters.get("prettier.format")(documentFor()),
    /SyntaxError/,
  );
  await assert.rejects(
    host.formatters.get("prettier.format")(documentFor("")),
    /Save the document/,
  );
  assert.equal(host.calls.length, 1);
});

test("remote filenames are passed without Mayoi's host prefix", async () => {
  const host = await loadPlugin(root, {
    workspace: { root: async () => "/wsl:Ubuntu/project" },
  });
  await host.formatters.get("prettier.format")(
    documentFor("/wsl:Ubuntu/project/a.ts"),
  );
  assert.equal(host.calls[0][1].at(-1), "/project/a.ts");
  assert.equal(host.calls[0][2].cwd, "/wsl:Ubuntu/project");
});

test(
  "real project-local Prettier formats each frontend type using project rules",
  { skip: !process.env.MAYOI_PRETTIER },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "mayoi-prettier-test-"));
    await mkdir(join(directory, "node_modules/.bin"), { recursive: true });
    await writeFile(join(directory, "package.json"), "{}");
    await symlink(
      process.env.MAYOI_PRETTIER,
      join(directory, "node_modules/.bin/prettier"),
    );
    await writeFile(
      join(directory, ".prettierrc.json"),
      '{"semi":false,"singleQuote":true}',
    );
    const execute = async (command, args, options) =>
      new Promise((resolve, reject) => {
        const child = execFile(
          command,
          args,
          { cwd: options.cwd, timeout: options.timeout },
          (error, stdout, stderr) => {
            if (error && typeof error.code !== "number") return reject(error);
            resolve({ code: error?.code ?? 0, stdout, stderr });
          },
        );
        child.stdin.end(options.input);
      });
    const host = await loadPlugin(root, {
      run: execute,
      workspace: {
        stat: async (filename) => {
          try {
            return { isDir: (await stat(filename)).isDirectory() };
          } catch (error) {
            if (error.code === "ENOENT") return null;
            throw error;
          }
        },
        readFile: (filename) => readFile(filename, "utf8"),
      },
    });
    const cases = {
      "a.js": ["javascript", 'export const value="hello";'],
      "a.mjs": ["javascript", 'export const value="hello";'],
      "a.cjs": ["javascript", 'const value="hello";'],
      "a.ts": ["typescript", "export const value:number=1;"],
      "a.mts": ["typescript", "export const value:number=1;"],
      "a.cts": ["typescript", "export const value:number=1;"],
      "a.tsx": ["typescript", 'export const View=()=> <div title="hello"/>;'],
      "a.jsx": ["react", "export const View=()=> <div/>;"],
      "a.json": ["json", '{"a":1,"b":2}'],
      "a.jsonc": ["jsonc", '// comment\n{"a":1,"b":2}'],
      "a.json5": ["json5", "{hello:'world'}"],
      "a.css": ["css", "a{color:red}"],
      "a.pcss": ["css", "a{color:red}"],
      "a.postcss": ["css", "a{color:red}"],
      "a.wxss": ["css", "a{color:red}"],
      "a.scss": ["scss", "$color:red;a{color:$color}"],
      "a.less": ["less", "@color:red;a{color:@color}"],
      "a.html": ["html", "<div><span>Hello</span></div>"],
      "a.component.html": ["html", '<div *ngIf="value">{{value}}</div>'],
      "a.vue": [
        "vue",
        "<template><div>Hello</div></template><script>export default{}</script>",
      ],
      "a.graphql": ["graphql", "query Example{user{id name}}"],
      "a.gql": ["graphql", "query Example{user{id name}}"],
      "a.yaml": ["yaml", "items: [a,b]"],
      "a.md": ["markdown", "# Title\n\n-   item\n"],
      "a.mdx": ["mdx", "# Hello\n\n<Component x={1}/>\n"],
      "a.hbs": ["handlebars", "<div>{{ name }}</div>"],
      "a.mjml": [
        "mjml",
        "<mjml><mj-body><mj-section><mj-column><mj-text>Hello</mj-text></mj-column></mj-section></mj-body></mjml>",
      ],
      ".babelrc": ["json", '{"a":1,"b":2}'],
      README: ["markdown", "# Hello\n\n-   item\n"],
    };
    for (const [name, [language, source]] of Object.entries(cases)) {
      assert.ok(
        host.manifest.contributes.formatters[0].languages.includes(language),
        name,
      );
      const filename = join(directory, name);
      await writeFile(filename, "on disk\n");
      const formatted = await host.formatters.get("prettier.format")(
        documentFor(filename, source, language),
      );
      assert.notEqual(formatted, source, name);
      assert.equal(await readFile(filename, "utf8"), "on disk\n");
      assert.equal(
        await host.formatters.get("prettier.format")(
          documentFor(filename, formatted, language),
        ),
        formatted,
        name,
      );
      if (name === "a.js")
        assert.equal(formatted, "export const value = 'hello'\n");
    }
  },
);

test("tool discovery prefers the project, then PATH, with explicit overrides", async () => {
  let installed = { isDir: false };
  const lookedUp = [];
  const host = await loadPlugin(root, {
    workspace: {
      stat: async (filename) => {
        if (filename.endsWith("/node_modules/.bin/prettier")) {
          lookedUp.push(filename);
          return installed;
        }
        return filename === "/project/package.json" ? { isDir: false } : null;
      },
    },
  });
  const invoke = () => host.formatters.get("prettier.format")(documentFor());
  await invoke();
  assert.equal(host.calls.at(-1)[0], "./node_modules/.bin/prettier");
  assert.equal(lookedUp.at(-1), "/project/node_modules/.bin/prettier");

  installed = null;
  await invoke();
  assert.equal(host.calls.at(-1)[0], "prettier");

  installed = { isDir: true };
  await invoke();
  assert.equal(host.calls.at(-1)[0], "prettier");

  installed = { isDir: false };
  host.values.path = "/custom/prettier";
  const before = lookedUp.length;
  await invoke();
  assert.equal(host.calls.at(-1)[0], "/custom/prettier");
  assert.equal(lookedUp.length, before);

  host.values.path = "";
  installed = null;
  await host.formatters.get("prettier.format")(documentFor("/loose/a.ts"));
  assert.equal(host.calls.at(-1)[0], "prettier");
  assert.equal(host.calls.at(-1)[2].cwd, "/loose");
  assert.equal(lookedUp.at(-1), "/loose/node_modules/.bin/prettier");
});

test("project overrides stay with their documents during concurrent formatting", async () => {
  const host = await loadPlugin(root);
  host.files.clear();
  host.values.path = "/user/prettier";
  host.values.args = ["--user-option"];
  const a = "/projects/first app";
  const b = "/projects/second app";
  host.files.set(
    `${a}/.mayoi/settings.json`,
    JSON.stringify({
      plugins: {
        prettier: {
          path: "./tools/custom formatter",
          args: ["--config", "a rules.json"],
        },
      },
    }),
  );
  host.files.set(
    `${b}/.mayoi/settings.json`,
    JSON.stringify({
      plugins: { prettier: { path: "", args: [] } },
    }),
  );
  host.files.set(`${b}/node_modules/.bin/prettier`, "");
  const first = documentFor(`${a}/src/a.ts`, "first buffer");
  const second = documentFor(`${b}/src/b.ts`, "second buffer");
  second.ref.windowId = 2;
  await Promise.all(
    [first, second].map((document) =>
      host.formatters.get("prettier.format")(document),
    ),
  );
  const callA = host.calls.find(([, , options]) => options.cwd === a);
  const callB = host.calls.find(([, , options]) => options.cwd === b);
  assert.equal(callA[0], "./tools/custom formatter");
  assert.deepEqual(Array.from(callA[1]), [
    "--config",
    "a rules.json",
    "--stdin-filepath",
    first.path,
  ]);
  assert.equal(callA[2].input, "first buffer");
  assert.equal(callB[0], "./node_modules/.bin/prettier");
  assert.deepEqual(Array.from(callB[1]), ["--stdin-filepath", second.path]);
  assert.equal(callB[2].input, "second buffer");
  assert.equal(host.values.path, "/user/prettier");
  assert.deepEqual(host.values.args, ["--user-option"]);

  host.files.set(
    `${a}/.mayoi/settings.json`,
    JSON.stringify({
      plugins: { prettier: { args: ["--updated"] } },
    }),
  );
  await host.formatters.get("prettier.format")(first);
  assert.equal(host.calls.at(-1)[0], "/user/prettier");
  assert.equal(host.calls.at(-1)[1][0], "--updated");
});

test("project lookup honors settings, packages, repositories and path boundaries", async (t) => {
  const cases = [
    {
      name: "workspace settings above a nested package",
      file: "/repo/packages/app/src/a.ts",
      markers: [
        "/repo/.mayoi/settings.json",
        "/repo/packages/app/package.json",
      ],
      cwd: "/repo",
    },
    {
      name: "nearest project settings",
      file: "/repo/app/src/a.ts",
      markers: ["/repo/.mayoi/settings.json", "/repo/app/.mayoi/settings.json"],
      cwd: "/repo/app",
    },
    {
      name: "nearest package without project settings",
      file: "/repo/app/src/a.ts",
      markers: ["/repo/package.json", "/repo/app/package.json", "/repo/.git"],
      cwd: "/repo/app",
    },
    {
      name: "repository boundary excludes parent preferences",
      file: "/repo/src/a.ts",
      markers: ["/repo/.git", "/.mayoi/settings.json"],
      cwd: "/repo",
    },
    {
      name: "standalone file",
      file: "/scratch/src/a.ts",
      markers: [],
      cwd: "/scratch/src",
    },
    { name: "filesystem root", file: "/a.ts", markers: [], cwd: "/" },
    {
      name: "Windows drive",
      file: "C:\\repo\\src\\a.ts",
      markers: ["C:/repo/package.json"],
      cwd: "C:/repo",
    },
    {
      name: "Windows drive root",
      file: "C:\\a.ts",
      markers: [],
      cwd: "C:/",
    },
    {
      name: "UNC share",
      file: "\\\\server\\share\\src\\a.ts",
      markers: [],
      cwd: "//server/share/src",
    },
    {
      name: "SSH host",
      file: "/ssh:other/repo/src/a.ts",
      markers: ["/ssh:other/repo/.mayoi/settings.json"],
      cwd: "/ssh:other/repo",
    },
    {
      name: "WSL distribution",
      file: "/wsl:Ubuntu/repo/src/a.ts",
      markers: ["/wsl:Ubuntu/repo/package.json"],
      cwd: "/wsl:Ubuntu/repo",
    },
  ];
  for (const { name, file, markers, cwd } of cases) {
    await t.test(name, async () => {
      const host = await loadPlugin(root);
      host.files.clear();
      for (const marker of markers) host.files.set(marker, "{}");
      host.files.set(
        "/.mayoi/settings.json",
        JSON.stringify({
          plugins: { prettier: { path: "/unrelated/tool" } },
        }),
      );
      // Only the repository-boundary case should see a parent preference to reject.
      if (!markers.includes("/.mayoi/settings.json"))
        host.files.delete("/.mayoi/settings.json");
      host.values.path = "/user/prettier";
      await host.formatters.get("prettier.format")(documentFor(file));
      assert.equal(host.calls[0][0], "/user/prettier");
      assert.equal(host.calls[0][2].cwd, cwd);
      assert.equal(
        host.calls[0][1].at(-1),
        file.replace(/^\/(ssh|wsl):[^/]+/, ""),
      );
    });
  }
});

test("invalid project JSON and option types fail before running the formatter", async () => {
  for (const text of [
    "{",
    JSON.stringify({ plugins: { prettier: { args: "--bad" } } }),
    JSON.stringify({ plugins: { prettier: { path: 1 } } }),
    JSON.stringify({ plugins: { prettier: { args: [1] } } }),
  ]) {
    const host = await loadPlugin(root);
    host.files.set("/project/.mayoi/settings.json", text);
    await assert.rejects(host.formatters.get("prettier.format")(documentFor()));
    assert.equal(host.calls.length, 0);
  }
});

test("valid project overrides replace invalid user defaults", async () => {
  const host = await loadPlugin(root);
  host.values.path = 1;
  host.values.args = "--invalid";
  host.files.set(
    "/project/.mayoi/settings.json",
    JSON.stringify({
      plugins: { prettier: { path: "project-tool", args: [] } },
    }),
  );
  await host.formatters.get("prettier.format")(documentFor());
  assert.equal(host.calls[0][0], "project-tool");
  assert.deepEqual(Array.from(host.calls[0][1]), [
    "--stdin-filepath",
    "/project/src/file with spaces.ts",
  ]);
});
