import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Eye, HardDrive, ImageOff, Link as LinkIcon, Loader2, Sparkles, Square, Trash2, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { OptimizedImage } from "@/components/site/OptimizedImage";
import type { LightboxItem } from "@/components/site/Lightbox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { GALLERY_CATEGORIES } from "@/lib/gallery";
import { fetchMediaMap, mediaKey, type MediaMap } from "@/lib/gallery-media";
import { cleanupVariants, findUnreferencedFiles, nextSortOrder, optimizeExisting, runPool, uploadGalleryPhoto } from "@/lib/gallery-admin";
import { GALLERY_BUCKET } from "@/lib/gallery-media";
import { resolveImage, type ResolvedImage } from "@/lib/images";
import { UnsupportedImageError } from "@/lib/image-processing";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/gallery")({
  component: GalleryAdmin,
});

type Row = { id: string; image_url: string; alt: string | null; category: string | null; sort_order: number; active: boolean };
type JobStatus = "queued" | "optimizing" | "uploading" | "done" | "error";
type Job = { name: string; status: JobStatus; note?: string };

const PAGE_SIZE = 24;
const AUTO_OPTIMIZE_STOPPED = "sabacho-auto-optimize-stopped";
const CATEGORY_LABEL: Record<string, string> = { yard: "Yard", night: "Night", marani: "Marani", wine: "Wine" };
const AdminLightbox = lazy(() => import("@/components/site/Lightbox"));

/* Shared SABACHO styling for shadcn primitives in the admin. */
const field = "h-9 bg-background/40 border-border/60 text-sm focus-visible:ring-gold focus-visible:border-gold";
const goldBtn = "bg-gold text-black hover:bg-gold hover:brightness-110 text-[10px] uppercase tracking-[0.25em]";
const iconBtn = "h-8 w-8 rounded-full border border-white/15 bg-black/55 text-white backdrop-blur-md hover:bg-black/75";

/** Storage/external photos without generated variants (local /photos use the build manifest). */
function needsOptimization(url: string, media: MediaMap | undefined): boolean {
  return mediaKey(url) !== null && !(resolveImage(url, media)?.optimized ?? false);
}

