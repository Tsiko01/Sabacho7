import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Eye,
  FileWarning,
  HardDrive,
  Images,
  Loader2,
  Lock,
  Package,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { EmptyState, PageHeader, Panel, StatCard } from "@/components/admin/kit";
import { fmtBytes, fmtDate, fmtNumber } from "@/lib/admin/format";
import { fetchMediaMap, GALLERY_BUCKET, mediaKey, SIGNED_URL_TTL } from "@/lib/gallery-media";
import { findUnreferencedFiles, listOriginals } from "@/lib/gallery-admin";
import { IMAGE_MANIFEST, VIDEO_MANIFEST } from "@/lib/image-manifest";
import { resolveImage } from "@/lib/images";

export const Route = createFileRoute("/_authenticated/admin/storage")({
  component: StoragePage,
});

function StoragePage() {
  const originals = useQuery({
    queryKey: ["gallery-originals"],
    queryFn: listOriginals,
    staleTime: 5 * 60_000,
  });
  const media = useQuery({
    queryKey: ["gallery-media"],
    queryFn: fetchMediaMap,
    staleTime: 30_000,
  });
  const rows = useQuery({
    queryKey: ["admin-gallery-sources"],
    queryFn: async () => {
      const { data, error } = await supabase.from("gallery_images").select("id, image_url, active");
      if (error) throw error;
      return data as { id: string; image_url: string; active: boolean }[];
    },
    staleTime: 30_000,
  });
  const audit = useQuery({
    queryKey: ["gallery-storage-audit", rows.data?.length],
    queryFn: () => findUnreferencedFiles((rows.data ?? []).map((r) => r.image_url)),
    enabled: rows.isSuccess,
    staleTime: 60_000,
  });

  const files = useMemo(() => [...(originals.data?.values() ?? [])], [originals.data]);
  const totalBytes = files.reduce((s, f) => s + f.size, 0);
  const uploaded = (rows.data ?? []).filter((r) => mediaKey(r.image_url));
  const optimized = uploaded.filter((r) => resolveImage(r.image_url, media.data)?.optimized).length;
  const variantCount = Object.values(media.data ?? {}).reduce(
    (s, e) => s + Object.keys(e.v).length,
    0,
  );
  const sitePhotos = Object.keys(IMAGE_MANIFEST).filter((k) => k.startsWith("/photos/"));
  const siteVariants = sitePhotos.reduce((s, k) => s + IMAGE_MANIFEST[k].variants.length, 0);
  const unused = audit.data?.unused ?? [];

  async function view(name: string) {
    const { data, error } = await supabase.storage.from(GALLERY_BUCKET).createSignedUrl(name, 600);
    if (error || !data) return toast.error(error?.message ?? "Could not open the file");
    window.open(data.signedUrl, "_blank", "noopener");
  }

  return (
    <>
      <PageHeader
        eyebrow="System"
        title="Storage & media"
        description="Where your photos live, how they are delivered, and files that nothing uses."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Uploaded originals"
          icon={<HardDrive />}
          value={fmtBytes(totalBytes)}
          loading={originals.isPending}
          hint={`${files.length} files in the “${GALLERY_BUCKET}” bucket`}
        />
        <StatCard
          label="Uploaded photos web-ready"
          icon={<Sparkles />}
          value={`${optimized} / ${uploaded.length}`}
          loading={rows.isPending || media.isPending}
          hint={`${fmtNumber(variantCount)} web versions generated`}
          accent={optimized < uploaded.length}
        />
        <StatCard
          label="Site photos"
          icon={<Package />}
          value={sitePhotos.length}
          hint={`${siteVariants} responsive versions built in`}
        />
        <StatCard
          label="Unused originals"
          icon={<FileWarning />}
          value={fmtNumber(unused.length)}
          loading={audit.isPending}
          hint={
            unused.length
              ? `${fmtBytes(unused.reduce((s, f) => s + f.size, 0))} not referenced`
              : "Every file is in use"
          }
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel
          title="Photo optimization"
          description="Uploaded gallery photos delivered as resized WebP"
        >
          {rows.isPending || media.isPending ? (
            <Skeleton className="h-24 w-full bg-muted" />
          ) : (
            <div className="space-y-3">
              <div className="flex items-end justify-between">
                <span className="text-3xl font-semibold tabular-nums">
                  {uploaded.length ? Math.round((optimized / uploaded.length) * 100) : 100}%
                </span>
                <span className="text-xs text-muted-foreground">
                  {optimized} of {uploaded.length} uploaded photos
                </span>
              </div>
              <Progress
                value={uploaded.length ? (optimized / uploaded.length) * 100 : 100}
                className="h-2 bg-muted [&>div]:bg-primary"
              />
              {optimized < uploaded.length ? (
                <Button asChild size="sm" variant="outline" className="border-border">
                  <Link to="/admin/gallery">
                    Optimize the remaining {uploaded.length - optimized} <ArrowRight />
                  </Link>
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Visitors never download a multi-megabyte original.
                </p>
              )}
            </div>
          )}
        </Panel>
        <Panel title="How media is delivered" description="Configuration in this project">
          <ul className="space-y-3 text-sm">
            <li className="flex gap-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                <span className="font-medium">Private bucket, signed links.</span>{" "}
                <span className="text-muted-foreground">
                  Photos are served through long-lived signed URLs (
                  {Math.round(SIGNED_URL_TTL / 31536000)} years), identical for every visitor so
                  browsers and the CDN cache them.
                </span>
              </span>
            </li>
            <li className="flex gap-3">
              <Images className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                <span className="font-medium">Originals are never changed.</span>{" "}
                <span className="text-muted-foreground">
                  Web versions (480–2400 px WebP) are stored beside them under{" "}
                  <code className="rounded bg-muted px-1 text-[12px]">variants/</code> and can be
                  regenerated at any time.
                </span>
              </span>
            </li>
            <li className="flex gap-3">
              <Package className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                <span className="font-medium">Site photos ship with the website.</span>{" "}
                <span className="text-muted-foreground">
                  {sitePhotos.length} photos and{" "}
                  {Object.values(VIDEO_MANIFEST).reduce((s, v) => s + Object.keys(v).length, 0)}{" "}
                  hero-video encodes, served from the hosting CDN with year-long caching.
                </span>
              </span>
            </li>
          </ul>
        </Panel>
      </div>

      <Panel
        className="mt-4"
        title="Unused original files"
        description="Files in storage that no gallery photo uses — hidden photos included. Nothing here is deleted automatically."
        bodyClassName="p-0"
      >
        {audit.isPending ? (
          <div className="flex items-center gap-2 p-5 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking storage…
          </div>
        ) : audit.error ? (
          <p className="p-5 text-sm text-destructive">{(audit.error as Error).message}</p>
        ) : unused.length === 0 ? (
          <EmptyState className="m-5" icon={<HardDrive />} title="Every original is in use" />
        ) : (
          <>
            <ul className="divide-y divide-border">
              {unused.map((f) => (
                <li
                  key={f.name}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm"
                >
                  <span className="font-mono text-[12.5px]">{f.name}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {fmtBytes(f.size)}
                  </span>
                  {f.created && (
                    <span className="text-xs text-muted-foreground">{fmtDate(f.created)}</span>
                  )}
                  {/\.(heic|heif)$/i.test(f.name) && (
                    <span className="rounded-full bg-[var(--admin-warning)]/12 px-2 py-0.5 text-[10.5px] text-[var(--admin-warning)]">
                      HEIC — not viewable in most browsers
                    </span>
                  )}
                  {f.duplicateOf && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-muted-foreground">
                      Identical to {f.duplicateOf}
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto h-7"
                    onClick={() => view(f.name)}
                  >
                    <Eye /> View
                  </Button>
                </li>
              ))}
            </ul>
            <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
              Kept on purpose. If you are sure a file is not needed, delete it in Supabase → Storage
              → {GALLERY_BUCKET}.
            </p>
          </>
        )}
      </Panel>
    </>
  );
}
