"use client";

import { useMemo, useState, useTransition } from "react";
import { Ban, Check, Loader2, MoreHorizontal, Pencil, RotateCcw, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormMessage } from "@/components/form-message";
import { UserAvatar } from "@/components/user-avatar";
import { formatDate } from "@/lib/time";
import type { AccountStatus, Profile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { approveUser, deleteUser, rejectUser, setUserDisabled, updateUser, type ActionResult } from "./actions";

const STATUS_BADGE: Record<AccountStatus, { label: string; className: string }> = {
  pending: { label: "بانتظار الموافقة", className: "border-amber-300 bg-amber-50 text-amber-800" },
  active: { label: "نشط", className: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  disabled: { label: "معطّل", className: "border-zinc-300 bg-zinc-100 text-zinc-600" },
};

const FILTERS: { value: AccountStatus | "all"; label: string }[] = [
  { value: "all", label: "الكل" },
  { value: "pending", label: "بانتظار الموافقة" },
  { value: "active", label: "نشط" },
  { value: "disabled", label: "معطّل" },
];

export function UsersTable({ users, meId }: { users: Profile[]; meId: string }) {
  const [filter, setFilter] = useState<AccountStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Profile | null>(null);
  const [deleting, setDeleting] = useState<Profile | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const run = (id: string, fn: () => Promise<ActionResult>) => {
    setBusyId(id);
    startTransition(async () => {
      const res = await fn();
      setBusyId(null);
      if (res.ok) toast.success(res.message);
      else toast.error(res.error);
    });
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users
      .filter((u) => filter === "all" || u.status === filter)
      .filter((u) => !q || u.full_name.toLowerCase().includes(q) || (u.email ?? "").toLowerCase().includes(q))
      .sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));
  }, [users, filter, query]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: users.length, pending: 0, active: 0, disabled: 0 };
    users.forEach((u) => c[u.status]++);
    return c;
  }, [users]);

  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-col gap-3 border-b p-4 md:flex-row md:items-center">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                filter === f.value ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
              )}
            >
              {f.label} <span className="ltr-nums text-xs opacity-75">{counts[f.value]}</span>
            </button>
          ))}
        </div>
        <div className="relative md:ms-auto md:w-64">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="بحث بالاسم أو الإيميل" className="ps-9" />
        </div>
      </div>
      <Table data-testid="users-table">
        <TableHeader>
          <TableRow>
            <TableHead>الاسم</TableHead>
            <TableHead>الإيميل</TableHead>
            <TableHead>الدور</TableHead>
            <TableHead>الحالة</TableHead>
            <TableHead>تاريخ التسجيل</TableHead>
            <TableHead className="text-end">إجراءات</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((u) => {
            const isMe = u.id === meId;
            const busy = busyId === u.id;
            return (
              <TableRow key={u.id} data-testid="user-row" data-email={u.email ?? ""} data-status={u.status}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <UserAvatar id={u.id} name={u.full_name} url={u.avatar_url} size="sm" />
                    <span className="font-medium">{u.full_name}</span>
                    {isMe && <Badge variant="secondary">أنت</Badge>}
                  </div>
                </TableCell>
                <TableCell dir="ltr" className="text-end text-muted-foreground">
                  {u.email}
                </TableCell>
                <TableCell>
                  {u.role === "admin" ? (
                    <span className="flex items-center gap-1 text-indigo-700 dark:text-indigo-400">
                      <ShieldCheck className="size-4" /> مدير
                    </span>
                  ) : (
                    "موظف"
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className={STATUS_BADGE[u.status].className}>
                    {STATUS_BADGE[u.status].label}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDate(u.created_at)}</TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    {busy && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                    {u.status === "pending" && (
                      <>
                        <Button
                          size="sm"
                          variant="success"
                          disabled={busy}
                          onClick={() => run(u.id, () => approveUser(u.id))}
                          data-testid="approve-user"
                        >
                          <Check /> موافقة
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => run(u.id, () => rejectUser(u.id))}
                          data-testid="reject-user"
                        >
                          <X /> رفض
                        </Button>
                      </>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="المزيد" disabled={busy} data-testid="user-actions">
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(u)} data-testid="edit-user">
                          <Pencil /> تعديل الاسم والدور
                        </DropdownMenuItem>
                        {!isMe && u.status === "active" && (
                          <DropdownMenuItem onSelect={() => run(u.id, () => setUserDisabled(u.id, true))} data-testid="disable-user">
                            <Ban /> تعطيل الحساب
                          </DropdownMenuItem>
                        )}
                        {!isMe && u.status === "disabled" && (
                          <DropdownMenuItem onSelect={() => run(u.id, () => setUserDisabled(u.id, false))} data-testid="enable-user">
                            <RotateCcw /> إعادة التفعيل
                          </DropdownMenuItem>
                        )}
                        {!isMe && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(u)} data-testid="delete-user">
                              <Trash2 /> حذف المستخدم
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
          {!rows.length && (
            <TableRow>
              <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                ما فيه مستخدمين
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <EditUserDialog user={editing} isMe={editing?.id === meId} onClose={() => setEditing(null)} />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف {deleting?.full_name}؟</AlertDialogTitle>
            <AlertDialogDescription>
              بيتم حذف الحساب وكل جلسات العمل والساعات المسجلة له نهائياً. هذا الإجراء ما يمكن التراجع عنه. إذا تبي
              تحتفظ بالسجلات، عطّل الحساب بدلاً من حذفه.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction
              data-testid="confirm-delete"
              onClick={() => {
                const u = deleting!;
                setDeleting(null);
                run(u.id, () => deleteUser(u.id));
              }}
            >
              حذف نهائي
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function EditUserDialog({ user, isMe, onClose }: { user: Profile | null; isMe: boolean; onClose: () => void }) {
  const [role, setRole] = useState<string>("employee");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [lastId, setLastId] = useState<string | null>(null);

  if (user && user.id !== lastId) {
    setLastId(user.id);
    setRole(user.role);
    setError(null);
  }

  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>تعديل المستخدم</DialogTitle>
        </DialogHeader>
        {user && (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get("full_name"));
              startTransition(async () => {
                const res = await updateUser({ id: user.id, full_name: name, role });
                if (!res.ok) return setError(res.error);
                toast.success(res.message);
                onClose();
              });
            }}
          >
            <FormMessage>{error}</FormMessage>
            <div className="grid gap-2">
              <Label htmlFor="edit-name">الاسم</Label>
              <Input id="edit-name" name="full_name" defaultValue={user.full_name} required maxLength={120} />
            </div>
            <div className="grid gap-2">
              <Label>الدور</Label>
              <Select value={role} onValueChange={setRole} disabled={isMe}>
                <SelectTrigger data-testid="edit-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="employee">موظف</SelectItem>
                  <SelectItem value="admin">مدير</SelectItem>
                </SelectContent>
              </Select>
              {isMe && <span className="text-xs text-muted-foreground">ما تقدر تغيّر دورك بنفسك</span>}
            </div>
            <DialogFooter>
              <Button type="submit" disabled={pending} data-testid="edit-user-save">
                {pending && <Loader2 className="animate-spin" />}
                حفظ
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