function GalleryAdmin() {
  const qc = useQueryClient();
  const [category, setCategory] = useState<string>("yard");
  const [urlInput, setUrlInput] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Row | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState<null | "upload" | "optimize">(null);
  const [optimizing, setOptimizing] = useState<Set<string>>(new Set());
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const [previewReady, setPreviewReady] = useState(false);

  const list = useInfiniteQuery({
    queryKey: ["admin-gallery"],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const from = pageParam * PAGE_SIZE;
      const { data, error, count } = await supabase
        .from("gallery_images")
        .select("id, image_url, alt, category, sort_order, active", { count: "exact" })
        .order("sort_order")
        .order("created_at")
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as Row[], count: count ?? 0, page: pageParam };
    },
    getNextPageParam: (last, all) => (all.length * PAGE_SIZE < last.count ? last.page + 1 : undefined),
    staleTime: 30_000,
  });
  const rows = useMemo(() => list.data?.pages.flatMap((p) => p.rows) ?? [], [list.data]);
  const total = list.data?.pages[0]?.count ?? 0;

  const mediaQuery = useQuery({ queryKey: ["gallery-media"], queryFn: fetchMediaMap, staleTime: 30_000 });
  const media = mediaQuery.data;

  // Light text-only query over ALL rows, to know what still needs optimizing.
  const sources = useQuery({
    queryKey: ["admin-gallery-sources"],
    queryFn: async () => {
      const { data, error } = await supabase.from("gallery_images").select("id, image_url");
      if (error) throw error;
      return data as { id: string; image_url: string }[];
    },
    staleTime: 30_000,
  });
  const pendingOptimization = useMemo(
    () => (mediaQuery.isSuccess ? (sources.data ?? []).filter((r) => needsOptimization(r.image_url, media)) : []),
    [sources.data, media, mediaQuery.isSuccess],
  );

  const resolved = useMemo(() => new Map(rows.map((r) => [r.id, resolveImage(r.image_url, media)])), [rows, media]);

  function refreshAll() {
    for (const key of ["admin-gallery", "admin-gallery-sources", "gallery-media", "gallery", "admin-dashboard", "admin-unoptimized-count", "gallery-storage-audit"]) {
      qc.invalidateQueries({ queryKey: [key] });
    }
  }

  // ── Uploads ────────────────────────────────────────────────────────────────
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  async function uploadFiles(fileList: FileList | File[] | null) {
    const files = Array.from(fileList ?? []).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (files.length === 0 || busy) return;
    setBusy("upload");
    setJobs(files.map((f) => ({ name: f.name, status: "queued" })));
    const update = (i: number, patch: Partial<Job>) => setJobs((js) => js.map((j, k) => (k === i ? { ...j, ...patch } : j)));
    let ok = 0;
    try {
      const base = await nextSortOrder();
      // Two at a time: one photo is being encoded while the previous one uploads.
      await runPool(files, 2, async (file, i) => {
        try {
          const res = await uploadGalleryPhoto(file, {
            category,
            sortOrder: base + i,
            onStage: (stage) => update(i, { status: stage }),
          });
          ok++;
          update(i, { status: "done", note: res.optimized ? undefined : "original only" });
        } catch (e) {
          update(i, { status: "error", note: e instanceof UnsupportedImageError ? "unsupported format (export as JPEG)" : (e as Error).message });
        }
      });
      if (ok) toast.success(`${ok} photo${ok === 1 ? "" : "s"} uploaded`);
      if (ok < files.length) toast.error(`${files.length - ok} upload${files.length - ok === 1 ? "" : "s"} failed`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
      refreshAll();
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void uploadFiles(e.dataTransfer.files);
  };

  // ── Add from URL ───────────────────────────────────────────────────────────
  const addFromUrl = useMutation({
    mutationFn: async (url: string) => {
      const { error } = await supabase.from("gallery_images").insert({ image_url: url, category, sort_order: await nextSortOrder() });
      if (error) throw error;
      if (mediaKey(url)) {
        try {
          await optimizeExisting(url);
          return true;
        } catch {
          return false; // e.g. the remote host blocks cross-origin downloads
        }
      }
      return true;
    },
    onSuccess: (optimized) => {
      toast.success(optimized ? "Added" : "Added — this host does not allow optimization, the original will be used");
      setUrlInput("");
      refreshAll();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  // ── Optimize existing photos ───────────────────────────────────────────────
  const stopRef = useRef(false);
  async function optimizeAll() {
    const todo = pendingOptimization;
    if (todo.length === 0 || busy) return;
    stopRef.current = false;
    setBusy("optimize");
    setJobs(todo.map((r) => ({ name: decodeURIComponent((mediaKey(r.image_url) ?? r.id).split("/").pop() ?? r.id), status: "queued" })));
    const update = (i: number, patch: Partial<Job>) => setJobs((js) => js.map((j, k) => (k === i ? { ...j, ...patch } : j)));
    let ok = 0;
    await runPool(todo, 2, async (r, i) => {
      update(i, { status: "optimizing" });
      try {
        await optimizeExisting(r.image_url);
        ok++;
        update(i, { status: "done" });
      } catch (e) {
        update(i, { status: "error", note: (e as Error).message });
      }
    }, () => stopRef.current);
    setBusy(null);
    refreshAll();
    if (stopRef.current) toast.message(`Stopped — ${ok} of ${todo.length} photos optimized`);
    else toast[ok === todo.length ? "success" : "error"](`${ok} of ${todo.length} photos optimized`);
  }
  function stopOptimizing() {
    stopRef.current = true;
    try {
      sessionStorage.setItem(AUTO_OPTIMIZE_STOPPED, "1");
    } catch {
      /* private mode */
    }
  }

  // The one-time optimization of older uploads starts by itself on desktop admin sessions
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

  async function optimizeOne(row: Row) {
    setOptimizing((s) => new Set(s).add(row.id));
    try {
      await optimizeExisting(row.image_url);
      toast.success("Photo optimized");
      refreshAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOptimizing((s) => {
        const n = new Set(s);
        n.delete(row.id);
        return n;
      });
    }
  }

  // ── Delete ─────────────────────────────────────────────────────────────────
  const del = useMutation({
    mutationFn: async (row: Row) => {
      const { error } = await supabase.from("gallery_images").delete().eq("id", row.id);
      if (error) throw error;
      // The original file is kept; only regenerable variants are removed.
      await cleanupVariants(row.image_url).catch((e) => console.warn("[gallery] variant cleanup skipped", e));
    },
    onSuccess: () => {
      toast.success("Deleted");
      setPendingDelete(null);
      refreshAll();
    },
    onError: (e) => {
      toast.error((e as Error).message);
      setPendingDelete(null);
    },
  });

  // ── Incremental loading ────────────────────────────────────────────────────
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  useEffect(() => {
    if (!hasNextPage || !sentinel.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && !isFetchingNextPage && fetchNextPage(), { rootMargin: "600px 0px" });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // ── Preview ────────────────────────────────────────────────────────────────
  const previewItems: LightboxItem[] = useMemo(
    () =>
      rows.flatMap((r) => {
        const image = resolved.get(r.id);
        return image ? [{ id: r.id, image, alt: r.alt || "Gallery photo", caption: CATEGORY_LABEL[r.category ?? ""] ?? r.category ?? "" }] : [];
      }),
    [rows, resolved],
  );
  const openPreview = (id: string) => {
    const i = previewItems.findIndex((p) => p.id === id);
    if (i < 0) return;
    setPreviewReady(true);
    setPreviewIdx(i);
  };

  const done = jobs.filter((j) => j.status === "done" || j.status === "error").length;

  return (
    <TooltipProvider delayDuration={200}>
      <div className="max-w-6xl">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-[10px] uppercase tracking-[0.4em] text-gold">Media</div>
            <h1 className="mt-1 font-serif text-4xl">Gallery</h1>
            <p className="text-sm text-muted-foreground">Add, remove and order photos shown on the public Gallery page.</p>
          </div>
          <div className="flex gap-2 text-[10px] uppercase tracking-[0.25em]">
            <Badge variant="outline" className="rounded-full border-border/60 px-3 py-1 font-normal text-muted-foreground">{total} photos</Badge>
            {mediaQuery.isSuccess && sources.isSuccess && (
              <Badge variant="outline" className="rounded-full border-gold/40 px-3 py-1 font-normal text-gold">
                {(sources.data?.length ?? 0) - pendingOptimization.length} optimized
              </Badge>
            )}
          </div>
        </div>

        {pendingOptimization.length > 0 && busy !== "optimize" && (
          <Alert className="mb-6 border-gold/40 bg-gold/5 [&>svg]:text-gold">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <AlertTitle className="font-serif text-lg font-normal">
              {pendingOptimization.length} photo{pendingOptimization.length === 1 ? " is" : "s are"} still served as full-size originals
            </AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-muted-foreground">
              <span>Camera originals are several megabytes each. Generate fast web versions — the originals stay untouched.</span>
              <Button type="button" size="sm" onClick={optimizeAll} disabled={busy !== null} className={goldBtn}>
                <Sparkles aria-hidden="true" /> Optimize now
              </Button>
            </AlertDescription>
          </Alert>
        )}

        <div className="mb-8 grid gap-3 md:grid-cols-2">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={cn(
              "relative flex flex-col justify-between gap-4 rounded-xl border border-dashed p-6 transition-colors",
              dragOver ? "border-gold bg-gold/5" : "border-border/60 hover:border-gold/60",
            )}
          >
            <label className="flex cursor-pointer items-center gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-gold/10 text-gold">
                {busy === "upload" ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Upload className="h-5 w-5" aria-hidden="true" />}
              </span>
              <span>
                <span className="block font-serif text-lg">{busy === "upload" ? "Uploading…" : "Upload images"}</span>
                <span className="block text-xs text-muted-foreground">Drop files here or click. JPG, PNG or WEBP — optimized automatically.</span>
              </span>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept="image/*"
                className="sr-only"
                disabled={busy !== null}
                onChange={(e) => void uploadFiles(e.target.files)}
                aria-label="Upload gallery images"
              />
            </label>
            <div className="flex items-center gap-3">
              <Label htmlFor="gallery-category" className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger id="gallery-category" className={cn(field, "max-w-[160px]")} aria-label="Category for new photos">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GALLERY_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{CATEGORY_LABEL[c]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <form
            className="flex flex-col gap-3 rounded-xl border border-border/60 p-6"
            onSubmit={(e) => {
              e.preventDefault();
              if (urlInput.trim()) addFromUrl.mutate(urlInput.trim());
            }}
          >
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-gold/10 text-gold" aria-hidden="true">
                <LinkIcon className="h-5 w-5" />
              </span>
              <span>
                <span className="block font-serif text-lg">Add from URL</span>
                <span className="block text-xs text-muted-foreground">Paste an image URL. Uses the category on the left.</span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="gallery-url-input" className="sr-only">Image URL</Label>
              <Input id="gallery-url-input" className={field} placeholder="https://…" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} />
              <Button type="submit" disabled={addFromUrl.isPending || !urlInput.trim()} className={cn(goldBtn, "h-9 px-4")}>
                {addFromUrl.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : "Add"}
              </Button>
            </div>
          </form>
        </div>

        {jobs.length > 0 && (
          <div className="mb-8 rounded-xl border border-border/60 bg-card p-5" aria-live="polite">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="uppercase tracking-[0.25em] text-muted-foreground">{busy === "optimize" || jobs.every((j) => !j.status.startsWith("up")) ? "Optimization" : "Upload"} progress</span>
              <span className="flex items-center gap-3">
                {busy === "optimize" && (
                  <Button type="button" variant="ghost" size="sm" onClick={stopOptimizing} className="h-7 px-2 text-[10px] uppercase tracking-[0.2em] text-muted-foreground hover:text-foreground">
                    <Square aria-hidden="true" /> Stop
                  </Button>
                )}
                <span className="tabular-nums text-gold">{done} / {jobs.length}</span>
              </span>
            </div>
            <Progress value={(done / jobs.length) * 100} className="h-1.5 bg-gold/15 [&>div]:bg-gold" />
            <ul className="mt-4 grid max-h-48 gap-1.5 overflow-y-auto text-xs sm:grid-cols-2">
              {jobs.map((j, i) => (
                <li key={i} className="flex items-center gap-2 truncate">
                  {j.status === "done" ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                    : j.status === "error" ? <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" aria-hidden="true" />
                    : j.status === "queued" ? <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-border" aria-hidden="true" />
                    : <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-gold" aria-hidden="true" />}
                  <span className="truncate">{j.name}</span>
                  <span className="ml-auto shrink-0 text-muted-foreground">{j.note ?? j.status}</span>
                </li>
              ))}
            </ul>
            {!busy && (
              <div className="mt-3 flex justify-end">
                <Button type="button" variant="ghost" size="sm" onClick={() => setJobs([])} className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">Dismiss</Button>
              </div>
            )}
          </div>
        )}

        {list.isPending ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[3/4] rounded-xl bg-gold/10" />)}
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/60 p-14 text-center">
            <h3 className="font-serif text-2xl">No gallery images yet</h3>
            <p className="mt-2 text-sm text-muted-foreground">Upload or add photos to build the public gallery.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
              {rows.map((r) => (
                <GalleryTile
                  key={r.id}
                  row={r}
                  image={resolved.get(r.id) ?? null}
                  mediaReady={mediaQuery.isSuccess}
                  optimizing={optimizing.has(r.id) || busy === "optimize"}
                  onPreview={() => openPreview(r.id)}
                  onOptimize={() => optimizeOne(r)}
                  onDelete={() => setPendingDelete(r)}
                  onSaved={refreshAll}
                />
              ))}
            </div>
            {hasNextPage && (
              <div ref={sentinel} className="mt-8 flex justify-center">
                <Button type="button" variant="outline" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}
                  className="rounded-full border-gold/50 bg-transparent px-8 text-[10px] uppercase tracking-[0.3em] text-gold hover:bg-gold hover:text-black">
                  {isFetchingNextPage ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                  Load more · {total - rows.length}
                </Button>
              </div>
            )}
          </>
        )}

        <StorageCheck urls={(sources.data ?? []).map((r) => r.image_url)} ready={sources.isSuccess} />

        <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
          <AlertDialogContent className="border-gold/30">
            <AlertDialogHeader>
              <AlertDialogTitle className="font-serif text-2xl font-normal">Delete this image?</AlertDialogTitle>
              <AlertDialogDescription>
                It will no longer appear in the public gallery. The original file is kept in storage. This action can't be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="text-xs uppercase tracking-[0.2em]">Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  if (pendingDelete) del.mutate(pendingDelete);
                }}
                disabled={del.isPending}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs uppercase tracking-[0.2em]"
              >
                {del.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null} Delete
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
                <a href={item.image.original} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-white hover:text-gold">
                  Open original <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.image.width ? <span className="tracking-normal text-white/50">{item.image.width}×{item.image.height}</span> : null}
                </a>
              )}
            />
          </Suspense>
        )}
      </div>
    </TooltipProvider>
  );
}

