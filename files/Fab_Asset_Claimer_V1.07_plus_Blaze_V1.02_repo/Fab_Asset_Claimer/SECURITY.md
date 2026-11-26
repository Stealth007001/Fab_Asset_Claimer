# Security Policy

## Supported versions
Only the latest release of each edition receives security fixes:
- Normal edition: **V1.07**
- Blaze edition: **V1.02**

## What this project does and does not do
- It runs in your own browser on https://www.fab.com and sends requests **only** to https://www.fab.com/i/ (allow-listed in the code).
- It never asks for, reads, stores or shows your password. It uses the login you already have.
- It sends nothing to the author or to any third party, has no analytics and uses no external code or libraries.
- It stores only item IDs, the last session log and its own settings in your browser's storage.

## Verify before you run
A script pasted into the browser Console has the same power as you on that page. Only run a copy from the
official Release page, and verify it:

```powershell
Get-FileHash .\Fab_Asset_Claimer_V1.07.js -Algorithm SHA256
```

Compare the result with `SHA256SUMS.txt` and the release notes. **Never paste code from anyone else.**

## Reporting a vulnerability
Please do not publish exploit details. Use the repository's **Security** tab, then **Report a vulnerability** (private).
- Acknowledgement target: within 7 days.
- Fix or mitigation note target: within 30 days.
Include the edition and version, the browser, what you did and what happened. Never include cookies or tokens.

## Hardening measures in place (V1.07 / V1.02)
See [docs/RISK_REGISTER.md](docs/RISK_REGISTER.md).

## Repository controls (maintainer checklist)
- [ ] Two-factor authentication on the maintainer's GitHub account
- [ ] Branch protection on `main` (block force pushes and deletion)
- [ ] Private vulnerability reporting enabled
- [ ] Secret scanning and Dependabot alerts enabled (Settings > Code security)
- [ ] SHA-256 checksums published with every release
