import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  ImageOff,
  Images,
  LayoutGrid,
  Link as LinkIcon,
  Loader2,
  Maximize2,
  Rows3,
  Save,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
  XCircle,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { OptimizedImage } from "@/components/site/OptimizedImage";
import type { LightboxItem } from "@/components/site/Lightbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { EmptyState, PageHeader, StatCard } from "@/components/admin/kit";
import { fmtBytes, fmtDate, fmtNumber } from "@/lib/admin/format";
import { GALLERY_CATEGORIES } from "@/lib/gallery";
import { fetchMediaMap, mediaKey, storageRef, type MediaMap } from "@/lib/gallery-media";
import {
  cleanupVariants,
  listOriginals,
  listVariants,
  nextSortOrder,
  optimizeExisting,
  runPool,
  uploadGalleryPhoto,
} from "@/lib/gallery-admin";
import { resolveImage, type ResolvedImage } from "@/lib/images";
import { UnsupportedImageError } from "@/lib/image-processing";
import { cn } from "@/lib/utils";

type Search = { upload?: boolean };

export const Route = createFileRoute("/_authenticated/admin/gallery")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    upload: s.upload === true || s.upload === "true" ? true : undefined,
  }),
  component: GalleryAdmin,
});

type Row = {
  id: string;
  image_url: string;
  alt: string | null;
  category: string | null;
  sort_order: number;
  active: boolean;
  created_at: string;
};
type JobStatus = "queued" | "optimizing" | "uploading" | "done" | "error";
type Job = { name: string; status: JobStatus; note?: string };
type Visibility = "all" | "visible" | "hidden";
type Optim = "all" | "ready" | "original";

const PAGE_SIZE = 30;
const AUTO_OPTIMIZE_STOPPED = "sabacho-auto-optimize-stopped";
const CATEGORY_LABEL: Record<string, string> = {
  yard: "Yard",
  night: "Night",
  marani: "Marani",
  wine: "Wine",
};
const AdminLightbox = lazy(() => import("@/components/site/Lightbox"));

/** Storage/external photos without generated variants (local /photos use the build manifest). */
const needsOptimization = (url: string, media: MediaMap | undefined) =>
  mediaKey(url) !== null && !(resolveImage(url, media)?.optimized ?? false);
const fileName = (url: string) => {
  const ref = storageRef(url);
  if (ref) return ref.path;
  try {
    return decodeURIComponent(new URL(url, "https://x").pathname.split("/").pop() ?? url);
  } catch {
    return url;
  }
};

