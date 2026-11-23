# X4 — Panduan Alur Kerja (Workflow Playbook) DSH v4: "Ship-Grade Harness"

> **Status Sistem:** Aktif & Terpasang (Arsitektur Hybrid-Balanced Roster **Opsi A+**)
> **Lokasi Modul Inti:** `~/Projects/dsh-routingV2/` (`protocol-router.mjs`, `repeat-guard.mjs`, `review-gate.mjs`, `dispatch-guard.mjs`, `controller.mjs`, `persistence.mjs`)
> **Skills Terdistilasi:** `~/.agents/skills/ship-protocol/SKILL.md` & `~/.agents/skills/ui-craft/SKILL.md`
> **Dokumen Terkait:** [`A1-evaluasi-dan-jawaban-strategis.md`](A1-evaluasi-dan-jawaban-strategis.md) · [`X3-MASTERPLAN-dsh-v4-deepseek1017.md`](X3-MASTERPLAN-dsh-v4-deepseek1017.md)

---

## 0. Aturan Emas Pertama: Selalu Mulai di Sesi Baru (`/new`)

DSH membekukan daftar model subagent yang diizinkan (`subagent/model-selection-policy`) pada saat sesi pertama kali dibuat demi menjaga stabilitas KV cache (`S1 Prefix stabil`).
- **Sesi lama (resume)** masih memegang daftar model sesi saat dibuat.
- **Sesi baru (`/new`)** otomatis memuat **28 model Pro (`nine-router`) + 2 model non-Pro (`nine-router-nonpro`)** dari `cordis.patch.yml` (termasuk `ag/gemini-4-hydrogen-{high,xhigh,medium,low}`, `ag/claude-sonnet-4-6`, `ag/claude-sonnet-5-5-high`, `ag/gemini-4-argon-high`, dan `ag/gemini-3.8-flash-high`).

---

## 1. Dua Mode Mengemudi: "Auto-Pilot (`deepseek-1017` / `hydrogen-high`)" vs "Dual-Gear (`Hydrogen-xhigh` + `deepseek-1017`)"

Anda memiliki dua cara menjalankan DSH v4 dengan skema **Opsi A+** yang menjaga kuota tetap irit dan kecepatan naik 3× lipat:

| Mode | Kapan Dipakai | Cara Menjalankan di TUI |
|---|---|---|
| **Mode 1: Auto-Pilot (Default Harian)**<br>Main Model **`hive/deepseek-ai/deepseek-v4.1-flash-1017`** *(Co-Primary: `ag/gemini-4-hydrogen-high`)* | Untuk 85% pekerjaan harian (fitur, UI, bugfix, fullstack app). Jika memilih `ag/gemini-4-hydrogen-high` sebagai TUI utama, reviewer wajib `glm` / `claude` (`G0/G2`). | Biarkan TUI di `deepseek-v4.1-flash-1017` (`effort: high`) atau `ag/gemini-4-hydrogen-high`. Saat butuh arsitektur, baca massal, SVG, atau review UI, orkestrator memanggil `ag/gemini-4-hydrogen-xhigh`, `ag/gemini-4-hydrogen-medium`, `ag/gemini-3.8-flash-high`, dan `ag/claude-sonnet-4-6`. |
| **Mode 2: Dual-Gear (Proyek Baru / Arsitektur Rumit)**<br>Gear 1 (Non-Looping) = **`ag/gemini-4-hydrogen-xhigh`** *(atau `ag/gemini-4-argon-high`)*<br>Gear 2 (Looping) = **`deepseek-v4.1-flash-1017`** / **`hydrogen-high`** | Saat memulai produk dari nol, membedah PRD rumit, atau merancang desain/arsitektur dengan otak Frontier tercepat (AA Index 54, 188 tok/s) sebelum masuk loop coding. | 1. **Fase Non-Looping (1–3 turn):** Pakai `/model ag/gemini-4-hydrogen-xhigh`. Ketik `/grill <ide>` atau `/spec <ide>` sampai `docs/spec/ACTIVE-SPEC.md` terkunci.<br>2. **Fase Looping (Grinding Kode):** Ganti ke `/model hive/deepseek-ai/deepseek-v4.1-flash-1017` (atau tetap di `ag/gemini-4-hydrogen-high` dengan reviewer `glm`/`claude`), lalu eksekusi `docs/spec/ACTIVE-SPEC.md`. |

