// Electron fuses (build-time hardening), applied by electron-builder's afterPack hook ("build.afterPack" in package.json).
// Fuses are bits inside the Electron binary that switch off features an attacker could use to run their own code
// inside a signed/trusted LemonSees executable. See docs/security/VERIFY.md ("Hardened Electron build").
//
// Deliberately NOT enabled (and why):
//   EnableEmbeddedAsarIntegrityValidation / OnlyLoadAppFromAsar: the app is packaged with "asar": false
//     (package.json build.asar), so both would break start-up. Turn them on together with asar, never alone.
//   GrantFileProtocolExtraPrivileges stays OFF: the UI is loaded from http://127.0.0.1, never from file://.
//   EnableCookieEncryption / LoadBrowserProcessSpecificV8Snapshot: left at the Electron default (no change of behaviour).
//
// This hook cannot be proven without a real packaged build: see the "Caveat" at the end of docs/security/VERIFY.md, section 8.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { FuseV1Options, FuseVersion, flipFuses, getCurrentFuseWire } = require("@electron/fuses");

/** The fuse configuration. Exported so a unit test can pin it (test/supplychain.test.js). */
const fuseConfig = Object.freeze({
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false, // ELECTRON_RUN_AS_NODE: the executable cannot be used as a plain Node interpreter
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false, // NODE_OPTIONS is ignored
  [FuseV1Options.EnableNodeCliInspectArguments]: false, // --inspect / --inspect-brk are ignored
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false, // file:// pages get no extra privileges
});

/** Path of the Electron executable inside the unpacked app directory, per platform. Pure: no file access. */
function binaryPath(context) {
  const { appOutDir, packager, electronPlatformName } = context;
  const productFilename = packager.appInfo.productFilename;
  if (electronPlatformName === "win32") return path.join(appOutDir, `${productFilename}.exe`);
  if (electronPlatformName === "darwin") return path.join(appOutDir, `${productFilename}.app`, "Contents", "MacOS", productFilename);
  return path.join(appOutDir, packager.executableName || productFilename.toLowerCase());
}

/** Options passed to flipFuses. macOS: an unsigned/ad-hoc binary must be re-signed after flipping or Apple Silicon refuses to run it. */
function flipOptions(context) {
  return { ...fuseConfig, resetAdHocDarwinSignature: context.electronPlatformName === "darwin" };
}

async function afterPack(context) {
  const bin = binaryPath(context);
  // Fail closed: a release without the fuses must not be produced silently.
  if (!fs.existsSync(bin)) throw new Error(`[fuses] Electron executable not found: ${bin}`);
  await flipFuses(bin, flipOptions(context));
  const wire = await getCurrentFuseWire(bin);
  for (const key of [FuseV1Options.RunAsNode, FuseV1Options.EnableNodeOptionsEnvironmentVariable, FuseV1Options.EnableNodeCliInspectArguments, FuseV1Options.GrantFileProtocolExtraPrivileges]) {
    // FuseState: ENABLE = 49 ("1"), DISABLE = 48 ("0")
    if (wire[key] === 49) throw new Error(`[fuses] fuse ${FuseV1Options[key]} is still enabled after flipping`);
  }
  console.log(`[fuses] hardened ${path.basename(bin)} (RunAsNode, NODE_OPTIONS, --inspect, file:// privileges: off)`);
}

module.exports = afterPack;
module.exports.afterPack = afterPack;
module.exports.fuseConfig = fuseConfig;
module.exports.binaryPath = binaryPath;
module.exports.flipOptions = flipOptions;
