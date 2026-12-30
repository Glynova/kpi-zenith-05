-- Double-entry bookkeeping migration: Chart of Accounts, Journal Entries, and General Ledger lines.

CREATE TABLE IF NOT EXISTS public.chart_of_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
    normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_business_account_code UNIQUE (business_id, code)
);

CREATE TABLE IF NOT EXISTS public.journal_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    entry_number TEXT NOT NULL,
    reference_type TEXT,
    reference_id UUID,
    entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'void')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_business_entry_number UNIQUE (business_id, entry_number)
);

CREATE TABLE IF NOT EXISTS public.general_ledger_lines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    journal_entry_id UUID NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
    account_id UUID NOT NULL REFERENCES public.chart_of_accounts(id) ON DELETE RESTRICT,
    debit NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (debit >= 0),
    credit NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (credit >= 0),
    memo TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_debit_or_credit CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0) OR (debit = 0 AND credit = 0))
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_coa_business ON public.chart_of_accounts(business_id);
CREATE INDEX IF NOT EXISTS idx_je_business_date ON public.journal_entries(business_id, entry_date);
CREATE INDEX IF NOT EXISTS idx_gll_entry ON public.general_ledger_lines(journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_gll_account ON public.general_ledger_lines(account_id);

-- Enable RLS
ALTER TABLE public.chart_of_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.general_ledger_lines ENABLE ROW LEVEL SECURITY;

-- RLS Policies
CREATE POLICY "Users can view chart of accounts for their businesses"
    ON public.chart_of_accounts FOR SELECT
    USING (business_id IN (SELECT business_id FROM public.user_businesses WHERE user_id = auth.uid()));

CREATE POLICY "Users can manage chart of accounts for their businesses"
    ON public.chart_of_accounts FOR ALL
    USING (business_id IN (SELECT business_id FROM public.user_businesses WHERE user_id = auth.uid()));

CREATE POLICY "Users can view journal entries for their businesses"
    ON public.journal_entries FOR SELECT
    USING (business_id IN (SELECT business_id FROM public.user_businesses WHERE user_id = auth.uid()));

CREATE POLICY "Users can manage journal entries for their businesses"
    ON public.journal_entries FOR ALL
    USING (business_id IN (SELECT business_id FROM public.user_businesses WHERE user_id = auth.uid()));

CREATE POLICY "Users can view general ledger lines for their businesses"
    ON public.general_ledger_lines FOR SELECT
    USING (business_id IN (SELECT business_id FROM public.user_businesses WHERE user_id = auth.uid()));

CREATE POLICY "Users can manage general ledger lines for their businesses"
    ON public.general_ledger_lines FOR ALL
    USING (business_id IN (SELECT business_id FROM public.user_businesses WHERE user_id = auth.uid()));
