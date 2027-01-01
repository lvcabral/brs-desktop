const fs = require("node:fs");
const path = require("node:path");
const merge = require("webpack-merge");
const base = require("./webpack.base.config");
const packageInfo = require("../package.json");
const CopyWebpackPlugin = require("copy-webpack-plugin");
const MonacoWebpackPlugin = require("monaco-editor-webpack-plugin");

const translateEnvToMode = (env) => {
  if (env.production) {
    return "production";
  }
  return "development";
};

// Fills in the `<%= name %>` placeholders of an HTML template. Anything else EJS-like is an error, since
// it would otherwise reach the page verbatim.
const renderTemplate = (params) => (content) => {
  const html = content.toString().replaceAll(/<%= (\w+) %>/g, (_, name) => {
    if (!Object.hasOwn(params, name)) {
      throw new Error(`Unknown HTML template parameter: ${name}`);
    }
    return params[name];
  });
  if (html.includes("<%")) {
    throw new Error("Unsupported HTML template syntax: only <%= name %> is available");
  }
  return html;
};

module.exports = (env) => {
  let libraryName = "brs";
  let fileApi = libraryName + ".api.js";
  let fileWrk = libraryName + ".worker.js";
  let fileExt = libraryName + "-sg.js";
  const transform = renderTemplate({ appName: packageInfo.productName, brsApi: fileApi });
  if (env.production) {
    // Start release builds from an empty app/, since electron-builder packs all of it. Not `output.clean`:
    // both compilers below write to app/ in parallel, so each would wipe the other's output.
    fs.rmSync(path.resolve(__dirname, "../app"), { recursive: true, force: true });
  }
  return [
    merge(base(env), {
      entry: {
        main: "./src/main.js",
        app: "./src/app/app.js",
      },
      mode: translateEnvToMode(env),
      plugins: [
        new CopyWebpackPlugin({
          patterns: [
            { from: "src/app/index.ejs", to: "index.html", transform },
            // Glob covers preload.js and preloadKeys.js; both are copied unbundled because
            // Electron loads preload scripts as CommonJS.
            { context: "src/app/", from: "preload*.js", to: "../app" },
            { context: "src/app/", from: "images/**", to: "../app" },
            { context: "src/app/", from: "fonts/**", to: "../app" },
            { context: "src/app/", from: "css/**", to: "../app" },
            { context: "src/app/", from: "web/**", to: "../app" },
            { context: "src/app", from: "assets/**", to: "../app" },
            { context: "node_modules/brs-engine/lib", from: fileApi, to: "lib" },
            { context: "node_modules/brs-engine/lib", from: fileWrk, to: "lib" },
            { context: "node_modules/brs-scenegraph/lib", from: fileExt, to: "lib" },
            { context: "node_modules/brs-scenegraph/", from: "assets/**", to: "../app" },
            // index.ejs loads these as a plain <script>/<link> (not bundled); copy into app/ so
            // the "app" protocol can serve them.
            { context: "node_modules/toastify-js/src", from: "toastify.js", to: "lib" },
            { context: "node_modules/toastify-js/src", from: "toastify.css", to: "css" },
          ],
        }),
      ],
      output: {
        filename: "[name].js",
        path: path.resolve(__dirname, "../app"),
      },
    }),
    merge(base(env), {
      entry: {
        editor: "./src/app/editor.js",
      },
      target: "web",
      mode: translateEnvToMode(env),
      externals: {}, // Override base config externals - bundle all dependencies for web target
      plugins: [
        new MonacoWebpackPlugin({
          // Only include built-in languages - brightscript is registered manually
          languages: ["xml", "ini"],
          // Disable features we don't need to reduce bundle size
          features: ["!gotoSymbol", "!quickCommand", "!quickOutline", "!format", "!codeAction", "!suggest"],
        }),
        new CopyWebpackPlugin({
          patterns: [
            { from: "src/app/editor.ejs", to: "editor.html", transform },
            {
              context: "node_modules/@lvcabral/electron-preferences/build/",
              from: "icons/**",
              to: "../app",
            },
          ],
        }),
      ],
      output: {
        filename: "[name].js",
        path: path.resolve(__dirname, "../app"),
      },
    }),
  ];
};
