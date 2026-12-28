export type FullDemoChapterDef = {
  id: string;
  number: string;
  title: string;
  shortTitle: string;
  description: string;
};

export type FullDemoBeat = {
  id: string;
  chapterId: string;
  caption: string;
  narration: string;
};

export const FULL_DEMO_CHAPTERS: FullDemoChapterDef[] = [
  {
    id: "signup",
    number: "01",
    title: "Public Site & Signup",
    shortTitle: "Signup",
    description: "Explore Daraven ERP plans, solutions, and create a new owner account",
  },
  {
    id: "onboarding",
    number: "02",
    title: "Setup Wizard & Tour",
    shortTitle: "Setup",
    description: "Configure business profile, tax defaults, currency, and welcome tour",
  },
  {
    id: "dashboard",
    number: "03",
    title: "Dashboard & Search",
    shortTitle: "Dashboard",
    description: "Executive overview, cashier home, global search, and live notifications",
  },
  {
    id: "catalog",
    number: "04",
    title: "Catalog & Labels",
    shortTitle: "Catalog",
    description: "Stock catalog, inventory, categories, variants, units, bulk edit, and barcodes",
  },
  {
    id: "production",
    number: "05",
    title: "Production & Stock Ops",
    shortTitle: "Production",
    description: "Recipes, batches, serial tracking, stock counts, transfers, wastage, and restock",
  },
  {
    id: "purchasing",
    number: "06",
    title: "Suppliers & Purchasing",
    shortTitle: "Purchasing",
    description: "Suppliers, purchase orders, supplier returns, and product costing calculator",
  },
  {
    id: "customers",
    number: "07",
    title: "Customers & Loyalty",
    shortTitle: "Customers",
    description: "Customer profiles, statements, loyalty points, gift cards, promos, and tables",
  },
  {
    id: "team",
    number: "08",
    title: "Team, Time Clock & Pay",
    shortTitle: "Team & Pay",
    description: "Staff roster, Employee ID badges, PIN login, Time Clock, payslips, and payroll",
  },
  {
    id: "pos",
    number: "09",
    title: "POS & Cash Drawer",
    shortTitle: "POS",
    description: "Open day float, fast checkout, discounts, receipts, offline queue, and drawer",
  },
  {
    id: "close",
    number: "10",
    title: "Sales & Daily Close",
    shortTitle: "Daily Close",
    description: "Completed sales ledger, X and Z readings, and continuous E-Journal audit",
  },
  {
    id: "finance",
    number: "11",
    title: "Money, Tax & Gmail",
    shortTitle: "Finance",
    description: "Account deck, cash flow, invoices, receivables, payables, expenses, and tax",
  },
  {
    id: "admin",
    number: "12",
    title: "Reports, Billing & Setup",
    shortTitle: "Settings",
    description: "Analytics, reports, audit logs, backups, billing, settings, text size, and help",
  },
];

