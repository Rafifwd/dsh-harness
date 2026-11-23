# D11 — Plan Mode: Gap Terjawab Sepenuhnya

> Ditulis 8 November 2026. **Menutup gap** yang berdiri sejak D5 §1.4 dan D9 §1.5.
> Sumber: `.agents/notes/archived/feature/2026-07-07-plan-mode.md` (36.077 byte) — ADR terlengkap yang saya baca sejauh ini.

---

## 1. Jawaban singkat

**Pertanyaan saya**: kalau plan mode mengaktifkan seksi prompt 2.506 karakter di order 500, apakah itu memutus cache?

**Jawaban DSH, dikutip langsung**: `[READ]`

> "A mode transition changes the system prompt at **order 50**, so **the cache path from that point onward changes**, but the **tool schemas and Code Mode SDK no longer churn**."

> ### ⚠ Koreksi angka: ADR bilang 50, prompt asli bilang 500
>
> ADR plan-mode (2026-07-07) menyebut **order 50**. Tapi metadata system prompt asli DSH menyebut **"Plan policy section (order 500; only while plan mode is active)"** — dengan URL ke commit `687f282e`.
>
> **Yang berlaku sekarang: 500.** Refactor `sparse-first-party-prompt-section-orders` (2026-08-25, D10) menetapkan `plan:policy` di 500, setelah ADR plan-mode ditulis.
>
> **Pelajaran**: ADR `archived` bisa **usang**. Untuk angka yang berlaku, cek prompt/kode aktual.

**Jadi: ya, cache break dari titik itu diterima — secara sadar.** Yang mereka hindari adalah kerusakan yang **lebih besar**: perubahan tool catalog.

---

## 2. Mekanisme sebenarnya

### 2.1 Bukan "fragmen muncul/hilang"

Saya membayangkan plan mode sebagai fragmen prompt yang di-toggle. **Bukan.**

Desain final: **session mode** — state yang **tercatat di log**.

> "The state is one `SessionEventMap` member: **`mode/set`**, a log-only, non-surface event carrying `{ mode: string }` with whole-value-replace semantics, plus a pure `foldMode(events)` that returns the mode in force — the last `mode/set`, or the default mode when none exists." `[READ]`

**Konsekuensinya**: *"resume, fork, dan compaction restore the mode with no extra machinery."* `[READ]`

Karena log adalah sumber kebenaran (D6), mode ikut terpulihkan otomatis.

### 2.2 Tiga hal yang dijaga tetap stabil

| Apa | Status saat transisi |
|---|---|
| **Tool catalog** | **Tidak berubah** — `exit_plan_mode` sudah ada di semua mode |
| **Skema tool native** | **Byte-identical** |
| **Code Mode SDK** | **Byte-identical** |

Dan yang berubah: **hanya seksi prompt** (sekarang di order 500, lihat koreksi di atas).

> "A transition therefore changes **only the system-prompt portion** of the attributable `request/header` on the next step, keeping reconstructability green **without changing native schemas or Code Mode's SDK**." `[READ]`

### 2.3 Mengapa tool catalog tidak boleh berubah

> "Loading `dsh-mode` still contributes **one stable `exit_plan_mode` schema in every mode**; that **fixed cost avoids tool-catalog churn at mode boundaries**." `[READ]`

**Ini keputusan yang berlawanan dengan intuisi.** Biayanya: satu tool schema selalu ada (mungkin 200–400 token) di **setiap** request, bahkan saat tidak dalam plan mode.

Manfaatnya: transisi mode tidak menyentuh tool catalog sama sekali.

Bandingkan dengan Claude Code (D5 §1.6): mereka juga menyimpan semua tool dan memakai `EnterPlanMode`/`ExitPlanMode` **sebagai tool**. **Dua vendor, keputusan arsitektural identik** — untuk alasan yang sama: cache.

### 2.4 Biaya yang mereka akui

Bagian "consequences": `[READ]`

> "The accepted costs: a pending user flip set while idle is **lost if the process dies** before the next turn (the UI re-applies)... A mode transition changes the system prompt at order 50, so **the cache path from that point onward changes**, but the tool schemas and Code Mode SDK **no longer churn**."

**Mereka memilih:** kehilangan flip saat idle (bisa dipulihkan UI) + cache break dari titik seksi itu, **dibanding** churn tool catalog.

---

## 3. Desain yang lebih halus dari dugaan saya

### 3.1 Mode TIDAK menegakkan apa pun

