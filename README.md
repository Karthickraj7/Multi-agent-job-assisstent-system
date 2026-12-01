# JobPilot AI — Global AI Job Intelligence & Multi-Agent Platform

JobPilot AI is a full-stack, local-first job platform: global job discovery, evidence-backed
matching, truthfulness-gated documents, a guarded application state machine, opt-in auto-apply,
27 agents, career tooling, an employer portal and an admin console.

The UI is a glassmorphism design system (translucent surfaces, gradients, blur, 3D tilt).

---

## 1. Stack

| Layer | Technology |
| --- | --- |
| API | FastAPI 0.165+, SQLAlchemy 2, Pydantic v2 |
| Database | SQLite by default, PostgreSQL-ready via `DATABASE_URL` |
| Auth | JWT access/refresh cookies, Argon2id hashing, CSRF header, TOTP MFA, sessions |
| Frontend | React 18, TypeScript, Vite 5, Tailwind, React Router, Sonner, Recharts |
| Documents | Deterministic profile-grounded generator, truthfulness verifier, PDF/DOCX export |
| Tests | Pytest + FastAPI TestClient |

```
job_ass/
  backend/          FastAPI app, services, routers, tests
  apps/web/         React + Vite frontend
  data/             SQLite DB and uploads (created at runtime)
```

---

## 2. Quick start

Prerequisites: Python 3.11+ and Node 18+.

### Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

On first start the API creates the database, applies additive migrations and seeds demo data.
Interactive API docs: <http://127.0.0.1:8000/docs>

### Frontend

```powershell
cd apps/web
npm install
npm run dev
```

Open <http://localhost:3000>. Vite proxies `/api` to `http://localhost:8000`.

Production build: `npm run build` (output in `apps/web/dist`).

### Tests

```powershell
cd backend
python -m pytest -q
```

Current result: **56 passed**.

---

## 3. Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Candidate | `candidate@jobpilot.ai` | `Candidate@12345` |
| Employer | `employer@jobpilot.ai` | `Employer@12345` |
| Admin | `admin@jobpilot.ai` | `Admin@12345` |
| Support | `support@jobpilot.ai` | `Support@12345` |

Reset the demo at any time by deleting `data/jobpilot.db` and restarting the API.

---

## 4. Configuration

Copy `backend/.env.example` to `backend/.env` (a repo-root `.env` is also read; the backend file
wins). Everything is optional. Any feature whose key is missing reports an honest
`not_configured` status instead of pretending to work.

| Variable | Purpose | Without it |
| --- | --- | --- |
| `SECRET_KEY` | JWT signing | Development-only default |
| `DATABASE_URL` | Database | SQLite at `data/jobpilot.db` |
| `GEMINI_API_KEY`, `GROK_API_KEY` | AI generation routes | Deterministic local generation |
| `ADZUNA_APP_ID` / `ADZUNA_APP_KEY` | Live Adzuna feed | Source reports `not_configured` |
| `JOOBLE_API_KEY` | Live Jooble feed | Source reports `not_configured` |
| `NAUKRI_APP_ID` / `NAUKRI_SYSTEM_ID` | Naukri partner job search | Naukri search deep link |
| `LINKEDIN_ACCESS_TOKEN` | LinkedIn partner job search | LinkedIn search deep link |
| `INDEED_PUBLISHER_ID` | Indeed Publisher job search | Indeed search deep link |
| `RAZORPAY_KEY_ID` / `_SECRET` / `_WEBHOOK_SECRET` | Live payments | Clearly-labelled demo billing in `DEMO_MODE` |
| `SMTP_HOST` / `_USER` / `_PASSWORD` | Email delivery | Notifications stay in-app |
| `FRONTEND_ORIGIN` | CORS origin | `http://localhost:3000` |

---

## 5. Implemented features

### Candidate

- **Discovery** — indexed search plus live connectors where a real public API/RSS exists
  (RemoteOK, Remotive, Arbeitnow, Hacker News, etc.), facets, saved jobs, source status,
  and honest manual-search deep links for sources with no API.
