import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { hashPassword } from "./auth.js";
import { config, connectDatabase } from "./config.js";
import { User } from "./models.js";

export async function seedAccounts() {
  await User.init();
  const entries = [
    !config.production && process.env.SEED_DEMO === "true" && {
      email: "amine@wellora.com", username: "amine", firstName: "Amine", lastName: "Ben Ali",
      demo: true, role: "user", password: process.env.DEMO_PASSWORD || "12345678",
    },
    process.env.SEED_ADMIN === "true" && {
      email: (process.env.ADMIN_EMAIL || "admin@wellora.com").toLowerCase(), username: "admin",
      firstName: "Wellora", lastName: "Admin", role: "admin",
      password: process.env.ADMIN_PASSWORD || (!config.production ? "12345678" : ""),
    },
  ].filter(Boolean);
  for (const { password, ...entry } of entries) {
    if (password.length < (config.production ? 16 : 8)) throw new Error("Configure a valid seed password.");
    const existing = await User.findOne({ email: entry.email });
    if (existing) {
      if (existing.role !== entry.role || existing.demo !== Boolean(entry.demo)) throw new Error("Seed identity already belongs to another account.");
      continue;
    }
    await User.create({ ...entry, adultConfirmedAt: new Date(), passwordHash: await hashPassword(password) });
  }
  return entries.length;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await connectDatabase();
  try {
    console.log(`Seed identities enabled: ${await seedAccounts()}`);
  } finally {
    await mongoose.disconnect();
  }
}
