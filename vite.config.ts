// Vite / TanStack Start configuration (standalone — no Lovable tooling).
// Equivalent to the production settings previously supplied by @lovable.dev/vite-tanstack-config:
// Tailwind, tsconfig paths, TanStack Start (with server-code import protection), Nitro (Vercel
// preset), React, VITE_* env injection for SSR, the "@" alias, React/Query dedupe and Lightning CSS.
import { defineConfig, loadEnv, type Plugin } from "vite";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import viteReact from "@vitejs/plugin-react";
import path from "node:path";

/**
 * Stops a build whose Supabase publishable key does not belong to VITE_SUPABASE_URL's project.
 * Such a site cannot reach Supabase at all (every request → 401 "Invalid API key": no photos, no
 * admin login, no bookings). On Vercel a failed build keeps the previous deployment live.
 * Only an explicit rejection fails the build; network problems just warn. The key is never printed.
 * Set SKIP_SUPABASE_ENV_CHECK=1 to skip (e.g. offline builds).
 */
function supabaseEnvGuard(env: Record<string, string>): Plugin {
  let checked = false;
  return {
    name: "sabacho:supabase-env-guard",
    apply: "build",
    async buildStart() {
      if (checked || process.env.SKIP_SUPABASE_ENV_CHECK === "1") return;
      checked = true;
      const url = (env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
      const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
      if (!url || !key) {
        this.error("VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must both be set.");
      }
      const host = new URL(url).host;
      const serverUrl = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
      if (serverUrl && serverUrl !== url) {
        this.warn(
          `SUPABASE_URL (${new URL(serverUrl).host}) differs from VITE_SUPABASE_URL (${host}).`,
        );
      }
      let status = 0;
      try {
        const res = await fetch(`${url}/auth/v1/settings`, {
          headers: { apikey: key },
          signal: AbortSignal.timeout(10_000),
        });
        status = res.status;
      } catch (e) {
        this.warn(`Could not verify the Supabase key against ${host} (${(e as Error).message}).`);
        return;
      }
      if (status === 401 || status === 403) {
        this.error(
          `VITE_SUPABASE_PUBLISHABLE_KEY is not a valid key for ${host} (HTTP ${status} "Invalid API key"). ` +
            "The URL and the publishable key must come from the same Supabase project — fix the " +
            "environment variables (e.g. Vercel → Settings → Environment Variables) and rebuild.",
        );
      }
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const viteEnv = loadEnv(mode, process.cwd(), "VITE_");
  // Make VITE_* variables available as import.meta.env.* in the server bundle as well.
  const envDefine = Object.fromEntries(
    Object.entries(viteEnv).map(([k, v]) => [`import.meta.env.${k}`, JSON.stringify(v)]),
  );

  return {
    define: envDefine,
    ...(command === "build" && mode === "development"
      ? {
          environments: {
            client: { define: { "process.env.NODE_ENV": JSON.stringify("development") } },
          },
        }
      : {}),
    css: { transformer: "lightningcss" },
    resolve: {
      alias: { "@": path.resolve(process.cwd(), "src") },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
      ],
    },
    server: { host: "::", port: 8080 },
    plugins: [
      supabaseEnvGuard(viteEnv),
      tailwindcss(),
      tsConfigPaths({ projects: ["./tsconfig.json"] }),
      tanstackStart({
        server: { entry: "server" },
        importProtection: {
          behavior: "error",
          client: { files: ["**/server/**"], specifiers: ["server-only"] },
        },
      }),
      ...(command === "build" ? [nitro({ preset: "vercel" })] : []),
      viteReact(),
    ],
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              // Keep the core runtime (React, TanStack, Supabase) in ONE long-cached chunk instead of
              // ~15 tiny shared chunks that all compete for the first connection slots on mobile.
              codeSplitting: {
                groups: [
                  {
                    name: "framework",
                    test: /[\\/]node_modules[\\/](react|react-dom|scheduler|@tanstack|@supabase)[\\/]/,
                  },
                ],
              },
            },
          },
        },
      },
    },
  };
});
