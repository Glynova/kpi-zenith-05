export type TutorialChapterDef = {
  id: string;
  number: string;
  title: string;
  shortTitle: string;
  description: string;
};

export type TutorialBeat = {
  id: string;
  chapterId: string;
  caption: string;
  narration: string;
};

export const TUTORIAL_CHAPTERS: TutorialChapterDef[] = [
  {
    id: "signup",
    number: "01",
    title: "Welcome & Signup",
    shortTitle: "Signup",
    description: "Explore Daraven ERP plans and create a new owner account",
  },
  {
    id: "onboarding",
    number: "02",
    title: "Shop Setup & Tour",
    shortTitle: "Setup",
    description: "Configure business type, country tax rules, currency & tour",
  },
  {
    id: "catalog",
    number: "03",
    title: "Dashboard & Catalog",
    shortTitle: "Catalog",
    description: "KPI overview, stock alerts, BOM recipes, barcodes & POs",
  },
  {
    id: "team",
    number: "04",
    title: "Team & Employee IDs",
    shortTitle: "Team IDs",
    description: "Staff roster, auto-suggested ID codes, badges & PIN setup",
  },
  {
    id: "timeclock",
    number: "05",
    title: "Staff Login & Time Clock",
    shortTitle: "Time Clock",
    description: "PIN sign-in, EMP-0001 barcode clock-in & attendance review",
  },
  {
    id: "pos",
    number: "06",
    title: "Daily POS Checkout",
    shortTitle: "POS",
    description: "Open register, add items, take payment & VAT receipt preview",
  },
  {
    id: "close",
    number: "07",
    title: "Sales & Daily Close",
    shortTitle: "Daily Close",
    description: "Filter completed receipts and audit end-of-day cash totals",
  },
  {
    id: "finance",
    number: "08",
    title: "Money, Tax & Reports",
    shortTitle: "Finance",
    description: "Account deck, cash projection, invoices, expenses, tax & reports",
  },
];

