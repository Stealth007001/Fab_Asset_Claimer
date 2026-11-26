# Risk Register (security review, V1.07 / V1.02)

| ID | Risk | Rating | Control | Status |
|---|---|---|---|---|
| R1 | Fake or modified copy of the script pasted into the Console | High | Official repo and releases, SHA-256 checksums, 2FA and branch protection, warning not to paste foreign code | Mitigated |
| R2 | CSV/formula injection via malicious asset titles (CWE-1236) | Medium | Cells starting with = + - @ neutralized; control and bidi characters stripped; length limited | Fixed |
| R3 | Untrusted IDs from server data used in request addresses (path injection) | Medium | UUID-only item IDs, validated offer IDs and cursors, requests allow-listed to https://www.fab.com/i/ | Fixed |
| R4 | Two copies running at once (extra load, throttling, data races) | Medium | Single-instance lock shared by tabs and editions; stale locks expire after 90 s | Fixed |
| R5 | Stale "failed"/"owned" memory hiding assets that are not in the library | Medium | Refusals not remembered; owned hints not saved; start-up audit; fabForgetMemory() | Fixed |
| R6 | Tampered browser storage (poisoned memory or session data) | Low | Type/format/size validation, memory fallback when storage fails | Fixed |
| R7 | Crafted page address or parameters, malformed % in the address | Low | Safe decoding, plain short parameters only, free-only filter forced | Fixed |
| R8 | Sensitive data in logs or reports | Low | No cookies/tokens/passwords logged; report holds item names, IDs, times, page link (no #fragment) | Mitigated |
| R9 | Automated access vs Fab's terms / account limits | Medium | Pacing, back-off, circuit breakers, clear warnings; user decision | Accepted |
| R10 | Third-party libraries | None | No dependencies | N/A |
| R11 | Hanging or failing requests on an unstable connection | Low | 30 s time-out, up to 3 retries, clear stop message, report still saved | Fixed |
| R12 | Excessive request rate in fast mode (Blaze) | High | Soft start, learned speed ceiling, Retry-After respected, patient-mode fallback, stop rules | Mitigated |

Residual risk: the tool depends on Fab's undocumented web interface and may stop working when Fab changes it.
