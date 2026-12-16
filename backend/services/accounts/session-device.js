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

// Normalize address representations before comparing network information.
function networkAddress(address) {
  // Normalize IPv4 addresses wrapped in IPv6 notation.
  return address?.trim().replace(/^::ffff:(?=\d+\.)/i, "") ?? "";
}

function clientAddress(req) {
  // Only interpret hosting-specific forwarding information on the hosted deployment.
  if (process.env.RENDER !== "true") return networkAddress(req.ip);
  // Use the edge-visible address only for the approximate display label.
  const forwarded = req.get("x-forwarded-for")?.split(",") ?? [];
  return [req.get("cf-connecting-ip"), ...forwarded]
    .map(networkAddress)
    .find((ip) => {
      const version = isIP(ip);
      return version && !local.check(ip, `ipv${version}`);
    });
}

// Location is an estimate based on the connection, independent of browser GPS.
async function signInLocation(address) {
  const ip = address ?? "";
  const version = isIP(ip);
  if (!version) return;
  if (local.check(ip, `ipv${version}`)) return "Local network";
  try {
    // Share the database load across simultaneous lookups of the same IP version.
    if (!databases.has(version)) {
      const file = require.resolve(
        `@ip-location-db/dbip-city-mmdb/dbip-city-ipv${version}.mmdb`,
      );
      databases.set(
        version,
        readFile(file).then((buffer) => new Reader(buffer)),
      );
    }
    // Choose the address database by IP version before attempting a location lookup.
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

// Capture sign-in details once so later requests do not rewrite the login record.
export async function signInDetails(req) {
  // Limit the amount of browser metadata passed to the parser.
  const agent = req.get("user-agent")?.slice(0, 512);
  // Missing client metadata should still allow a session to be recorded.
  const { browser, os, platform } = agent ? Bowser.parse(agent) : {};
  // Use the device model if the operating system name is missing.
  const system = os?.name || platform?.model;
  const device =
    browser?.name && system
      ? `${browser.name} on ${system}`
      : browser?.name || system;
  return { device, location: await signInLocation(clientAddress(req)) };
}
