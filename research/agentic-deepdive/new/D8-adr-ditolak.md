# D8 — Apa yang DeepSeek Harness Tolak, dan Mengapa

> Lapisan 8 (bonus). Ditulis 8 November 2026.
> Sumber: 8 ADR di `.agents/notes/rejected/`, diunduh ke `raw/dsh/adr/`.
>
> **Ini dokumen paling langka di seluruh korpus.** Kebanyakan proyek menyimpan keputusan yang *diambil*. DSH menyimpan keputusan yang *dibuang* — beserta argumen, kriteria penerimaan, dan **apa yang mereka rela kehilangan**.

---

## 1. Format ADR DSH

Setiap ADR punya struktur:

```
# Agent Note: <judul>
Status: rejected — <alasan satu kalimat>
## Problem       — apa masalahnya, apa yang ada sekarang
## Proposal      — apa yang diusulkan
## Acceptance criteria — apa yang harus benar kalau diterima
## What we give up  — ← BAGIAN PALING PENTING
## Alternatives considered (kadang)
## Risks (kadang)
## Related
```

**"What we give up"** adalah bagian yang hampir tidak pernah ada di dokumen teknis lain. Ia memaksa penulis mengakui biaya keputusannya.

---

## 2. Delapan penolakan, dikelompokkan

### 2.1 Penolakan karena **kehilangan informasi**

#### a. Jangan hapus batas step yang durable

**Proposal**: jadikan turn satu-satunya batas durable; hapus `step/start` dan `step/end`; simpulkan grup step dari field `(turn, step)`.

**Alasan penolakan**: `[READ]`

> "`step/end` is the **durable indication that a model step finished**, and keeping the symmetric `step/start` / `step/end` pair makes **crash repair, invariants, and transcript inspection clearer** than inferring completion from adjacent step-scoped events."

Argumentasi penolak yang tajam:

> "A **bare `step/start` is likewise useful for a model request that began but produced no chunks before failing**."

**Yang akan hilang**: `[READ]`

> "The log no longer records '**a model request started but produced no event before the process died**' as a durable fact... That loss is **not acceptable** while the session log is the durable replay and audit surface."

**Pelajaran**: informasi yang "bisa disimpulkan" tidak sama dengan informasi yang "tercatat". Untuk sistem yang mengandalkan replay, mencatat lebih baik daripada menyimpulkan.

#### b. Jangan potong turn yang terputus

**Proposal**: saat load, simpan hanya turn terakhir yang selesai; buang semua event setelah `turn/end` terakhir.

**Alasan penolakan**: `[READ]`

> "a single turn can contain **substantial real work**, including many steps and large tool output. Preserving interrupted turns is preferable to **silently dropping that tail** on load."

Dan kritik terhadap mekanisme yang ada sekarang: `[READ]`

> "It also **invents events that never happened**. A synthetic tool result is useful because it makes provider history valid, but it also means the resumed log contains **model-visible text that no tool produced**."

**Yang akan hilang**: `[READ]`

> "A crash can lose real work from the final turn: assistant text, tool calls, and tool output appended after the previous `turn/end`."

**Catatan penting**: yang ditolak adalah **dua** pendekatan buruk sekaligus:
1. Membuat event sintetis (berbohong tentang apa yang terjadi)
2. Memotong tail (membuang kerja nyata)

Yang dipertahankan adalah pendekatan ketiga: **pertahankan + perbaiki dengan penanda jujur**. `interruptedTurnClosers()` membuat `tool/result` error dan `turn/end { kind: 'interrupted' }`.

Tapi proposal juga mengakui bahwa solusi ideal belum ada: *"A future 'recover partial crashed work' feature should be designed as an **explicit user-facing recovery view**, not as synthetic events silently inserted into the canonical transcript."* `[READ]`

---

### 2.2 Penolakan karena **kesiapan yang belum terbukti**

#### c. Jangan gabungkan paket compaction

**Proposal**: gabungkan `dsh-compaction` (interface) dan `dsh-compaction-basic` (implementasi) jadi satu paket, karena hanya ada satu backend.

**Alasan penolakan**: `[READ]`

> "**More compaction backends are planned**, so the Service Definition and basic provider packages remain separate."

**Yang akan hilang** (kalau digabung): *"It adds a package manifest, README, project boundary, dependency edge, abstract forwarding class, generated catalog entries, and composition wiring **without demonstrating backend substitution**."* `[READ]`

**Tapi ada argumen yang lebih kuat dalam proposal yang ditolak**: `[READ]`

> "The capability-seam decision requires a **real interface, implementation, and consumer** rather than a **preemptive split**... A possible future implementation **does not justify the current package boundary**."

**Ini penolakan yang menarik**: proposal yang ditolak justru **lebih sesuai** dengan prinsip yang DSH sendiri tetapkan (D2 §2: seam harus punya tiga peran nyata). Yang menang adalah pertimbangan "backend akan datang".