---

## 2. Diagram Alur End-to-End DSH v4 (9 Langkah dari Prompt Singkat ke Produk Jadi)

```text
╔══════════════════════════════════════════════════════════════════════════════╗
║ FASE 1: NON-LOOPING & READINESS GATE (Mengunci Arah Sebelum Kode Ditulis)    ║
║ Model: ag/gemini-4-hydrogen-xhigh (Dual-Gear) ATAU deepseek-1017 (Auto)      ║
╚══════════════════════════════════════════════════════════════════════════════╝
  [Langkah 1] Anda mengetik 1 kalimat pendek (biasa / `/grill` / `/spec` / `/ship`)
        │
        ▼
  [Langkah 2] INTERSEPSI OTOMATIS (`protocol-router.mjs` @ `agent/pre-step`)
        ├── Klasifikasi intent dalam <1 ms (0 token jika cuma tanya jawab biasa!).
        ├── Suntikkan protokol spesifik intent di akhir pesan user (0% cache break!).
        └── Aktifkan Pre-Write Readiness Gate: BLOKIR `write`/`edit` ke `src/` atau `app/`
            sampai spesifikasi & kesiapan desain dikunci.
        │
        ▼
  [Langkah 3] SCAN REPO & ASET CEPAT (15 Detik)
        ├── Cek `HANDOFF.md`, `AGENTS.md`, `assets/`, dan `.git` (rencanakan `git init`
        │   jika belum ada repo git!).
        └── Jika ada URL referensi (mis. situs klien), utus subagent `reader`
            (`ag/gemini-4-hydrogen-medium`) untuk REA & mengunduh aset asli.
        │
        ▼
  [Langkah 4] WAWANCARA `/grill-me` 1 PUTARAN (`ask_user_question` — 4 Kartu Klik)
        ├── [Kartu 1] Arah Tema Visual & Kepadatan Layout Mobile (2–3 opsi konkret)
        ├── [Kartu 2] Pemanfaatan Aset Brand Lokal & Referensi (anti-monogram palsu!)
        ├── [Kartu 3] Strategi Visual: Rich 2D Custom SVG via Gemini 3.8 Flash High
        │             (Recommended) vs Interactive 3D (Three.js) vs Minimal
        └── [Kartu 4] Batas Klaim Copywriting & Data (hanya fakta PRD/CSV, anti-halu!)
        │
        ▼
  [Langkah 5] KOMPILASI SPESIFIKASI & DESIGN SYSTEM TUNGGAL
        ├── Tulis `docs/spec/ACTIVE-SPEC.md` (Tujuan, Aturan Visual/Copy, Vertical
        │   Slices S1..Sn, dan Perintah Oracle Deterministik).
        ├── Jalankan CLI Python `ui-craft` 1x -> `design-system/<slug>/MASTER.md`.
        └── Panggil `architect` (`ag/gemini-4-hydrogen-xhigh`) / `director`
            (`ag/gemini-4-argon-high`) 1 pass untuk validasi kontrak DB/API/Slices.

╔══════════════════════════════════════════════════════════════════════════════╗
║ FASE 2: LOOPING EKSEKUSI PER VERTICAL SLICE (Grinding Cepat & Bebas Macet)   ║
║ Model Utama: deepseek-1017 ATAU co-primary ag/gemini-4-hydrogen-high         ║
╚══════════════════════════════════════════════════════════════════════════════╝
  [Langkah 6] EKSEKUSI SLICE DEMI SLICE (S1 -> S2 -> ... -> Sn)
        ├── Aturan Konteks <120k Token: Untuk slice kecil (<40 step) kerjakan langsung;
        │   untuk slice besar, delegasikan ke Fresh Worker (`deepseek-1017` segar)
        │   agar konteks induk tidak pernah membusuk seperti 800k token di `tennis-book`.
        ├── Pembuatan Aset SVG & Ikon: Didelegasikan ke subagent `svg_author`
        │   (`ag/gemini-3.8-flash-high`) -> menghasilkan komponen SVG bersih
        │   (`stroke="currentColor"`, 0 emoji sistem `🔒 ◔ ▣`!).
        ├── Pertahanan Anti-Loop (`repeat-guard.mjs` + `S4b`):
        │   - Salah format model ID / `update_goal` langsung diberi contoh payload benar.
        │   - Kegagalan identik ke-4 langsung diblokir sebelum membakar kuota.
        └── Pertahanan Anti-`"Lanjut"` (`agent/turn-stopping` Stop Guard):
            - Selama `todo_write` masih `in_progress` dan tidak ada pertanyaan ke user,
              agen otomatis di-steer (maks 2x/turn) untuk menyelesaikan slice &
              mematikan server background sementara tanpa menunggu Anda mengetik "lanjut"!

╔══════════════════════════════════════════════════════════════════════════════╗
║ FASE 3: DUAL GATE VERIFIKASI & PENYERAHAN (Standar Setara Claude Code Pro)   ║
╚══════════════════════════════════════════════════════════════════════════════╝
  [Langkah 7] GATE 1 — ORACLE DETERMINISTIK & BROWSER NYATA
        ├── Wajib hijau: `typecheck` + `lint` + `test` + `e2e` + `build` (exit code 0).
        └── Wajib cek browser nyata (Puppeteer / Vision `ag/gemini-4-hydrogen-high` di
            viewport `390px` & `1440px`): 0 kontras gagal WCAG AA, 0 overflow,
            0 target sentuh <44px, 0 state nyangkut saat navigasi.
        │
        ▼
  [Langkah 8] GATE 2 — REVIEW INDEPENDEN LINTAS-KELUARGA (Ditegakkan `review-gate.mjs`)
        ├── Gate Logika / SQL / Race Condition:
        │   ──► Subagent `hive/zai-org/glm-5.3-flash` (`oc/glm-5.3-flash-free`)
        │       atau eskalasi `ag/claude-sonnet-5-5-high`
        ├── Gate Produk, UI/UX Anti-Slop, & Kejujuran Copywriting (1 Pass Konsolidasi):
        │   ──► Subagent **`ag/claude-sonnet-4-6`** @ `nine-router-nonpro` (:20129)
        └── (Opsional Khusus Rilis Akhir / Security Kritis: 1x `ag/claude-opus-5-5-high`)
        │
        ▼
  [Langkah 9] REVISI TERARAH (Maks 1x) -> GIT COMMIT (`git-workflow`) -> SIAP DEMO!
```

