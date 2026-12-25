# SWARM QA & HARDENING BLUEPRINT — Envision QR Event Management Platform

**Goal:** Systematic multi-agent QA audit across all 6 subsystems, adversarial verification of every reported defect, independent **GemLatch** cross-review & patching of confirmed bugs, and full automated regression verification.

---

## Subsystem Audit Matrix

| Area | Scope | Agent / Source | Status |
|---|---|---|---|
| **1. Auth, OTP, TOTP & Rotating QR** | `security.py`, `otp.py`, `qr_service.py`, `routers/auth.py`, `schemas.py`, `config.py` | DeepSeek `scout-auth-security-b` (`.seek/board.jsonl` seq 28, 31, 32) | **Audited** (5 findings: 1 High, 3 Med, 1 Low) |
| **2. Anti-Flood, EdgeShield & SlowAPI** | `rate_limit.py`, `middleware.py`, `cache.py`, `run_server.py`, `main.py`, `routers/live.py` | DeepSeek `scout-flood-shield-b` (`.seek/board.jsonl` seq 39, 41, 42) | **Audited** (8 findings: 1 High, 3 Med, 4 Low) |
| **3. Admin Control Plane, Reset & Audit** | `admin_service.py`, `reset_service.py`, `audit_service.py`, `routers/admin.py`, `routers/reset.py`, `routers/volunteers.py` | DeepSeek `scout-admin-reset-b` (`.seek/board.jsonl` seq 37, 38, 40) | **Audited** (10 findings: 2 High, 5 Med, 3 Low) |
| **4. DB / Neon Postgres Parity & Live Graph SSE** | `db.py`, `database/schema.sql`, `seed.py`, `services/live_graph.py`, `routers/live.py` | GemLatch Recon (`task_20261225_074904_fa6bb6`, `.seek/area4_findings.md`) | **Audited** (7 confirmed: 2 High, 3 Med, 2 Low) |
| **5. Frontend Portals, Accessibility & XSS** | `frontend/*.html`, `frontend/css/styles.css`, `frontend/js/*.js` | `qa-frontend` | **Audited** (6 findings) |
| **6. PRD (`updated_on_qr_code.md`) & `API_CONTRACT.md` Parity** | `updated_on_qr_code.md`, `API_CONTRACT.md`, `backend/app/routers/*.py`, `schemas.py` | `qa-prd-contract` | **Audited** (5 findings) |

---

## Execution Protocol
1. **Complete Areas 4–6** in parallel (read-only forensic inspection with exact `file:line` citations).
2. **Consolidate** all confirmed findings into `SWARM_QA_REPORT.md` (separating confirmed defects from false positives/design trade-offs).
3. **GemLatch Cross-Review & Patching (3 disjoint waves):**
   - **GemLatch Wave A (Auth/Security & Anti-Flood):** Verify DeepSeek seq 28–42 findings against code, fix confirmed issues cleanly.
   - **GemLatch Wave B (Admin/Reset/Volunteer/DB/LiveGraph):** Verify DeepSeek + Area 4 findings, fix confirmed issues cleanly.
   - **GemLatch Wave C (Frontend & Contract + Repro Suite):** Verify Areas 5–6, fix confirmed UI/contract defects, and add regression tests in `backend/tests/test_qa_swarm_repro.py`.
4. **Final Gate:** `node --check` on all `frontend/js/*.js`, full `python -m pytest -v`, `bench_flood_1000rps.py`, and live `uvicorn` boot check.