`[KONTRADIKSI INTERNAL]`: D2 menyatakan *"one role alone is not a seam"*, tapi paket `compaction` dipertahankan sebagai seam meski hanya punya satu implementasi dan satu konsumen.

#### d. Jangan gabungkan interface persistensi

**Alasan penolakan**: `[READ]`

> "the separate persistence Service Definition package is the **intended modular role split** for the durable-persistence capability seam."

Sama polanya dengan (c) — seam dipertahankan meski belum ada substitusi.

#### e. Jangan hapus API registrasi skill runtime

**Proposal**: hapus API registrasi skill runtime karena tidak dipakai.

**Alasan penolakan**: `[READ]`

> "Direct runtime skill registration is an **intentional extension path for third-party plugins**."

**Pelajaran**: "tidak dipakai sekarang" ≠ "tidak akan dipakai". Untuk platform dengan ekosistem plugin, API yang belum dipakai internal bisa jadi titik masuk eksternal.

---

### 2.3 Penolakan karena **bukti empiris**

#### f. Jangan ganti timer bawaan dengan promise buatan sendiri

**Proposal**: ganti `sleep` buatan sendiri dengan `node:timers/promises`.

**Alasan penolakan** — dan ini yang paling menarik: `[READ]`

> "implementation (PR #679) **falsified the parity premise**: vitest's fake clock **does not intercept `node:timers/promises`**, so the swap costs deterministic test control."

**Mereka mengimplementasikannya, menemukan asumsinya salah, lalu membatalkannya.**

Dan yang lebih penting — ADR ini **ada** karena: `[READ]`

> "recorded so the survey is not re-run from scratch"

**Pelajaran**: ADR penolakan berfungsi sebagai **memori organisasi**. Tanpa itu, setiap engineer baru akan mencoba ide yang sama.

#### g. Jangan tukar dependensi (audit "net simplification")

**Judul lengkap**: *"dependency swaps rejected by NIH audit"*. Status: `[READ]`

> "every swap below **fails the net-simplification bar on evidence**; recorded so the survey is **not re-run from scratch**"

Ini ADR terbesar (14.956 byte) — berisi audit banyak swap.

**"NIH audit"** = Not Invented Here. Mereka mengaudit diri sendiri untuk kecenderungan membangun sendiri, dan **menolak** swap yang tidak lolos bar bukti.

**Pelajaran**: audit bias internal harus punya **kriteria kuantitatif**, bukan perasaan.

---

### 2.4 Penolakan karena **kompleksitas runtime**

#### h. Jangan pakai registry skema event runtime

**Proposal**: registry skema peristiwa saat runtime, divalidasi Zod.

**Alasan penolakan**: `[READ]`

> "runtime event-schema registry declined; event maps **stay compile-time**, Zod validates **projection state**, migrations validate **durable payloads**"

**Pemisahan tiga lapis validasi:**
- Event map: **compile-time** (TypeScript)
- Projection state: **Zod** saat runtime
- Durable payload: **migrasi** saat load

**Pelajaran**: tidak semua validasi harus runtime. Kalau bisa di compile-time, lakukan di sana — lebih murah dan lebih awal.

---

## 3. Pola yang muncul dari 8 penolakan

| Pola | Contoh |
|---|---|
| **"Bisa disimpulkan" ≠ "tercatat"** | step boundaries |
| **Jangan buang kerja nyata untuk kesederhanaan** | truncate interrupted turns |
| **Jangan berbohong di log** | synthetic events |
| **"Belum dipakai" ≠ "tidak perlu"** | skill registry API |
| **Kesiapan boleh, tapi akui biayanya** | compaction split |
| **Kalau diimplementasi dan asumsinya salah, batalkan** | timer promises |
| **Catat penolakan supaya tidak diulang** | NIH audit |
| **Validasi sedini mungkin** | event schemas |

---

## 4. Yang membuat format ini berharga

### 4.1 "What we give up" memaksa kejujuran

Setiap ADR menyatakan apa yang hilang. Contoh paling jelas:

> "That loss is **not acceptable** while the session log is the durable replay and audit surface."

Mereka tidak bilang "tidak ada kerugian". Mereka bilang "kerugiannya tidak bisa diterima, jadi kami tolak".

### 4.2 "Recorded so the survey is not re-run from scratch"

Frasa ini muncul **dua kali** (timer, NIH audit). Ini fungsi eksplisit ADR penolakan: **mencegah pengulangan kerja**.

Bandingkan dengan kebanyakan proyek di mana engineer baru akan mencoba ide yang sama setiap 6 bulan.

### 4.3 Ada kriteria penerimaan untuk proposal yang **ditolak**

ADR (b) dan (c) punya bagian "Acceptance criteria" lengkap — meski ditolak. Artinya usulan itu **cukup serius** untuk dirancang sampai bisa diterima, lalu diputuskan tidak.

