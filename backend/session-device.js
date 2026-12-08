import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { BlockList, isIP } from "node:net";
import Bowser from "bowser";
import { Reader } from "mmdb-lib";

const require = createRequire(import.meta.url);
const countryNames = new Intl.DisplayNames(["en"], {
  type: "region",
  fallback: "none",
});
const local = new BlockList();
local.addSubnet("127.0.0.0", 8);
local.addSubnet("10.0.0.0", 8);
local.addSubnet("172.16.0.0", 12);
local.addSubnet("192.168.0.0", 16);
local.addSubnet("169.254.0.0", 16);
local.addAddress("::1", "ipv6");
local.addSubnet("fc00::", 7, "ipv6");
local.addSubnet("fe80::", 10, "ipv6");
const databases = new Map();

async function signInLocation(address) {
  const ip = address?.replace(/^::ffff:(?=\d+\.)/i, "");
  const version = isIP(ip ?? "");
  if (!version) return;
  if (local.check(ip, `ipv${version}`)) return "Local network";
  try {
    if (!databases.has(version)) {
      const file = require.resolve(
        `@ip-location-db/dbip-city-mmdb/dbip-city-ipv${version}.mmdb`,
      );
      databases.set(
        version,
        readFile(file).then((buffer) => new Reader(buffer)),
      );
    }
    const result = (await databases.get(version)).get(ip);
    if (!result) return;
    const country = result.country_code
      ? countryNames.of(result.country_code)
      : undefined;
    return [result.city, country].filter(Boolean).join(", ") || undefined;
  } catch {
    databases.delete(version);
    return undefined;
  }
}

export async function signInDetails(req) {
  const agent = req.get("user-agent")?.slice(0, 512);
  const { browser, os, platform } = agent ? Bowser.parse(agent) : {};
  const system = os?.name || platform?.model;
  const device =
    browser?.name && system
      ? `${browser.name} on ${system}`
      : browser?.name || system;
  return { device, location: await signInLocation(req.ip) };
}
