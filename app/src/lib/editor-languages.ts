import {
  StreamLanguage,
  type LanguageSupport,
  type StreamParser,
} from "@codemirror/language";

type Loaded = LanguageSupport | StreamLanguage<unknown>;

interface Language {
  name: string;
  load: () => Promise<Loaded>;
}

const legacy = (parser: StreamParser<unknown>) => StreamLanguage.define(parser);

// Each language is its own chunk, loaded when a file needs it.
const json: Language = {
  name: "JSON",
  load: () => import("@codemirror/lang-json").then((m) => m.json()),
};
const yaml: Language = {
  name: "YAML",
  load: () => import("@codemirror/lang-yaml").then((m) => m.yaml()),
};
const js = (name: string, typescript: boolean, jsx: boolean): Language => ({
  name,
  load: () =>
    import("@codemirror/lang-javascript").then((m) =>
      m.javascript({ typescript, jsx }),
    ),
});
const javascript = js("JavaScript", false, true);
const python: Language = {
  name: "Python",
  load: () => import("@codemirror/lang-python").then((m) => m.python()),
};
const php: Language = {
  name: "PHP",
  load: () => import("@codemirror/lang-php").then((m) => m.php()),
};
const html: Language = {
  name: "HTML",
  load: () => import("@codemirror/lang-html").then((m) => m.html()),
};
const css: Language = {
  name: "CSS",
  load: () => import("@codemirror/lang-css").then((m) => m.css()),
};
const markdown: Language = {
  name: "Markdown",
  load: () => import("@codemirror/lang-markdown").then((m) => m.markdown()),
};
const shell: Language = {
  name: "Shell",
  load: () =>
    import("@codemirror/legacy-modes/mode/shell").then((m) => legacy(m.shell)),
};
const nginx: Language = {
  name: "Nginx",
  load: () =>
    import("@codemirror/legacy-modes/mode/nginx").then((m) => legacy(m.nginx)),
};
const toml: Language = {
  name: "TOML",
  load: () =>
    import("@codemirror/legacy-modes/mode/toml").then((m) => legacy(m.toml)),
};
const ini: Language = {
  name: "Config",
  load: () =>
    import("@codemirror/legacy-modes/mode/properties").then((m) =>
      legacy(m.properties),
    ),
};
const dockerfile: Language = {
  name: "Dockerfile",
  load: () =>
    import("@codemirror/legacy-modes/mode/dockerfile").then((m) =>
      legacy(m.dockerFile),
    ),
};
const sql: Language = {
  name: "SQL",
  load: () =>
    import("@codemirror/legacy-modes/mode/sql").then((m) =>
      legacy(m.standardSQL),
    ),
};
const xml: Language = {
  name: "XML",
  load: () =>
    import("@codemirror/legacy-modes/mode/xml").then((m) => legacy(m.xml)),
};
const go: Language = {
  name: "Go",
  load: () =>
    import("@codemirror/legacy-modes/mode/go").then((m) => legacy(m.go)),
};
const rust: Language = {
  name: "Rust",
  load: () =>
    import("@codemirror/legacy-modes/mode/rust").then((m) => legacy(m.rust)),
};
const ruby: Language = {
  name: "Ruby",
  load: () =>
    import("@codemirror/legacy-modes/mode/ruby").then((m) => legacy(m.ruby)),
};
const lua: Language = {
  name: "Lua",
  load: () =>
    import("@codemirror/legacy-modes/mode/lua").then((m) => legacy(m.lua)),
};
const powershell: Language = {
  name: "PowerShell",
  load: () =>
    import("@codemirror/legacy-modes/mode/powershell").then((m) =>
      legacy(m.powerShell),
    ),
};

const BY_EXTENSION: Record<string, Language> = {
  json,
  jsonc: javascript,
  yml: yaml,
  yaml,
  js: javascript,
  mjs: javascript,
  cjs: javascript,
  jsx: javascript,
  ts: js("TypeScript", true, false),
  tsx: js("TypeScript", true, true),
  py: python,
  php,
  html,
  htm: html,
  vue: html,
  svelte: html,
  css,
  scss: css,
  less: css,
  md: markdown,
  sh: shell,
  bash: shell,
  zsh: shell,
  toml,
  ini,
  cnf: ini,
  conf: ini,
  cfg: ini,
  env: ini,
  properties: ini,
  service: ini,
  timer: ini,
  socket: ini,
  sql,
  xml,
  svg: xml,
  go,
  rs: rust,
  rb: ruby,
  lua,
  ps1: powershell,
};

const BY_NAME: Record<string, Language> = {
  dockerfile,
  containerfile: dockerfile,
  ".bashrc": shell,
  ".zshrc": shell,
  ".profile": shell,
  ".bash_profile": shell,
  ".bash_aliases": shell,
  ".gitconfig": ini,
  ".editorconfig": ini,
  gemfile: ruby,
  "cargo.lock": toml,
};

/** The language of a file from its path, or its `#!` line. */
export function languageOf(path: string, firstLine: string): Language | null {
  const lower = path.replaceAll("\\", "/").toLowerCase();
  const name = lower.slice(lower.lastIndexOf("/") + 1);
  if (Object.hasOwn(BY_NAME, name)) return BY_NAME[name];
  if (name.startsWith("dockerfile.")) return dockerfile;
  // `.env`, `.env.production`
  if (/^\.env(\.|$)/.test(name)) return ini;
  // nginx.conf, conf.d/*.conf, sites-available/example.com
  if (lower.includes("nginx") && !/\.(log|sh|ya?ml|json)$/.test(name))
    return nginx;
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  if (Object.hasOwn(BY_EXTENSION, ext)) return BY_EXTENSION[ext];
  if (firstLine.startsWith("#!")) {
    if (/\b(ba|z|da|k)?sh\b/.test(firstLine)) return shell;
    if (firstLine.includes("python")) return python;
    if (firstLine.includes("node")) return javascript;
    if (firstLine.includes("php")) return php;
    if (firstLine.includes("ruby")) return ruby;
  }
  return null;
}
