export type PayrollTutorialChapter = {
  id: string;
  number: string;
  title: string;
  description: string;
};

export type PayrollTutorialBeat = {
  id: string;
  chapterId: string;
  caption: string;
  narration: string;
};

export const PAYROLL_TUTORIAL_CHAPTERS: readonly PayrollTutorialChapter[] = [
  {
    id: "ch1_setup",
    number: "01",
    title: "Payroll Setup & Legal Entity",
    description: "Settings, PH legal entity country, PHP currency, tax defaults & break policy.",
  },
  {
    id: "ch2_staff",
    number: "02",
    title: "Staff Creation & Validation",
    description: "Add staff field-by-field, test blank name & short PIN rules, save Paolo Mendoza.",
  },
  {
    id: "ch3_gov_ids",
    number: "03",
    title: "PH Government IDs",
    description: "Enter, save, mask, audit-reveal & hide SSS, PhilHealth, Pag-IBIG, and BIR TIN.",
  },
  {
    id: "ch4_signin",
    number: "04",
    title: "Staff Sign-In Portal",
    description: "Sign out owner, reject wrong PIN, reveal PIN & sign in to staff workspace.",
  },
  {
    id: "ch5_clock",
    number: "05",
    title: "Time Clock Operations",
    description: "Punch in by Employee ID, test Undo, re-punch & review live punch status.",
  },
  {
    id: "ch6_attendance",
    number: "06",
    title: "Attendance & Overtime",
    description: "KPI overview, period selector, filters, break policy & shift overtime override.",
  },
  {
    id: "ch7_statutory",
    number: "07",
    title: "PH Statutory Contributions",
    description: "Adjustments, tax status, Off vs Auto (PH) vs Manual SSS, PhilHealth & Pag-IBIG.",
  },
  {
    id: "ch8_payslip",
    number: "08",
    title: "Payslip, PDF & Exports",
    description: "Full breakdown, PDF download, HTML draft email preview & bank CSV export.",
  },
  {
    id: "ch9_release",
    number: "09",
    title: "Salary Release & Final Status",
    description: "Release payout dialog, payment method, Released status & safe void guard.",
  },
];

