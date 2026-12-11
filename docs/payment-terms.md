# Partner payment terms and due amounts

Payment terms are dated, immutable versions. The current version applies to future positive Partner ledger postings. Earlier postings retain the term in force when they were created; postings before the first configured version use the default of zero days after completion.

For a backdated charge, term selection uses the date it was entered (`createdAt`). The due date uses its financial posting date (`postedAt`). For example, a September 25 charge entered September 29 uses the terms effective September 29; with a ten-day term, it is due October 5. Later term changes do not change that charge. Allocation order and incremental checkpoints retain the recorded-entry order.

All due dates use UTC calendar days. Weekly means the next Monday. Every 14 days uses alternating Mondays anchored at 5 January 1970. Monthly means the first day of the next month. A days-after-completion term uses the posting day of the financial charge, which is the booking completion or exception decision for normal booking flows. Days-after-statement starts on the statement issue day; a charge remains **unbilled** until a statement containing its ledger line is issued.

Due amounts come from immutable signed Partner ledger entries. Positive entries create debt; booking-linked credits reduce debt for that booking first. General payments and other general credits reduce the oldest open debt. Remaining credits across bookings reduce other open debts oldest first. The resulting open debt cannot exceed the signed account balance. Each currency is calculated separately.

The finance workspace shows due now, overdue, due within seven days, and unbilled amounts. This is an account receivables view. Customer outstanding and expected Fourth Piramida collections are separate and never used to calculate Partner debt.

The API runs an idempotent hourly job that creates in-app Partner reminders when a due date enters the three-day window, on the due date, and when debt passes three, seven, and fourteen days overdue. Each reminder stores the balance observed when it was generated; later payments affect future reminders, not the historical snapshot. Partner-specific time zones and external delivery remain future operational work. No credit-limit booking block is applied.
