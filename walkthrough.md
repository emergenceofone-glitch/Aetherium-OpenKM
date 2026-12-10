# Security Summary

**Reviewed Files**: 11 (`context/AuthContext.tsx`, `lib/firebase.ts`, `lib/gmailService.ts`, `components/GmailMailer.tsx`, `components/PilotGateChecklist.tsx`, `components/TripTracker.tsx`, `components/CostCalculator.tsx`, `components/MOUTemplates.tsx`, `app/api/fuel/route.ts`, `next.config.ts`, `.github/workflows/ci.yml`)
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Over-privileged OAuth Scopes | `context/AuthContext.tsx`, `lib/firebase.ts` | 25, 29 | Requested full mailbox (`mail.google.com`) and `gmail.modify` permissions despite only sending and drafting proposals. | Critical | Fixed | Removed broad scopes via `remove_oauth` and narrowed scopes strictly to `email`, `profile`, `gmail.send`, and `gmail.compose`. |
| Client Token Lifecycle | `lib/firebase.ts`, `context/AuthContext.tsx` | 18, 134 | Firebase Auth used persistent storage fallback and lacked explicit OAuth token TTL tracking. | High | Fixed | Configured in-memory-only persistence, added expiration timestamps with auto-clearing, and added token revocation on sign-out. |
| Email Header Injection & Unconfirmed Send | `lib/gmailService.ts`, `components/GmailMailer.tsx` | 29, 89 | `buildRawEmail` interpolated `to`, `senderName`, and `senderEmail` without stripping CR/LF characters, and sending lacked an explicit confirmation step. | High | Fixed | Added CR/LF/control-char sanitization plus email validation in `buildRawEmail`, and added an inline confirmation step before dispatch. |
| Pre-Passed Pilot Gates & Unvalidated Links | `components/PilotGateChecklist.tsx` | 28, 121 | All five pilot gates initialized as `passed` with unverified metrics and no evidence/approver workflow. | High | Fixed | Changed defaults to `pending`/`in_progress`, required evidence summary and approver sign-off to pass, persisted in `localStorage`, and restricted reference links to `http:`/`https:`. |
| Misleading Fuel Data Freshness | `app/api/fuel/route.ts`, `components/CostCalculator.tsx` | 6, 52 | Static diesel values were stamped with `new Date().toISOString()` and labeled as a live DMRE feed. | High | Fixed | Marked API payload with `is_sample_data: true` and fixed `reference_date`, and surfaced clear sample-baseline labeling in the Cost Calculator. |
| Misleading Offline Persistence Claims | `components/TripTracker.tsx` | 91, 240 | Trips were held only in transient React state while claiming offline SQLite persistence and no cloud dependency. | High | Fixed | Implemented real `localStorage` persistence, updated UI copy to match browser storage and simulated GPS, and added confirmation before Google Drive export. |
| Build Lint Suppression & Version Skew | `next.config.ts`, `package.json`, `eslint.config.mjs` | 3, 35, 1 | Production builds suppressed ESLint (`ignoreDuringBuilds: true`), mixed Next 15 with `eslint-config-next` 16, and CI ran Deno checks. | Medium | Fixed | Removed `ignoreDuringBuilds`, aligned `eslint-config-next` to `15.4.9` with `FlatCompat`, and replaced Deno CI with a Bun Next.js CI workflow. |
| Blocking Browser Alert | `components/MOUTemplates.tsx` | 10 | Copy button triggered `window.alert()`, breaking iframe UX norms. | Low | Fixed | Replaced with non-blocking inline `"Copied to clipboard"` button feedback. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Google Workspace Scopes | `context/AuthContext.tsx`, `lib/firebase.ts` | Only least-privilege `gmail.send` and `gmail.compose` (plus on-demand `drive.file` in `TripTracker.tsx`) are requested. |
| In-Memory Session Tokens | `lib/firebase.ts`, `context/AuthContext.tsx` | OAuth access tokens stay strictly in memory with automatic expiration timers and revocation on disconnect. |
| Input & URL Validation | `lib/gmailService.ts`, `components/PilotGateChecklist.tsx` | Email headers strip `\r`/`\n` and validate addresses; Pilot Gate reference URLs allow only `http:` and `https:`. |
| Automated Build & Lint Gates | `next.config.ts`, `.github/workflows/ci.yml` | Next.js production builds run ESLint directly and CI verifies `lint`, `tsc --noEmit`, and `next build`. |

## PoC Verification

### 1. RFC 2822 Email Header Injection in `buildRawEmail`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Email Header Injection |
| Impact | High |
| Affected File | `lib/gmailService.ts:30-79` |
| Test Scenario | Calling `buildRawEmail` with `to: "ops@example.com\r\nBcc: attacker@evil.com"` |

#### How It Was Fixed
`sanitizeHeaderValue` strips all `\r`, `\n`, and ASCII control characters from header fields before constructing the RFC 2822 message, and `SIMPLE_EMAIL_REGEX` rejects malformed addresses containing spaces or injected header tokens.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Input arrives at `buildRawEmail` (`lib/gmailService.ts:53`) | Enters header sanitization |
| 2 | `sanitizeHeaderValue(to)` converts `\r\n` to spaces (`lib/gmailService.ts:31`) | Multiline injection collapsed |
| 3 | `SIMPLE_EMAIL_REGEX.test(safeTo)` fails on whitespace (`lib/gmailService.ts:59`) | **Handled Safely** (`Error: Invalid recipient email address`) |

#### Conclusion
**Fix Verified** - Header injection payloads containing carriage returns or newlines cannot inject extra email headers such as `Bcc:` into outgoing Gmail requests.

### 2. Unsafe URL Scheme in Pilot Gate Evidence
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe Link Protocol |
| Impact | Medium |
| Affected File | `components/PilotGateChecklist.tsx:89-97, 179-185` |
| Test Scenario | Submitting `javascript:alert(1)` in the Pilot Gate Reference URL field |

#### How It Was Fixed
`isSafeHttpUrl` parses candidate URLs with `new URL(...)` and permits only `https:` and `http:` schemes, blocking form save and omitting anchor rendering for any other protocol.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User submits `javascript:alert(1)` via `handleSaveGate` (`components/PilotGateChecklist.tsx:173`) | Enters URL validator |
| 2 | `isSafeHttpUrl` checks `parsed.protocol` (`components/PilotGateChecklist.tsx:93`) | Returns `false` for `javascript:` |
| 3 | Validation error state set and save aborted (`components/PilotGateChecklist.tsx:180-184`) | **Handled Safely** (no unsafe link saved or rendered) |

#### Conclusion
**Fix Verified** - Non-HTTP(S) URI schemes cannot be saved as evidence links or rendered as clickable anchors in the Pilot Gate Checklist.
