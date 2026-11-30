const fs = require("node:fs");
const path = require("node:path");

const packagePath = path.join(
  __dirname,
  "..",
  "node_modules",
  "@react-native-community",
  "geolocation",
  "package.json"
);

if (!fs.existsSync(packagePath)) {
  console.log("Geolocation package not installed; skipping Codegen compatibility patch.");
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));
if (pkg.codegenConfig) {
  pkg.codegenConfig = null;
  fs.writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + "\n");
  console.log("Disabled broken geolocation C++ Codegen entry; Android legacy package remains autolinked.");
} else {
  console.log("Geolocation Codegen already disabled.");
}