> "A mode deliberately **enforces NOTHING**: no execution gate, no tool filtering, no reach into the sandbox or approval knobs." `[READ]`

> "There is likewise **NO per-mode tool allow/deny list**... a mode's restraint is **its section's guidance plus the exit review**."

**Ini mengejutkan.** Plan mode di DSH bukan pengaman — ia hanya **panduan teks** + **review saat exit**.

> "**A mode restrains by guidance alone**: a model that ignores the section **CAN mutate during plan** — the review moment, the session log, and independent sandbox, approval, and filesystem policies are the containment surface." `[READ]`

**Artinya**: kalau kamu mau jaminan read-only saat planning, kamu mengaktifkan **sandbox mode** secara terpisah. Dua sumbu independen.

> "a user who wants a hard read-only floor while planning switches the sandbox-mode option **beside** the mode picker, **in either order**, and **neither axis disturbs the other**." `[READ]`

**Ini prinsip pemisahan yang tegas**: mode kolaborasi ≠ penegakan izin.

### 3.2 Mengapa tidak ada tool filtering

Mereka **mempertimbangkannya** dan menolak: `[READ]`

> "which tools a mode admits is an **effects question**, parked until tool definitions declare their effects"

**Jadi**: tool filtering menunggu sampai tool mendeklarasikan efeknya. Sampai itu ada, filtering akan salah.

Ini konsisten dengan D8 §2.1 (jangan menyimpulkan yang seharusnya dicatat).

### 3.3 Tool `exit_plan_mode` menolak di eksekusi, bukan saat didaftarkan

> "`exit_plan_mode` remains in the registered tool catalog across every mode and **rejects at execution unless the folded mode is `plan`**." `[READ]`

**Pola yang menarik**: schema selalu ada, tapi validasi terjadi saat runtime.

Ini memungkinkan cache-stability tanpa mengorbankan keamanan semantik.

### 3.4 Review exit memakai `userInteraction`, bukan permission

> "The exit review is **a question with options and feedback, not a permission**, so it lives inside the tool's execution over the user-interaction seam." `[READ]`

Perbedaan yang halus tapi penting: **pertanyaan** vs **izin**. Pertanyaan bisa dijawab dengan feedback; izin hanya ya/tidak.

> "Only exactly **one `Approve` selection consents**; every other shape **fails closed**." `[READ]`

Fail-closed, konsisten dengan prinsip D4 K8.

### 3.5 Narasi ke model hanya saat state berubah

> "When the flushed mode differs from the fold at the last `request/header`, the flush appends **one coalesced `context/message` notice** in the same frame ('The user switched this session to plan mode.')" `[READ]`

Dan aturan yang sangat hati-hati: `[READ]`

> "A **net-zero flip sequence** (plan then back, all before the boundary) **narrates nothing**; a tool-driven exit narrates through its own tool result instead; a mode set before the first turn **narrates nothing** — the section is the state statement."

**Prinsipnya**: *"a silently flipped prompt surface leaves the transcript arguing from a state the header no longer has."*

Ini alasan yang tajam: kalau prompt berubah diam-diam, transkrip akan berdebat dari state yang sudah tidak ada.

### 3.6 Subagent mewarisi mode lewat fork, bukan spawn

> "A **fork** child inherits for free — the parent's `mode/set` is inside the seeded prefix. A **spawn** child starts in the default mode." `[READ]`

Konsisten dengan D7 §3.2: fork mengambil `inheritedEventCount` dari sumber.

---

## 4. Rekonsiliasi dengan temuan sebelumnya

| Sumber | Klaim | Sekarang |
|---|---|---|
| **D5 §1.2** | 18 fragmen dengan SECTION_ORDERS, plan policy di 500 | **Benar.** Prompt asli mengonfirmasi **500**; ADR plan-mode menyebut 50 karena usang |
| **D5 §1.4** | "Plan policy di 500, muncul/hilang → potensi cache break. Tidak ditemukan mekanismenya" | **TERJAWAB**: cache break **diterima secara sadar**; yang dihindari adalah churn tool catalog |
| **D9 §1.5** | "PromptAssembly menyatukan titik perubahan, tapi masih mengubah prefix" | **Benar**, dan itulah yang diakui ADR |

### 4.1 Angka yang sekarang terkonfirmasi

**Prompt asli (commit `687f282e`) menyebut order 500.** ADR plan-mode menyebut 50 karena **lebih awal** (2026-07-07) daripada refactor sparse-orders (2026-08-25) yang menetapkan 500.