- **Naukri, LinkedIn & Indeed** — a dedicated portal panel searches each portal through its
  official partner API when credentials are configured. Without credentials it shows the exact
  capability, the missing environment variables and an attributed search deep link. Live
  results are stored in the workspace and ranked like any other job.
- **Matching** — deterministic, evidence-backed scoring with per-criterion explanations
  (skills, experience, education, location, salary, seniority).
- **Job intelligence** — deep job reports, salary intelligence with data-confidence labels,
  company dossiers with sourced claims, and fraud screening.
- **Documents** — tailored resumes, cover letters, email drafts and application answers,
  all verified against the confirmed profile before saving; PDF and DOCX export.
- **Applications** — guarded state machine (`Discovered → … → Offer`), timeline, interviews,
  immutable approval snapshots, expiry, and re-approval when a document changes.
- **Portal apply assistant** — every external application gets a detected portal (Naukri,
  LinkedIn, Indeed or generic), pre-filled answers, portal-specific steps, copy buttons, the real
  apply URL, and a confirmation-reference field that records the submission.
- **Automatic job search & apply** — Manual / Semi-auto / Auto-apply modes, daily/weekly caps,
  blocked companies, excluded keywords, dry-run, pause switch, audit log.
- **Career tools** — advice, skill-gap analysis, learning paths, referrals, alerts, email drafts.
- **Agents** — 27 runnable agents (matching, resume/cover letter, company, salary, fraud,
  interview prep, negotiation, outreach, form assistance, truthfulness, recruiter posting…).
- **Billing** — plans, subscription, invoices; demo checkout is explicitly labelled as not charged.
- **Notifications** — in-app inbox, preferences, manual-read state, email status honesty.

### Employer

- Company profile with verification status.
- Job posting with AI drafting, ATS lint and inclusive-language flags.
- Application receipts only after candidate submission (unsubmitted preparation stays private).
- Human decisions only: shortlist / hold / reject; no automated screening or ranking.

### Admin / security

- Platform overview, users, jobs, sources, fraud reports, sessions, plans, feature flags,
  AI providers, audit log with hash-chain verification, support tickets, subscriptions.
- Cookie auth with CSRF protection on every non-GET request, security headers,
  rate limits, tenant isolation, MFA, and audit trails.

### Auto-apply safeguards

1. Opt-in only; running with no consent or while disabled is rejected.
2. Auto-apply mode requires `auto_approve` at settings validation.
3. High fraud risk is never auto-submitted.
4. Every submission needs a valid, unexpired approval snapshot.
5. Approval snapshots are immutable and invalidated by document changes.
6. Dry runs log `would_prepare` without creating applications or documents.
7. External portals are never driven by bots: the user gets a prepared package and submits it.
8. Pause stops all preparation and submission immediately.

---

## 6. Test status

| Check | Result |
| --- | --- |
| Backend pytest | 56 passed |
| Live API E2E (auth, candidate, employer, admin, CSRF, agents, MCP, auto-apply, billing, notifications, career, portals, audit) | 36 passed, 0 failed |
| Frontend type-check + build | Passed (1395 modules) |
| Browser verification | Candidate, employer and admin flows render real data with zero console errors |

---

## 7. Honest limitations

- No external keys were supplied, so Gemini/Grok, Adzuna/Jooble, Razorpay, SMTP and the
  Naukri/LinkedIn/Indeed partner APIs run in their documented fallback modes.
- Portal search without credentials is a deep link, not scraped results. JobPilot deliberately
  does not scrape Naukri/LinkedIn/Indeed or sign in as the candidate.
- Portal applies are candidate-confirmed: JobPilot pre-fills the whole package and records the
  confirmation reference, but the candidate presses submit. Automatic submission to these
  portals requires each portal's partner apply API; the connector contract is ready for it.
- Razorpay hosted checkout is not wired in the browser; server-side order creation and webhook
  verification hooks exist, and demo billing is used until keys are configured.
- External job portals are intentionally manual: JobPilot prepares the package and the user
  presses submit, unless an authorized apply API exists for that source.
- Seed jobs and companies are demo records and are labelled as such in the UI.