export const TUTORIAL_BEATS: TutorialBeat[] = [
  // Chapter 1: Welcome & Signup
  {
    id: "c1_welcome",
    chapterId: "signup",
    caption: "Welcome to Daraven ERP — POS, inventory, team tracking, and accounting in one place.",
    narration:
      "Welcome to Daraven ERP. In this complete walkthrough, we will experience the entire platform from a brand new owner signup all the way through daily point of sale checkout, staff time tracking, and financial reporting.",
  },
  {
    id: "c1_pricing",
    chapterId: "signup",
    caption:
      "Simple all-access pricing includes a 14-day free trial with unlimited users and stores.",
    narration:
      "From the public site, shop owners can review transparent pricing with a fourteen day free trial covering offline point of sale, inventory, accounting, and supplier tools.",
  },
  {
    id: "c1_signup",
    chapterId: "signup",
    caption: "Create a new owner account in seconds to start configuring your shop workspace.",
    narration:
      "Let's start fresh by creating a new owner account. We switch to New account, enter our name, email address, and password, and click to launch our workspace.",
  },

  // Chapter 2: Shop Setup & Tour
  {
    id: "c2_setup1",
    chapterId: "onboarding",
    caption: "Step 1 of Setup: pick your business type, shop name, and operating country.",
    narration:
      "First-time setup takes only two quick steps. Here we pick Food or cafe as our business type, name our shop Daraven Roastery and Cafe, and select the Philippines so local tax defaults load automatically.",
  },
  {
    id: "c2_setup2",
    chapterId: "onboarding",
    caption: "Step 2 of Setup: confirm tax status, currency, timezone, and city — then launch.",
    narration:
      "In step two, Daraven prefills our currency, timezone, and regional tax settings. We choose VAT-registered, confirm Makati City, and save to finish configuring our business.",
  },
  {
    id: "c2_tour",
    chapterId: "onboarding",
    caption: "A quick 3-slide welcome tour highlights checkout, stock tracking, and tax readiness.",
    narration:
      "Next, a short three-slide welcome tour introduces offline checkout, live stock tracking, and tax-ready reporting. Clicking Go to my shop drops us straight onto our command dashboard.",
  },

  // Chapter 3: Dashboard & Catalog
  {
    id: "c3_dashboard",
    chapterId: "catalog",
    caption: "Now loaded with active cafe data: track today's sales, alerts, and recent receipts.",
    narration:
      "Now let's switch to a populated day at Daraven Roastery and Cafe. The executive dashboard highlights today's sales, low-stock warnings, customer balances waiting to be collected, and recent transactions.",
  },
  {
    id: "c3_stock",
    chapterId: "catalog",
    caption:
      "Stock catalog shows real-time quantities, unit costs, selling prices, and profit margins.",
    narration:
      "Opening Stock gives instant visibility into every menu item, ingredient, and retail bag. You see remaining quantities, low-stock alerts like Butter Croissant running low, and exact profit per unit.",
  },
  {
    id: "c3_recipes",
    chapterId: "catalog",
    caption: "Recipes & BOM automatically deduct ingredients and calculate true combo margins.",
    narration:
      "In Recipes, combo products like our Specialty Latte and Croissant link directly to espresso beans, oat milk, and pastry stock, automatically calculating cost and deducting ingredients when sold.",
  },
  {
    id: "c3_barcodes",
    chapterId: "catalog",
    caption: "Built-in Barcode Generator creates printable scannable labels for shelves and items.",
    narration:
      "The Barcode Generator turns your catalog SKUs into crisp, scannable shelf and product labels ready for any standard thermal or office printer.",
  },
  {
    id: "c3_po",
    chapterId: "catalog",
    caption: "Purchase Orders manage supplier restocks from draft approval through receiving.",
    narration:
      "When ingredients dip low, Purchase Orders track supplier restocks end to end, from pending approval to approved shipments waiting to be received into inventory.",
  },

  // Chapter 4: Team & Employee IDs
  {
    id: "c4_employees",
    chapterId: "team",
    caption: "Add staff with auto-suggested Employee IDs (EMP-0001..EMP-0003), roles, and PINs.",
    narration:
      "Now let's look at team management under Employees. Every staff member gets a unique role, daily rate, work email, login PIN, and an auto-suggested Employee ID number that can also be customized.",
  },
  {
    id: "c4_badges",
    chapterId: "team",
    caption:
      "Each staff profile includes a scannable barcode ID badge for quick counter clock-ins.",
    narration:
      "Owners can preview and print scannable Code 128 barcode badges right from each profile, so staff can clock in with a handheld scanner or type their Employee ID manually.",
  },

  // Chapter 5: Staff Login & Time Clock
  {
    id: "c5_staff_login",
    chapterId: "timeclock",
    caption: "Staff sign in with their work email and personal PIN at /auth/staff.",
    narration:
      "Let's experience the staff journey firsthand. After signing out, Ana Cruz visits the dedicated staff login page, enters her work email and four-digit PIN, and opens her workspace.",
  },
  {
    id: "c5_timeclock_open",
    chapterId: "timeclock",
    caption:
      "Right after sign-in, the Time-in / Time-out scanner captures attendance automatically.",
    narration:
      "Immediately after PIN sign-in, Daraven opens the dedicated Time-in and Time-out screen. Any staff member can scan their printed barcode badge or enter their Employee ID here.",
  },
  {
    id: "c5_timeclock_scan",
    chapterId: "timeclock",
    caption: "Scanning EMP-0001 clocks Ana Cruz in immediately and updates her live shift status.",
    narration:
      "We enter E M P zero zero zero one and submit Time in or out. Ana Cruz is clocked in right away, her live shift timer begins, and her status updates to On shift.",
  },
  {
    id: "c5_attendance",
    chapterId: "timeclock",
    caption: "Back as owner, Attendance logs every shift, overtime window, and payroll review row.",
    narration:
      "Switching back to the owner account, Attendance brings together every live shift, completed time log, and overtime calculation so payroll review stays accurate and effortless.",
  },

  // Chapter 6: Daily POS Checkout
  {
    id: "c6_pos_open",
    chapterId: "pos",
    caption:
      "Start a POS shift by entering the opening cash float to track drawer balance accurately.",
    narration:
      "Now let's head to the front counter in Point of Sale. When prompted, the cashier enters an opening drawer float of one thousand pesos and opens the till for the shift.",
  },
  {
    id: "c6_pos_cart",
    chapterId: "pos",
    caption: "Tap products or scan barcodes to build an order: Latte, Croissant, and Cold Brew.",
    narration:
      "Adding items is fast on both desktop and phone. We tap Spanish Oat Latte, Butter Croissant, and Sea Salt Cold Brew, and our cart total updates immediately to five hundred pesos.",
  },
  {
    id: "c6_pos_charge",
    chapterId: "pos",
    caption: "Proceed to Charge, confirm Cash payment, and complete the sale in one tap.",
    narration:
      "Next, we tap Continue to open the Charge screen, confirm cash payment, and complete the sale. Inventory quantities and receipt numbers update automatically behind the scenes.",
  },
  {
    id: "c6_pos_receipt",
    chapterId: "pos",
    caption: "An itemized VAT-compliant sales invoice receipt is generated and ready to print.",
    narration:
      "Right away, Daraven displays a crisp VAT-registered sales invoice receipt, complete with invoice number, exact timestamp, cashier name, twelve percent VAT breakdown, and cash tendered.",
  },

  // Chapter 7: Sales & Daily Close
  {
    id: "c7_sales",
    chapterId: "close",
    caption: "Sales history records SI-000415 immediately; filter by date range or payment method.",
    narration:
      "In Sales history, our new five hundred peso checkout appears at the top right away. Switching to All dates reveals every past receipt across cash, card, and e-wallet payments.",
  },
  {
    id: "c7_daily_close",
    chapterId: "close",
    caption: "Daily Close & Audit summarizes X and Z readings, tender totals, and cash variance.",
    narration:
      "At closing time, Daily Close and Audit consolidates every register total, payment breakdown, and X or Z reading so owners reconcile the drawer with complete confidence.",
  },

  // Chapter 8: Money, Tax & Reports
  {
    id: "c8_money",
    chapterId: "finance",
    caption:
      "Money combines cash vaults, e-wallets, and bank accounts with live cashflow projection.",
    narration:
      "Moving to the Money module, the metallic Account Deck brings together store cash, GCash wallet, and bank balances alongside a thirty, sixty, and ninety day cash projection chart.",
  },
  {
    id: "c8_invoices",
    chapterId: "finance",
    caption: "Track customer quotations, unpaid balances, and paid B2B invoices in one place.",
    narration:
      "Under Invoices, wholesale orders move cleanly from quotation to unpaid receivable to paid, with withholding tax estimates tracked automatically for corporate accounts.",
  },
  {
    id: "c8_expenses",
    chapterId: "finance",
    caption: "Expenses captures rent, utilities, and supplies linked straight to payment accounts.",
    narration:
      "Expenses keeps operating costs organized—like storefront rent, utilities, and packaging—showing exactly how and when each bill was paid.",
  },
  {
    id: "c8_tax",
    chapterId: "finance",
    caption: "Tax Hub organizes VAT summaries, withholding tax records, and compliance exports.",
    narration:
      "The Tax Hub gathers VAT output and input summaries, withholding tax records, and ready-to-export compliance files tailored to your registered country pack.",
  },
  {
    id: "c8_reports",
    chapterId: "finance",
    caption: "Reports deliver instant sales, product profit, and store performance snapshots.",
    narration:
      "Finally, Reports transforms every sale, stock movement, and expense into clean profit and performance summaries ready for your accountant or leadership team.",
  },
  {
    id: "c8_outro",
    chapterId: "finance",
    caption: "That's Daraven ERP — one connected workspace from setup to daily close and reports.",
    narration:
      "And we are back on the dashboard with every sale, shift, stock count, and peso in sync. Thanks for watching this end-to-end Daraven ERP tutorial.",
  },
];

export function getChapterForId(chapterId: string): TutorialChapterDef {
  return TUTORIAL_CHAPTERS.find((c) => c.id === chapterId) ?? TUTORIAL_CHAPTERS[0];
}
