import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileCode,
  KeyRound,
  Printer,
  QrCode,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { BarcodeGraphic } from "@/components/barcode-preview";
import {
  BackHeader,
  GroupCard,
  IconTile,
  InlineAddButton,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  buildBarcodeSvgMarkup,
  downloadBarcodePng,
  downloadBarcodeSvg,
  normalizeAndValidateBarcode,
} from "@/lib/barcode";
import {
  buildStaffBadgePrintHtml,
  computeOvertimeRates,
  DEFAULT_OVERTIME_MULTIPLIER,
  formatExactPayCurrency,
  formatOvertimeMultiplierLabel,
  formatStaffOvertimeSummary,
  formatStaffPayAdjustmentSummary,
  normalizeEmployeeId,
  OVERTIME_MULTIPLIER_PRESETS,
  suggestNextEmployeeId,
  validateEmployeeId,
  type OvertimeRateMode,
} from "@/lib/employee-id";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore, type StaffMember } from "@/lib/shop-store";
import { generateRandomStaffPin, sanitizeStaffPinInput, validateStaffPin } from "@/lib/staff-pins";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/employees")({
  component: StaffPage,
});

const ROLES: StaffMember["role"][] = ["Cashier", "Manager", "Stock person", "Regular", "Owner"];

function StaffPage() {
  const { state, loading, addStaffMember, updateStaffMember, setStaffPin, formatPhp } =
    useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  // Add staff modal state
  const [openAdd, setOpenAdd] = useState(false);
  const [name, setName] = useState("");
  const [employeeCode, setEmployeeCode] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [dailyRate, setDailyRate] = useState("");
  const [overtimeMode, setOvertimeMode] = useState<OvertimeRateMode>("multiplier");
  const [overtimeMultiplier, setOvertimeMultiplier] = useState(String(DEFAULT_OVERTIME_MULTIPLIER));
  const [overtimeHourlyRate, setOvertimeHourlyRate] = useState("");
  const [defaultAddition, setDefaultAddition] = useState("");
  const [defaultDeduction, setDefaultDeduction] = useState("");
  const [defaultAdjustmentNote, setDefaultAdjustmentNote] = useState("");
  const [role, setRole] = useState<StaffMember["role"]>("Cashier");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);

  // Edit staff & PIN modal state
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmployeeCode, setEditEmployeeCode] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editDailyRate, setEditDailyRate] = useState("");
  const [editOvertimeMode, setEditOvertimeMode] = useState<OvertimeRateMode>("multiplier");
  const [editOvertimeMultiplier, setEditOvertimeMultiplier] = useState(
    String(DEFAULT_OVERTIME_MULTIPLIER),
  );
  const [editOvertimeHourlyRate, setEditOvertimeHourlyRate] = useState("");
  const [editDefaultAddition, setEditDefaultAddition] = useState("");
  const [editDefaultDeduction, setEditDefaultDeduction] = useState("");
  const [editDefaultAdjustmentNote, setEditDefaultAdjustmentNote] = useState("");
  const [editRole, setEditRole] = useState<StaffMember["role"]>("Cashier");
  const [editPin, setEditPin] = useState("");
  const [showEditPin, setShowEditPin] = useState(false);
  const [editBusy, setEditBusy] = useState(false);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Staff" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  function resetAddForm() {
    setName("");
    setEmployeeCode(suggestNextEmployeeId(state.staff.map((s) => s.employeeCode)));
    setPhone("");
    setEmail("");
    setDailyRate("");
    setOvertimeMode("multiplier");
    setOvertimeMultiplier(String(DEFAULT_OVERTIME_MULTIPLIER));
    setOvertimeHourlyRate("");
    setDefaultAddition("");
    setDefaultDeduction("");
    setDefaultAdjustmentNote("");
    setRole("Cashier");
    setPin("");
    setShowPin(false);
  }

  function openEditModal(member: StaffMember) {
    setEditingStaff(member);
    setEditName(member.name);
    setEditEmployeeCode(member.employeeCode || "");
    setEditPhone(member.phone || "");
    setEditEmail(member.email || "");
    setEditDailyRate(member.dailyRate ? String(member.dailyRate) : "");
    setEditOvertimeMode(member.overtimeMode ?? "multiplier");
    setEditOvertimeMultiplier(String(member.overtimeMultiplier ?? DEFAULT_OVERTIME_MULTIPLIER));
    setEditOvertimeHourlyRate(
      member.overtimeHourlyRate !== null && member.overtimeHourlyRate !== undefined
        ? String(member.overtimeHourlyRate)
        : "",
    );
    setEditDefaultAddition(member.defaultAddition > 0 ? String(member.defaultAddition) : "");
    setEditDefaultDeduction(member.defaultDeduction > 0 ? String(member.defaultDeduction) : "");
    setEditDefaultAdjustmentNote(member.defaultAdjustmentNote || "");
    setEditRole(member.role);
    setEditPin("");
    setShowEditPin(false);
  }

  async function printStaffBadge(entry: { name: string; role: string; employeeCode: string }) {
    const cleanCode = normalizeEmployeeId(entry.employeeCode);
    if (!cleanCode) {
      toast.error("Assign an Employee ID first to print a badge.");
      return;
    }
    const html = buildStaffBadgePrintHtml({
      shopName: state.shopName || "Daraven",
      entries: [{ name: entry.name, role: entry.role, employeeCode: cleanCode }],
    });
    const ok = await printHtmlDocument(html);
    if (!ok) {
      toast.error("Could not open print preview.");
    }
  }

  async function printAllBadges() {
    const badged = state.staff.filter((s) => Boolean(normalizeEmployeeId(s.employeeCode)));
    if (badged.length === 0) {
      toast.error("Assign at least one Employee ID first to print badges.");
      return;
    }
    const html = buildStaffBadgePrintHtml({
      shopName: state.shopName || "Daraven",
      entries: badged.map((s) => ({
        name: s.name,
        role: s.role,
        employeeCode: s.employeeCode,
      })),
    });
    const ok = await printHtmlDocument(html);
    if (!ok) {
      toast.error("Could not open print preview.");
    }
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!name.trim()) {
      toast.error("Please enter staff name.");
      return;
    }
    const cleanCode = normalizeEmployeeId(employeeCode);
    const idErr = validateEmployeeId(cleanCode, state.staff);
    if (idErr) {
      toast.error(idErr);
      return;
    }
    const cleanPin = sanitizeStaffPinInput(pin);
    if (cleanPin) {
      const pinErr = validateStaffPin(cleanPin, { required: true });
      if (pinErr) {
        toast.error(pinErr);
        return;
      }
    }
    const parsedMultiplier =
      overtimeMultiplier.trim() === "" ? DEFAULT_OVERTIME_MULTIPLIER : Number(overtimeMultiplier);
    if (
      overtimeMode === "multiplier" &&
      (!Number.isFinite(parsedMultiplier) || parsedMultiplier < 0)
    ) {
      toast.error("Enter a valid overtime multiplier (0 or higher).");
      return;
    }
    const parsedFixedHourly = overtimeHourlyRate.trim() === "" ? NaN : Number(overtimeHourlyRate);
    if (
      overtimeMode === "fixed_hourly" &&
      (!Number.isFinite(parsedFixedHourly) || parsedFixedHourly < 0)
    ) {
      toast.error("Enter a valid fixed overtime hourly rate.");
      return;
    }
    const parsedDefaultAddition = defaultAddition.trim() === "" ? 0 : Number(defaultAddition);
    const parsedDefaultDeduction = defaultDeduction.trim() === "" ? 0 : Number(defaultDeduction);
    if (
      !Number.isFinite(parsedDefaultAddition) ||
      parsedDefaultAddition < 0 ||
      !Number.isFinite(parsedDefaultDeduction) ||
      parsedDefaultDeduction < 0
    ) {
      toast.error("Enter valid recurring addition and deduction amounts (0 or higher).");
      return;
    }

    setBusy(true);
    try {
      await addStaffMember({
        name: name.trim(),
        employeeCode: cleanCode,
        role,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        dailyRate: Math.max(0, Number(dailyRate) || 0),
        overtimeMode,
        overtimeMultiplier: parsedMultiplier,
        overtimeHourlyRate:
          overtimeMode === "fixed_hourly"
            ? parsedFixedHourly
            : Number.isFinite(parsedFixedHourly) && parsedFixedHourly >= 0
              ? parsedFixedHourly
              : null,
        defaultAddition: parsedDefaultAddition,
        defaultDeduction: parsedDefaultDeduction,
        defaultAdjustmentNote: defaultAdjustmentNote.trim() || null,
        ...(cleanPin ? { pin: cleanPin } : {}),
      });
      toast.success(
        cleanPin
          ? `Added ${name.trim()} (${role})${cleanCode ? ` · ${cleanCode}` : ""} with dedicated PIN`
          : `Added ${name.trim()} (${role})${cleanCode ? ` · ${cleanCode}` : ""}`,
      );
      resetAddForm();
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add staff member.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStaff) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!editName.trim()) {
      toast.error("Please enter staff name.");
      return;
    }
    const cleanCode = normalizeEmployeeId(editEmployeeCode);
    const idErr = validateEmployeeId(cleanCode, state.staff, editingStaff.id);
    if (idErr) {
      toast.error(idErr);
      return;
    }
    const cleanPin = sanitizeStaffPinInput(editPin);
    if (cleanPin) {
      const pinErr = validateStaffPin(cleanPin, { required: true });
      if (pinErr) {
        toast.error(pinErr);
        return;
      }
    }
    const parsedEditMultiplier =
      editOvertimeMultiplier.trim() === ""
        ? DEFAULT_OVERTIME_MULTIPLIER
        : Number(editOvertimeMultiplier);
    if (
      editOvertimeMode === "multiplier" &&
      (!Number.isFinite(parsedEditMultiplier) || parsedEditMultiplier < 0)
    ) {
      toast.error("Enter a valid overtime multiplier (0 or higher).");
      return;
    }
    const parsedEditFixedHourly =
      editOvertimeHourlyRate.trim() === "" ? NaN : Number(editOvertimeHourlyRate);
    if (
      editOvertimeMode === "fixed_hourly" &&
      (!Number.isFinite(parsedEditFixedHourly) || parsedEditFixedHourly < 0)
    ) {
      toast.error("Enter a valid fixed overtime hourly rate.");
      return;
    }
    const parsedEditDefaultAddition =
      editDefaultAddition.trim() === "" ? 0 : Number(editDefaultAddition);
    const parsedEditDefaultDeduction =
      editDefaultDeduction.trim() === "" ? 0 : Number(editDefaultDeduction);
    if (
      !Number.isFinite(parsedEditDefaultAddition) ||
      parsedEditDefaultAddition < 0 ||
      !Number.isFinite(parsedEditDefaultDeduction) ||
      parsedEditDefaultDeduction < 0
    ) {
      toast.error("Enter valid recurring addition and deduction amounts (0 or higher).");
      return;
    }

    setEditBusy(true);
    try {
      await updateStaffMember({
        id: editingStaff.id,
        name: editName.trim(),
        employeeCode: cleanCode,
        role: editRole,
        phone: editPhone.trim() || undefined,
        email: editEmail.trim() || undefined,
        dailyRate: Math.max(0, Number(editDailyRate) || 0),
        overtimeMode: editOvertimeMode,
        overtimeMultiplier: parsedEditMultiplier,
        overtimeHourlyRate:
          editOvertimeMode === "fixed_hourly"
            ? parsedEditFixedHourly
            : Number.isFinite(parsedEditFixedHourly) && parsedEditFixedHourly >= 0
              ? parsedEditFixedHourly
              : null,
        defaultAddition: parsedEditDefaultAddition,
        defaultDeduction: parsedEditDefaultDeduction,
        defaultAdjustmentNote: editDefaultAdjustmentNote.trim() || null,
        ...(cleanPin ? { pin: cleanPin } : {}),
      });
      toast.success(
        cleanPin ? `Updated ${editName.trim()} and saved new PIN` : `Updated ${editName.trim()}`,
      );
      setEditingStaff(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update staff member.");
    } finally {
      setEditBusy(false);
    }
  }

  async function handleClearPin() {
    if (!editingStaff) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setEditBusy(true);
    try {
      await setStaffPin({ employeeId: editingStaff.id, pin: null });
      toast.success(`Removed PIN for ${editingStaff.name}`);
      setEditingStaff((prev) => (prev ? { ...prev, hasPin: false } : null));
      setEditPin("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove PIN.");
    } finally {
      setEditBusy(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Staff"
        backTo="/more"
        right={
          <div className="flex flex-wrap items-center gap-2">
            {state.staff.some((s) => Boolean(normalizeEmployeeId(s.employeeCode))) && (
              <button
                type="button"
                onClick={() => void printAllBadges()}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
              >
                <Printer className="size-3.5 text-primary" />
                Print badges
              </button>
            )}
            <Link
              to="/time-clock"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-secondary px-3.5 text-xs font-semibold text-primary dark:text-blue-300"
            >
              <QrCode className="size-3.5" />
              Time clock
            </Link>
            <Link
              to="/attendance"
              className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full bg-secondary px-3.5 text-xs font-semibold text-primary dark:text-blue-300"
            >
              Time &amp; pay
            </Link>
            <InlineAddButton
              label="Add staff"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => {
                resetAddForm();
                setOpenAdd(true);
              }}
            />
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add or edit staff members" />

      {state.staff.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <h2 className="font-display text-lg font-bold text-foreground">No staff members yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
            Add team members with an Employee ID number and 4–6 digit PIN for barcode clock-ins,
            staff sign-in, and POS overrides.
          </p>
          <div className="mt-5 flex justify-center">
            <PrimaryButton
              inline
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => {
                resetAddForm();
                setOpenAdd(true);
              }}
            >
              Add staff
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <GroupCard>
          <div className="border-b border-divider px-4 py-2.5 text-xs font-semibold text-muted-foreground">
            Tap any staff member to edit details, Employee ID barcode, or dedicated PIN
          </div>
          {state.staff.map((st, idx) => {
            const initials = st.name
              .split(" ")
              .slice(0, 2)
              .map((w) => w[0])
              .join("")
              .toUpperCase();
            return (
              <div
                key={st.id}
                className="flex w-full min-w-0 max-w-full items-center border-b border-divider last:border-b-0"
              >
                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={isReadOnly ? undefined : () => openEditModal(st)}
                  className={cn(
                    "flex min-w-0 flex-1 items-center justify-between gap-3 py-3.5 pl-4 text-left sm:pl-5",
                    st.employeeCode ? "pr-2.5" : "pr-4 sm:pr-5",
                    !isReadOnly
                      ? "cursor-pointer hover:bg-muted/50 active:bg-muted"
                      : "cursor-default opacity-80",
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-3.5">
                    <IconTile tone={idx % 2 === 0 ? "blue" : "green"} rounded="full">
                      {initials || "ST"}
                    </IconTile>
                    <div className="min-w-0 flex-1">
                      <span className="block break-words text-[15px] font-bold leading-snug text-foreground">
                        {st.name}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-medium text-muted-foreground">
                        <span>{st.role}</span>
                        {st.employeeCode ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-semibold tabular-nums text-foreground">
                              ID {st.employeeCode}
                            </span>
                          </>
                        ) : null}
                        {st.phone ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{st.phone}</span>
                          </>
                        ) : null}
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatPhp(st.dailyRate)}/day</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatStaffOvertimeSummary(st, state.currency || "₱")}
                        </span>
                        {(() => {
                          const recurringSummary = formatStaffPayAdjustmentSummary(
                            st,
                            state.currency || "₱",
                          );
                          return recurringSummary ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{recurringSummary}</span>
                            </>
                          ) : null;
                        })()}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center justify-end gap-2 text-right">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                        st.hasPin
                          ? "bg-primary/10 text-primary dark:text-blue-300"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      <KeyRound className="size-3" />
                      {st.hasPin ? "PIN set" : "No PIN"}
                    </span>
                    <StatusPill tone={st.status === "On shift" ? "green" : "slate"}>
                      {st.invitePending ? "Invited" : st.status}
                    </StatusPill>
                    {!isReadOnly && (
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    )}
                  </div>
                </button>
                {st.employeeCode && (
                  <div className="flex shrink-0 items-center py-2 pr-4 pl-1 sm:pr-5">
                    <button
                      type="button"
                      title={`Print ID badge for ${st.name}`}
                      aria-label={`Print ID badge for ${st.name}`}
                      onClick={() =>
                        void printStaffBadge({
                          name: st.name,
                          role: st.role,
                          employeeCode: st.employeeCode,
                        })
                      }
                      className="grid size-8 cursor-pointer place-items-center rounded-lg border border-border bg-card text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    >
                      <Printer className="size-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </GroupCard>
      )}

      {/* Add staff */}
      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">Add staff</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleAddStaff} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="add-staff-employee-id"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Employee ID number (for Time-in &amp; barcode badge)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setEmployeeCode(
                          suggestNextEmployeeId(state.staff.map((s) => s.employeeCode)),
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                    >
                      <Sparkles className="size-3" />
                      Auto
                    </button>
                  </div>
                  <input
                    id="add-staff-employee-id"
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value)}
                    placeholder="EMP-0001"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 font-mono text-sm font-bold tracking-wide tabular-nums text-foreground"
                  />
                  <StaffEmployeeIdBadgePreview
                    employeeCode={employeeCode}
                    staffName={name || "New staff"}
                    role={role}
                    existingStaff={state.staff}
                    onPrint={() =>
                      void printStaffBadge({
                        name: name.trim() || "New staff",
                        role,
                        employeeCode,
                      })
                    }
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Phone</label>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Mobile number"
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Daily rate ({state.currency || "₱"})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={dailyRate}
                      onChange={(e) => setDailyRate(e.target.value)}
                      placeholder="0"
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                </div>
                <OvertimeRateControl
                  idPrefix="add-staff-ot"
                  currency={state.currency || "₱"}
                  dailyRate={dailyRate}
                  mode={overtimeMode}
                  multiplier={overtimeMultiplier}
                  hourlyRate={overtimeHourlyRate}
                  onModeChange={setOvertimeMode}
                  onMultiplierChange={setOvertimeMultiplier}
                  onHourlyRateChange={setOvertimeHourlyRate}
                />
                <RecurringPayDefaultsControl
                  idPrefix="add-staff-pay"
                  currency={state.currency || "₱"}
                  addition={defaultAddition}
                  deduction={defaultDeduction}
                  note={defaultAdjustmentNote}
                  onAdditionChange={setDefaultAddition}
                  onDeductionChange={setDefaultDeduction}
                  onNoteChange={setDefaultAdjustmentNote}
                />
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Work email (enables /auth/staff login)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Role</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    {ROLES.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRole(r)}
                        className={cn(
                          "h-10 rounded-xl text-xs font-semibold",
                          role === r
                            ? "bg-pill-active text-pill-active-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="add-staff-pin"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Dedicated PIN (optional · 4–6 digits)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPin(generateRandomStaffPin(4));
                        setShowPin(true);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                    >
                      <Sparkles className="size-3" />
                      Generate
                    </button>
                  </div>
                  <div className="relative mt-1">
                    <input
                      id="add-staff-pin"
                      type={showPin ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={6}
                      value={pin}
                      onChange={(e) => setPin(sanitizeStaffPinInput(e.target.value))}
                      placeholder="4 to 6 digit passcode"
                      className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 pr-11 text-sm font-bold tracking-[0.2em] tabular-nums text-foreground placeholder:tracking-normal placeholder:font-normal"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      aria-label={showPin ? "Hide PIN" : "Show PIN"}
                      className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {showPin ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Unique per team member. Used for{" "}
                    {role === "Regular"
                      ? "personal Time Clock access only."
                      : role === "Owner" || role === "Manager"
                        ? "shift clock-in, POS cashier switch, and manager approvals."
                        : "shift clock-in, POS cashier switch, and counter access."}
                  </p>
                </div>
              </GroupCard>
              <PrimaryButton
                type="submit"
                disabled={busy || isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {busy ? "Saving..." : "Save staff member"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}

      {/* Edit staff & manage dedicated PIN */}
      {editingStaff && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-foreground">
                  Edit staff &amp; PIN
                </h2>
                <p className="text-xs text-muted-foreground">{editingStaff.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Name</label>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Full name"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="edit-staff-employee-id"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Employee ID number (for Time-in &amp; barcode badge)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setEditEmployeeCode(
                          suggestNextEmployeeId(
                            state.staff
                              .filter((s) => s.id !== editingStaff.id)
                              .map((s) => s.employeeCode),
                          ),
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                    >
                      <Sparkles className="size-3" />
                      Auto
                    </button>
                  </div>
                  <input
                    id="edit-staff-employee-id"
                    value={editEmployeeCode}
                    onChange={(e) => setEditEmployeeCode(e.target.value)}
                    placeholder="EMP-0001"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 font-mono text-sm font-bold tracking-wide tabular-nums text-foreground"
                  />
                  <StaffEmployeeIdBadgePreview
                    employeeCode={editEmployeeCode}
                    staffName={editName || editingStaff.name}
                    role={editRole}
                    existingStaff={state.staff}
                    currentEmployeeId={editingStaff.id}
                    onPrint={() =>
                      void printStaffBadge({
                        name: editName.trim() || editingStaff.name,
                        role: editRole,
                        employeeCode: editEmployeeCode,
                      })
                    }
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Phone</label>
                    <input
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="Mobile number"
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Daily rate ({state.currency || "₱"})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={editDailyRate}
                      onChange={(e) => setEditDailyRate(e.target.value)}
                      placeholder="0"
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                </div>
                <OvertimeRateControl
                  idPrefix="edit-staff-ot"
                  currency={state.currency || "₱"}
                  dailyRate={editDailyRate}
                  mode={editOvertimeMode}
                  multiplier={editOvertimeMultiplier}
                  hourlyRate={editOvertimeHourlyRate}
                  onModeChange={setEditOvertimeMode}
                  onMultiplierChange={setEditOvertimeMultiplier}
                  onHourlyRateChange={setEditOvertimeHourlyRate}
                />
                <RecurringPayDefaultsControl
                  idPrefix="edit-staff-pay"
                  currency={state.currency || "₱"}
                  addition={editDefaultAddition}
                  deduction={editDefaultDeduction}
                  note={editDefaultAdjustmentNote}
                  onAdditionChange={setEditDefaultAddition}
                  onDeductionChange={setEditDefaultDeduction}
                  onNoteChange={setEditDefaultAdjustmentNote}
                />
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Work email (enables /auth/staff login)
                  </label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Role</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    {ROLES.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setEditRole(r)}
                        className={cn(
                          "h-10 rounded-xl text-xs font-semibold",
                          editRole === r
                            ? "bg-pill-active text-pill-active-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="border-t border-divider pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <label
                        htmlFor="edit-staff-pin"
                        className="text-xs font-semibold text-muted-foreground"
                      >
                        {editingStaff.hasPin ? "Replace dedicated PIN" : "Assign dedicated PIN"}
                      </label>
                      <span className="block text-[11px] text-muted-foreground">
                        {editingStaff.hasPin
                          ? "PIN is active (hidden). Enter 4–6 digits to change."
                          : "No PIN configured yet. Enter 4–6 digits."}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditPin(generateRandomStaffPin(4));
                        setShowEditPin(true);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                    >
                      <Sparkles className="size-3" />
                      Generate
                    </button>
                  </div>
                  <div className="relative mt-2">
                    <input
                      id="edit-staff-pin"
                      type={showEditPin ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={6}
                      value={editPin}
                      onChange={(e) => setEditPin(sanitizeStaffPinInput(e.target.value))}
                      placeholder={
                        editingStaff.hasPin
                          ? "Leave blank to keep current PIN"
                          : "4 to 6 digit passcode"
                      }
                      className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 pr-11 text-sm font-bold tracking-[0.2em] tabular-nums text-foreground placeholder:tracking-normal placeholder:font-normal"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPin((v) => !v)}
                      aria-label={showEditPin ? "Hide PIN" : "Show PIN"}
                      className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {showEditPin ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  {editingStaff.hasPin && (
                    <button
                      type="button"
                      disabled={editBusy || isReadOnly}
                      onClick={() => void handleClearPin()}
                      className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-destructive hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                      Remove dedicated PIN
                    </button>
                  )}
                </div>
              </GroupCard>
              <PrimaryButton
                type="submit"
                disabled={editBusy || isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {editBusy ? "Saving..." : "Save changes"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}

function StaffEmployeeIdBadgePreview({
  employeeCode,
  staffName,
  role,
  existingStaff,
  currentEmployeeId,
  onPrint,
}: {
  employeeCode: string;
  staffName: string;
  role: string;
  existingStaff: ReadonlyArray<{ id: string; employeeCode?: string | null }>;
  currentEmployeeId?: string;
  onPrint: () => void;
}) {
  const cleanCode = normalizeEmployeeId(employeeCode);
  if (!cleanCode) return null;

  const uniquenessErr = validateEmployeeId(cleanCode, existingStaff, currentEmployeeId);
  const barcodeCheck = normalizeAndValidateBarcode("code128", cleanCode);

  if (uniquenessErr) {
    return (
      <span className="mt-1.5 block text-xs font-semibold text-destructive">{uniquenessErr}</span>
    );
  }
  if (!barcodeCheck.valid) {
    return (
      <span className="mt-1.5 block text-xs font-semibold text-destructive">
        {barcodeCheck.error}
      </span>
    );
  }

  async function handleDownloadPng() {
    const rendered = buildBarcodeSvgMarkup({
      format: "code128",
      value: barcodeCheck.value,
    });
    if (!rendered) return;
    try {
      await downloadBarcodePng(rendered.svg, `${staffName}-${barcodeCheck.value}`);
      toast.success("Badge barcode PNG downloaded.");
    } catch {
      toast.error("Could not export PNG.");
    }
  }

  function handleDownloadSvg() {
    const rendered = buildBarcodeSvgMarkup({
      format: "code128",
      value: barcodeCheck.value,
    });
    if (!rendered) return;
    downloadBarcodeSvg(rendered.svg, `${staffName}-${barcodeCheck.value}`);
    toast.success("Badge barcode SVG downloaded.");
  }

  return (
    <div className="mt-2.5 flex flex-col gap-2.5 rounded-xl border border-border/80 bg-muted/35 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col items-start gap-1">
        <span className="text-[11px] font-semibold text-muted-foreground">
          ID badge preview · {role}
        </span>
        <div className="rounded-lg bg-white p-1.5 ring-1 ring-border/50">
          <BarcodeGraphic format="code128" value={barcodeCheck.value} compact />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={handleDownloadSvg}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-foreground transition hover:bg-muted"
        >
          <FileCode className="size-3.5 text-primary" />
          SVG
        </button>
        <button
          type="button"
          onClick={() => void handleDownloadPng()}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-foreground transition hover:bg-muted"
        >
          <Download className="size-3.5 text-primary" />
          PNG
        </button>
        <button
          type="button"
          onClick={onPrint}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-bold text-primary-foreground transition hover:bg-primary/90"
        >
          <Printer className="size-3.5" />
          Print badge
        </button>
      </div>
    </div>
  );
}

function OvertimeRateControl({
  idPrefix,
  currency,
  dailyRate,
  mode,
  multiplier,
  hourlyRate,
  onModeChange,
  onMultiplierChange,
  onHourlyRateChange,
}: {
  idPrefix: string;
  currency: string;
  dailyRate: string;
  mode: OvertimeRateMode;
  multiplier: string;
  hourlyRate: string;
  onModeChange: (next: OvertimeRateMode) => void;
  onMultiplierChange: (next: string) => void;
  onHourlyRateChange: (next: string) => void;
}) {
  const numericDaily = Math.max(0, Number(dailyRate) || 0);
  const numericMultiplier =
    multiplier.trim() === "" ? DEFAULT_OVERTIME_MULTIPLIER : Math.max(0, Number(multiplier) || 0);
  const numericHourly = hourlyRate.trim() === "" ? 0 : Math.max(0, Number(hourlyRate) || 0);
  const preview = computeOvertimeRates({
    dailyRate: numericDaily,
    overtimeMode: mode,
    overtimeMultiplier: numericMultiplier,
    overtimeHourlyRate: mode === "fixed_hourly" ? numericHourly : null,
  });

  return (
    <div className="space-y-2 border-t border-divider pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-semibold text-muted-foreground">Overtime rate</label>
        <div
          role="group"
          aria-label="Overtime rate mode"
          className="inline-grid grid-cols-2 rounded-lg border border-border bg-muted/60 p-0.5 text-[11px] font-semibold"
        >
          <button
            type="button"
            onClick={() => onModeChange("multiplier")}
            className={cn(
              "rounded-md px-2.5 py-1 transition-colors",
              mode === "multiplier"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Multiplier
          </button>
          <button
            type="button"
            onClick={() => onModeChange("fixed_hourly")}
            className={cn(
              "rounded-md px-2.5 py-1 transition-colors",
              mode === "fixed_hourly"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Fixed hourly
          </button>
        </div>
      </div>

      {mode === "multiplier" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-28 shrink-0">
              <input
                id={`${idPrefix}-multiplier`}
                type="number"
                min={0}
                step="any"
                value={multiplier}
                onChange={(e) => onMultiplierChange(e.target.value)}
                placeholder={String(DEFAULT_OVERTIME_MULTIPLIER)}
                className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 pr-7 font-mono text-sm font-bold tabular-nums text-foreground"
              />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                ×
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {OVERTIME_MULTIPLIER_PRESETS.map((preset) => {
                const active = Math.abs(numericMultiplier - preset) < 0.001;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onMultiplierChange(String(preset))}
                    className={cn(
                      "h-8 rounded-lg border px-2 font-mono text-xs font-semibold tabular-nums transition-colors",
                      active
                        ? "border-primary bg-primary/10 text-primary dark:text-blue-300"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {formatOvertimeMultiplierLabel(preset)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div>
          <input
            id={`${idPrefix}-hourly`}
            type="number"
            min={0}
            step="any"
            value={hourlyRate}
            onChange={(e) => onHourlyRateChange(e.target.value)}
            placeholder={`Fixed ${currency}/hour rate`}
            className="h-10 w-full rounded-xl border border-border bg-input-bg px-3.5 font-mono text-sm font-bold tabular-nums text-foreground"
          />
        </div>
      )}

      <p className="text-[11px] text-muted-foreground tabular-nums">
        Base {formatExactPayCurrency(preview.hourlyRate, currency)}/hr · OT{" "}
        <span className="font-mono font-semibold text-foreground">
          {formatExactPayCurrency(preview.overtimeHourlyRate, currency)}/hr
        </span>{" "}
        ({formatExactPayCurrency(preview.overtimePerMinuteRate, currency)}/min) after 8h/day
      </p>
    </div>
  );
}

function RecurringPayDefaultsControl({
  idPrefix,
  currency,
  addition,
  deduction,
  note,
  onAdditionChange,
  onDeductionChange,
  onNoteChange,
}: {
  idPrefix: string;
  currency: string;
  addition: string;
  deduction: string;
  note: string;
  onAdditionChange: (next: string) => void;
  onDeductionChange: (next: string) => void;
  onNoteChange: (next: string) => void;
}) {
  return (
    <div className="space-y-2 border-t border-divider pt-3">
      <div>
        <span className="text-xs font-semibold text-muted-foreground">
          Recurring payslip defaults (optional)
        </span>
        <span className="block text-[11px] text-muted-foreground">
          Applied automatically to each payslip period unless overridden
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${idPrefix}-add`}
            className="text-xs font-semibold text-muted-foreground"
          >
            Default addition ({currency})
          </label>
          <input
            id={`${idPrefix}-add`}
            type="number"
            min={0}
            step="any"
            value={addition}
            onChange={(e) => onAdditionChange(e.target.value)}
            placeholder="0.00"
            className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-sm font-bold tabular-nums text-foreground"
          />
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-ded`}
            className="text-xs font-semibold text-muted-foreground"
          >
            Default deduction ({currency})
          </label>
          <input
            id={`${idPrefix}-ded`}
            type="number"
            min={0}
            step="any"
            value={deduction}
            onChange={(e) => onDeductionChange(e.target.value)}
            placeholder="0.00"
            className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-sm font-bold tabular-nums text-foreground"
          />
        </div>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-note`} className="text-xs font-semibold text-muted-foreground">
          Default adjustment note
        </label>
        <input
          id={`${idPrefix}-note`}
          type="text"
          maxLength={200}
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          placeholder="e.g. Meal allowance / Cash advance"
          className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
        />
      </div>
    </div>
  );
}