export const FULL_DEMO_BEATS: FullDemoBeat[] = [
  // =========================================================================
  // Chapter 01: Public Site & Signup
  // =========================================================================
  {
    id: "c01_welcome",
    chapterId: "signup",
    caption: "Welcome to Daraven ERP — one connected workspace for every part of your business.",
    narration:
      "Welcome to Daraven ERP! In this complete, end-to-end walkthrough, we are going to explore every single feature from brand new owner signup all the way through daily checkout, staff payroll, accounting, and tax compliance.",
  },
  {
    id: "c01_home_scroll",
    chapterId: "signup",
    caption: "Run point of sale, inventory, accounting, and staff operations on any device.",
    narration:
      "Right from the homepage, business owners see how Daraven brings offline point of sale, live inventory, team attendance, and clean financial reporting together on desktop, tablet, and phone.",
  },
  {
    id: "c01_solutions_pos",
    chapterId: "signup",
    caption: "Dedicated POS solution overview highlights offline selling and receipt compliance.",
    narration:
      "Let's peek at the Point of Sale overview page, where retailers and cafes can check hardware compatibility, barcode scanning, offline checkout reliability, and automated tax-ready receipts.",
  },
  {
    id: "c01_tax_page",
    chapterId: "signup",
    caption: "Global tax compliance adapts rules automatically for your country.",
    narration:
      "On the Global Tax Compliance page, Daraven shows how regional tax packs adapt automatically for different countries, including VAT, GST, withholding tax, and local audit journals.",
  },
  {
    id: "c01_accounting_page",
    chapterId: "signup",
    caption: "Inventory and accounting stay linked behind every single sale and restock.",
    narration:
      "Every stock movement connects directly to your books. The Inventory Accounting page breaks down real-time costing, margin accuracy, and automatic cost-of-goods tracking without spreadsheet guesswork.",
  },
  {
    id: "c01_dropship_page",
    chapterId: "signup",
    caption: "Dropshipping and supplier tools connect multi-channel catalogs effortlessly.",
    narration:
      "For growing online sellers, the Dropshipping and Suppliers page showcases how supplier hubs, purchase orders, and storefront fulfillment stay aligned inside one inventory truth.",
  },
  {
    id: "c01_pricing",
    chapterId: "signup",
    caption: "Transparent All-Access pricing includes a 14-day free trial.",
    narration:
      "Before signing up, owners can review simple All-Access pricing with a fourteen-day free trial. Every core feature—from POS and recipes to payroll and tax exports—is included on day one.",
  },
  {
    id: "c01_signup",
    chapterId: "signup",
    caption: "Create your new owner account in seconds to launch setup.",
    narration:
      "Now let's jump in and create a fresh owner account. We enter our full name, email address, and password, then submit to launch our brand new shop workspace.",
  },

  // =========================================================================
  // Chapter 02: Setup Wizard & Tour
  // =========================================================================
  {
    id: "c02_setup_step1",
    chapterId: "onboarding",
    caption: "Step 1: Choose your business type and name your shop.",
    narration:
      "The guided setup wizard gets your workspace ready fast. First, we pick Food or cafe as our business type and name our shop Daraven Roastery and Cafe.",
  },
  {
    id: "c02_setup_step2",
    chapterId: "onboarding",
    caption: "Step 2: Confirm country, currency, timezone, and tax registration.",
    narration:
      "Next, Daraven loads regional defaults based on our selected country. We confirm the Philippines, our local currency, city, and VAT-registered tax status so receipts and legal entities stay aligned automatically.",
  },
  {
    id: "c02_tour",
    chapterId: "onboarding",
    caption: "A quick welcome tour introduces checkout, stock tracking, and reports.",
    narration:
      "After saving setup, a brief three-slide welcome tour highlights offline selling, live inventory alerts, and tax-ready reporting. One click takes us straight inside our dashboard.",
  },

  // =========================================================================
  // Chapter 03: Dashboard & Search
  // =========================================================================
  {
    id: "c03_dashboard",
    chapterId: "dashboard",
    caption: "Executive Dashboard tracks today's sales, alerts, receivables, and activity.",
    narration:
      "Welcome to the Executive Dashboard—loaded now with a busy day at Daraven Roastery and Cafe. At a glance, you see today's revenue, low-stock warnings, customer balances waiting to be collected, and recent receipts.",
  },
  {
    id: "c03_dashboard_scroll",
    chapterId: "dashboard",
    caption: "Quick shortcuts and health metrics put daily priorities front and center.",
    narration:
      "Scrolling down reveals your top-selling items, pending purchase orders, and live business health signals so owners spot trends and bottlenecks before the day ends.",
  },
  {
    id: "c03_cashier_home",
    chapterId: "dashboard",
    caption: "Cashier Home gives front-counter teams a calm, focused starting screen.",
    narration:
      "For front-counter staff, Cashier Home offers a clean, simplified launchpad with instant access to the register, time clock, held orders, and daily shift status.",
  },
  {
    id: "c03_search",
    chapterId: "dashboard",
    caption: "Global Search jumps across products, customers, sales, and staff instantly.",
    narration:
      "Whenever you need something fast, Global Search scans your products, invoices, customers, suppliers, and team members from one keyboard-friendly bar.",
  },
  {
    id: "c03_notifications",
    chapterId: "dashboard",
    caption: "Notifications flag low stock, pending approvals, and payment updates.",
    narration:
      "The Notifications center gathers every important alert—like running low on croissants, overdue balances, or pending approvals—so nothing slips through the cracks.",
  },

  // =========================================================================
  // Chapter 04: Catalog & Labels
  // =========================================================================
  {
    id: "c04_stock",
    chapterId: "catalog",
    caption: "Stock Catalog shows real-time quantities, costs, prices, and profit margins.",
    narration:
      "Let's open Stock, your unified home for every product, ingredient, and retail item. Each row displays live quantities on hand, unit cost, selling price, and exact profit per unit.",
  },
  {
    id: "c04_stock_scroll",
    chapterId: "catalog",
    caption: "Filter by category, import bulk lists, or adjust items in seconds.",
    narration:
      "You can filter by category, search by SKU or barcode, or import hundreds of products at once from Excel or CSV without slowing down your team.",
  },
  {
    id: "c04_inventory",
    chapterId: "catalog",
    caption: "Inventory Ledger logs every movement in and out with full traceability.",
    narration:
      "Under Inventory, every sale, restock, transfer, and adjustment creates a clear movement record, making shrinkage checks and stock audits effortless.",
  },
  {
    id: "c04_categories",
    chapterId: "catalog",
    caption: "Categories keep menus, shelves, and POS filters neatly organized.",
    narration:
      "Categories group your products cleanly—like Espresso Bar, Pastries, and Retail Beans—so cashiers browse faster on the register and reports break down by department.",
  },
  {
    id: "c04_variants",
    chapterId: "catalog",
    caption: "Variants handle sizes, flavors, colors, and pack options cleanly.",
    narration:
      "Use Variants when one item comes in multiple options, such as hot or iced sizes or different bag weights, each with its own SKU, barcode, and stock count.",
  },
  {
    id: "c04_units",
    chapterId: "catalog",
    caption: "Units of Measure convert bulk purchases into exact selling or recipe units.",
    narration:
      "Units of Measure let you buy milk by the liter or beans by the kilogram while automatically deducting grams and milliliters at checkout.",
  },
  {
    id: "c04_bulk_edit",
    chapterId: "catalog",
    caption: "Bulk Edit updates prices, costs, and reorder levels across many items at once.",
    narration:
      "When supplier prices change, Bulk Edit lets you update dozens of selling prices, costs, and stock thresholds side by side in a single fast table.",
  },
  {
    id: "c04_barcodes",
    chapterId: "catalog",
    caption: "Barcode Generator creates crisp, scannable product and shelf codes.",
    narration:
      "The built-in Barcode Generator turns every SKU into a crisp, scannable label ready for handheld scanners or phone cameras.",
  },
  {
    id: "c04_print_labels",
    chapterId: "catalog",
    caption: "Print Labels formats thermal rolls and A4 sticker sheets for the floor.",
    narration:
      "From Print Labels, pick the items and quantities you need, choose your label size, and send clean price tags straight to your printer.",
  },

  // =========================================================================
  // Chapter 05: Production & Stock Ops
  // =========================================================================
  {
    id: "c05_recipes",
    chapterId: "production",
    caption: "Recipes and BOM link finished products to raw ingredients automatically.",
    narration:
      "Now let's explore Production. Inside Recipes, drinks and combo bundles link directly to espresso beans, oat milk, and pastries, calculating true recipe cost and deducting ingredients automatically when sold.",
  },
  {
    id: "c05_batches",
    chapterId: "production",
    caption: "Batches track lot numbers, expiry dates, and FIFO cost layers.",
    narration:
      "For perishable goods and wholesale packs, Batches monitor lot numbers, expiration dates, and cost layers so older inventory moves out first.",
  },
  {
    id: "c05_serials",
    chapterId: "production",
    caption: "Serial Numbers follow high-value items unit by unit from receipt to sale.",
    narration:
      "If you sell equipment or electronics, Serial Numbers trace every individual unit through receiving, transfers, warranty lookup, and customer checkout.",
  },
  {
    id: "c05_stock_counts",
    chapterId: "production",
    caption: "Stock Counts streamline cycle counts and reconcile variances automatically.",
    narration:
      "During physical inventory checks, Stock Counts compare what is on the shelf with system quantities, highlighting variances before you approve adjustments.",
  },
  {
    id: "c05_transfers",
    chapterId: "production",
    caption: "Transfers move inventory smoothly between branches or stockrooms.",
    narration:
      "Operating more than one location? Transfers track every box moving from your commissary or warehouse to each storefront, with clear sent and received totals.",
  },
  {
    id: "c05_wastage",
    chapterId: "production",
    caption: "Wastage records spoilage, breakage, and samples to protect profit margins.",
    narration:
      "Wastage logs expired pastries, spilled ingredients, or staff samples with exact cost impact so your food cost reports stay completely honest.",
  },
  {
    id: "c05_restock",
    chapterId: "production",
    caption: "Restock highlights low items and suggests smart reorder quantities.",
    narration:
      "Finally, the Restock planner flags everything below its reorder point and helps you turn shortages into supplier orders in seconds.",
  },

  // =========================================================================
  // Chapter 06: Suppliers & Purchasing
  // =========================================================================
  {
    id: "c06_suppliers",
    chapterId: "purchasing",
    caption: "Suppliers store contacts, payment terms, and tax details in one directory.",
    narration:
      "Let's move into Purchasing. The Suppliers directory stores every vendor's contact info, lead times, payment terms, and tax registration details for smooth reordering.",
  },
  {
    id: "c06_po",
    chapterId: "purchasing",
    caption: "Purchase Orders guide restocks from draft to approved to received.",
    narration:
      "Inside Purchase Orders, you create orders, track approval status, and receive deliveries straight into inventory while updating unit costs accurately.",
  },
  {
    id: "c06_supplier_returns",
    chapterId: "purchasing",
    caption: "Supplier Returns document damaged or incorrect deliveries cleanly.",
    narration:
      "When a shipment arrives damaged or incomplete, Supplier Returns adjusts stock balances and records the credit you are owed from the vendor.",
  },
  {
    id: "c06_costing",
    chapterId: "purchasing",
    caption: "Costing Calculator helps price recipes and retail items for healthy margins.",
    narration:
      "Need to test a new menu price? The built-in Costing Calculator breaks down ingredient costs, packaging, overhead, and target markup so every item stays profitable.",
  },

  // =========================================================================
  // Chapter 07: Customers & Loyalty
  // =========================================================================
  {
    id: "c07_customers",
    chapterId: "customers",
    caption: "Customers organize contact details, purchase history, and credit balances.",
    narration:
      "Now let's look at customer relationships. The Customers list holds profiles, purchase histories, outstanding balances, and tax IDs for wholesale buyers.",
  },
  {
    id: "c07_statement",
    chapterId: "customers",
    caption: "Customer Statements share clear, printable account summaries anytime.",
    narration:
      "With Customer Statements, you can pull a clean summary of invoices, payments, and remaining balance ready to print or email for quick collection.",
  },
  {
    id: "c07_loyalty",
    chapterId: "customers",
    caption: "Loyalty turns repeat visits into points and simple reward redemptions.",
    narration:
      "Built-in Loyalty rewards regulars with points on every purchase, keeping shoppers coming back without needing third-party punch card apps.",
  },
  {
    id: "c07_gift_cards",
    chapterId: "customers",
    caption: "Gift Cards issue, track, and redeem store credit right at the register.",
    narration:
      "Gift Cards let you sell digital or printed store credits, monitor remaining balances, and redeem them seamlessly during checkout.",
  },
  {
    id: "c07_promos",
    chapterId: "customers",
    caption: "Promos automate happy hours, percentage deals, and bundle discounts.",
    narration:
      "Under Promos, configure scheduled percentage discounts, peso-off deals, or buy-one-get-one offers that apply automatically in the POS cart.",
  },
  {
    id: "c07_tables",
    chapterId: "customers",
    caption: "Tables manages dine-in floor status and live kitchen production tickets.",
    narration:
      "For cafes and restaurants, Tables displays open and occupied seats alongside a live production overview showing ingredients needed for every active ticket.",
  },

  // =========================================================================
  // Chapter 08: Team, Time Clock & Payslips
  // =========================================================================
  {
    id: "c08_employees",
    chapterId: "team",
    caption: "Staff directory manages roles, pay rates, Employee IDs, and PIN access.",
    narration:
      "Now let's explore Team, Time Clock, and Payroll. Under Staff, owners manage every team member's role, daily rate, overtime multiplier, dedicated login PIN, and unique Employee ID number.",
  },
  {
    id: "c08_add_staff",
    chapterId: "team",
    caption: "Add a new team member with a unique Employee ID and passcode.",
    narration:
      "Adding a cashier takes just moments. We enter Marco Villanueva, assign Employee ID E M P zero zero zero four, set a seven-hundred-peso daily rate, add a personal PIN, and save.",
  },
  {
    id: "c08_edit_badge",
    chapterId: "team",
    caption: "Preview and print scannable Code 128 barcode ID badges directly.",
    narration:
      "Opening Ana Cruz reveals her editable profile and a crisp, scannable barcode ID badge ready to download as S V G or P N G, or print straight for the counter.",
  },
  {
    id: "c08_staff_login",
    chapterId: "team",
    caption: "Staff sign in quickly with email and personal PIN at /auth/staff.",
    narration:
      "Let's follow the staff experience firsthand. After signing out, Ana visits the dedicated staff login screen, types her work email and four-digit PIN, and opens her workspace.",
  },
  {
    id: "c08_time_clock",
    chapterId: "team",
    caption: "Time Clock accepts barcode scans or manual Employee IDs for instant clock-in.",
    narration:
      "Right after sign-in, Daraven opens the Time Clock. Typing or scanning E M P zero zero zero one clocks Ana in instantly, starts her live shift timer, and even offers a one-tap Undo button if someone scans by mistake.",
  },
  {
    id: "c08_time_clock_filters",
    chapterId: "team",
    caption: "Filter today's roster by All, On shift, or Off today.",
    narration:
      "Managers can filter today's roster between On shift, Off today, and All staff, watching active durations update in real time across every branch.",
  },
  {
    id: "c08_attendance",
    chapterId: "team",
    caption: "Employee Payslip Management calculates net pay, overtime, and statutory items.",
    narration:
      "Back as owner, Employee Payslip Management turns every logged shift into accurate semi-monthly totals—complete with net pay KPIs, pending review counts, and statutory contribution summaries.",
  },
  {
    id: "c08_payslip_drawer",
    chapterId: "team",
    caption: "Inspect itemized earnings, deductions, PDF downloads, and email options.",
    narration:
      "Clicking any employee opens the Payslip Preview drawer showing basic pay, overtime, S S S, PhilHealth, Pag-IBIG, and withholding tax lines—with instant P D F download and email delivery buttons.",
  },
  {
    id: "c08_payroll",
    chapterId: "team",
    caption: "Payroll workspace organizes multi-country pay runs and compliance settings.",
    narration:
      "And the dedicated Payroll workspace coordinates legal entities, pay periods, and multi-country compliance rules so your business scales smoothly beyond one location.",
  },

  // =========================================================================
  // Chapter 09: POS & Cash Drawer
  // =========================================================================
  {
    id: "c09_open_day",
    chapterId: "pos",
    caption: "Open Day starts the register cleanly with your verified opening cash float.",
    narration:
      "Let's head to the front counter! Open Day guides cashiers through entering their starting drawer cash float so every peso is accounted for from the very first transaction.",
  },
  {
    id: "c09_pos_cart",
    chapterId: "pos",
    caption: "Tap visual product cards or scan barcodes to build an order fast.",
    narration:
      "Inside Point of Sale, cashiers tap visual product cards or scan barcodes effortlessly. Let's ring up a Spanish Oat Latte, a Butter Croissant, and a Sea Salt Cold Brew.",
  },
  {
    id: "c09_pos_charge",
    chapterId: "pos",
    caption: "Review order details, apply discounts or payment methods, and complete sale.",
    narration:
      "Order details stay clear with live quantities, discounts, customer selection, and fulfillment type. We proceed to Charge, confirm cash payment, and complete the sale in one tap.",
  },
  {
    id: "c09_pos_receipt",
    chapterId: "pos",
    caption: "Generate an itemized, VAT-compliant sales invoice receipt immediately.",
    narration:
      "Daraven instantly produces a crisp, tax-compliant sales invoice receipt showing invoice number, timestamp, cashier name, twelve percent V A T breakdown, and change due—ready to print or email.",
  },
  {
    id: "c09_offline_queue",
    chapterId: "pos",
    caption: "Offline Queue safeguards sales locally when internet drops.",
    narration:
      "If Wi-Fi cuts out during rush hour, sales save safely in the Offline Queue and sync automatically the moment your connection returns—no lost orders, ever.",
  },
  {
    id: "c09_cash_drawer",
    chapterId: "pos",
    caption: "Cash Drawer tracks cash-ins, payouts, and expected closing balance.",
    narration:
      "The Cash Drawer screen monitors starting float, cash sales, petty cash payouts, and expected balance so shift handovers stay fast and dispute-free.",
  },

  // =========================================================================
  // Chapter 10: Sales & Daily Close
  // =========================================================================
  {
    id: "c10_sales",
    chapterId: "close",
    caption: "Sales Ledger captures every receipt with instant search and date filters.",
    narration:
      "Now let's review completed transactions in Sales. Our new five-hundred-peso checkout sits right at the top, and you can filter all past receipts by date, cashier, status, or payment method.",
  },
  {
    id: "c10_daily_close",
    chapterId: "close",
    caption: "Daily Close & Audit consolidates X-Readings, Z-Readings, and cash variance.",
    narration:
      "At closing time, Daily Close and Audit generates shift X-Readings, locked end-of-day Z-Readings, and tender summaries so you count and reconcile every register confidently.",
  },
  {
    id: "c10_ejournal",
    chapterId: "close",
    caption: "Continuous E-Journal keeps a searchable audit tape for tax readiness.",
    narration:
      "Scrolling further showcases the accumulating grand total and retrievable E-Journal audit tape, uniting every sale, void, and reading for seamless compliance reviews.",
  },

  // =========================================================================
  // Chapter 11: Money, Tax & Gmail
  // =========================================================================
  {
    id: "c11_money",
    chapterId: "finance",
    caption: "Money combines cash vaults, wallets, and bank accounts in one view.",
    narration:
      "Moving into Finance, the Money workspace unites your store cash vault, e-wallets, and bank accounts beside daily inflows, outflows, and a clean latest-activity ledger.",
  },
  {
    id: "c11_cash_flow",
    chapterId: "finance",
    caption: "Cash Flow projects upcoming balances across 30, 60, and 90 days.",
    narration:
      "Cash Flow visualizes money coming in versus bills going out, helping owners plan restocks, rent, and payroll weeks ahead with clarity.",
  },
  {
    id: "c11_invoices",
    chapterId: "finance",
    caption: "Invoices manage quotations, partial payments, and B2B billing.",
    narration:
      "Under Invoices, wholesale and catering orders flow smoothly from quotation to issued invoice to paid, tracking balances and estimated withholding tax automatically.",
  },
  {
    id: "c11_receivables",
    chapterId: "finance",
    caption: "Receivables monitors aging balances so you collect faster.",
    narration:
      "Receivables groups unpaid customer invoices by due date and aging bucket, making follow-ups quick and keeping cash healthy.",
  },
  {
    id: "c11_payables",
    chapterId: "finance",
    caption: "Payables schedules vendor bills and prevents missed due dates.",
    narration:
      "On the flip side, Payables tracks every supplier bill waiting for settlement so you stay on top of vendor terms and cash commitments.",
  },
  {
    id: "c11_expenses",
    chapterId: "finance",
    caption: "Expenses records rent, utilities, and supplies linked to payment accounts.",
    narration:
      "Expenses categorizes everyday operating costs like rent, electricity, and packaging, tying each payment cleanly to your profit and loss statement.",
  },
  {
    id: "c11_tax",
    chapterId: "finance",
    caption: "Tax Hub prepares VAT summaries, withholding records, and compliance exports.",
    narration:
      "The Tax Hub brings together output and input VAT totals, withholding tax summaries, and exportable compliance reports tailored to your country's tax rules.",
  },
  {
    id: "c11_gmail",
    chapterId: "finance",
    caption: "Gmail integration sends invoices, receipts, and payslips directly.",
    narration:
      "With Gmail connected, teams can draft and send professional receipts, customer statements, and employee payslips straight from their own business email address.",
  },

  // =========================================================================
  // Chapter 12: Reports, Billing & Settings
  // =========================================================================
  {
    id: "c12_analytics",
    chapterId: "admin",
    caption: "Analytics reveals peak hours, product winners, and margin trends.",
    narration:
      "Finally, let's tour insights, administration, and settings. Analytics highlights peak selling hours, top-performing categories, and margin health in clean, scannable charts.",
  },
  {
    id: "c12_reports",
    chapterId: "admin",
    caption: "Reports deliver accountant-ready sales, stock, and profit exports.",
    narration:
      "Reports compile complete sales, inventory, expense, and profit snapshots ready to share with your accountant or export in one click.",
  },
  {
    id: "c12_audit_logs",
    chapterId: "admin",
    caption: "Audit Logs keep a tamper-evident history of sensitive workspace changes.",
    narration:
      "For peace of mind, Audit Logs record who edited prices, approved discounts, printed documents, or adjusted inventory—giving owners total accountability.",
  },
  {
    id: "c12_backup",
    chapterId: "admin",
    caption: "Backup exports your business data safely for offline safekeeping.",
    narration:
      "The Backup screen makes it simple to download clean exports of your records anytime so your business data always stays under your control.",
  },
  {
    id: "c12_billing",
    chapterId: "admin",
    caption: "Billing manages your All-Access plan, trial timeline, and invoices.",
    narration:
      "Inside Billing, check your remaining trial days, compare monthly or multi-year savings, and manage payment methods and billing invoices effortlessly.",
  },
  {
    id: "c12_settings",
    chapterId: "admin",
    caption: "Settings configures store profile, receipts, team access, and legal entities.",
    narration:
      "Settings is your control center for business profile, receipt templates, team permissions, printers, dark or light theme, and legal entity defaults.",
  },
  {
    id: "c12_store_tax",
    chapterId: "admin",
    caption: "Store and Tax Setup keeps tax registration and numbering aligned.",
    narration:
      "Store and Tax Setup keeps your business identity, tax status, invoice numbering series, and legal entity records synchronized in one place.",
  },
  {
    id: "c12_text_size",
    chapterId: "admin",
    caption: "Text Size adjusts display comfort for tablets, counters, and mobile screens.",
    narration:
      "Text Size lets cashiers and owners enlarge buttons and text for comfortable reading on counter tablets or busy floor devices.",
  },
  {
    id: "c12_help",
    chapterId: "admin",
    caption: "Help gathers quick guides, shortcuts, and support resources.",
    narration:
      "Whenever someone new joins the team, Help offers clear guides, shortcuts, and onboarding resources right inside the workspace.",
  },
  {
    id: "c12_outro",
    chapterId: "admin",
    caption: "Daraven ERP — every sale, shift, stock count, and peso in sync.",
    narration:
      "And we are right back on our dashboard—with every sale, shift, stock count, recipe, payslip, and peso working together in harmony. Thank you for exploring Daraven ERP, and happy selling!",
  },
];

export function getFullDemoChapter(chapterId: string): FullDemoChapterDef {
  return FULL_DEMO_CHAPTERS.find((c) => c.id === chapterId) ?? FULL_DEMO_CHAPTERS[0];
}
