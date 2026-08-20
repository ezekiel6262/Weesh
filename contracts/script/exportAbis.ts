import * as fs from "fs";
import * as path from "path";

/**
 * Copies compiled ABIs into the agent and web packages as a generated TypeScript module.
 *
 * Both consumers import from one generated file so an ABI can never silently drift from
 * the contract it describes — re-running `npm run build` regenerates it.
 */

const ROOT = path.join(__dirname, "..");
const ARTIFACTS = path.join(ROOT, "artifacts", "src");

const WANTED = [
  ["MarketFactory", "MarketFactory.sol"],
  ["ResolutionAttestor", "ResolutionAttestor.sol"],
  ["OutcomePool", "OutcomePool.sol"],
  ["MockExchangeOSVenue", "mocks/MockExchangeOSVenue.sol"],
  ["MockERC20", "mocks/MockERC20.sol"],
] as const;

function loadAbi(name: string, rel: string) {
  const file = path.join(ARTIFACTS, rel, `${name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Missing artifact ${file}. Run "npx hardhat compile" first.`);
  return JSON.parse(fs.readFileSync(file, "utf8")).abi;
}

function render(): string {
  const parts = WANTED.map(([name, rel]) => {
    const abi = loadAbi(name, rel);
    return `export const ${name.charAt(0).toLowerCase() + name.slice(1)}Abi = ${JSON.stringify(abi, null, 2)} as const;`;
  });

  return (
    "// GENERATED FILE — do not edit.\n" +
    "// Regenerate with: cd contracts && npx hardhat run script/exportAbis.ts\n\n" +
    parts.join("\n\n") +
    "\n"
  );
}

function main() {
  const out = render();
  const targets = [
    path.join(ROOT, "..", "agent", "src", "lib", "abis.ts"),
    path.join(ROOT, "..", "web", "src", "lib", "abis.ts"),
  ];
  for (const t of targets) {
    fs.mkdirSync(path.dirname(t), { recursive: true });
    fs.writeFileSync(t, out);
    console.log(`ABIs → ${path.relative(path.join(ROOT, ".."), t)}`);
  }
}

main();
