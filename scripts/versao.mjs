// Uso: npm run versao 0.2.0
// Troca a versão em todos os lugares que o Tauri lê (package.json, tauri.conf.json e Cargo.toml da ilha e do instalador).
import { readFileSync, writeFileSync } from "node:fs";

const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v ?? "")) {
  console.error("Informe a versão no formato 1.2.3, por exemplo: npm run versao 0.2.0");
  process.exit(1);
}
const json = (f, mudar) => { const o = JSON.parse(readFileSync(f, "utf8")); mudar(o); writeFileSync(f, JSON.stringify(o, null, 2) + "\n"); };
json("package.json", (o) => { o.version = v; });
// a ilha e o instalador personalizado andam sempre na mesma versão
for (const pasta of ["src-tauri", "instalador/src-tauri"]) {
  json(`${pasta}/tauri.conf.json`, (o) => { o.version = v; });
  const cargo = readFileSync(`${pasta}/Cargo.toml`, "utf8").replace(/^version = ".*"$/m, `version = "${v}"`);
  writeFileSync(`${pasta}/Cargo.toml`, cargo);
}
console.log(`Versão ${v} pronta. Agora:\n  git commit -am "v${v}"\n  git push\nO GitHub gera o instalador e publica o Release v${v} sozinho.`);
