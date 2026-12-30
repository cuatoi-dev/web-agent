const path = require("node:path");
module.exports = {
  mode: "production",
  entry: path.join(__dirname, "main.mjs"),
  output: { path: path.join(__dirname, "dist"), publicPath: "/", clean: true },
  performance: { hints: false },
  resolve: { conditionNames: ["onnxruntime-web-use-extern-wasm", "import", "module", "browser", "default"] },
};