---

## 3. Kamus Perintah Cepat: Kapan Anda Mengetik Apa?

Anda tidak perlu lagi menulis prompt panjang. Cukup gunakan **5 pola input** ini sesuai situasi:

| Situasi Anda | Apa yang Anda Ketik di TUI | Apa yang Dilakukan Sistem Secara Otomatis |
|---|---|---|
| **1. Bikin Aplikasi / Fitur / Redesign UI Baru** *(Paling Sering)* | Ketik biasa 1 kalimat:<br>`buatkan sistem booking tennis untuk jatinangorgolf.com`<br>**ATAU** pakai perintah:<br>`/ship buatkan sistem booking tennis untuk jatinangorgolf.com` | Menyala penuh dari **Langkah 1 s/d Langkah 9**: Repo Scan (`Hydrogen-medium`) → 1× klik `/grill-me` → `ACTIVE-SPEC.md` + `MASTER.md` → Architect `Hydrogen-xhigh` / Director `Argon-high` → Slice Workers (`DeepSeek 1017` / `Hydrogen-high`) + SVG `3.8-flash-high` → Browser QA → Gate GLM / Sonnet 5.5 + Gate Claude Sonnet 4.6. |
| **2. Ide Masih Mentah, Mau Di-Grill & Diskusi Desain/Arsitektur Dulu (Tanpa Ubah Kode)** | `/grill aku mau bikin fitur X tapi masih bingung alur pembayaran dan tampilan tabelnya` | Mengunci agen di mode wawancara pohon keputusan (`/grill-me`) & audit aset untuk menghasilkan opsi desain + `docs/spec/ACTIVE-SPEC.md` tanpa menyentuh `src/`. *(Sangat cocok dijalankan dengan model `ag/gemini-4-hydrogen-xhigh` atau `ag/gemini-4-argon-high`!)* |
| **3. Mau Ubah Prompt 1 Kalimat Jadi Dokumen Spesifikasi & Rencana Slice Lengkap** | `/spec tambahkan panel admin verifikasi bukti transfer, blokir slot, dan export CSV` | Memindai kode saat ini, menanyakan ambiguitas material 1× (jika ada), lalu menyusun `docs/spec/ACTIVE-SPEC.md` lengkap beserta pembagian *Vertical Slices* dan kontrak tesnya. |
| **4. Spec & Tes Sudah Siap, Mau Ditinggal Jalan Otomatis Beronde-ronde** | `/goal Selesaikan slice S2 sampai S4 di docs/spec/ACTIVE-SPEC.md sampai pnpm typecheck, pnpm test, dan pnpm e2e lulus 100%` | Menjalankan loop otonom lintas-ronde (`dsh-goal`) di atas rel `ACTIVE-SPEC.md` dan oracle tes deterministik, dikawal `repeat-guard.mjs` agar tidak pernah terjebak loop error berulang. |
| **5. Fix Bug Cepat / Pertanyaan Baca Kode** | Ketik langsung:<br>`kenapa waktu ganti tanggal di CourtGrid slot yang dipilih sebelumnya masih nyangkut? perbaiki.` | `protocol-router.mjs` mengenali intent `BUGFIX` (atau `TRIVIAL_QA`): **melewati `/grill-me` (0 basa-basi!)**, langsung memuat `diagnosing-bugs` + `tdd` (tes merah → fix surgical → tes hijau). |