Ini berbeda dari "ide yang dibuang sebelum dipikirkan".

---

## 5. Anti-hipotesis

### 5.1 Apakah ADR penolakan ini benar-benar dipakai, atau hanya formalitas?

**Bantahan**: mungkin hanya dokumentasi yang tidak dibaca.
**Tanggapan**: sebagian besar merujuk ke ADR lain (`Related`), dan merujuk ke keputusan yang **diimplementasi**. Contoh: (a) merujuk ke `turn-enclosure-invariant` (archived) dan mempengaruhi (b). Ini menunjukkan jaringan keputusan yang hidup.

Tapi saya **tidak bisa memverifikasi** apakah engineer DSH benar-benar membacanya. `[BELUM DIVERIFIKASI]`

### 5.2 Apakah penolakan (c) dan (d) konsisten dengan prinsip seam?

**Bantahan**: tidak. D2 menyatakan seam butuh tiga peran nyata.
**Tanggapan**: **Benar, ada inkonsistensi.** Proposal yang ditolak justru lebih setia pada prinsip. Yang menang adalah pertimbangan "backend akan datang" — yang menurut proposal sendiri *"does not justify the current package boundary"*.

Ini bukan kegagalan fatal, tapi menunjukkan bahwa prinsip arsitektur **kalah dari pertimbangan praktis** kadang-kadang, dan mereka **mencatatnya** alih-alih menyembunyikannya.

### 5.3 Apakah 8 ADR ini mewakili seluruh penolakan?

**Bantahan**: mungkin banyak penolakan yang tidak dicatat.
**Tanggapan**: **Hampir pasti benar.** Yang tercatat adalah yang dianggap cukup penting untuk didokumentasikan. Penolakan kecil di PR review tidak masuk sini.

### 5.4 Apakah ADA ADR di `archived/` yang juga berisi penolakan?

**Bantahan**: `archived/architecture` berisi **185 file** — mungkin ada penolakan yang diarsipkan, bukan ditolak.
**Tanggapan**: **Kemungkinan besar ya.** `archived` = keputusan yang sudah tidak relevan (diimplementasi lalu diganti), bukan yang ditolak. Tapi batasnya tidak jelas tanpa membaca.

`[GAP]`

---

## 6. Yang bisa disalin untuk proyek lain

Template minimal:

```markdown
# Agent Note: <judul keputusan>
Status: rejected — <alasan satu kalimat, cukup untuk dipahami tanpa membaca>

## Problem
Apa yang ada sekarang, apa masalahnya, apa yang dikorbankan.

## Proposal
Apa yang diusulkan, cukup detail untuk diimplementasi.

## Acceptance criteria
Apa yang harus benar kalau diterima.

## What we give up
Apa yang hilang. ← JANGAN dilewati.

## Alternatives considered
Apa lagi yang dipertimbangkan dan mengapa kalah.

## Related
ADR lain yang terkait.

## Risks
```

**Aturan yang membuatnya bekerja**: alasan penolakan harus ada di baris `Status:`, sehingga orang bisa memutuskan apakah perlu membaca seluruhnya.

---

## 7. Gap

1. **185 ADR di `archived/`** — belum dibaca. Kemungkinan berisi keputusan yang diimplementasi lalu diganti, yang juga berharga.
2. **`proposed/`** — 6 file + subdirektori, belum dibaca. Berisi proposal yang belum diputuskan.
3. **`implemented/`** — 8 file + subdirektori, belum dibaca.
4. **Apakah penolakan (c) dan (d) masih berlaku** — apakah sekarang sudah ada backend kedua.
5. **NIH audit lengkap** — 14.956 byte, hanya dibaca status-nya.

---

## 8. Sumber

1. `raw/dsh/adr/rejected_architecture_2026-06-16-typed-event-schemas.md` `[READ]`
2. `raw/dsh/adr/rejected_simplification_2026-06-20-drop-durable-step-boundaries.md` `[READ]`
3. `raw/dsh/adr/rejected_simplification_2026-06-20-truncate-interrupted-turns.md` `[READ]`
4. `raw/dsh/adr/rejected_simplification_2026-06-20-fold-session-persistence-interface.md` `[READ status]`
5. `raw/dsh/adr/rejected_simplification_2026-07-12-prune-unused-skill-registry-api.md` `[READ status]`
6. `raw/dsh/adr/rejected_simplification_2026-07-19-fold-compaction-package-split.md` `[READ]`
7. `raw/dsh/adr/rejected_simplification_2026-07-26-builtin-timer-promises-for-hand-rolled-sleeps.md` `[READ status]`
8. `raw/dsh/adr/rejected_simplification_2026-07-26-dependency-swaps-rejected-by-nih-audit.md` `[READ status]`
9. D2, D3, D6 — arsitektur dan lifecycle. `[internal]`