export const PAYROLL_TUTORIAL_BEATS: readonly PayrollTutorialBeat[] = [
  // Chapter 01 — Payroll Setup & Legal Entity (/settings)
  {
    id: "c1_intro",
    chapterId: "ch1_setup",
    caption: "Welcome to the complete, uncut Daraven ERP Philippines payroll tutorial.",
    narration:
      "Welcome to the complete, uncut Daraven ERP payroll tutorial for the Philippines! We are going to walk through every single click, field, validation rule, government contribution, and payout step—all the way through final Released salary status, with zero shortcuts.",
  },
  {
    id: "c1_settings_open",
    chapterId: "ch1_setup",
    caption: "Step 1: Open Settings to confirm your business profile and currency.",
    narration:
      "Let's start in Settings. Watch the blue cursor ring as we inspect the workspace profile, confirming our business name, address, and Philippine Peso currency so every downstream payslip, tax table, and payout ledger stays aligned.",
  },
  {
    id: "c1_legal_entity",
    chapterId: "ch1_setup",
    caption: "Confirm Legal entities & payroll country is set to Philippines (PH).",
    narration:
      "Scrolling down to Legal entities and payroll country—this setting unlocks the Philippine statutory pack, including SSS, PhilHealth, Pag-IBIG, and BIR withholding tax calculations for every employee assigned to this entity.",
  },
  {
    id: "c1_defaults_check",
    chapterId: "ch1_setup",
    caption: "Verify tax compliance and payroll defaults before adding employees.",
    narration:
      "Everything in Settings looks solid: PHP currency, Philippines payroll country, and compliant workspace defaults. Now let's head straight into the Staff directory to create a brand-new employee record.",
  },

  // Chapter 02 — Staff Creation & Validation (/employees)
  {
    id: "c2_staff_overview",
    chapterId: "ch2_staff",
    caption: "Step 2: Review existing staff (Ana Cruz, Ben Santos, Clara Reyes).",
    narration:
      "Here in the Staff directory we already have Ana Cruz, Ben Santos, and Clara Reyes. Next, we'll click Add staff and test both validation guards and every real profile field.",
  },
  {
    id: "c2_open_modal",
    chapterId: "ch2_staff",
    caption: "Click Add staff to open the full employee creation dialog.",
    narration:
      "Clicking Add staff opens the complete employee form. Before filling valid data, let's deliberately test the form guards so you see exactly how Daraven protects your roster from incomplete records.",
  },
  {
    id: "c2_blank_test",
    chapterId: "ch2_staff",
    caption: "Validation test: Submitting a blank name is blocked immediately.",
    narration:
      "First, watch what happens when we click Save staff member with a blank name. The dialog stays open and blocks submission—no empty or broken employee rows can ever slip through.",
  },
  {
    id: "c2_short_pin_test",
    chapterId: "ch2_staff",
    caption: "Validation test: A 2-digit passcode (12) is rejected.",
    narration:
      "Now let's type a name and a too-short two-digit PIN, one two, then try saving again. Daraven requires a four to six digit passcode for secure staff sign-in, so it stops right here.",
  },
  {
    id: "c2_fill_fields",
    chapterId: "ch2_staff",
    caption: "Fill every field for Paolo Mendoza (EMP-0004, ₱700/day, PIN 4826).",
    narration:
      "Now let's fill every field cleanly for our new hire: full name Paolo Mendoza, employee code E-M-P dash zero zero zero four, mobile number, daily rate of seven hundred pesos, work email paolo at roastery dot p-h, and a valid four-digit PIN, four eight two six.",
  },
  {
    id: "c2_save_staff",
    chapterId: "ch2_staff",
    caption: "Click Save staff member — Paolo Mendoza joins the roster.",
    narration:
      "Let's click Save staff member. Boom—Paolo Mendoza is created immediately with his employee code, daily rate, and dedicated login credentials, ready for government ID setup.",
  },

  // Chapter 03 — PH Government IDs (/employees)
  {
    id: "c3_open_profile",
    chapterId: "ch3_gov_ids",
    caption: "Step 3: Open Paolo Mendoza's profile to add PH government IDs.",
    narration:
      "Click directly on Paolo Mendoza's row to open his full staff profile, then scroll down to the encrypted Government IDs section for the Philippines. Notice every ID here is encrypted at rest and audit-logged on reveal.",
  },
  {
    id: "c3_sss_philhealth",
    chapterId: "ch3_gov_ids",
    caption: "Enter and save SSS Number (01-2345678-9) & PhilHealth (12-345678901-2).",
    narration:
      "First, let's type Paolo's ten-digit SSS Number—zero one, two three four five six seven eight, nine—and click Save. Next, his twelve-digit PhilHealth Identification Number, and click Save. Notice both immediately clear from input and store as masked values.",
  },
  {
    id: "c3_pagibig_tin",
    chapterId: "ch3_gov_ids",
    caption: "Enter and save Pag-IBIG MID (1234-5678-9012) & BIR TIN (123-456-789-000).",
    narration:
      "Now we type his twelve-digit Pag-IBIG MID number and click Save, followed by his BIR Tax Identification Number, one two three, four five six, seven eight nine, zero zero zero, and click Save. All four Philippine statutory IDs are securely stored.",
  },
  {
    id: "c3_reveal_hide",
    chapterId: "ch3_gov_ids",
    caption: "Click Reveal to audit-view a stored ID, then Hide to re-mask it.",
    narration:
      "Authorized owners, admins, and HR can click Reveal to inspect a stored ID—every reveal triggers an audit-logged notice and auto-masks after thirty seconds. Clicking Hide masks it right back. Let's close the profile cleanly.",
  },

  // Chapter 04 — Staff Sign-In Portal (/auth/staff)
  {
    id: "c4_signout_open",
    chapterId: "ch4_signin",
    caption: "Step 4: Sign out owner and open the Staff Sign-In portal.",
    narration:
      "Next, let's switch to the employee's perspective! We sign out of the owner session and navigate to the dedicated Staff Sign-In page where employees authenticate with their work email and personal PIN.",
  },
  {
    id: "c4_wrong_pin",
    chapterId: "ch4_signin",
    caption: "Security check: Entering wrong PIN (0000) is denied immediately.",
    narration:
      "Let's type Paolo's work email, paolo at roastery dot p-h, and deliberately enter a wrong PIN, zero zero zero zero. Clicking Open my workspace rejects the attempt right away with a clear error alert.",
  },
  {
    id: "c4_valid_signin",
    chapterId: "ch4_signin",
    caption: "Toggle Show PIN, enter valid PIN (4826) & sign in.",
    narration:
      "Now let's replace that with Paolo's real PIN, four eight two six, tap the eye icon so you can verify the digits on screen, and click Open my workspace. He lands right inside his assigned time clock workspace!",
  },

  // Chapter 05 — Time Clock Operations (/time-clock)
  {
    id: "c5_clock_intro",
    chapterId: "ch5_clock",
    caption: "Step 5: Open Time Clock to record shift punches by Employee ID.",
    narration:
      "Here is the Time Clock kiosk. Staff can scan their ID badge barcode or type their Employee Code and press Enter—no complex menus required.",
  },
  {
    id: "c5_punch_undo",
    chapterId: "ch5_clock",
    caption: "Punch in EMP-0001 (Ana Cruz), click Undo, then re-punch cleanly.",
    narration:
      "Let's type Ana Cruz's code, E-M-P dash zero zero zero one, and hit Enter to punch her in. Watch the instant confirmation banner with the Undo button! If someone scans the wrong badge, clicking Undo cancels it immediately—then we re-punch cleanly.",
  },
  {
    id: "c5_punch_paolo",
    chapterId: "ch5_clock",
    caption: "Punch in new hire Paolo Mendoza (EMP-0004) & verify activity.",
    narration:
      "Let's also punch in our new hire, Paolo Mendoza, using E-M-P dash zero zero zero four and press Enter. Then we scroll gently to verify the live attendance feed updates before returning to the owner account.",
  },

  // Chapter 06 — Attendance & Overtime (/attendance)
  {
    id: "c6_overview",
    chapterId: "ch6_attendance",
    caption: "Step 6: Attendance & Employee Payslip Management dashboard.",
    narration:
      "Back as the owner on Employee Payslip Management, you immediately see every employee's shift hours, overtime, statutory flags, net pay, and current payout status—all starting in Draft or Pending review.",
  },
  {
    id: "c6_period_filters",
    chapterId: "ch6_attendance",
    caption: "Check pay period selector, search box, and status filter.",
    narration:
      "Let's inspect the pay period picker at the top, scroll past the break policy bar, then filter the employee list by searching Ana and checking the Status filter options: Pending, Released, and Draft.",
  },
  {
    id: "c6_overtime_open",
    chapterId: "ch6_attendance",
    caption: "Open a shift row and test the Shift Overtime Override dialog.",
    narration:
      "Let's clear our filter and inspect shift logs for overtime control. If a manager approves extra hours or needs to correct a punch, the Shift Overtime Override dialog lets you switch between automatic calculation and exact manual overtime hours with a reason note.",
  },
  {
    id: "c6_overtime_save",
    chapterId: "ch6_attendance",
    caption: "Switch to manual overtime preview, add a note, and save cleanly.",
    narration:
      "Watch the live pay preview update immediately as we inspect the overtime fields and save our adjustment. Every shift change feeds straight into payroll totals with zero spreadsheet formulas.",
  },

  // Chapter 07 — PH Statutory Contributions (/attendance)
  {
    id: "c7_stat_open",
    chapterId: "ch7_statutory",
    caption: "Step 7: Open Edit Pay & Statutory Deductions for Ana Cruz.",
    narration:
      "Now let's deep-dive into Philippine government contributions! Clicking Edit Pay and Statutory Deductions on Ana Cruz opens both her period earnings adjustments and the complete PH statutory engine in one organized dialog.",
  },
  {
    id: "c7_earnings_fill",
    chapterId: "ch7_statutory",
    caption: "Fill Allowance Label (De Minimis Allowance), ₱500 addition & note.",
    narration:
      "First, let's check Tax Status, then fill in an Allowance Label—De Minimis Allowance—enter five hundred pesos in Additions, and add a clear Adjustment Note. Notice how you can also tick the checkbox to save these as recurring defaults.",
  },
  {
    id: "c7_mode_off_auto",
    chapterId: "ch7_statutory",
    caption: "Compare Off mode vs Auto (PH) — SSS, PhilHealth, Pag-IBIG & Tax.",
    narration:
      "Watch the mode switcher on the right. Switching to Off zeroes out all deductions for exempt engagements. Switching to Auto P-H immediately computes SSS Contribution, PhilHealth, Pag-IBIG Fund, and BIR Withholding Tax employee and employer shares using active Philippine tables.",
  },
  {
    id: "c7_mode_manual",
    chapterId: "ch7_statutory",
    caption: "Test Manual mode overrides, then return to Auto (PH) and save.",
    narration:
      "Clicking Manual unlocks exact override inputs whenever you need to match a government remittance receipt. For this run, we'll switch back to Auto P-H, check every contribution checkbox, and click Save so Ana's payslip recalculates live.",
  },

  // Chapter 08 — Payslip Breakdown, PDF, HTML Draft & Bank CSV
  {
    id: "c8_breakdown_open",
    chapterId: "ch8_payslip",
    caption: "Step 8: Open Full Payslip Breakdown for Ana Cruz.",
    narration:
      "Clicking Ana Cruz's row opens the Full Payslip Breakdown. You can inspect every line clearly—base earnings, overtime, allowances, SSS, PhilHealth, Pag-IBIG, withholding tax, employer shares, and exact Net Pay.",
  },
  {
    id: "c8_pdf_export",
    chapterId: "ch8_payslip",
    caption: "Click Download PDF to generate a print-ready payslip.",
    narration:
      "Click Download P-D-F to generate a formatted, audit-ready payslip document for printing or employee filing. Notice the action toolbar is clean and streamlined with zero legacy Server Email buttons.",
  },
  {
    id: "c8_html_draft",
    chapterId: "ch8_payslip",
    caption: "Open HTML Draft composer to preview formatted email delivery.",
    narration:
      "To share payslips by email, open the email composer to view the ready-to-send HTML draft preview—you can copy it directly or open a draft in Gmail with zero server-side email clutter.",
  },
  {
    id: "c8_bank_csv",
    chapterId: "ch8_payslip",
    caption: "Export the Bank CSV batch file for payroll disbursement.",
    narration:
      "Closing the preview, we can also export the Bank C-S-V file directly from the payroll toolbar so finance teams can upload batch salary transfers in seconds.",
  },

  // Chapter 09 — Salary Release & Final Released Status
  {
    id: "c9_select_staff",
    chapterId: "ch9_release",
    caption: "Step 9: Select payable staff and click Release selected.",
    narration:
      "Now for the final milestone: releasing salaries! Let's select our payable employees in the table—watch the sticky action bar appear—and click Release selected to open the Confirm payroll disbursement dialog.",
  },
  {
    id: "c9_payout_fields",
    chapterId: "ch9_release",
    caption: "Fill Confirm payroll: Method, Payout Date, Note & Ledger Mode.",
    narration:
      "Inside Confirm payroll, let's inspect the exact totals, compare Cash, E-wallet, and Bank transfer methods, pick Bank for clean disbursement tracking, confirm the Payout Date, type Cutoff number twelve dash Full PH Payroll in the Note field, and toggle Combined versus Per staff ledger mode.",
  },
  {
    id: "c9_confirm_release",
    chapterId: "ch9_release",
    caption: "Click Confirm to post payout — statuses flip to Released!",
    narration:
      "Let's click Confirm! Watch the toast confirm the disbursement logged to Cashflow and Finance, and look at the payroll table—the status badges flip right to Released and the period summary updates to show paid progress!",
  },
  {
    id: "c9_released_audit",
    chapterId: "ch9_release",
    caption: "Re-open Full Payslip Breakdown → Released Payout Records.",
    narration:
      "Let's re-open Ana Cruz's Full Payslip Breakdown and scroll down to Released Payout Records. You see the exact paid date, payment method, amount disbursed, and note permanently recorded on her payslip.",
  },
  {
    id: "c9_void_guard",
    chapterId: "ch9_release",
    caption: "Inspect Void payout safety guard, then cancel to stay Released.",
    narration:
      "And if you ever release a payout by mistake, clicking Void payout opens a clear reversal confirmation explaining every linked ledger entry that will revert—clicking Cancel keeps Ana's salary safely Released.",
  },
  {
    id: "c9_outro",
    chapterId: "ch9_release",
    caption: "End-to-end PH payroll complete — setup through Released status!",
    narration:
      "That completes the entire Daraven ERP Philippines payroll workflow from start to finish: setup, staff creation, encrypted government IDs, staff sign-in, time clock, overtime, PH statutory deductions, PDF and CSV exports, and final Released salary status. Thanks for watching!",
  },
];

export function getPayrollTutorialChapter(id: string): PayrollTutorialChapter {
  const found = PAYROLL_TUTORIAL_CHAPTERS.find((c) => c.id === id);
  if (!found) throw new Error(`Unknown payroll tutorial chapter: ${id}`);
  return found;
}
