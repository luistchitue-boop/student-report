import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function prepareVercelBuild(env = process.env, deployMigrations = () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./deploy-migrations.mjs", import.meta.url))], { stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Migration deployment failed (${result.signal ?? result.status ?? "unknown error"}).`);
}) {
  if (!["production", "preview", "development"].includes(env.VERCEL_ENV)) {
    throw new Error("VERCEL_ENV is missing or invalid. Enable access to Vercel system environment variables before deploying.");
  }
  if (env.VERCEL_ENV !== "production") {
    console.log(`Skipping database migrations for Vercel ${env.VERCEL_ENV} builds.`);
    return;
  }
  if (!env.DATABASE_URL?.trim()) throw new Error("DATABASE_URL must be set for production migrations.");
  console.log("Applying pending database migrations before the production build.");
  deployMigrations();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    prepareVercelBuild();
  } catch (error) {
    console.error("Vercel build preparation failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}