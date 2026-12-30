import { describe, expect, it } from "vitest";

import { routeFeature } from "./billing";
import {
  canAccessRoute,
  canAdjustPayslipPay,
  canAdjustShiftOvertime,
  canApprovePurchaseOrders,
  canConfirmPayrollPayout,
  canManageTimeClockShifts,
  canViewTimeHistoryAndPayslips,
} from "./permissions";

describe("route RBAC permissions", () => {
  it("denies unknown routes by default (fail-closed)", () => {
    expect(canAccessRoute("owner", "/nonexistent-admin-tool")).toBe(false);
    expect(canAccessRoute("admin", "/internal/debug")).toBe(false);
    expect(canAccessRoute(null, "/dashboard")).toBe(false);
  });

  it("enforces role boundaries on restock, wastage, and product detail routes", () => {
    expect(canAccessRoute("warehouse_staff", "/restock")).toBe(true);
    expect(canAccessRoute("warehouse_staff", "/wastage")).toBe(true);
    expect(canAccessRoute("inventory_staff", "/products/prod-123")).toBe(true);
    expect(canAccessRoute("inventory_staff", "/inventory/master-data")).toBe(true);

    expect(canAccessRoute("hr", "/restock")).toBe(false);
    expect(canAccessRoute("hr", "/wastage")).toBe(false);
    expect(canAccessRoute("hr", "/products/prod-123")).toBe(false);
    expect(canAccessRoute("employee", "/wastage")).toBe(false);
    expect(canAccessRoute("employee", "/ar-aging")).toBe(false);
  });

  it("locks billing, upgrade, audit logs, and platform billing strictly", () => {
    expect(canAccessRoute("owner", "/billing")).toBe(true);
    expect(canAccessRoute("admin", "/upgrade")).toBe(true);
    expect(canAccessRoute("auditor", "/audit-logs")).toBe(true);

    expect(canAccessRoute("manager", "/billing")).toBe(false);
    expect(canAccessRoute("accountant", "/upgrade")).toBe(false);
    expect(canAccessRoute("cashier", "/upgrade")).toBe(false);
    expect(canAccessRoute("manager", "/audit-logs")).toBe(false);
    expect(canAccessRoute("cashier", "/platform-billing")).toBe(false);
  });

  it("gates AR aging and nested routes under subscription features", () => {
    expect(routeFeature("/ar-aging")).toBe("ar_ap");
    expect(routeFeature("/receivables")).toBe("ar_ap");
    expect(routeFeature("/purchase-orders/123")).toBe("purchase_orders");
    expect(routeFeature("/dashboard")).toBeUndefined();
  });

  it("allows commerce routes for operations and administration roles", () => {
    expect(canAccessRoute("owner", "/commerce/sales-channels")).toBe(true);
    expect(canAccessRoute("admin", "/commerce/supplier-hub")).toBe(true);
    expect(canAccessRoute("manager", "/commerce/storefront")).toBe(true);
    expect(canAccessRoute("cashier", "/commerce/sales-channels")).toBe(false);
    expect(canAccessRoute("accountant", "/commerce/supplier-hub")).toBe(false);
  });

  it("allows owner, admin, and manager roles to approve purchase orders", () => {
    expect(canApprovePurchaseOrders("owner")).toBe(true);
    expect(canApprovePurchaseOrders("admin")).toBe(true);
    expect(canApprovePurchaseOrders("manager")).toBe(true);

    expect(canApprovePurchaseOrders("inventory_staff")).toBe(false);
    expect(canApprovePurchaseOrders("warehouse_staff")).toBe(false);
    expect(canApprovePurchaseOrders("cashier")).toBe(false);
    expect(canApprovePurchaseOrders(null)).toBe(false);
  });

  it("allows every authenticated staff role onto the time-clock ID scanner while keeping attendance payroll restricted", () => {
    for (const role of [
      "owner",
      "admin",
      "manager",
      "hr",
      "cashier",
      "warehouse_staff",
      "inventory_staff",
      "employee",
      "accountant",
      "auditor",
    ] as const) {
      expect(canAccessRoute(role, "/time-clock")).toBe(true);
    }

    expect(canAccessRoute("cashier", "/attendance")).toBe(false);
    expect(canAccessRoute("warehouse_staff", "/attendance")).toBe(false);
    expect(canAccessRoute("hr", "/attendance")).toBe(true);
    expect(canAccessRoute("accountant", "/attendance")).toBe(true);
    expect(canAccessRoute("accountant", "/payroll")).toBe(true);
    expect(canAccessRoute(null, "/time-clock")).toBe(false);
  });

  it("confines cashier staff strictly to Cashier Home, POS, Tables, and Time Clock", () => {
    expect(canAccessRoute("cashier", "/cashier-home")).toBe(true);
    expect(canAccessRoute("cashier", "/pos")).toBe(true);
    expect(canAccessRoute("cashier", "/tables")).toBe(true);
    expect(canAccessRoute("cashier", "/time-clock")).toBe(true);

    const blockedForCashier = [
      "/dashboard",
      "/analytics",
      "/reports",
      "/stock",
      "/stock/add",
      "/products",
      "/inventory",
      "/purchase-orders",
      "/money",
      "/expenses",
      "/receivables",
      "/payables",
      "/tax",
      "/daily-close",
      "/open-day",
      "/cash-drawer",
      "/sales",
      "/invoices",
      "/customers",
      "/suppliers",
      "/employees",
      "/attendance",
      "/payroll",
      "/settings",
      "/billing",
      "/more",
      "/notifications",
      "/offline-queue",
      "/backup",
      "/search",
      "/barcode-generator",
    ];
    for (const path of blockedForCashier) {
      expect(canAccessRoute("cashier", path)).toBe(false);
    }

    expect(canAccessRoute("owner", "/barcode-generator")).toBe(true);
    expect(canAccessRoute("inventory_staff", "/barcode-generator")).toBe(true);
  });

  it("allows owner, admin, manager, hr, and accountant roles to view custom-date time history and payslips", () => {
    expect(canViewTimeHistoryAndPayslips("owner")).toBe(true);
    expect(canViewTimeHistoryAndPayslips("admin")).toBe(true);
    expect(canViewTimeHistoryAndPayslips("manager")).toBe(true);
    expect(canViewTimeHistoryAndPayslips("hr")).toBe(true);
    expect(canViewTimeHistoryAndPayslips("accountant")).toBe(true);

    expect(canViewTimeHistoryAndPayslips("cashier")).toBe(false);
    expect(canViewTimeHistoryAndPayslips("employee")).toBe(false);
    expect(canViewTimeHistoryAndPayslips("warehouse_staff")).toBe(false);
    expect(canViewTimeHistoryAndPayslips("inventory_staff")).toBe(false);
    expect(canViewTimeHistoryAndPayslips("auditor")).toBe(false);
    expect(canViewTimeHistoryAndPayslips(null)).toBe(false);
  });

  it("allows owner, admin, manager, and hr roles to adjust shift overtime", () => {
    expect(canAdjustShiftOvertime("owner")).toBe(true);
    expect(canAdjustShiftOvertime("admin")).toBe(true);
    expect(canAdjustShiftOvertime("manager")).toBe(true);
    expect(canAdjustShiftOvertime("hr")).toBe(true);

    expect(canAdjustShiftOvertime("cashier")).toBe(false);
    expect(canAdjustShiftOvertime("accountant")).toBe(false);
    expect(canAdjustShiftOvertime("employee")).toBe(false);
    expect(canAdjustShiftOvertime("warehouse_staff")).toBe(false);
    expect(canAdjustShiftOvertime("inventory_staff")).toBe(false);
    expect(canAdjustShiftOvertime("auditor")).toBe(false);
    expect(canAdjustShiftOvertime(null)).toBe(false);
  });

  it("allows owner, admin, manager, and hr roles to view Today's Shift Board and clock other staff", () => {
    expect(canManageTimeClockShifts("owner")).toBe(true);
    expect(canManageTimeClockShifts("admin")).toBe(true);
    expect(canManageTimeClockShifts("manager")).toBe(true);
    expect(canManageTimeClockShifts("hr")).toBe(true);

    expect(canManageTimeClockShifts("cashier")).toBe(false);
    expect(canManageTimeClockShifts("accountant")).toBe(false);
    expect(canManageTimeClockShifts("employee")).toBe(false);
    expect(canManageTimeClockShifts("warehouse_staff")).toBe(false);
    expect(canManageTimeClockShifts("inventory_staff")).toBe(false);
    expect(canManageTimeClockShifts("auditor")).toBe(false);
    expect(canManageTimeClockShifts(null)).toBe(false);
  });

  it("allows owner, admin, manager, hr, and accountant roles to adjust payslip overrides, additions, and deductions", () => {
    expect(canAdjustPayslipPay("owner")).toBe(true);
    expect(canAdjustPayslipPay("admin")).toBe(true);
    expect(canAdjustPayslipPay("manager")).toBe(true);
    expect(canAdjustPayslipPay("hr")).toBe(true);
    expect(canAdjustPayslipPay("accountant")).toBe(true);

    expect(canAdjustPayslipPay("cashier")).toBe(false);
    expect(canAdjustPayslipPay("employee")).toBe(false);
    expect(canAdjustPayslipPay("warehouse_staff")).toBe(false);
    expect(canAdjustPayslipPay("inventory_staff")).toBe(false);
    expect(canAdjustPayslipPay("auditor")).toBe(false);
    expect(canAdjustPayslipPay(null)).toBe(false);
  });

  it("allows owner, admin, manager, hr, and accountant roles to confirm payroll payouts", () => {
    expect(canConfirmPayrollPayout("owner")).toBe(true);
    expect(canConfirmPayrollPayout("admin")).toBe(true);
    expect(canConfirmPayrollPayout("manager")).toBe(true);
    expect(canConfirmPayrollPayout("hr")).toBe(true);
    expect(canConfirmPayrollPayout("accountant")).toBe(true);

    expect(canConfirmPayrollPayout("cashier")).toBe(false);
    expect(canConfirmPayrollPayout("employee")).toBe(false);
    expect(canConfirmPayrollPayout("warehouse_staff")).toBe(false);
    expect(canConfirmPayrollPayout("inventory_staff")).toBe(false);
    expect(canConfirmPayrollPayout("auditor")).toBe(false);
    expect(canConfirmPayrollPayout(null)).toBe(false);
  });
});
