# Security

Do not publish vulnerabilities, real passenger data, credentials, session cookies or private documents in public issues. Contact the repository owner privately using the existing project contact and provide the affected route, safe reproduction and impact. Rotate exposed credentials and revoke affected sessions before sharing logs.

Production requires HTTPS, administrator MFA, generated secrets, a separate encryption key, private storage and SMTP TLS. Private uploads are accepted without antivirus inspection. Preserve matching encryption and auth keys with access-controlled backups. Request IDs and error classes can be shared with support. Keep raw SQL, object contents and credentials private.

Keep API, PostgreSQL and worker private. Enable trusted forwarding only behind an edge that overwrites client IP headers and restricts access to the web service. Check dependency update PRs with full release verification. Supported runtime versions are defined in `package.json`. Deploy the API, web and worker from one verified release.

Product photos are public marketing assets; passports, payment proofs and dispute files are private. Product uploads are admin-only, decoded/reencoded and bounded. Do not move private documents into the product image directory.
