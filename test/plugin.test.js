import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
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
      workspace: { root: async () => directory },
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
  let cwd = "/project";
  const lookedUp = [];
  const host = await loadPlugin(root, {
    workspace: {
      root: async () => cwd,
      stat: async (filename) => {
        lookedUp.push(filename);
        return installed;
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
  cwd = "";
  await invoke();
  assert.equal(host.calls.at(-1)[0], "prettier");
  assert.equal(lookedUp.length, before);
});
