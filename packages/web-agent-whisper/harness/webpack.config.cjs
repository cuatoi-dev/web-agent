const path = require("node:path");
module.exports = {
  mode: "production",
  entry: {
    main: path.join(__dirname, "main.mjs"),
    bench: path.join(__dirname, "bench.mjs"),
  },
  output: { path: path.join(__dirname, "dist"), publicPath: "/", clean: true },
  performance: { hints: false },
  resolve: { conditionNames: ["onnxruntime-web-use-extern-wasm", "import", "module", "browser", "default"] },
};
