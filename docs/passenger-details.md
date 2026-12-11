# Historical passenger identity compatibility

The current simplified Booking flow uses lead traveler contact and Adult/Child/Infant quantities. It does not require individual passenger identity entry. Historical manifests and Product policies remain supported for compatibility; their absence in a new Booking is not a business-rule defect.

Legacy records can include full name, nationality, date of birth, passport/ID number and expiry, indexed by passenger position. Historic submitted manifests and immutable snapshots must be preserved when correcting quantities or reviewing history. Do not reinterpret old manifests using today's Product configuration.

Ordinary scoped responses mask passport/ID numbers. Protected reveal requires authentication, the current password, a reason, rate-limit allowance and an immutable audit event before returning identities. The reveal dialog closes after one minute. Birth dates, identity numbers and expiry dates remain encrypted where written; masked values must not overwrite stored identities.

Legacy plaintext encryption is an explicit maintenance operation described in [the operations runbook](operations-runbook.md). No automatic passenger identity or passport-document deletion is enabled. [Document storage](document-storage.md) describes the separate protected file boundary.
