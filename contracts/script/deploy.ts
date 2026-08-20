import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

/**
 * Deploys the full Weesh stack and writes an address book the web app and agent services read.
 *
 * Role keys are read from the environment. They SHOULD be four distinct addresses — the
 * Section 6 firewall is only real if the process that structures a market, the process that
 * resolves it, the human who reviews it, and the process that holds inventory are different
 * signers. The script warns loudly when they collapse onto the deployer.
 */

const ONE = 10n ** 18n;

function envAddr(name: string, fallback: string): string {
  const v = process.env[name];
  return v && ethers.isAddress(v) ? v : fallback;
}

async function main() {
  const [deployer] = await ethers.getSigners();
  const deployerAddr = await deployer.getAddress();
  const net = network.name;

  console.log(`\n=== Weesh deploy → ${net} ===`);
  console.log(`deployer: ${deployerAddr}`);
  console.log(`balance:  ${ethers.formatEther(await ethers.provider.getBalance(deployerAddr))}\n`);

  const structurer = envAddr("STRUCTURER_ADDRESS", deployerAddr);
  const resolver = envAddr("RESOLVER_ADDRESS", deployerAddr);
  const reviewer = envAddr("REVIEWER_ADDRESS", deployerAddr);
  const liquidity = envAddr("LIQUIDITY_ADDRESS", deployerAddr);

  const collapsed = new Set([structurer, resolver, reviewer, liquidity]).size < 4;
  if (collapsed) {
    console.warn(
      "⚠️  Two or more service roles share an address. The resolution / market-making\n" +
        "    separation required by Section 6 is structural in the contracts, but it only\n" +
        "    holds operationally if these are distinct keys. Set STRUCTURER_ADDRESS,\n" +
        "    RESOLVER_ADDRESS, REVIEWER_ADDRESS and LIQUIDITY_ADDRESS before any real use.\n",
    );
  }

  // 1. Collateral. On X Layer, OKB is the native gas token rather than an ERC20, so this
  //    wrapped stand-in is what markets are actually collateralized in on testnet.
  const collateral = await (await ethers.getContractFactory("MockERC20")).deploy("Wrapped Test OKB", "wtOKB", 18);
  await collateral.waitForDeployment();
  console.log(`MockERC20 (wtOKB):      ${await collateral.getAddress()}`);

  // 2. Exchange OS — SIMULATED. See docs-content/exchange-os-status.md.
  const venue = await (await ethers.getContractFactory("MockExchangeOSVenue")).deploy(await collateral.getAddress());
  await venue.waitForDeployment();
  console.log(`MockExchangeOSVenue:    ${await venue.getAddress()}   [SIMULATED]`);

  // 3. Resolution.
  const attestor = await (await ethers.getContractFactory("ResolutionAttestor")).deploy(deployerAddr);
  await attestor.waitForDeployment();
  console.log(`ResolutionAttestor:     ${await attestor.getAddress()}`);

  // 4. Factory.
  const factory = await (await ethers.getContractFactory("MarketFactory")).deploy(
    await venue.getAddress(),
    await attestor.getAddress(),
    deployerAddr,
  );
  await factory.waitForDeployment();
  console.log(`MarketFactory:          ${await factory.getAddress()}\n`);

  // 5. Roles. The factory registers specs; the resolver attests. Never the same key.
  await (await attestor.setRegistrar(await factory.getAddress(), true)).wait();
  await (await attestor.setResolver(resolver, true)).wait();
  if (resolver !== deployerAddr) {
    await (await attestor.setResolver(deployerAddr, false)).wait();
  }
  if (structurer !== deployerAddr) {
    await (await attestor.setRegistrar(deployerAddr, false)).wait();
  }
  await (await factory.setStructurer(structurer, true)).wait();
  await (await factory.setReviewer(reviewer, true)).wait();
  console.log("roles wired");

  // 6. Mint working capital and stake to create the venue.
  const stakeAmount = 100n * ONE;
  const treasuryFloat = 250_000n * ONE;
  await (await collateral.mint(deployerAddr, stakeAmount + treasuryFloat)).wait();

  const venueId = ethers.keccak256(ethers.toUtf8Bytes("weesh-outcome-venue-v1"));
  await (await collateral.approve(await factory.getAddress(), stakeAmount)).wait();
  await (await factory.bootstrapVenue(venueId, stakeAmount, true)).wait();
  await (await factory.configureVenue(venueId, deployerAddr, liquidity)).wait();
  console.log(`venue created: ${venueId}`);

  // 7. Park seed capital in unified margin and let the factory draw on it. One shared
  //    balance serves every market this venue lists.
  await (await collateral.approve(await venue.getAddress(), treasuryFloat)).wait();
  await (await venue.depositMargin(treasuryFloat)).wait();
  await (await venue.setMarginOperator(await factory.getAddress(), true)).wait();
  console.log(`unified margin funded: ${ethers.formatEther(treasuryFloat)} wtOKB`);

  // Fund the liquidity service so it can seed markets it is allocated capital for.
  if (liquidity !== deployerAddr) {
    await (await collateral.mint(liquidity, 10_000n * ONE)).wait();
  }

  const book = {
    network: net,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    deployedAt: new Date().toISOString(),
    exchangeOS: {
      simulated: true,
      note: "Exchange OS published no contract addresses or integration spec as of 2026-08-19. See docs-content/exchange-os-status.md.",
    },
    contracts: {
      collateral: await collateral.getAddress(),
      venue: await venue.getAddress(),
      attestor: await attestor.getAddress(),
      factory: await factory.getAddress(),
    },
    venueId,
    roles: { deployer: deployerAddr, structurer, resolver, reviewer, liquidity, treasury: deployerAddr },
  };

  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${net}.json`), JSON.stringify(book, null, 2));

  // Mirror into the web app so the frontend reads one source of truth.
  const webDir = path.join(__dirname, "..", "..", "web", "src", "lib", "deployments");
  fs.mkdirSync(webDir, { recursive: true });
  fs.writeFileSync(path.join(webDir, `${net}.json`), JSON.stringify(book, null, 2));
  // `active.json` is a fixed filename the app imports statically. A variable import path
  // would not survive bundling, and a missing file would break the build outright.
  fs.writeFileSync(
    path.join(webDir, "active.json"),
    JSON.stringify({ deployed: true, ...book }, null, 2),
  );

  console.log(`\naddress book → contracts/deployments/${net}.json`);
  console.log(`             → web/src/lib/deployments/${net}.json\n`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