**D5 benar sejak awal.** ADR plan-mode usang pada angka ini.

---

## 5. Pola desain yang bisa disalin

### 5.1 "State di log, bukan di prompt"

Mode adalah `mode/set` event, bukan teks di prompt. Prompt hanya **proyeksi** dari state itu.

**Keuntungan**: resume/fork/compaction gratis.

### 5.2 "Biaya tetap lebih baik daripada churn"

Satu tool schema selalu ada (biaya tetap per request) lebih baik daripada tool catalog berubah (cache invalid setiap transisi).

**Cara menghitungnya**: biaya tetap × jumlah request vs cache miss × frekuensi transisi. Untuk mode yang jarang berubah, biaya tetap menang.

### 5.3 "Mode tidak menegakkan apa pun"

Kalau kamu ingin jaminan, pakai lapisan yang memang untuk itu (sandbox, approval). Jangan mencampur kolaborasi dengan penegakan.

**Ini pelajaran yang bisa dipakai di luar DSH.**

### 5.4 "Pertanyaan, bukan izin"

Untuk review yang butuh feedback, gunakan pertanyaan dengan opsi + teks bebas, bukan permission prompt ya/tidak.

### 5.5 "Narasi hanya kalau berubah"

Jangan beri tahu model bahwa sesuatu berubah kalau net-zero. Dan jangan biarkan prompt berubah diam-diam.

---

## 6. Anti-hipotesis

### 6.1 Apakah desain ini sudah berlaku?

**Status `archived`**, diarsipkan 2026-07-26, dengan **dua supersede**:
- Vocabulary `dsh-mode`/`ctx.modes` → `dsh-plan-mode`/`ctx.planMode`
- ACP mapping dihapus

**Jadi**: keputusan intinya berlaku (mode tidak menegakkan apa pun, tool catalog stabil), tapi nama API berubah. `[READ]`

### 6.2 Apakah biaya `exit_plan_mode` sepadan?

**Bantahan**: satu tool schema di setiap request untuk fitur yang jarang dipakai.
**Tanggapan**: **Tidak ada angka** berapa token schema itu. Kalau 300 token, pada 100 request = 30.000 token terbuang kalau tidak pernah pakai plan mode.

Tapi **biaya cache miss** dari churn tool catalog bisa jauh lebih besar (D4 §2, Neuralwatt: perubahan tool list = break 20x lebih mungkin).

**Perhitungan mereka**: tidak dipublikasikan. `[GAP]`

### 6.3 Apakah "mode tidak menegakkan apa pun" aman?

**Bantalan**: model bisa memutasi file saat plan mode.
**Tanggapan**: **Ya**, dan mereka mengakuinya: *"a model that ignores the section CAN mutate during plan"*. Mitigasinya: review exit, session log, dan sandbox/approval terpisah.

**Ini pilihan filosofis**: percaya pada panduan + review, bukan pada gate teknis di lapisan mode.

### 6.4 Apakah ini konsisten dengan M2 K8 (fail-closed)?

**Sebagian.** Exit review fails closed (hanya satu `Approve` yang dihitung). Tapi plan mode sendiri **tidak** fail-closed — ia tidak menegakkan apa pun.

**Rekonsiliasi**: fail-closed berlaku untuk **izin**, bukan **panduan**. Plan mode adalah panduan.

---

## 7. Gap

1. **Angka token `exit_plan_mode` schema** — tidak disebut.
2. **Order sebenarnya sekarang**: `plan:policy` 500 atau `mode:policy` 50?
3. **Apakah `dsh-plan-mode` masih ada** setelah supersede?
4. **Perhitungan biaya** biaya-tetap vs cache-miss — tidak dipublikasikan.
5. **Apakah tool lain juga punya pola "selalu ada, tolak saat eksekusi"** — belum diperiksa.

---

## 8. Sumber

1. `raw/dsh/adr/plan-mode.md` — 36.077 byte, status `implemented`, diarsipkan 2026-07-26. `[READ]`
2. D5 §1.2, §1.4 — deskripsi awal. `[internal]`
3. D9 §1.5 — gap yang sekarang tertutup. `[internal]`
4. D10 §1 — tabel order lengkap. `[internal]`
5. D4 §2 — biaya cache dari perubahan tool list. `[internal]`
6. Claude Code — `EnterPlanMode`/`ExitPlanMode` sebagai tool. `[READ]`
