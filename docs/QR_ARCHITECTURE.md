# Envision — QR Code Generation & Scanning Architecture

This document describes the exact QR pass generation, on-device scanning, and backend verification architecture currently implemented in **Envision**.

---

## 1. End-to-End Flow

```text
[Student Registration / Seed]
   └── Backend assigns permanent opaque qr_token (e.g., ENV-AIT-1001)
         │
         ▼
[Student Portal (/student)]
   ├── GET /api/v1/students/me/qr
   ├── qrcode-generator (v1.4.4) renders ISO/IEC 18004 SVG (#000 on #fff, margin 4)
   └── Optional PNG export ("Download QR Pass" -> 600x700 canvas)
         │
         ▼
[Volunteer Portal (/volunteer)]
   ├── Live Camera Mode (HTTPS / localhost):
   │     ├── WebRTC getUserMedia (640x480, rear camera preferred)
   │     ├── Persistent stream (stays open across students)
   │     └── 80ms loop (~12.5 FPS): BarcodeDetector -> jsQR (360px downscaled)
   ├── Photo Capture Fallback (works over plain HTTP on mobile Wi-Fi):
   │     └── <input type="file" accept="image/*" capture="environment">
   └── Client Deduplication:
         └── isVerifying lock + 2800ms per-(gameId, token) cooldown
         │
         ▼
[FastAPI Backend + Neon PostgreSQL + Redis]
   ├── POST /api/v1/qr/verify (SlowAPI limit: 30/min)
   │     ├── Validates volunteer assignment to game_id
   │     ├── Looks up student by indexed users.qr_token
   │     └── Checks participations(student_id, game_id) for prior entry
   └── POST /api/v1/participation (SlowAPI limit: 60/min)
         ├── Transactional insert with idempotency_key + UNIQUE(student_id, game_id)
         ├── Authoritative points (winner = 10, participant = 5)
         ├── Inserts audit_logs entry
         └── Invalidates Redis competition caches
```

---

## 2. QR Code Generation (Student Side)

- **Files:** `backend/app/routers/auth.py`, `backend/app/routers/admin.py`, `frontend/student.html`, `frontend/js/qr.js`, `frontend/js/student.js`
- **Payload Design:** The QR code encodes **only an opaque token** (`ENV-<COLLEGE_CODE>-<HEX>`). No student scores, rankings, or personal fields are embedded in the QR code.
- **Rendering:** `renderQRPassSVG(token, size = 200)` uses **`qrcode-generator` (`v1.4.4`)** with error-correction level `M`, a 4-module quiet zone (`margin = 4`), pure `#000000` modules on `#ffffff`, and `shape-rendering="crispEdges"`.
- **Downloadable Pass:** `downloadQRPassAsPNG()` renders the SVG onto a `600×700` white canvas with the student's token, name, and college, exporting `envision-qr-<TOKEN>.png`.

---

## 3. QR Code Scanning (Volunteer Side)

- **Files:** `frontend/volunteer.html`, `frontend/js/volunteer.js`
- **On-Device Decoding:** Decoding runs 100% in the volunteer's browser; the backend never receives raw camera images.
- **Live Video Pipeline (`startScanner` / `scanLoop`):**
  - Checks `window.isSecureContext` and `navigator.mediaDevices.getUserMedia` (required by mobile browsers for live video).
  - Opens `getUserMedia` once with `{ facingMode: { ideal: "environment" }, width: { ideal: 640 }, height: { ideal: 480 } }` (with `{ video: true }` fallback).
  - Keeps the camera stream warm across consecutive scans so volunteers don't wait for camera re-initialization.
  - Polls every `80ms` (`~12.5 FPS`):
    1. **Native `BarcodeDetector`** (`qr_code` format) when supported by the browser/OS.
    2. **`jsQR` (`v1.4.0`)** on a downscaled `360px` canvas (`willReadFrequently: true`, `inversionAttempts: "dontInvert"`) as fallback.
- **Universal Photo Fallback (`decodeImageFile`):**
  - Uses `<input type="file" accept="image/*" capture="environment">` so phones on plain `http://` Wi-Fi can still scan using the native camera app.
  - Decodes via `BarcodeDetector` or multi-scale `jsQR` (`1000px`, `640px`, `400px` with `inversionAttempts: "attemptBoth"`).
- **Duplicate Request Prevention (`handleDetectedToken`):**
  - Ignores frames while `isVerifying === true`.
  - Ignores re-detections of the active verified student (`currentVerified`).
  - Enforces a `2800ms` (`SCAN_COOLDOWN_MS`) cooldown per `(gameId, token)`.

---

## 4. Backend Validation & Data Integrity

- **Files:** `backend/app/routers/volunteers.py`, `backend/app/services.py`, `database/schema.sql`
- **`POST /api/v1/qr/verify`** (`@limiter.limit("30/minute")`):
  - `verify_volunteer_game_assignment()` ensures the volunteer is assigned to `game_id` (`403` otherwise).
  - Queries `users` by indexed `qr_token` and checks `participations` for `(student_id, game_id)`.
- **`POST /api/v1/participation`** (`@limiter.limit("60/minute")`):
  - Runs inside `db.transaction()`.
  - Checks `idempotency_key` for safe retries (`idempotent_replay: true`).
  - Inserts with database-enforced `UNIQUE (student_id, game_id)` (`409 Conflict` on duplicate/concurrent scans).
  - Writes an `audit_logs` record and calls `cache.invalidate_competition_caches()`.
