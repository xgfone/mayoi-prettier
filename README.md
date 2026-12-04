# Prettier for Mayoi

Format files with your project's Prettier. Requires **Mayoi 0.19.0 or later**.

## Setup

1. Install Prettier in your frontend project (recommended), or use an existing installation on PATH:

   ```sh
   npm install --save-dev prettier
   ```

2. From this plugin directory, load it into Mayoi:

   ```sh
   mayoi plugin dev .
   ```

3. Open your frontend project root in Mayoi. Keep your `.prettierrc`,
   `prettier.config.js`, or other Prettier configuration in the project.

4. Merge this into the project's `.mayoi/settings.json`:

```json
{
  "formatOnSave": {
    "*": true
  },
  "formatters": {
    "json": "prettier.format",
    "jsonc": "prettier.format",
    "json5": "prettier.format",
    "javascript": "prettier.format",
    "typescript": "prettier.format",
    "react": "prettier.format",
    "css": "prettier.format",
    "scss": "prettier.format",
    "less": "prettier.format",
    "html": "prettier.format",
    "angular2": "prettier.format",
    "vue": "prettier.format",
    "graphql": "prettier.format",
    "yaml": "prettier.format",
    "markdown": "prettier.format",
    "mdx": "prettier.format",
    "handlebars": "prettier.format",
    "mjml": "prettier.format"
  }
}
```

Use **Selection → Format Document** or save manually to format. Mayoi's Auto
Save does not trigger formatting. Choose `prettier.format` explicitly when
other formatter plugins are installed.

## Supported files

- JavaScript, JSX, Flow, TypeScript and TSX.
- JSON, JSONC, JSON5, YAML and GraphQL.
- CSS, SCSS and Less.
- HTML, Angular templates, Vue, Handlebars and MJML.
- Markdown and MDX.

Common aliases such as `.pcss`, `.gql`, `.webmanifest`, `.babelrc`
and extensionless `README` files are recognized too.

Prettier's project configuration and ignore rules apply. Languages that need an
additional Prettier plugin, such as Svelte, Astro or TOML, are not advertised
by this plugin.

## Settings

Project configuration is used with both project-local and global executables.
Leave extra arguments empty to let the tool discover the project’s supported
configuration files. Explicit arguments follow the tool’s own precedence rules.

The plugin prefers the document's project `node_modules/.bin/prettier`, then
`prettier` on Mayoi’s PATH. To set defaults, merge this into your
**Mayoi user `settings.json`**:

```json
{
  "plugins": {
    "prettier": {
      "path": "",
      "args": []
    }
  }
}
```

To override these options for one project, put the same `plugins.prettier`
object in that project's `.mayoi/settings.json`. Project options override user
settings; arrays replace the user arguments.

When both formatter plugins are installed, choose `prettier.format` in this
project's `formatters`. To keep Oxlint off in this project, also add:

```json
{
  "plugins": {
    "oxc": {
      "lintEnabled": false
    }
  }
}
```

Keep `.mayoi/settings.json` at the intended project root. Without it, the
nearest `package.json` determines the project, or the repository root if there
is no package. Standalone files use their own directory.

Leave `path` empty or omit it for automatic selection. An explicit path or
command name takes priority and pins that tool. Local execution errors are
reported without switching to another version. `path` may be absolute,
project-relative, or a command name on PATH. For a custom configuration file,
use `"args": ["--config", "config/prettier.json"]`. The plugin uses your
installed Prettier and does not install it for you.

If formatting fails, check the executable path, project configuration and **Show Plugin Log**.

## Development

Run `npm test` with Node.js; no test dependencies need installing.
Set `MAYOI_PRETTIER` to an installed CLI path to include real-tool tests.

[Prettier documentation](https://prettier.io/docs/)
