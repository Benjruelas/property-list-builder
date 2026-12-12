# After LLC + EIN (Stripe migration checklist)

Do this when KnockScout LLC exists. Keep the **same Stripe account** — do not create a new one.

1. Form the LLC and obtain an **EIN** from the IRS (online application).
2. Stripe Dashboard → **Settings → Business settings**:
   - Legal entity → company / LLC
   - Tax ID → EIN
   - Registered business address
   - Update public business name if needed
3. Update payout **bank account** to the LLC account when ready.
4. Confirm statement descriptor still reads clearly (e.g. `KNOCKSCOUT`).
5. Update legal copy:
   - App: `src/legal/legalMeta.js` / terms & privacy
   - Landing: `knockscout-landing` LegalPage operator name
6. No need to recreate Products/Prices/Payment Links unless you want a clean naming pass.

Until then, sole-prop + SSN is enough to test and to take live payments.
