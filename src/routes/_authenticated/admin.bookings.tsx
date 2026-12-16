import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DateRange as DayRange } from "react-day-picker";
import {
  ArrowUpDown,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Globe,
  Inbox,
  Loader2,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Phone,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { EmptyState, PageHeader, StatCard, StatusBadge } from "@/components/admin/kit";
import { fmtDate, fmtNumber, fmtRelative } from "@/lib/admin/format";
import {
  BOOKING_STATUSES,
  bookingsQuery,
  countByStatus,
  deleteBooking,
  experienceLabel,
  toCsv,
  updateBookingStatus,
  type Booking,
  type BookingStatus,
} from "@/lib/admin/bookings";
import { cn } from "@/lib/utils";

type Search = { status?: BookingStatus; booking?: string };

export const Route = createFileRoute("/_authenticated/admin/bookings")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    status: BOOKING_STATUSES.includes(s.status as BookingStatus)
      ? (s.status as BookingStatus)
      : undefined,
    booking: typeof s.booking === "string" ? s.booking : undefined,
  }),
  component: BookingsPage,
});

const PAGE = 20;
type Quick = "all" | "upcoming" | "past" | "7d" | "30d" | "90d";
const QUICK_LABEL: Record<Quick, string> = {
  all: "All dates",
  upcoming: "Upcoming visits",
  past: "Past visits",
  "7d": "Requested · last 7 days",
  "30d": "Requested · last 30 days",
  "90d": "Requested · last 90 days",
};
const LANG: Record<string, string> = {
  en: "English",
  ka: "Georgian",
  ru: "Russian",
  uk: "Ukrainian",
};
const STATUS_ACTION: Record<BookingStatus, string> = {
  confirmed: "Confirm booking",
  pending: "Mark as pending",
  cancelled: "Cancel booking",
};

