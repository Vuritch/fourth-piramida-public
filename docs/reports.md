# Operational and financial reports

Platform Admins can filter all Partners or one Partner. Partner Admins see only their own company; the API ignores client supplied company scope for them. A report covers at most 367 calendar days and can be exported as CSV without individual passenger data.

Booking states, headcounts, top products, original confirmed B2B entitlement, actual customer collections, and pending financial reviews use the booking's service date. A booking can be cancelled after confirmation, so the original B2B figure is intentionally distinct from later exception charges.

Ledger activity uses each immutable entry's posting date. Closing balances include every posting before the end of the selected period. Positive means the Partner owes Fourth Piramida; negative means Fourth Piramida owes the Partner. Every monetary grouping keeps its currency. Customer collections are signed net of refunds and reversals and are grouped by the party that received the customer money.

Operational completion and financial posting remain separate. Read [Booking settlement](booking-settlement.md) for immutable commercial revisions and later exception charges; report totals must not be treated as permission to rewrite original history.
