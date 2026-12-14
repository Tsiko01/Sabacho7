// Vite / TanStack Start configuration (standalone — no Lovable tooling).
// Equivalent to the production settings previously supplied by @lovable.dev/vite-tanstack-config:
// Tailwind, tsconfig paths, TanStack Start (with server-code import protection), Nitro (Vercel
// preset), React, VITE_* env injection for SSR, the "@" alias, React/Query dedupe and Lightning CSS.
import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import viteReact from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig(({ command, mode }) => {
  // Make VITE_* variables available as import.meta.env.* in the server bundle as well.
  const envDefine = Object.fromEntries(
    Object.entries(loadEnv(mode, process.cwd(), "VITE_")).map(([k, v]) => [
      `import.meta.env.${k}`,
      JSON.stringify(v),
    ]),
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