*(Tips Bypass Cepat: Jika suatu saat Anda sudah menulis spesifikasi sangat lengkap di prompt pertama dan ingin langsung ngoding tanpa ditanya `/grill-me`, cukup tambahkan kata **`skip grill`** atau **`langsung eksekusi tanpa tanya`** di akhir prompt Anda.)*

---

## 4. Peta Tugas Model Aktif di DSH v4 (Opsi A+ Hybrid-Balanced Roster)

Tabel ini adalah pemetaan ke-13 peran `ROSTER` aktif serta aturan lintas-keluarga di `cordis.patch.yml`:

| Peran di Sistem (`ROSTER`) | Model Utama (`provider`) | Cadangan / Eskalasi | Kuota | Tugas Spesifik & Aturan Pakai |
|---|---|---|---|---|
| **`orchestrator` / `worker`** | `hive/deepseek-ai/deepseek-v4.1-flash-1017` (`nine-router`) | `ag/gemini-4-hydrogen-high` *(Co-Primary)*, `oc/deepseek-v4.1-flash-free` | **Banyak** / **Unlimited** | Pengemudi sesi default (98% cache hit) & slice backend/TS/SQL. Satu-satunya model yang menerima `reasoning_effort` (`low`/`medium`/`high`). Wajib JSDoc + ≥1 tes negatif + ≥1 tes batas/konkurensi. |
| **`worker_backup`** | **`ag/gemini-4-hydrogen-high`** (`nine-router`) | `ag/gemini-4-hydrogen-xhigh`, `ag/gemini-3.8-flash-high` | **Sangat Banyak** | **Co-Primary Worker & Backup Utama:** FrontierCode 36,3%, Terminal-Bench 54,0%, 3,5× lebih cepat dari DeepSeek di coding lokal. **Dilarang** memanggil bare `ag/gemini-4-hydrogen` tanpa suffix tier. |
| **`architect`** | **`ag/gemini-4-hydrogen-xhigh`** (`nine-router`) | `ag/gemini-4-argon-high` | **Banyak** | **Perencana Utama (`/grill`, `/spec`, Vertical Slices, Hard Debugging):** AA Index 54, FrontierCode 39,0%, 3,3× lebih cepat dari Argon (21–30 s vs 73 s). |
| **`director`** | **`ag/gemini-4-argon-high`** (`nine-router`) | `ag/gemini-4-argon-medium` | **Medium-Banyak** | **Invariant Judge & Spec Auditor:** memegang rekor *Rubric Pass Rate* 65% & *AutomationBench* 77,5% untuk validasi kontrak DB/API kritis dan audit arsitektur atas kode DeepSeek. |
| **`reader` / `multimodal`** | **`ag/gemini-4-hydrogen-medium`** (`nine-router`) | `ag/gemini-3.8-flash` | **Sangat Banyak** | **Pembaca Dokumen/Repo/Web Massal & Multimodal:** #1 di `GDP.pdf` (32,8%), 3,5× lebih cepat dari `3.8-flash`, halusinasi 5× lebih rendah. |
| **`visual` / `svg_author`** | `ag/gemini-4-hydrogen-high` *(visual)* / `ag/gemini-3.8-flash-high` *(SVG)* (`nine-router`) | `ag/gemini-3.8-flash` | **Sangat Banyak** | Inspeksi visual screenshot Puppeteer (`390px`/`1440px`) oleh `hydrogen-high`; pembuatan aset vektor 2D SVG (`stroke="currentColor"`, 0 emoji) oleh `3.8-flash-high`. |
| **`reviewer` (Logic / SQL Gate)** | `hive/zai-org/glm-5.3-flash` (`nine-router`) | `oc/glm-5.3-flash-free` | **Banyak** / **Unlimited** | Gate adversarial lintas-keluarga yang sah bagi penulis `deepseek` maupun `gemini` (`Hydrogen`/`Argon`), serta unggul baca konteks 50k–150k token & memo teknis (24/25). |
| **`reviewer_backup`** | **`ag/claude-sonnet-5-5-high`** (`nine-router`) | `ag/claude-sonnet-5-5` | **Medium** *(Pro :20128)* | **Promosi Sonnet 5.5 Pro (menggantikan `zd/claude-sonnet-5-5`):** AA Index 55, Terminal-Bench 64,0% (#1), bebas bug `is_error` Zed. Dipakai untuk review arsitektur kritis & eskalasi saat bugfix gagal 2×. |
| **`product_gate` (Anti-Slop)** | **`ag/claude-sonnet-4-6`** (`nine-router-nonpro`) | `ag/claude-sonnet-5-5-high` | **Banyak** *(Non-Pro :20129)* | **Wajib 1 pass terkonsolidasi** untuk UI/UX, anti-slop, dan kejujuran copywriting melalui instance non-Pro (`:20129`). |
| **`final_authority`** | `ag/claude-opus-5-5-high` (`nine-router`) | `ag/claude-opus-4-6-thinking` (`nine-router-nonpro`) | **Sedikit** | **Maks 1 panggilan rilis akhir / security kritis / deadlock adjudication.** |
| **`last_resort` (Free Pool)** | `oc/deepseek-v4.1-flash-free` (`nine-router`) | `oc/mimo-v2.6-flash-free`, `oc/muse-spark-1.3-contributor-free`, `oc/union-alpha`, `oc/big-pickle` | **Unlimited** | Cadangan gratis terakhir (tetap paling akhir di `ROSTER`). |

> **Hukum Lintas-Keluarga (`G0/G2`) saat Memakai `Hydrogen` / `Argon`:** Jika sesi induk berjalan di keluarga `gemini` (`ag/gemini-4-hydrogen-*` / `argon`), `review-gate.mjs` memblokir semua review ke `ag/gemini-*` (`SAME_FAMILY`). Pilih reviewer dari keluarga `glm` (`hive/zai-org/glm-5.3-flash`) atau `claude` (`ag/claude-sonnet-5-5-high` / `ag/claude-sonnet-4-6`). Selain itu, saat `writesSince > 0`, delegasi kerja/baca ke sesama `gemini` wajib mengawali `description` dengan kata kerja produksi (`Draft`, `Author`, `Implement`, `Build`, `Write`, `Generate`).

### 4b. Hasil Benchmark `DeepSeek 1017` vs `GLM 5.3` (Dasar Aturan di Atas)

`[READ]` `test-1/bench/REPORT.md` + `test-2/REPORT.md` + `test-1/bench/REVIEW.md`:

| Aspek | Temuan Terukur |
|---|---|
| Akurasi objektif | **Seri** — `166/166` (`test-1`) dan `17/17` (`test-2`). Tidak ada satu pun cek deterministik yang membedakan keduanya. |
| Kecepatan eksekusi harian | DeepSeek **2,5×–3,83× lebih cepat** (median 9,7 s vs 24,5 s; total wall 356,5 s vs 1364,8 s) dan **29% lebih hemat token** (41.410 vs 58.350 completion token; GLM justru memakai 41% lebih banyak). |
| Baca konteks besar sekali jalan | GLM lebih cepat **2,6× pada 120k token** (P5b 34,1→13,2 s) dan **3,1× pada 17k** (P5 19,4→6,2 s). Kedua titik terukur; rentang 50k–150k adalah ekstrapolasi, bukan pengukuran. |
| Memo keputusan teknis | GLM **24/25** vs DS **19–20/25** (dua juri: Sonnet 20, Argon 19) — DS dinilai kurang konkret (tanpa angka parameter, sulit dieksekusi manajer). |
| Kelemahan yang terukur | DS: klaim *thread-safe* tanpa uji konkurensi, minim *type hints*. GLM: menyisakan artefak meta ("Jumlah kata: ...") dan placeholder `[Nama]` di prosa Indonesia. |

**Aturan turunannya (dijaga `ship-protocol` §3–§4 dan `~/.dsh/AGENTS.md`):**

1. **Worker default tetap DeepSeek 1017**, tetapi tiap paket delegasinya wajib memuat *type annotations/JSDoc*, minimal **1 tes negatif + 1 tes batas/konkurensi**, dan angka parameter konkret (TTL, timeout, cap) di spec/ADR.
2. **GLM 5.3 dipakai untuk** review logic/DB lintas-keluarga, memo keputusan teknis, dan satu kali baca konteks besar 50k–150k token.
3. **Parent Adjudication:** induk **dilarang menerima klaim angka/jumlah baris reviewer secara buta**. `REVIEW.md` membuktikan reviewer GLM salah hitung sederhana (menjumlah `P4_judgement_j2.txt` sebagai 23 padahal 24), sehingga setiap temuan aritmetika wajib diverifikasi ulang dengan `node`/`grep`/`wc` sebelum diterima.
4. **Higiene anti-meta:** prosa Bahasa Indonesia yang dihasilkan GLM wajib dibersihkan dari ekor catatan jumlah kata dan placeholder mentah sebelum dikirim ke pengguna.

### 4c. Hasil Benchmark Lokal & Publik `Gemini 4 Hydrogen` vs `Argon` / `DeepSeek` / `3.8 Flash`

`[READ]` Artificial Analysis v5.0.1 & Google DeepMind Model Card + `[COMPUTED]` probe langsung di `127.0.0.1:20128` (Pro) & `:20129` (non-Pro), 13 November 2026:

| Model ID di 9Router | AA Index v5.0.1 `[READ]` | FrontierCode 2.0 `[READ]` | Terminal-Bench 4.0 `[READ]` | GDP.pdf `[READ]` | Output Speed `[READ]` | Ping Lokal `[COMPUTED]` | Planning 6-Field `[COMPUTED]` | Coding + JSDoc + Node Test `[COMPUTED]` |
|---|---|---|---|---|---|---|---|---|
| **`ag/gemini-4-hydrogen-xhigh`** | **54** (#16/78) | **39,0%** | 53,5% | 27,6% | **188 tok/s** | **2,35 s** | 30,90 s | **13,91–21,54 s** (PASS) |
| **`ag/gemini-4-hydrogen-high`** | **51** | **36,3%** | **54,0%** *(57% v4.1)* | 30,0% | **179 tok/s** | **2,13 s** | 27,01 s | **13,54–23,64 s** (PASS) |
| **`ag/gemini-4-hydrogen-medium`** | **41** | **31,5%** | 29,3% | **32,8%** (#1) | **177 tok/s** | **2,08 s** | **24,60 s** | **12,82–29,77 s** (PASS) |
| **`ag/gemini-4-hydrogen-low`** | 27 | 9,3% | 6,6% | 28,2% | **178 tok/s** | **1,94 s** | 26,49 s | 15,22–39,68 s (PASS) |
| **`ag/gemini-4-argon-high`** | 50 (#22/78) | 25,7% | **57,1%** | 21,8% | 65 tok/s | 7,28 s | 72,94 s | 42,68–70,86 s (PASS) |
| **`ag/gemini-3.8-flash-high`** | 31 | 18,7% | 19,7% | 21,0% | 112 tok/s | 2,72 s | 18,02 s | 23,33–26,61 s (PASS) |
| **`hive/.../deepseek-v4.1-flash-1017`** | 33 | 28,5% | 33,8% | 17,2% | 156 tok/s | 5,79 s | 17,51 s *(trunc @2048)* | 27,26–47,34 s (PASS) |
| **`hive/zai-org/glm-5.3-flash`** | 28 | 17,6% | 32,8% | 15,4% | 46 tok/s | — | — | >120 s *(timeout)* |
| **`ag/claude-sonnet-5-5-high`** | **55** | — | **64,0%** (#1) | — | — | HIDUP (:20128) | — | PASS tool roundtrip |

**Kesimpulan Operasional (Dasar Opsi A+):**
1. **`Hydrogen-xhigh`** menggantikan `Argon-high` sebagai `architect` (lebih tinggi di AA Index 54 vs 50 & FrontierCode 39% vs 25,7%, dan 3,3× lebih cepat), sementara **`Argon-high`** naik peran sebagai `director` (*invariant & rubric judge*, unggul 65% rubric pass rate & 77,5% AutomationBench).
2. **`Hydrogen-high`** menggantikan `3.8-flash` sebagai `worker_backup` / `visual` (3,5× lebih cepat dari DeepSeek di coding lokal + JSDoc), dan **wajib** dipanggil dengan suffix tier eksplisit (`dispatch-guard.mjs` S4b memblokir bare `ag/gemini-4-hydrogen` karena upstream 404).
3. **`Hydrogen-medium`** menggantikan `3.8-flash` sebagai `reader` / `multimodal` (#1 di `GDP.pdf` 32,8%).
4. **`ag/claude-sonnet-5-5-high`** (:20128 Pro) menggantikan `zd/claude-sonnet-5-5` sebagai `reviewer_backup` dan gerbang eskalasi bugfix 2× gagal.

---

## 5. Enam Hukum Kualitas UI & Produk yang Kini Dijaga Otomatis (`ui-craft` + `ship-protocol`)

Setiap kali Anda membangun aplikasi atau halaman web, agen kini terikat pada 6 hukum yang dipetik langsung dari kegagalan sesi `tennis-book`:

1. **Wajib Pasangan Kontras `Surface + Ink` Terukur (WCAG AA):** Tidak boleh lagi membuat status slot/badge hanya dengan membedakan opasitas (`20%` vs `30%`). Setiap status wajib punya pasangan warna latar + warna teks eksplisit dengan rasio kontras ≥ 4.5:1.
2. **Wajib Aset Merek Asli & Haram Monogram Palsu:** Jika ada logo atau foto di `assets/` atau situs referensi, agen wajib memakainya. Dilarang keras mengarang kotak teks generik (seperti `"TB"`).
3. **Wajib Vektor SVG & Haram Emoji Sistem di UI:** Karakter emoji (`🔒 ◔ ▣ ✕ 📷`) dilarang keras dipakai sebagai ikon komponen karena tampilannya rusak lintas OS. Semua ikon wajib SVG konsisten (dibuat lewat `ag/gemini-3.8-flash-high` atau library ikon proyek).
4. **Kepadatan Mobile-First (`390×844`):** Tabel/grid panjang yang berisi deretan baris tidak aktif (seperti 15 jam `"Tutup"`) wajib diringkas otomatis (*collapsible summary row*) agar pengguna ponsel tidak menggulir layar kosong.
5. **Kejujuran Copywriting (*Grounded Copy Rule*):** Setiap klaim fitur (misal *"diperbarui langsung"*), angka, atau fasilitas fisik (misal *"kantin, parkir luas, lampu menyala"*) **harus bisa ditunjuk sumbernya di PRD/kode/data**. Kalimat bualan marketing dan sindiran pesaing imajiner (*"tanpa menunggu balasan chat"*) dihapus di gerbang `ag/claude-sonnet-4-6`.
6. **Keseragaman Token Publik & Admin + Inisialisasi Git Sejak Slice Pertama:** Halaman `/admin/*` tidak boleh tertinggal memakai token warna lama saat halaman publik di-redesign, dan setiap proyek baru wajib diawali dengan `git init` + `.gitignore` yang aman.

---

## 6. Perintah Pemeliharaan & Cek Kesehatan Berkala (1 Menit per Minggu)

Semua perkakas diagnostik sudah terpasang dan bisa Anda jalankan kapan saja tanpa memakan kuota API:

```bash
# 1. Jalankan radar kesehatan lintas-sesi "Dreaming" (1,7 detik, 0 token!)
#    Mengecek apakah ada error berulang baru, penggunaan kuota model anak, & alarm Context Rot
python3 ~/Projects/dst-routing-v3/research/agentic-deepdive/raw/measure/dream-audit.py
cat ~/Projects/dst-routing-v3/research/agentic-deepdive/DREAMING-LATEST.md

# 2. Verifikasi seluruh 310 tes guard terhadap plugin yang sedang terpasang
ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node ~/Projects/dst-routing-v3/plugin-tests/run.mjs

# 3. Cek status installer & kompres ulang routing-guard-state.json (dry-run aman)
node ~/Projects/dst-routing-v3/v4/install-v4-configs.mjs
```