function BookingsPage() {
  const { status, booking: openId } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const qc = useQueryClient();
  const { data, isPending, error } = useQuery(bookingsQuery);
  const all = useMemo(() => data ?? [], [data]);

  const [q, setQ] = useState("");
  const [quick, setQuick] = useState<Quick>("all");
  const [visitRange, setVisitRange] = useState<DayRange | undefined>();
  const [sort, setSort] = useState<{ key: "created_at" | "booking_date"; dir: 1 | -1 }>({
    key: "created_at",
    dir: -1,
  });
  const [page, setPage] = useState(0);
  const [pendingChange, setPendingChange] = useState<{
    booking: Booking;
    status: BookingStatus;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Booking | null>(null);
  useEffect(() => setPage(0), [status, q, quick, visitRange]);

  const today = new Date().toISOString().slice(0, 10);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const since =
      quick === "7d" || quick === "30d" || quick === "90d"
        ? Date.now() - Number.parseInt(quick) * 86400000
        : null;
    const vf = visitRange?.from ? visitRange.from.toLocaleDateString("en-CA") : null;
    const vt = visitRange?.from
      ? (visitRange.to ?? visitRange.from).toLocaleDateString("en-CA")
      : null;
    return all
      .filter((b) => !status || b.status === status)
      .filter(
        (b) =>
          !needle ||
          [b.name, b.email, b.phone, b.message, experienceLabel(b.experience)].some((v) =>
            v?.toLowerCase().includes(needle),
          ),
      )
      .filter((b) =>
        quick === "upcoming"
          ? b.booking_date >= today
          : quick === "past"
            ? b.booking_date < today
            : since
              ? new Date(b.created_at).getTime() >= since
              : true,
      )
      .filter((b) => !vf || (b.booking_date >= vf && b.booking_date <= vt!))
      .sort(
        (a, b) => (a[sort.key] < b[sort.key] ? -1 : a[sort.key] > b[sort.key] ? 1 : 0) * sort.dir,
      );
  }, [all, status, q, quick, visitRange, sort, today]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const shown = filtered.slice(page * PAGE, page * PAGE + PAGE);
  const counts = countByStatus(all);
  const thisWeek = all.filter(
    (b) =>
      b.status !== "cancelled" &&
      b.booking_date >= today &&
      b.booking_date <= new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  );
  const selected = all.find((b) => b.id === openId) ?? null;

  const refresh = () => {
    for (const key of ["admin-bookings", "admin-dashboard"])
      qc.invalidateQueries({ queryKey: [key] });
  };
  const change = useMutation({
    mutationFn: ({ id, status }: { id: string; status: BookingStatus }) =>
      updateBookingStatus(id, status),
    onSuccess: (res, v) => {
      toast.success(`Booking ${v.status}`, {
        description: res.emailed
          ? "The guest has been notified by e-mail."
          : "No e-mail was sent — booking e-mails are not set up. Contact the guest directly.",
      });
      setPendingChange(null);
      refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const del = useMutation({
    mutationFn: (id: string) => deleteBooking(id),
    onSuccess: () => {
      toast.success("Booking deleted");
      setPendingDelete(null);
      navigate({ search: (s: Search) => ({ ...s, booking: undefined }) });
      refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  function exportCsv() {
    const blob = new Blob([toCsv(filtered)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sabacho-bookings-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  const toggleSort = (key: "created_at" | "booking_date") =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: -1 }));
  const openBooking = (id?: string) => navigate({ search: (s: Search) => ({ ...s, booking: id }) });

  return (
    <>
      <PageHeader
        eyebrow="Bookings"
        title="Reservations"
        description="Every request made through the website booking form."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="border-border bg-card/60"
            onClick={exportCsv}
            disabled={filtered.length === 0}
          >
            <Download aria-hidden="true" /> Export CSV
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="All requests"
          icon={<Inbox />}
          value={fmtNumber(all.length)}
          loading={isPending}
        />
        <StatCard
          accent
          label="Pending"
          icon={<Clock />}
          value={fmtNumber(counts.pending)}
          loading={isPending}
          hint="Waiting for confirmation"
        />
        <StatCard
          label="Confirmed"
          icon={<Check />}
          value={fmtNumber(counts.confirmed)}
          loading={isPending}
          hint={
            all.length
              ? `${Math.round((counts.confirmed / all.length) * 100)}% of all requests`
              : undefined
          }
        />
        <StatCard
          label="Visits in the next 7 days"
          icon={<CalendarDays />}
          value={fmtNumber(thisWeek.length)}
          loading={isPending}
          hint={`${thisWeek.reduce((s, b) => s + b.guests, 0)} guests expected`}
        />
      </div>

      <div className="admin-rise mt-6 rounded-xl border border-border bg-card/80">
        <div className="flex flex-col gap-3 border-b border-border p-3 lg:flex-row lg:items-center">
          <Tabs
            value={status ?? "all"}
            onValueChange={(v) =>
              navigate({
                search: (s: Search) => ({
                  ...s,
                  status: v === "all" ? undefined : (v as BookingStatus),
                }),
              })
            }
          >
            <TabsList className="h-9 bg-muted/60">
              <TabsTrigger value="all" className="text-xs">
                All <span className="ml-1.5 text-muted-foreground">{all.length}</span>
              </TabsTrigger>
              {BOOKING_STATUSES.map((s) => (
                <TabsTrigger key={s} value={s} className="text-xs capitalize">
                  {s} <span className="ml-1.5 text-muted-foreground">{counts[s]}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="flex flex-1 flex-wrap items-center gap-2 lg:justify-end">
            <div className="relative min-w-56 flex-1 lg:max-w-72">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search guest, e-mail, phone…"
                className="h-9 border-border bg-background/40 pl-8 text-sm"
                aria-label="Search bookings"
              />
            </div>
            <Select value={quick} onValueChange={(v) => setQuick(v as Quick)}>
              <SelectTrigger
                className="h-9 w-[200px] border-border bg-background/40 text-sm"
                aria-label="Date filter"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(QUICK_LABEL) as Quick[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {QUICK_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "h-9 border-border bg-background/40",
                    visitRange?.from && "border-primary/40 text-primary",
                  )}
                >
                  <CalendarRange aria-hidden="true" />
                  {visitRange?.from
                    ? `${fmtDate(visitRange.from, { day: "numeric", month: "short" })} – ${fmtDate(visitRange.to ?? visitRange.from, { day: "numeric", month: "short" })}`
                    : "Visit date"}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-auto border-border p-2">
                <Calendar
                  mode="range"
                  numberOfMonths={2}
                  selected={visitRange}
                  onSelect={setVisitRange}
                  className="bg-transparent"
                />
                {visitRange?.from && (
                  <div className="flex justify-end border-t border-border pt-2">
                    <Button variant="ghost" size="sm" onClick={() => setVisitRange(undefined)}>
                      Clear
                    </Button>
                  </div>
                )}
              </PopoverContent>
            </Popover>
          </div>
        </div>

        {error ? (
          <p className="p-6 text-sm text-destructive">{(error as Error).message}</p>
        ) : isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-12 w-full bg-muted" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            className="m-4"
            icon={<Inbox />}
            title={all.length === 0 ? "No reservations yet" : "No bookings match these filters"}
            description={
              all.length === 0
                ? "Requests from the website booking form will appear here."
                : "Try another status, search or date filter."
            }
            action={
              all.length > 0 ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQ("");
                    setQuick("all");
                    setVisitRange(undefined);
                    navigate({ search: {} });
                  }}
                >
                  Reset filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="border-border hover:bg-transparent">
                    <TableHead className="pl-5 text-xs">Guest</TableHead>
                    <TableHead className="text-xs">
                      <button
                        type="button"
                        onClick={() => toggleSort("booking_date")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Visit <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </TableHead>
                    <TableHead className="text-xs">Experience</TableHead>
                    <TableHead className="text-right text-xs">Guests</TableHead>
                    <TableHead className="text-xs">
                      <button
                        type="button"
                        onClick={() => toggleSort("created_at")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Requested <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="w-10 pr-4" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((b) => (
                    <TableRow
                      key={b.id}
                      className="cursor-pointer border-border"
                      onClick={() => openBooking(b.id)}
                    >
                      <TableCell className="pl-5">
                        <div className="font-medium">{b.name}</div>
                        <div className="text-xs text-muted-foreground">{b.email}</div>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {fmtDate(b.booking_date)}
                        <div className="text-xs text-muted-foreground">
                          {b.booking_time ? b.booking_time.slice(0, 5) : "Any time"}
                        </div>
                      </TableCell>
                      <TableCell>{experienceLabel(b.experience)}</TableCell>
                      <TableCell className="text-right tabular-nums">{b.guests}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {fmtRelative(b.created_at)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={b.status} />
                      </TableCell>
                      <TableCell className="pr-4" onClick={(e) => e.stopPropagation()}>
                        <RowMenu
                          booking={b}
                          onStatus={(s) => setPendingChange({ booking: b, status: s })}
                          onDelete={() => setPendingDelete(b)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {/* Mobile cards */}
            <ul className="divide-y divide-border md:hidden">
              {shown.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => openBooking(b.id)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{b.name}</span>
                        <StatusBadge status={b.status} />
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {fmtDate(b.booking_date)} · {experienceLabel(b.experience)} · {b.guests}{" "}
                        guests
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
              <span>
                {page * PAGE + 1}–{Math.min(filtered.length, (page + 1) * PAGE)} of{" "}
                {filtered.length}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                  aria-label="Previous page"
                >
                  <ChevronLeft />
                </Button>
                <span className="tabular-nums">
                  {page + 1} / {pages}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={page >= pages - 1}
                  onClick={() => setPage((p) => p + 1)}
                  aria-label="Next page"
                >
                  <ChevronRight />
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      <BookingSheet
        booking={selected}
        onClose={() => openBooking(undefined)}
        onStatus={(s) => selected && setPendingChange({ booking: selected, status: s })}
        onDelete={() => selected && setPendingDelete(selected)}
      />

      <AlertDialog open={!!pendingChange} onOpenChange={(o) => !o && setPendingChange(null)}>
        <AlertDialogContent className="border-border bg-popover">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingChange ? STATUS_ACTION[pendingChange.status] : ""}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingChange?.booking.name} ·{" "}
              {pendingChange && fmtDate(pendingChange.booking.booking_date)}. If booking e-mails are
              set up, the guest is notified about this change.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep as is</AlertDialogCancel>
            <AlertDialogAction
              disabled={change.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (pendingChange)
                  change.mutate({ id: pendingChange.booking.id, status: pendingChange.status });
              }}
              className={cn(
                pendingChange?.status === "cancelled" &&
                  "bg-destructive text-destructive-foreground hover:bg-destructive/90",
              )}
            >
              {change.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {pendingChange ? STATUS_ACTION[pendingChange.status] : ""}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent className="border-border bg-popover">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this booking?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.name} · {pendingDelete && fmtDate(pendingDelete.booking_date)}. The
              request is removed permanently and cannot be restored. No e-mail is sent.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={del.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (pendingDelete) del.mutate(pendingDelete.id);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {del.isPending && <Loader2 className="animate-spin" aria-hidden="true" />} Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function RowMenu({
  booking,
  onStatus,
  onDelete,
}: {
  booking: Booking;
  onStatus: (s: BookingStatus) => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          aria-label={`Actions for ${booking.name}`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 border-border bg-popover">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Change status
        </DropdownMenuLabel>
        {BOOKING_STATUSES.filter((s) => s !== booking.status).map((s) => (
          <DropdownMenuItem key={s} onClick={() => onStatus(s)} className="capitalize">
            <StatusBadge status={s} className="border-0 bg-transparent px-0" />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BookingSheet({
  booking,
  onClose,
  onStatus,
  onDelete,
}: {
  booking: Booking | null;
  onClose: () => void;
  onStatus: (s: BookingStatus) => void;
  onDelete: () => void;
}) {
  const digits = booking?.phone?.replace(/[^\d+]/g, "").replace(/^\+/, "") ?? "";
  return (
    <Sheet open={!!booking} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto border-border bg-background sm:max-w-md">
        {booking && (
          <>
            <SheetHeader className="space-y-2 text-left">
              <StatusBadge status={booking.status} className="w-fit" />
              <SheetTitle className="text-xl">{booking.name}</SheetTitle>
              <SheetDescription>
                Requested {fmtRelative(booking.created_at)} ·{" "}
                {new Date(booking.created_at).toLocaleString("en-GB")}
              </SheetDescription>
            </SheetHeader>

            <div className="mt-5 grid grid-cols-3 gap-2">
              <Button asChild variant="outline" size="sm" className="border-border">
                <a href={`mailto:${booking.email}`}>
                  <Mail aria-hidden="true" /> E-mail
                </a>
              </Button>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="border-border"
                disabled={!booking.phone}
              >
                <a
                  href={booking.phone ? `tel:${booking.phone}` : undefined}
                  aria-disabled={!booking.phone}
                >
                  <Phone aria-hidden="true" /> Call
                </a>
              </Button>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="border-border"
                disabled={!digits}
              >
                <a
                  href={digits ? `https://wa.me/${digits}` : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={!digits}
                >
                  <MessageCircle aria-hidden="true" /> WhatsApp
                </a>
              </Button>
            </div>

            <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4 rounded-xl border border-border bg-card/70 p-4 text-sm">
              <Detail
                icon={<CalendarDays />}
                label="Visit date"
                value={fmtDate(booking.booking_date, {
                  weekday: "short",
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              />
              <Detail
                icon={<Clock />}
                label="Time"
                value={booking.booking_time ? booking.booking_time.slice(0, 5) : "Not specified"}
              />
              <Detail icon={<Users />} label="Guests" value={String(booking.guests)} />
              <Detail
                icon={<Inbox />}
                label="Experience"
                value={experienceLabel(booking.experience)}
              />
              <Detail icon={<Mail />} label="E-mail" value={booking.email} wide />
              <Detail icon={<Phone />} label="Phone" value={booking.phone ?? "—"} />
              <Detail
                icon={<Globe />}
                label="Language"
                value={LANG[booking.language ?? ""] ?? booking.language ?? "—"}
              />
            </dl>

            <div className="mt-4 rounded-xl border border-border bg-card/70 p-4">
              <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                Message
              </div>
              <p className="whitespace-pre-line text-sm text-foreground/90">
                {booking.message?.trim() || "No message."}
              </p>
            </div>

            <div className="mt-6">
              <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                Status — the guest is e-mailed on change
              </div>
              <div className="grid grid-cols-3 gap-2">
                {BOOKING_STATUSES.map((s) => (
                  <Button
                    key={s}
                    variant={booking.status === s ? "secondary" : "outline"}
                    size="sm"
                    disabled={booking.status === s}
                    onClick={() => onStatus(s)}
                    className="border-border capitalize"
                  >
                    {booking.status === s ? (
                      <Check aria-hidden="true" />
                    ) : s === "cancelled" ? (
                      <X aria-hidden="true" />
                    ) : null}
                    {s}
                  </Button>
                ))}
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={onDelete}
              className="mt-6 w-full text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 aria-hidden="true" /> Delete booking
            </Button>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Detail({
  icon,
  label,
  value,
  wide,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  wide?: boolean;
}) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <dt className="flex items-center gap-1.5 text-[11px] text-muted-foreground [&_svg]:h-3 [&_svg]:w-3">
        {icon}
        {label}
      </dt>
      <dd className="mt-0.5 truncate font-medium">{value}</dd>
    </div>
  );
}
