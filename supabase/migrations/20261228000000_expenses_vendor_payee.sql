-- Expense form stores vendorPayee in app state, but the expenses table
-- had no column for it, so persistExpenses dropped it on every save.
alter table public.expenses add column if not exists vendor_payee text;