function GalleryAdmin() {
  const qc = useQueryClient();
  const { upload } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  // ── Filters (server-side where possible) ───────────────────────────────────
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setQDebounced(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);
  const [cat, setCat] = useState<string>("all");
  const [vis, setVis] = useState<Visibility>("all");
  const [optim, setOptim] = useState<Optim>("all");
  const [dense, setDense] = useState(false);

  const list = useInfiniteQuery({
    queryKey: ["admin-gallery", qDebounced, cat, vis],
    initialPageParam: 0,
    placeholderData: keepPreviousData,
    queryFn: async ({ pageParam }) => {
      const from = pageParam * PAGE_SIZE;
      let query = supabase
        .from("gallery_images")
        .select("id, image_url, alt, category, sort_order, active, created_at", { count: "exact" })
        .order("sort_order")
        .order("created_at")
        .range(from, from + PAGE_SIZE - 1);
      if (cat !== "all") query = query.eq("category", cat);
      if (vis !== "all") query = query.eq("active", vis === "visible");
      if (qDebounced)
        query = query.or(
          `alt.ilike.%${qDebounced.replace(/[%,()]/g, "")}%,image_url.ilike.%${qDebounced.replace(/[%,()]/g, "")}%`,
        );
      const { data, error, count } = await query;
      if (error) throw error;
      return { rows: (data ?? []) as Row[], count: count ?? 0, page: pageParam };
    },
    getNextPageParam: (last, all) =>
      all.length * PAGE_SIZE < last.count ? last.page + 1 : undefined,
    staleTime: 30_000,
  });
  const mediaQuery = useQuery({
    queryKey: ["gallery-media"],
    queryFn: fetchMediaMap,
    staleTime: 30_000,
  });
  const media = mediaQuery.data;
  const originals = useQuery({
    queryKey: ["gallery-originals"],
    queryFn: listOriginals,
    staleTime: 5 * 60_000,
  });
  // Light text-only query over ALL rows: totals and what still needs optimizing.
  const sources = useQuery({
    queryKey: ["admin-gallery-sources"],
    queryFn: async () => {
      const { data, error } = await supabase.from("gallery_images").select("id, image_url, active");
      if (error) throw error;
      return data as { id: string; image_url: string; active: boolean }[];
    },
    staleTime: 30_000,
  });
  const pendingOptimization = useMemo(
    () =>
      mediaQuery.isSuccess
        ? (sources.data ?? []).filter((r) => needsOptimization(r.image_url, media))
        : [],
    [sources.data, media, mediaQuery.isSuccess],
  );

  const rows = useMemo(() => {
    const all = list.data?.pages.flatMap((p) => p.rows) ?? [];
    if (optim === "all" || !mediaQuery.isSuccess) return all;
    return all.filter((r) => (optim === "original") === needsOptimization(r.image_url, media));
  }, [list.data, optim, media, mediaQuery.isSuccess]);
  const total = list.data?.pages[0]?.count ?? 0;
  const resolved = useMemo(
    () => new Map(rows.map((r) => [r.id, resolveImage(r.image_url, media)])),
    [rows, media],
  );

  function refreshAll() {
    for (const key of [
      "admin-gallery",
      "admin-gallery-sources",
      "gallery-media",
      "gallery",
      "gallery-originals",
      "admin-dashboard-gallery",
      "gallery-storage-audit",
      "admin-picker-images",
    ]) {
      qc.invalidateQueries({ queryKey: [key] });
    }
  }

  // ── Uploads / optimization jobs ────────────────────────────────────────────
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState<null | "upload" | "optimize">(null);
  const [uploadOpen, setUploadOpen] = useState(!!upload);
  useEffect(() => {
    if (upload) {
      setUploadOpen(true);
      navigate({ search: {}, replace: true });
    }
  }, [upload, navigate]);

  async function uploadFiles(files: File[], category: string) {
    files = files.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (files.length === 0 || busy) return;
    setBusy("upload");
    setJobs(files.map((f) => ({ name: f.name, status: "queued" })));
    const update = (i: number, patch: Partial<Job>) =>
      setJobs((js) => js.map((j, k) => (k === i ? { ...j, ...patch } : j)));
    let ok = 0;
    try {
      const base = await nextSortOrder();
      // Two at a time: one photo is encoded while the previous one uploads.
      await runPool(files, 2, async (file, i) => {
        try {
          const res = await uploadGalleryPhoto(file, {
            category,
            sortOrder: base + i,
            onStage: (stage) => update(i, { status: stage }),
          });
          ok++;
          update(i, {
            status: "done",
            note: res.optimized ? "web versions created" : "original only",
          });
        } catch (e) {
          update(i, {
            status: "error",
            note:
              e instanceof UnsupportedImageError
                ? "unsupported format — export as JPEG"
                : (e as Error).message,
          });
        }
      });
      if (ok) toast.success(`${ok} photo${ok === 1 ? "" : "s"} uploaded`);
      if (ok < files.length)
        toast.error(`${files.length - ok} upload${files.length - ok === 1 ? "" : "s"} failed`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      refreshAll();
    }
  }

  const addFromUrl = useMutation({
    mutationFn: async ({ url, category }: { url: string; category: string }) => {
      const { error } = await supabase
        .from("gallery_images")
        .insert({ image_url: url, category, sort_order: await nextSortOrder() });
      if (error) throw error;
      if (!mediaKey(url)) return true;
      try {
        await optimizeExisting(url);
        return true;
      } catch {
        return false; // the remote host blocks cross-origin downloads
      }
    },
    onSuccess: (optimized) => {
      toast.success(
        optimized
          ? "Photo added"
          : "Added — this host does not allow optimization, the original is used",
      );
      refreshAll();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const stopRef = useRef(false);
  async function optimizeAll() {
    const todo = pendingOptimization;
    if (todo.length === 0 || busy) return;
    stopRef.current = false;
    setBusy("optimize");
    setJobs(todo.map((r) => ({ name: fileName(r.image_url), status: "queued" })));
    const update = (i: number, patch: Partial<Job>) =>
      setJobs((js) => js.map((j, k) => (k === i ? { ...j, ...patch } : j)));
    let ok = 0;
    await runPool(
      todo,
      2,
      async (r, i) => {
        update(i, { status: "optimizing" });
        try {
          await optimizeExisting(r.image_url);
          ok++;
          update(i, { status: "done" });
        } catch (e) {
          update(i, { status: "error", note: (e as Error).message });
        }
      },
      () => stopRef.current,
    );
    setBusy(null);
    refreshAll();
    if (stopRef.current) toast.message(`Stopped — ${ok} of ${todo.length} photos optimized`);
    else
      toast[ok === todo.length ? "success" : "error"](`${ok} of ${todo.length} photos optimized`);
  }
  function stopOptimizing() {
    stopRef.current = true;
    try {
      sessionStorage.setItem(AUTO_OPTIMIZE_STOPPED, "1");
    } catch {
      /* private mode */
    }
  }
  // The one-time optimization of older uploads starts by itself on desktop sessions
  // (visible progress, can be stopped). Phones and data-saver connections keep the button.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current || busy || pendingOptimization.length === 0) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const desktop = window.matchMedia("(pointer: fine)").matches && window.innerWidth >= 1024;
    let stopped = false;
    try {
      stopped = sessionStorage.getItem(AUTO_OPTIMIZE_STOPPED) === "1";
    } catch {
      /* private mode */
    }
    if (!desktop || conn?.saveData || stopped) return;
    autoStarted.current = true;
    void optimizeAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOptimization.length, busy]);

  // ── Edits / deletes ────────────────────────────────────────────────────────
  const update = useMutation({
    mutationFn: async ({ ids, changes }: { ids: string[]; changes: Partial<Row> }) => {
      const { error } = await supabase.from("gallery_images").update(changes).in("id", ids);
      if (error) throw error;
    },
    onSuccess: (_, v) => {
      toast.success(v.ids.length > 1 ? `${v.ids.length} photos updated` : "Saved");
      refreshAll();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const [pendingDelete, setPendingDelete] = useState<Row[] | null>(null);
  const del = useMutation({
    mutationFn: async (list: Row[]) => {
      for (const row of list) {
        const { error } = await supabase.from("gallery_images").delete().eq("id", row.id);
        if (error) throw error;
        // The original file is kept; only regenerable web versions are removed.
        await cleanupVariants(row.image_url).catch((e) =>
          console.warn("[gallery] variant cleanup skipped", e),
        );
      }
    },
    onSuccess: (_, list) => {
      toast.success(list.length > 1 ? `${list.length} photos deleted` : "Photo deleted", {
        description: "The original files are kept in storage.",
      });
      setPendingDelete(null);
      setSelected(new Set());
      setDetailId(null);
      refreshAll();
    },
    onError: (e) => {
      toast.error((e as Error).message);
      setPendingDelete(null);
    },
  });

  // ── Selection, details, preview ────────────────────────────────────────────
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const selectedRows = rows.filter((r) => selected.has(r.id));
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = rows.find((r) => r.id === detailId) ?? null;
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const previewItems: LightboxItem[] = useMemo(
    () =>
      rows.flatMap((r) => {
        const image = resolved.get(r.id);
        return image
          ? [
              {
                id: r.id,
                image,
                alt: r.alt || "Gallery photo",
                caption: CATEGORY_LABEL[r.category ?? ""] ?? r.category ?? "",
              },
            ]
          : [];
      }),
    [rows, resolved],
  );
  const openPreview = (id: string) => {
    const i = previewItems.findIndex((p) => p.id === id);
    if (i < 0) return;
    setPreviewReady(true);
    setPreviewIdx(i);
  };

  // Infinite loading
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  useEffect(() => {
    if (!hasNextPage || !sentinel.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (e) => e[0]?.isIntersecting && !isFetchingNextPage && fetchNextPage(),
      { rootMargin: "600px 0px" },
    );
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const visibleCount = (sources.data ?? []).filter((r) => r.active).length;
  const originalsBytes = useMemo(
    () => [...(originals.data?.values() ?? [])].reduce((s, f) => s + f.size, 0),
    [originals.data],
  );
  const filtersActive = qDebounced || cat !== "all" || vis !== "all" || optim !== "all";

  return (
    <>
      <PageHeader
        eyebrow="Content"
        title="Gallery"
        description="Photos on the public Gallery page. Originals are always kept; visitors receive fast web versions."
        actions={
          <Button size="sm" onClick={() => setUploadOpen(true)} disabled={busy !== null}>
            <Upload aria-hidden="true" /> Upload photos
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Photos"
          icon={<Images />}
          value={fmtNumber(sources.data?.length)}
          loading={sources.isPending}
          hint={`${visibleCount} visible on the website`}
        />
        <StatCard
          label="Web-ready"
          icon={<Sparkles />}
          value={
            sources.data && mediaQuery.isSuccess
              ? `${sources.data.length - pendingOptimization.length} / ${sources.data.length}`
              : "—"
          }
          loading={sources.isPending || mediaQuery.isPending}
          hint={
            pendingOptimization.length
              ? `${pendingOptimization.length} still full-size`
              : "All photos optimized"
          }
          accent={pendingOptimization.length > 0}
        />
        <StatCard
          label="Uploaded originals"
          icon={<Square />}
          value={fmtBytes(originalsBytes)}
          loading={originals.isPending}
          hint={`${originals.data?.size ?? 0} files in storage`}
        />
        <StatCard
          label="Categories"
          icon={<LayoutGrid />}
          value={GALLERY_CATEGORIES.length}
          hint={GALLERY_CATEGORIES.map((c) => CATEGORY_LABEL[c]).join(" · ")}
        />
      </div>

      {(pendingOptimization.length > 0 || jobs.length > 0) && (
        <JobsPanel
          className="mt-4"
          jobs={jobs}
          busy={busy}
          pending={pendingOptimization.length}
          onOptimize={optimizeAll}
          onStop={stopOptimizing}
          onDismiss={() => setJobs([])}
        />
      )}

      {/* Toolbar */}
      <div className="admin-rise sticky top-14 z-10 mt-6 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background/85 p-2 backdrop-blur-md">
        <div className="relative min-w-52 flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search alt text or file name…"
            className="h-8 border-border bg-card/60 pl-8 text-sm"
            aria-label="Search photos"
          />
        </div>
        <FilterSelect
          value={cat}
          onChange={setCat}
          label="Category"
          options={[
            ["all", "All categories"],
            ...GALLERY_CATEGORIES.map((c) => [c, CATEGORY_LABEL[c]] as [string, string]),
          ]}
        />
        <FilterSelect
          value={vis}
          onChange={(v) => setVis(v as Visibility)}
          label="Visibility"
          options={[
            ["all", "Visible & hidden"],
            ["visible", "Visible"],
            ["hidden", "Hidden"],
          ]}
        />
        <FilterSelect
          value={optim}
          onChange={(v) => setOptim(v as Optim)}
          label="Optimization"
          options={[
            ["all", "Any format"],
            ["ready", "Web-ready"],
            ["original", "Original only"],
          ]}
        />
        <div
          className="flex rounded-lg border border-border bg-card/60 p-0.5"
          role="group"
          aria-label="Grid density"
        >
          <Button
            variant="ghost"
            size="icon"
            className={cn("h-7 w-7", !dense && "bg-accent")}
            onClick={() => setDense(false)}
            aria-pressed={!dense}
            aria-label="Large thumbnails"
          >
            <Rows3 />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn("h-7 w-7", dense && "bg-accent")}
            onClick={() => setDense(true)}
            aria-pressed={dense}
            aria-label="Small thumbnails"
          >
            <LayoutGrid />
          </Button>
        </div>
      </div>

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div className="admin-rise fixed inset-x-0 bottom-4 z-30 mx-auto flex w-[min(720px,calc(100%-2rem))] flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-popover/95 px-3 py-2.5 shadow-2xl backdrop-blur-md">
          <span className="mr-1 text-sm font-medium">{selected.size} selected</span>
          <Button
            variant="outline"
            size="sm"
            className="border-border"
            onClick={() => update.mutate({ ids: [...selected], changes: { active: true } })}
          >
            <Eye /> Show
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-border"
            onClick={() => update.mutate({ ids: [...selected], changes: { active: false } })}
          >
            <EyeOff /> Hide
          </Button>
          <Select
            onValueChange={(c) => update.mutate({ ids: [...selected], changes: { category: c } })}
          >
            <SelectTrigger
              className="h-8 w-[150px] border-border text-xs"
              aria-label="Set category"
            >
              <SelectValue placeholder="Set category…" />
            </SelectTrigger>
            <SelectContent>
              {GALLERY_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            className="border-destructive/40 text-destructive hover:bg-destructive/10"
            onClick={() => setPendingDelete(selectedRows)}
          >
            <Trash2 /> Delete
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => setSelected(new Set())}
          >
            <X /> Clear
          </Button>
        </div>
      )}

      {/* Grid */}
      <div className="mt-4">
        {list.isPending ? (
          <div
            className={cn(
              "grid gap-3",
              dense
                ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6"
                : "grid-cols-2 md:grid-cols-3 xl:grid-cols-4",
            )}
          >
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="aspect-[4/5] rounded-xl bg-muted" />
            ))}
          </div>
        ) : list.error ? (
          <p className="text-sm text-destructive">{(list.error as Error).message}</p>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Images />}
            title={filtersActive ? "No photos match these filters" : "No gallery photos yet"}
            description={
              filtersActive
                ? "Try a different search or filter."
                : "Upload photos to build the public gallery."
            }
            action={
              filtersActive ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQ("");
                    setCat("all");
                    setVis("all");
                    setOptim("all");
                  }}
                >
                  Reset filters
                </Button>
              ) : (
                <Button size="sm" onClick={() => setUploadOpen(true)}>
                  <Upload /> Upload photos
                </Button>
              )
            }
          />
        ) : (
          <>
            <div
              className={cn(
                "grid gap-3",
                dense
                  ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6"
                  : "grid-cols-2 md:grid-cols-3 xl:grid-cols-4",
              )}
            >
              {rows.map((r) => (
                <PhotoCard
                  key={r.id}
                  row={r}
                  image={resolved.get(r.id) ?? null}
                  size={originals.data?.get(storageRef(r.image_url)?.path ?? "")?.size}
                  dense={dense}
                  mediaReady={mediaQuery.isSuccess}
                  selected={selected.has(r.id)}
                  onSelect={() => toggle(r.id)}
                  onOpen={() => setDetailId(r.id)}
                  onPreview={() => openPreview(r.id)}
                />
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Showing {rows.length} of {total}
              </span>
              {hasNextPage && (
                <div ref={sentinel}>
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-border"
                    onClick={() => fetchNextPage()}
                    disabled={isFetchingNextPage}
                  >
                    {isFetchingNextPage && <Loader2 className="animate-spin" />} Load more
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <UploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        busy={busy}
        jobs={jobs}
        onUpload={uploadFiles}
        onAddUrl={(url, category) => addFromUrl.mutateAsync({ url, category })}
        adding={addFromUrl.isPending}
      />

      <PhotoSheet
        row={detail}
        image={detail ? (resolved.get(detail.id) ?? null) : null}
        media={media}
        original={
          detail ? originals.data?.get(storageRef(detail.image_url)?.path ?? "") : undefined
        }
        onClose={() => setDetailId(null)}
        onSave={(changes) => detail && update.mutate({ ids: [detail.id], changes })}
        saving={update.isPending}
        onDelete={() => detail && setPendingDelete([detail])}
        onPreview={() => detail && openPreview(detail.id)}
        onOptimize={async () => {
          if (!detail) return;
          try {
            await optimizeExisting(detail.image_url);
            toast.success("Web versions created");
            refreshAll();
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent className="border-border bg-popover">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingDelete && pendingDelete.length > 1
                ? `Delete ${pendingDelete.length} photos?`
                : "Delete this photo?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete && pendingDelete.length > 1 ? "They" : "It"} will disappear from the
              public gallery. The original file
              {pendingDelete && pendingDelete.length > 1 ? "s stay" : " stays"} in storage; only the
              generated web versions are removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (pendingDelete) del.mutate(pendingDelete);
              }}
              disabled={del.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {del.isPending && <Loader2 className="animate-spin" />} Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {previewReady && (
        <Suspense fallback={null}>
          <AdminLightbox
            items={previewItems}
            index={previewIdx}
            onIndexChange={setPreviewIdx}
            onClose={() => setPreviewIdx(null)}
            footer={(item) => (
              <a
                href={item.image.original}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-white hover:text-gold"
              >
                Open original <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                {item.image.width ? (
                  <span className="tracking-normal text-white/50">
                    {item.image.width}×{item.image.height}
                  </span>
                ) : null}
              </a>
            )}
          />
        </Suspense>
      )}
    </>
  );
}

function FilterSelect({
  value,
  onChange,
  label,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  options: [string, string][];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className={cn(
          "h-8 w-[150px] border-border bg-card/60 text-xs",
          value !== "all" && "border-primary/40 text-primary",
        )}
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PhotoCard({
  row,
  image,
  size,
  dense,
  mediaReady,
  selected,
  onSelect,
  onOpen,
  onPreview,
}: {
  row: Row;
  image: ResolvedImage | null;
  size?: number;
  dense: boolean;
  mediaReady: boolean;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onPreview: () => void;
}) {
  const optimized = image?.optimized ?? false;
  return (
    <article
      className={cn(
        "group admin-rise overflow-hidden rounded-xl border bg-card/80 transition-all",
        selected
          ? "border-primary ring-1 ring-primary/50"
          : "border-border hover:border-primary/30",
        !row.active && "opacity-70",
      )}
    >
      <div className="relative aspect-[4/5] overflow-hidden bg-muted">
        <button
          type="button"
          onClick={onOpen}
          className="block h-full w-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-label={`Details for ${row.alt || fileName(row.image_url)}`}
        >
          {image && optimized ? (
            <OptimizedImage
              src={image}
              alt={row.alt ?? ""}
              sizes={dense ? "180px" : "(min-width: 1280px) 300px, (min-width: 768px) 30vw, 46vw"}
              maxWidth={960}
              className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
            />
          ) : (
            <span className="flex h-full flex-col items-center justify-center gap-2 p-3 text-center">
              {mediaReady ? (
                <ImageOff className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              ) : (
                <Loader2
                  className="h-5 w-5 animate-spin text-muted-foreground"
                  aria-hidden="true"
                />
              )}
              {!dense && mediaReady && (
                <span className="text-[11px] text-muted-foreground">
                  Full-size original — not downloaded to save data
                </span>
              )}
            </span>
          )}
        </button>
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-2">
          <span className="pointer-events-auto">
            <Checkbox
              checked={selected}
              onCheckedChange={onSelect}
              aria-label="Select photo"
              className={cn(
                "h-5 w-5 rounded-md border-white/50 bg-black/40 backdrop-blur transition-opacity",
                selected
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100",
              )}
            />
          </span>
          <div className="flex flex-col items-end gap-1">
            {!dense && (
              <span className="rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                {CATEGORY_LABEL[row.category ?? ""] ?? row.category ?? "—"}
              </span>
            )}
            {!row.active && (
              <span className="rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white/80 backdrop-blur">
                Hidden
              </span>
            )}
          </div>
        </div>
        {optimized && (
          <button
            type="button"
            onClick={onPreview}
            className="absolute bottom-2 right-2 grid h-7 w-7 place-items-center rounded-md bg-black/55 text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            aria-label="Full-screen preview"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {!dense && (
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 text-[11px]">
          <div className="min-w-0">
            <div className="truncate text-[12.5px] font-medium text-foreground">
              {row.alt || <span className="text-muted-foreground">No description</span>}
            </div>
            <div className="truncate text-muted-foreground tabular-nums">
              {image?.width ? `${image.width}×${image.height}` : "Size unknown"}
              {size ? ` · ${fmtBytes(size)}` : ""}
            </div>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium",
                  optimized
                    ? "bg-[var(--admin-success)]/12 text-[var(--admin-success)]"
                    : "bg-[var(--admin-warning)]/12 text-[var(--admin-warning)]",
                )}
              >
                {optimized ? "Web-ready" : "Original"}
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-56 border border-border bg-popover text-popover-foreground">
              {optimized
                ? "Visitors receive resized WebP versions; the original is kept untouched."
                : "Visitors download the full-size original. Optimize it for faster loading."}
            </TooltipContent>
          </Tooltip>
        </div>
      )}
    </article>
  );
}

function JobsPanel({
  jobs,
  busy,
  pending,
  onOptimize,
  onStop,
  onDismiss,
  className,
}: {
  jobs: Job[];
  busy: null | "upload" | "optimize";
  pending: number;
  onOptimize: () => void;
  onStop: () => void;
  onDismiss: () => void;
  className?: string;
}) {
  const done = jobs.filter((j) => j.status === "done" || j.status === "error").length;
  if (jobs.length === 0) {
    return (
      <div
        className={cn(
          "admin-rise flex flex-wrap items-center gap-3 rounded-xl border border-[var(--admin-warning)]/30 bg-[var(--admin-warning)]/[0.06] px-4 py-3",
          className,
        )}
      >
        <Sparkles className="h-4 w-4 text-[var(--admin-warning)]" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm">
          <span className="font-medium">
            {pending} photo{pending === 1 ? " is" : "s are"} still served as full-size originals.
          </span>{" "}
          <span className="text-muted-foreground">
            Create fast web versions — the originals stay untouched. On a computer this starts
            automatically.
          </span>
        </div>
        <Button size="sm" onClick={onOptimize} disabled={busy !== null}>
          <Sparkles /> Optimize now
        </Button>
      </div>
    );
  }
  return (
    <div
      className={cn("admin-rise rounded-xl border border-border bg-card/80 p-4", className)}
      aria-live="polite"
    >
      <div className="mb-2 flex items-center justify-between gap-3 text-sm">
        <span className="font-medium">
          {busy === "optimize"
            ? "Optimizing photos…"
            : busy === "upload"
              ? "Uploading…"
              : "Finished"}
        </span>
        <span className="flex items-center gap-2">
          {busy === "optimize" && (
            <Button variant="ghost" size="sm" className="h-7" onClick={onStop}>
              <Square /> Stop
            </Button>
          )}
          {!busy && (
            <Button variant="ghost" size="sm" className="h-7" onClick={onDismiss}>
              Dismiss
            </Button>
          )}
          <span className="tabular-nums text-muted-foreground">
            {done} / {jobs.length}
          </span>
        </span>
      </div>
      <Progress value={(done / jobs.length) * 100} className="h-1.5 bg-muted [&>div]:bg-primary" />
      <ul className="mt-3 grid max-h-40 gap-1 overflow-y-auto text-xs sm:grid-cols-2">
        {jobs.map((j, i) => (
          <li key={i} className="flex items-center gap-2">
            <JobIcon status={j.status} />
            <span className="truncate">{j.name}</span>
            <span className="ml-auto shrink-0 text-muted-foreground">{j.note ?? j.status}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
function JobIcon({ status }: { status: JobStatus }) {
  if (status === "done")
    return (
      <CheckCircle2
        className="h-3.5 w-3.5 shrink-0 text-[var(--admin-success)]"
        aria-hidden="true"
      />
    );
  if (status === "error")
    return <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" aria-hidden="true" />;
  if (status === "queued")
    return (
      <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-border" aria-hidden="true" />
    );
  return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />;
}

function UploadDialog({
  open,
  onOpenChange,
  busy,
  jobs,
  onUpload,
  onAddUrl,
  adding,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  busy: null | "upload" | "optimize";
  jobs: Job[];
  onUpload: (files: File[], category: string) => void;
  onAddUrl: (url: string, category: string) => Promise<unknown>;
  adding: boolean;
}) {
  const [category, setCategory] = useState("yard");
  const [drag, setDrag] = useState(false);
  const [url, setUrl] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const start = (files: FileList | null) => {
    if (!files?.length) return;
    onUpload(Array.from(files), category);
    if (input.current) input.current.value = "";
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    start(e.dataTransfer.files);
  };
  const done = jobs.filter((j) => j.status === "done" || j.status === "error").length;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-popover sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload photos</DialogTitle>
          <DialogDescription>
            JPG, PNG or WebP. Web versions are created automatically; the original is stored
            unchanged.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Label htmlFor="up-cat" className="text-xs text-muted-foreground">
              Category
            </Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="up-cat" className="h-8 w-[160px] border-border text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GALLERY_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center transition-colors",
              drag
                ? "border-primary bg-primary/5"
                : "border-border hover:border-primary/50 hover:bg-accent/40",
              busy && "pointer-events-none opacity-60",
            )}
          >
            <span className="grid h-11 w-11 place-items-center rounded-full border border-primary/30 bg-primary/10 text-primary">
              {busy === "upload" ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Upload className="h-5 w-5" />
              )}
            </span>
            <span className="text-sm font-medium">
              {busy === "upload" ? "Uploading…" : "Drop photos here or click to browse"}
            </span>
            <span className="text-xs text-muted-foreground">Several files at once are fine</span>
            <input
              ref={input}
              type="file"
              multiple
              accept="image/*"
              className="sr-only"
              disabled={busy !== null}
              onChange={(e) => start(e.target.files)}
              aria-label="Choose photos to upload"
            />
          </label>
          {jobs.length > 0 && busy !== "optimize" && (
            <div className="space-y-2" aria-live="polite">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Progress</span>
                <span className="tabular-nums">
                  {done} / {jobs.length}
                </span>
              </div>
              <Progress
                value={(done / jobs.length) * 100}
                className="h-1.5 bg-muted [&>div]:bg-primary"
              />
              <ul className="max-h-36 space-y-1 overflow-y-auto text-xs">
                {jobs.map((j, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <JobIcon status={j.status} />
                    <span className="truncate">{j.name}</span>
                    <span className="ml-auto shrink-0 text-muted-foreground">
                      {j.note ?? j.status}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <form
            className="flex items-center gap-2 border-t border-border pt-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!url.trim()) return;
              await onAddUrl(url.trim(), category).catch(() => undefined);
              setUrl("");
            }}
          >
            <LinkIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="…or paste an image URL"
              className="h-8 border-border bg-background/40 text-sm"
              aria-label="Image URL"
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className="border-border"
              disabled={adding || !url.trim()}
            >
              {adding ? <Loader2 className="animate-spin" /> : "Add"}
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PhotoSheet({
  row,
  image,
  media,
  original,
  onClose,
  onSave,
  saving,
  onDelete,
  onPreview,
  onOptimize,
}: {
  row: Row | null;
  image: ResolvedImage | null;
  media: MediaMap | undefined;
  original?: { size: number; created: string; mimetype?: string };
  onClose: () => void;
  onSave: (c: Partial<Row>) => void;
  saving: boolean;
  onDelete: () => void;
  onPreview: () => void;
  onOptimize: () => Promise<void>;
}) {
  const [form, setForm] = useState<{
    alt: string;
    category: string;
    sort_order: number;
    active: boolean;
  } | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  if ((row?.id ?? null) !== lastId) {
    setLastId(row?.id ?? null);
    setForm(
      row
        ? {
            alt: row.alt ?? "",
            category: row.category ?? "yard",
            sort_order: row.sort_order,
            active: row.active,
          }
        : null,
    );
  }
  const key = row ? mediaKey(row.image_url) : null;
  const entry = key && media ? media[key] : undefined;
  const variants = useQuery({
    queryKey: ["gallery-variants", entry?.dir],
    queryFn: () => listVariants(entry!.dir),
    enabled: !!entry?.dir,
    staleTime: 5 * 60_000,
  });
  const variantBytes = (variants.data ?? []).reduce((s, v) => s + v.size, 0);
  const typical = variants.data?.find((v) => v.width >= 960) ?? variants.data?.at(-1);
  const dirty =
    !!row &&
    !!form &&
    (form.alt !== (row.alt ?? "") ||
      form.category !== (row.category ?? "yard") ||
      form.sort_order !== row.sort_order ||
      form.active !== row.active);

  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto border-border bg-background sm:max-w-lg">
        {row && form && (
          <>
            <SheetHeader className="text-left">
              <SheetTitle className="truncate pr-6">{row.alt || "Untitled photo"}</SheetTitle>
              <SheetDescription className="truncate font-mono text-[11px]">
                {fileName(row.image_url)}
              </SheetDescription>
            </SheetHeader>
            <button
              type="button"
              onClick={image?.optimized ? onPreview : undefined}
              className="relative mt-4 block aspect-[4/3] w-full overflow-hidden rounded-xl border border-border bg-muted"
            >
              {image?.optimized ? (
                <OptimizedImage
                  src={image}
                  alt={row.alt ?? ""}
                  sizes="(min-width: 640px) 480px, 100vw"
                  maxWidth={1600}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="grid h-full place-items-center p-6 text-center text-xs text-muted-foreground">
                  Preview appears once web versions exist (the original is not downloaded
                  automatically).
                </span>
              )}
              {image?.optimized && (
                <span className="absolute bottom-2 right-2 grid h-7 w-7 place-items-center rounded-md bg-black/60 text-white">
                  <Maximize2 className="h-3.5 w-3.5" />
                </span>
              )}
            </button>

            <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-border bg-card/70 p-4 text-sm">
              <Meta
                label="Dimensions"
                value={image?.width ? `${image.width} × ${image.height} px` : "Unknown"}
              />
              <Meta
                label="Original file"
                value={
                  original
                    ? `${fmtBytes(original.size)}${original.mimetype ? ` · ${original.mimetype.replace("image/", "").toUpperCase()}` : ""}`
                    : row.image_url.startsWith("/") || row.image_url.startsWith("/__l5e")
                      ? "Bundled with the site"
                      : "—"
                }
              />
              <Meta
                label="Uploaded"
                value={original?.created ? fmtDate(original.created) : fmtDate(row.created_at)}
              />
              <Meta
                label="Visitors download"
                value={
                  image?.optimized
                    ? typical
                      ? `~${fmtBytes(typical.size)} (${typical.width}px WebP)`
                      : "Resized WebP"
                    : "The full original"
                }
              />
            </dl>

            <div className="mt-4 rounded-xl border border-border bg-card/70 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                  Web versions
                </span>
                {image?.optimized ? (
                  <span className="rounded-full bg-[var(--admin-success)]/12 px-2 py-0.5 text-[10px] font-medium text-[var(--admin-success)]">
                    Web-ready
                  </span>
                ) : (
                  <span className="rounded-full bg-[var(--admin-warning)]/12 px-2 py-0.5 text-[10px] font-medium text-[var(--admin-warning)]">
                    Original only
                  </span>
                )}
              </div>
              {entry ? (
                variants.isPending ? (
                  <Skeleton className="h-16 w-full bg-muted" />
                ) : (
                  <>
                    <ul className="grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-4">
                      {(variants.data ?? []).map((v) => (
                        <li
                          key={v.name}
                          className="rounded-md border border-border bg-background/40 px-2 py-1.5 tabular-nums"
                        >
                          <div className="font-medium">{v.width}px</div>
                          <div className="text-muted-foreground">{fmtBytes(v.size)}</div>
                        </li>
                      ))}
                    </ul>
                    {original && typical && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        A typical view downloads{" "}
                        <span className="text-foreground">
                          {Math.max(1, Math.round((1 - typical.size / original.size) * 100))}% less
                        </span>{" "}
                        than the original ({fmtBytes(variantBytes)} for all versions combined).
                      </p>
                    )}
                  </>
                )
              ) : image?.optimized ? (
                <p className="text-xs text-muted-foreground">
                  Bundled site photo — its web versions are generated at build time.
                </p>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    No web versions yet — visitors download the full original.
                  </p>
                  <Button
                    size="sm"
                    disabled={optimizing}
                    onClick={async () => {
                      setOptimizing(true);
                      await onOptimize();
                      setOptimizing(false);
                    }}
                  >
                    {optimizing ? <Loader2 className="animate-spin" /> : <Sparkles />} Optimize
                  </Button>
                </div>
              )}
            </div>

            <div className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ph-alt" className="text-xs text-muted-foreground">
                  Description (alt text — read by screen readers and search engines)
                </Label>
                <Input
                  id="ph-alt"
                  value={form.alt}
                  onChange={(e) => setForm({ ...form, alt: e.target.value })}
                  placeholder="e.g. Qvevri cellar at dusk"
                  className="border-border bg-background/40"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Category</Label>
                  <Select
                    value={form.category}
                    onValueChange={(v) => setForm({ ...form, category: v })}
                  >
                    <SelectTrigger className="border-border bg-background/40" aria-label="Category">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GALLERY_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {CATEGORY_LABEL[c]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ph-order" className="text-xs text-muted-foreground">
                    Sort order
                  </Label>
                  <Input
                    id="ph-order"
                    type="number"
                    value={form.sort_order}
                    onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })}
                    className="border-border bg-background/40"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-card/60 px-4 py-3">
                <Label htmlFor="ph-active" className="text-sm">
                  Visible on the website
                </Label>
                <Switch
                  id="ph-active"
                  checked={form.active}
                  onCheckedChange={(v) => setForm({ ...form, active: v })}
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <Button onClick={() => onSave(form)} disabled={!dirty || saving} className="flex-1">
                {saving ? <Loader2 className="animate-spin" /> : <Save />} Save changes
              </Button>
              <Button asChild variant="outline" className="border-border">
                <a
                  href={image?.original ?? row.image_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink /> Original
                </a>
              </Button>
              <Button
                variant="ghost"
                onClick={onDelete}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 /> Delete
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate font-medium">{value}</dd>
    </div>
  );
}