function GalleryTile({
  row,
  image,
  mediaReady,
  optimizing,
  onPreview,
  onOptimize,
  onDelete,
  onSaved,
}: {
  row: Row;
  image: ResolvedImage | null;
  mediaReady: boolean;
  optimizing: boolean;
  onPreview: () => void;
  onOptimize: () => void;
  onDelete: () => void;
  onSaved: () => void;
}) {
  const [alt, setAlt] = useState(row.alt ?? "");
  const [active, setActive] = useState(row.active);
  const [order, setOrder] = useState(row.sort_order);
  const [category, setCategory] = useState<string>(row.category ?? "yard");
  // Originals are multi-megabyte: only download one when the admin explicitly asks.
  const [showOriginal, setShowOriginal] = useState(false);
  const dirty = alt !== (row.alt ?? "") || active !== row.active || order !== row.sort_order || category !== (row.category ?? "yard");

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("gallery_images").update({ alt, active, sort_order: order, category }).eq("id", row.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Saved");
      onSaved();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const optimized = image?.optimized ?? false;
  const canOptimize = mediaReady && !optimized && mediaKey(row.image_url) !== null;

  return (
    <article className={cn("group overflow-hidden rounded-xl border bg-card transition-colors", active ? "border-border/60 hover:border-gold/40" : "border-dashed border-border/60 opacity-80")}>
      <div className="relative aspect-square overflow-hidden bg-secondary/40">
        {image && (optimized || showOriginal) ? (
          <button type="button" onClick={onPreview} aria-label={`Preview ${row.alt || "photo"}`} className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold">
            <OptimizedImage
              src={image}
              alt={row.alt ?? ""}
              sizes="(min-width: 1024px) 260px, (min-width: 768px) 30vw, 46vw"
              maxWidth={960}
              className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
            />
          </button>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-4 text-center">
            {mediaReady ? (
              <>
                <ImageOff className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                <span className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">Full-size original</span>
                <div className="flex flex-wrap justify-center gap-2">
                  {canOptimize && (
                    <Button type="button" size="sm" onClick={onOptimize} disabled={optimizing} className={cn(goldBtn, "h-7 px-3")}>
                      {optimizing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />} Optimize
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={() => setShowOriginal(true)} className="h-7 px-3 text-[10px] uppercase tracking-[0.2em]">
                    <Eye aria-hidden="true" /> Show
                  </Button>
                </div>
              </>
            ) : (
              <Skeleton className="h-full w-full bg-gold/10" />
            )}
          </div>
        )}

        <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-1">
          <Badge className="rounded-full border-white/15 bg-black/60 px-2 py-0.5 text-[9px] font-normal uppercase tracking-[0.3em] text-white backdrop-blur hover:bg-black/60">
            {CATEGORY_LABEL[row.category ?? ""] ?? row.category ?? "—"}
          </Badge>
          {!row.active && (
            <Badge className="rounded-full border-transparent bg-muted px-2 py-0.5 text-[9px] font-normal uppercase tracking-[0.2em] text-muted-foreground hover:bg-muted">Hidden</Badge>
          )}
        </div>

        <div className="absolute right-2 top-2 flex gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" size="icon" variant="ghost" onClick={onDelete} aria-label="Delete image" className={cn(iconBtn, "text-destructive hover:bg-destructive hover:text-white")}>
                <Trash2 aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent className="bg-popover text-popover-foreground border border-border/60">Delete</TooltipContent>
          </Tooltip>
        </div>

        {optimized && image?.width ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border border-gold/30 bg-black/60 px-2 py-0.5 text-[9px] uppercase tracking-[0.2em] text-gold backdrop-blur">
                <Sparkles className="h-3 w-3" aria-hidden="true" /> Web-ready
              </span>
            </TooltipTrigger>
            <TooltipContent className="bg-popover text-popover-foreground border border-border/60">
              Original {image.width}×{image.height}. Visitors receive resized WebP versions.
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>

      <div className="space-y-2 p-3">
        <Label htmlFor={`gallery-alt-${row.id}`} className="sr-only">Alt text</Label>
        <Input id={`gallery-alt-${row.id}`} className={cn(field, "h-8 text-xs")} placeholder="Alt text (describe the photo)" value={alt} onChange={(e) => setAlt(e.target.value)} />
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className={cn(field, "h-8 text-xs")} aria-label="Image category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GALLERY_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{CATEGORY_LABEL[c]}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Label htmlFor={`gallery-order-${row.id}`} className="sr-only">Sort order</Label>
          <Input id={`gallery-order-${row.id}`} className={cn(field, "h-8 text-xs")} type="number" placeholder="Order" value={order} onChange={(e) => setOrder(Number(e.target.value))} />
          <div className="flex items-center gap-1.5">
            <Switch id={`gallery-active-${row.id}`} checked={active} onCheckedChange={setActive} className="data-[state=checked]:bg-gold" />
            <Label htmlFor={`gallery-active-${row.id}`} className="text-[10px] uppercase tracking-widest">Active</Label>
          </div>
        </div>
        <Button
          type="button"
          onClick={() => save.mutate()}
          disabled={!dirty || save.isPending}
          className={cn(goldBtn, "h-8 w-full disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100")}
        >
          {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null} Save
        </Button>
      </div>
    </article>
  );
}

/**
 * Read-only report of original files in the gallery bucket that no gallery photo uses
 * (hidden photos included). Nothing is deleted here.
 */
function StorageCheck({ urls, ready }: { urls: string[]; ready: boolean }) {
  const [open, setOpen] = useState(false);
  const audit = useQuery({
    queryKey: ["gallery-storage-audit", urls.length],
    queryFn: () => findUnreferencedFiles(urls),
    enabled: open && ready,
    staleTime: 60_000,
  });
  const mb = (b: number) => `${(b / 1048576).toFixed(1)} MB`;
  async function view(name: string) {
    const { data, error } = await supabase.storage.from(GALLERY_BUCKET).createSignedUrl(name, 60 * 10);
    if (error || !data) {
      toast.error(error?.message ?? "Could not open file");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener");
  }
  const unused = audit.data?.unused ?? [];
  return (
    <details
      className="mt-10 rounded-xl border border-border/60 bg-card/60 p-5 [&_summary::-webkit-details-marker]:hidden"
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 text-sm">
        <HardDrive className="h-4 w-4 text-gold" aria-hidden="true" />
        <span className="font-serif text-lg">Storage check</span>
        <span className="text-xs text-muted-foreground">Original files that no gallery photo uses (read-only)</span>
      </summary>
      <div className="mt-4 text-sm">
        {audit.isFetching ? (
          <span className="inline-flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking storage…
          </span>
        ) : audit.error ? (
          <span className="text-destructive">{(audit.error as Error).message}</span>
        ) : audit.data ? (
          unused.length === 0 ? (
            <p className="text-muted-foreground">All {audit.data.total} original files are used by gallery photos.</p>
          ) : (
            <>
              <p className="mb-3 text-muted-foreground">
                {unused.length} of {audit.data.total} files ({mb(unused.reduce((a, f) => a + f.size, 0))}) are not used by any gallery photo, hidden ones included. They are kept —
                delete them in Supabase Storage only if you are sure they are not needed.
              </p>
              <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
                {unused.map((f) => (
                  <li key={f.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-xs">
                    <span className="font-mono">{f.name}</span>
                    <span className="text-muted-foreground">{mb(f.size)}</span>
                    {f.created && <span className="text-muted-foreground">{new Date(f.created).toLocaleDateString()}</span>}
                    {/\.(heic|heif)$/i.test(f.name) && (
                      <Badge variant="outline" className="border-gold/40 text-[9px] font-normal uppercase tracking-[0.2em] text-gold">
                        HEIC — not viewable in most browsers
                      </Badge>
                    )}
                    {f.duplicateOf && (
                      <Badge variant="outline" className="text-[9px] font-normal uppercase tracking-[0.2em]">
                        Same file as {f.duplicateOf}
                      </Badge>
                    )}
                    <Button type="button" variant="ghost" size="sm" onClick={() => view(f.name)} className="ml-auto h-7 px-2 text-[10px] uppercase tracking-[0.2em]">
                      <Eye aria-hidden="true" /> View
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )
        ) : null}
      </div>
    </details>
  );
}
