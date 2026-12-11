import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
for (const dir of ["src", "public", "server", "scripts"])
  for (const file of readdirSync(dir).filter((f) => /\.(mjs|js)$/.test(f)))
    execFileSync(process.execPath, ["--check", dir + "/" + file], {
      stdio: "inherit",
    });
