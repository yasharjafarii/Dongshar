import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, copyFileSync, rmSync, renameSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(root, "dist");
mkdirSync(out, { recursive: true });
const stage = mkdtempSync(join(out, "package-"));
try {
  const runtime = execFileSync("git", ["ls-files", "-z", "--", "public", "src", "migrations", "server/*.mjs"], {cwd:root, encoding:"utf8"}).split("\0").filter(Boolean);
  const files = [...runtime, "Dockerfile", ".dockerignore", "docker-compose.yml",
    "compose.linux.yml", "linux.sh", "package.json", "package-lock.json", "LINUX.md"];
  for (const file of files) {
    const target = join(stage, "dongshar", file);
    mkdirSync(dirname(target), {recursive:true});
    copyFileSync(join(root,file),target);
  }
  const archive = "dongshar-linux.tar.gz";
  execFileSync("tar", ["-czf", archive, "dongshar"], {cwd:stage});
  renameSync(join(stage,archive),join(out,archive));
  console.log(join(out,archive));
} finally {
  rmSync(stage, {recursive:true, force:true});
}
