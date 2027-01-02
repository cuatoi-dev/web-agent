const path = require("node:path");
const webpack = require("webpack");
const shared = {
  mode: "production",
  performance: { hints: false },
  resolve: { conditionNames: ["onnxruntime-web-use-extern-wasm", "import", "module", "browser", "default"] },
};
const main = {
  ...shared,
  name: "main",
  entry: {
    main: path.join(__dirname, "main.mjs"),
    bench: path.join(__dirname, "bench.mjs"),
    live: path.join(__dirname, "live.mjs"),
  },
  output: { path: path.join(__dirname, "dist"), publicPath: "/", clean: true },
};
const dictationOnly = {
  ...shared,
  name: "dictation-only",
  entry: { main: path.join(__dirname, "dictation-only.mjs") },
  output: { path: path.join(__dirname, "dist-dictation-only"), publicPath: "/", clean: true },
};
const noKitten = {
  ...shared,
  name: "no-kitten",
  entry: { main: path.join(__dirname, "no-kitten.mjs") },
  output: { path: path.join(__dirname, "dist-no-kitten"), publicPath: "/", clean: true },
};
const noPocket = {
  ...shared,
  name: "no-pocket",
  entry: { main: path.join(__dirname, "no-pocket.mjs") },
  output: { path: path.join(__dirname, "dist-no-pocket"), publicPath: "/", clean: true },
};
const configs = [main, dictationOnly, noKitten, noPocket];
// WHISPER_HARNESS_NO_GUARD=1 also builds the page with a guard that allows everything (proxy proof only).
if (process.env.WHISPER_HARNESS_NO_GUARD === "1") {
  configs.push({
    ...main,
    name: "no-guard",
    output: { ...main.output, path: path.join(__dirname, "dist-no-guard") },
    plugins: [new webpack.NormalModuleReplacementPlugin(/[\\/]worker-guard\.js$/, path.join(__dirname, "no-guard.mjs"))],
  });
}
module.exports = configs;
