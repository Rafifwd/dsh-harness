# X5 — Masterplan Implementasi Optimasi DSH v4.1 Pasca-Benchmark (`DeepSeek 1017` vs `GLM 5.3`)

> **Tanggal:** 9 November 2026
> **Workspace Eksekusi:** `/home/rafif/Projects/dst-routing-v3`
> **Basis Bukti Primer (`[READ]`):**
> - Eksperimen 1 (`/home/rafif/Projects/bandingin-ds-glm/test-1/bench/REPORT.md`, `REVIEW.md`, `CONTRACT.md`, sesi `ca312355-e910-47fa-a5f3-97d34b8690b0` — 1.934 event)
> - Eksperimen 2 (`/home/rafif/Projects/bandingin-ds-glm/test-2/REPORT.md`, `nine-api-bench`, sesi `3d41514e-4cfd-4520-b7a9-d42d83ff2c91` — 887 event)
> - Audit Sesi Produk Aktif (`~/.dsh/sessions/--home-rafif-Projects-tennis-book--/a6763e44-5d08-4907-a174-a21889599d5d` — 3.178+ event)
> **Model Eksekutor Target (Sesi Baru):** `nine-router/hive/deepseek-ai/deepseek-v4.1-flash-1017` (`reasoning_effort: "high"`)

---

## 0. Ringkasan Temuan Empiris yang Menjadi Dasar Perbaikan Ini

| # | Temuan Terukur (`[READ]` dari Log & Artefak Benchmark) | Akar Masalah di Kode / Config Saat Ini | Paket Kerja (WP) |
|---|---|---|---|
| **T1** | Di `protocol-router.mjs:139`, kata `"tabel"` / `"table"` memicu `BACKEND_FEATURE` saat user meminta `"buatkan tabel perbandingannya"` (`ca312355` `seq=1826` & `3d41514e` `seq=866`). | `"tabel"`/`"table"` dimasukkan mentah ke `BACKEND_TOKENS` tanpa membedakan tabel Markdown/perbandingan dari tabel database (`CREATE TABLE`, `schema`, `migrasi`). | **WP-A** (`protocol-router.mjs` + `p1-protocol-router.test.mjs`) |
| **T2** | Saat user mem-paste laporan panjang (>350 karakter) yang kebetulan memuat kata `"gagal"` / `"error"` di tengah kutipan, `classifyIntent()` langsung mengklasifikasikannya sebagai `BUGFIX` dan menyuntikkan protokol `diagnosing-bugs`. | `classifyIntent()` memindai seluruh string (termasuk blok kutipan `=== DATA ===`, fenced code, atau laporan panjang) untuk `BUGFIX_TOKENS` tanpa memfokuskan pada kalimat instruksi utama user. | **WP-A** (`protocol-router.mjs` + `p1-protocol-router.test.mjs`) |
| **T3** | Ketika sesi dimulai dengan `/goal <objektif>`, pesan pertama dibungkus host sebagai `<goal_round>\nObjective: "..."` (`ca312355` `seq=14`, `3d41514e` `seq=14`, `a6763e44` `seq=14`). Karena `isHumanMessage()` menolak pesan yang bukan `source.kind === 'user'`, putaran pertama `/goal` tidak mendapat direktif `protocol-router`. | `isHumanMessage()` & `noteHumanMessage()` belum mengekstrak `Objective: "..."` dari blok `<goal_round>\nObjective: "..."\nRound: 1/...`. | **WP-A** (`protocol-router.mjs` + `p1-protocol-router.test.mjs`) |
| **T4** | Benchmark membuktikan: (a) **DeepSeek 1017** `2,5×–3,83×` lebih cepat & `41%` lebih hemat token (seri `166/166` & `17/17` objektif), namun di kode (`LRU`) kurang menyertakan *type annotations* + *concurrency test*, dan di memo (`P14`) kurang menyebut angka parameter konkret; (b) **GLM 5.3** `2,6×–3,1×` lebih cepat pada sekali baca konteks besar (`17k–120k token` di `P5`/`P5b`) dan unggul di memo teknis (`24/25`), namun suka meninggalkan artefak meta/placeholder (`[Nama]`, jumlah kata) pada prosa Indonesia (`W1`/`W3`) dan bisa salah hitung aritmatika sederhana saat me-review tabel (`test-1/bench/REVIEW.md`). | `v4/skills/ship-protocol/SKILL.md` dan `config-patches/02-global-agents-v4.md` belum mencantumkan kompensasi silang berbasis bukti benchmark ini. | **WP-B** (`ship-protocol/SKILL.md` + `02-global-agents-v4.md` + `X4-PANDUAN-FLOW-DSH-V4.md`) |
| **T5** | `/home/rafif/.local/bin/nine-api:84` meng-hardcode `max_tokens: 512`, yang memotong *hidden reasoning* (`700–5.000 token`) hingga `13/24` item GLM gagal di pass-1 `test-2` dan `P11` terpotong 0 karakter di `test-1`. | `nine-api` subcommand `chat` belum membaca `${NINE_MAX_TOKENS:-8192}`. | **WP-C** (Patch terverifikasi untuk `~/.local/bin/nine-api` dengan izin manusia) |

---

## 1. Aturan Mengikat & Alur Multi-Model Review Gate (Wajib Dipatuhi Eksekutor)

Sepanjang sesi implementasi, eksekutor (`hive/deepseek-ai/deepseek-v4.1-flash-1017`) terikat pada aturan berikut:

1. **Invarian Sumber Kebenaran (`AGENTS.md §4`):**
   - Semua perubahan kode plugin **WAJIB** dilakukan di `/home/rafif/Projects/dst-routing-v3/v3/plugin/` dan `/home/rafif/Projects/dst-routing-v3/v4/`, **BUKAN** langsung di `~/Projects/dsh-routingV2/` atau `~/.dsh/`.
   - Semua tes baru di `plugin-tests/` wajib memakai `statePath: null` dan tidak menyentuh state produksi.
2. **Kontrak Delegasi Subagent:**
   - Setiap panggilan `subagent` wajib menyertakan `provider: "nine-router"` dan model ID lengkap.
   - Jangan pernah mengirim field `reasoning_effort` ke model `ag/*`, `zd/*`, atau `oc/*` (hanya boleh ke `hive/deepseek-ai/deepseek-v4.1-flash-1017`).
   - Maksimal **2 subagent aktif** pada saat bersamaan (`SlotBook` cap = 2).
3. **Alur Review Silang 2-Model + Adjudikasi Induk (Wajib Sebelum Apply):**
   - **Review Pass 1 — Logic, Regex, & Test Gate oleh `hive/zai-org/glm-5.3-flash` (atau `oc/glm-5.3-flash-free`):**
     Memeriksa perubahan di `v3/plugin/protocol-router.mjs` dan `plugin-tests/p1-protocol-router.test.mjs` untuk mencari *edge case* regex, potensi *ReDoS*, regresi klasifikasi intent, atau bocornya `<goal_round>` pada ronde ke-2+.
   - **Review Pass 2 — Policy, Skill Budgeting, & Prose Gate oleh `ag/claude-sonnet-4-6`:**
     Memeriksa perubahan di `v4/skills/ship-protocol/SKILL.md`, `config-patches/02-global-agents-v4.md`, dan `research/agentic-deepdive/new/X4-PANDUAN-FLOW-DSH-V4.md` untuk memastikan ukuran byte tetap di bawah batas (`SKILL.md <= 5.200 B`, `02-global-agents-v4.md <= 8.000 B`), seluruh 11 aturan `[restored]` tetap utuh, dan tidak ada kontradiksi instruksi (*Context Clash*).
   - **Adjudikasi Induk (*Parent Verification Rule*):**
     Sesuai pelajaran `test-1/bench/REVIEW.md`, induk (`deepseek-1017`) **dilarang menerima klaim angka/baris reviewer secara buta**. Setiap temuan reviewer wajib diverifikasi ulang dengan perintah deterministik (`node`, `wc -c`, `grep -c`), lalu diperbaiki maksimal 1 siklus revisi sebelum menjalankan installer.

---

## 2. Rincian Langkah Demi Langkah per Work Package (WP)

### Tahap 0 — Verifikasi Baseline & Persiapan Spec
1. Jalankan verifikasi baseline:
   ```bash
   ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node plugin-tests/run.mjs
   node v4/evidence/mutation-check.mjs
   ```
   Pastikan keduanya lulus (`310/310 PASS` dan `6/6 mutants killed`).
2. Pastikan `docs/spec/ACTIVE-SPEC.md` tidak tertinggal dari sesi pengujian sebelumnya (atau tulis `docs/spec/ACTIVE-SPEC.md` ringkas khusus sesi ini jika menyentuh path yang dijaga, meskipun `v3/`, `v4/`, `plugin-tests/` tidak diblokir oleh `isApplicationPath`).

---

### WP-A — Presisi Klasifikasi Intent di `v3/plugin/protocol-router.mjs` (TDD Merah → Hijau)

#### Masalah yang Diperbaiki di `v3/plugin/protocol-router.mjs`:
1. **Perbaikan False-Positive `"tabel"` / `"table"` (`BACKEND_FEATURE` vs Markdown Table):**
   - Keluarkan `'table'` dan `'tabel'` dari array `BACKEND_TOKENS` umum (`protocol-router.mjs:139`), lalu ganti dengan deteksi konteks database (`DB_TABLE_RE`), yaitu `'tabel'`/`'table'` hanya dihitung sebagai sinyal `BACKEND_FEATURE` apabila berdampingan dengan kata konteks skema/data (`database`, `db`, `sql`, `schema`, `skema`, `migrasi`, `migration`, `kolom`, `column`, `relasi`, `foreign key`, `index`, `primary key`, `supabase`, `postgres`, `sqlite`, `mysql`, `create table`, `alter table`, `drop table`), **ATAU** jika tidak diikuti kata presentasi dokumen (`perbandingan`, `ringkasan`, `markdown`, `hasil`, `skor`, `benchmark`, `rekap`, `matriks`).
   - Dengan demikian:
     - `"jelaskan singkatnya gimana hasilnya dan buatkan tabel perbandingannya"` -> **`TRIVIAL_QA`** (0 token protokol!).
     - `"buatkan tabel users dan bookings di database postgres"` -> tetap **`BACKEND_FEATURE`**.
2. **Perbaikan False-Positive `BUGFIX` pada Kutipan Laporan / Teks Panjang (`extractIntentFrame`):**
   - Saat user mem-paste laporan hasil eksperimen panjang (mis. 400+ karakter berisi `=== DATA TEMUAN ===` atau blok kutipan yang di tengahnya memuat kalimat *"membuat reasoning GLM gagal 13/24 item"*), `classifyIntent()` saat ini memindai seluruh teks mentah sehingga tersedot ke `BUGFIX`.
   - Tambahkan helper murni `extractIntentFrame(rawText)` di `protocol-router.mjs`:
     - Hapus isi di dalam fenced code blocks (`` ```...``` ``) dan blok kutipan bertanda `=== ... ===` saat melakukan klasifikasi intent.
     - Jika teks masih > 320 karakter, ambil hanya **kalimat pembuka (200 karakter pertama)** dan **kalimat penutup/pertanyaan terakhir (200 karakter terakhir)** sebagai *intent frame* tempat user menuliskan instruksi aslinya (seperti `"cek hasil eksperimen aku ini ... menurut kamu apakah ada yang bisa ditingkatkan dari setup kita?"`).
     - Jika di dalam *intent frame* user tidak sedang melaporkan bug untuk diperbaiki (mis. meminta evaluasi/pendapat/rencana), jangan klasifikasikan sebagai `BUGFIX`.
3. **Dukungan Ekstraksi Objektif `/goal` Putaran Pertama (`<goal_round>`):**
   - Pada `protocol-router.mjs:464` (`isHumanMessage`) dan `messageText`:
     - Ketika DSH memulai `/goal <objektif>` pada **Round 1** (`/<goal_round>[\s\S]*?Objective:\s*"([^"]+)"[\s\S]*?Round:\s*1\//i`), izinkan `findHumanMessage` mengenali pesan `<goal_round>` Round 1 tersebut dan mengekstrak isi `Objective: "..."` sebagai teks yang diklasifikasikan oleh `classifyIntent()`.
     - Pastikan `<goal_round>` pada Round 2 ke atas (`Round: 2/...`) **tidak** menyuntikkan ulang protokol yang sama (dijaga baik oleh pemeriksaan `Round:\s*1\/` maupun `lastInjectedKey`).

#### Langkah TDD WP-A:
1. **Tulis Tes Merah Dulu di `plugin-tests/p1-protocol-router.test.mjs`:**
   Tambahkan minimal **6 subtest baru**:
   - `classifyIntent: "buatkan tabel perbandingannya" stays TRIVIAL_QA (markdown table is not DB schema)`
   - `classifyIntent: "buatkan tabel database untuk booking" still classifies as BACKEND_FEATURE`
   - `classifyIntent: a long pasted benchmark report containing the word "gagal" inside data does not false-positive as BUGFIX`
   - `classifyIntent: a genuine bug report with a stacktrace still classifies as BUGFIX`
   - `pre-step: a Round 1 <goal_round> message extracts Objective and injects the matching protocol once`
   - `pre-step: a Round 2+ <goal_round> message is ignored so goal continuations never duplicate directives`
2. Jalankan `ROUTING_PLUGIN=$PWD/v3/plugin/index.js node plugin-tests/run.mjs p1-protocol-router` dan buktikan tes baru **FAIL (MERAH)** sebelum `v3/plugin/protocol-router.mjs` diedit.
3. Implementasikan perubahan di `v3/plugin/protocol-router.mjs`.
4. Jalankan ulang `ROUTING_PLUGIN=$PWD/v3/plugin/index.js node plugin-tests/run.mjs p1-protocol-router` dan buktikan seluruh tes **PASS (HIJAU)**.

---

### WP-B — Kompensasi Silang Peran `DeepSeek 1017` & `GLM 5.3` di Skill & Policy

Berdasarkan bukti empiris `test-1` dan `test-2`, perbarui 3 berkas sumber berikut secara bedah (*surgical edit*):

1. **`v4/skills/ship-protocol/SKILL.md` (Batas ukuran ketat: `<= 5.200 byte`):**
   - Di **§3 (Kontrak delegasi)**:
     - Tambahkan aturan kompensasi Worker `hive/deepseek-ai/deepseek-v4.1-flash-1017`: wajib menyertakan *explicit type annotations/JSDoc*, minimal 1 *negative test* + 1 *boundary/concurrency test*, serta angka parameter konkret (timeout, TTL, cap) di spec/ADR.
     - Tambahkan rute baca konteks besar satu-kali (*single-pass long-context read/audit* 50k–150k token atau memo keputusan teknis): boleh didelegasikan ke `hive/zai-org/glm-5.3-flash` (terbukti 2,6×–3,1× lebih cepat di konteks 120k token dan skor memo 24/25).
   - Di **§4 (Dua tahap gate)**:
     - Tambahkan aturan **Parent Adjudication & Anti-Meta Hygiene**:
       1. Saat menerima review angka/tabel dari reviewer (`GLM` atau `Claude`), induk **wajib memverifikasi klaim aritmatika/jumlah baris dengan skrip** sebelum menerima koreksi (`test-1/bench/REVIEW.md` membuktikan reviewer dapat salah jumlah sederhana).
       2. Jika output teks Bahasa Indonesia berasal dari `GLM`, pastikan bersih dari ekor catatan meta (*"Jumlah kata: ..."*) dan placeholder mentah (`[Nama]`).

2. **`config-patches/02-global-agents-v4.md` (Batas ukuran ketat: `<= 8.000 byte`, 11 penanda `[restored]` wajib tetap `11`):**
   - Di bagian `## Adaptive Model Orchestration`:
     - Perjelas spesialisasi berbasis benchmark:
       - `execute/multi-file code` -> `hive/deepseek-ai/deepseek-v4.1-flash-1017` (default cepat: 2,5×–3,8× lebih cepat & 41% hemat token; wajib sertakan *type hints* & *boundary/concurrency test*).
       - `cross-family logic/DB review, technical decision memo, & single-pass 50k–150k context audit` -> `hive/zai-org/glm-5.3-flash` (induk wajib memverifikasi ulang klaim hitungan aritmatika reviewer; bersihkan artefak meta/placeholder bila menulis prosa ID).
   - Verifikasi dengan perintah:
     ```bash
     wc -c config-patches/02-global-agents-v4.md v4/skills/ship-protocol/SKILL.md
     grep -c '\[restored\]' config-patches/02-global-agents-v4.md   # WAJIB = 11
     ```

3. **`research/agentic-deepdive/new/X4-PANDUAN-FLOW-DSH-V4.md`:**
   - Tambahkan sub-bagian ringkas di §4 (*Peta Tugas 26 Model Aktif*) yang merangkum hasil benchmark `DeepSeek 1017 vs GLM 5.3` (`166/166` & `17/17` seri objektif, DS 2,5×–3,83× lebih cepat untuk eksekusi harian, GLM unggul untuk kedalaman kode/memo teknis & baca konteks 120k token, beserta aturan *Parent Adjudication*).

---

### WP-C — Perbaikan Hardcode `max_tokens: 512` pada Wrapper `~/.local/bin/nine-api`

1. Periksa `/home/rafif/.local/bin/nine-api` baris 77–88:
   Saat ini baris 84 meng-hardcode `max_tokens: 512`, yang memotong *hidden reasoning* (`deepseek-1017` & `glm-5.3-flash`).
2. Siapkan patch di `config-patches/04-nine-api-max-tokens.patch` (atau skrip verifikasi) yang mengubah baris `payload=` pada subcommand `chat` menjadi:
   ```bash
         payload="$(jq -cn --arg model "$2" --arg prompt "$3" \
             --argjson max_tokens "${NINE_MAX_TOKENS:-8192}" \
             '{model: $model, messages: [{role: "user", content: $prompt}], max_tokens: $max_tokens, stream: false}')"
   ```
   *(Catatan Keamanan: Jangan pernah membaca/mencetak isi `~/.config/secrets/ai.env`! Hanya ubah baris `jq` untuk `max_tokens` setelah meminta izin manusia via `ask_user_question` karena `/home/rafif/.local/bin/nine-api` berada di luar workspace).*

---

## 3. Tahap Gate Deterministik & Review Lintas-Keluarga (Wajib Sebelum `--apply`)

### Gate 1 — Oracle Deterministik Lokal (Workspace Shim)
Jalankan seluruh perintah ini dan pastikan semuanya menghasilkan **exit code `0`**:
```bash
# 1. Seluruh suite tes terhadap workspace shim (310 + minimal 6 tes baru >= 316/316 PASS)
ROUTING_PLUGIN=$PWD/v3/plugin/index.js node plugin-tests/run.mjs

# 2. Mutation testing (6/6 mutasi wajib terbunuh & tree kembali byte-identical)
node v4/evidence/mutation-check.mjs

# 3. Cek ukuran byte & 11 aturan [restored]
wc -c v4/skills/ship-protocol/SKILL.md config-patches/02-global-agents-v4.md
grep -c '\[restored\]' config-patches/02-global-agents-v4.md

# 4. Dry-run kedua installer (0 byte ditulis ke disk)
node v3/install/apply-v3.mjs
node v4/install-v4-configs.mjs
```

### Gate 2 — Review Independen Dua Model (GLM + Claude Sonnet 4.6)
Jalankan **2 subagent review paralel** (mematuhi batas `max 2 active children`):

1. **Subagent Reviewer 1 — `provider: "nine-router"`, `model: "hive/zai-org/glm-5.3-flash"` (Keluarga `glm` ≠ `deepseek`):**
   - **Tugas:** Audit kode `v3/plugin/protocol-router.mjs` dan `plugin-tests/p1-protocol-router.test.mjs`. Cari potensi false-positive/false-negative baru pada `DB_TABLE_RE`, `extractIntentFrame`, dan `<goal_round>` Round 1 vs Round 2+.
2. **Subagent Reviewer 2 — `provider: "nine-router"`, `model: "ag/claude-sonnet-4-6"` (Keluarga `claude` ≠ `deepseek`):**
   - **Tugas:** Audit `v4/skills/ship-protocol/SKILL.md`, `config-patches/02-global-agents-v4.md`, dan `research/agentic-deepdive/new/X4-PANDUAN-FLOW-DSH-V4.md`. Pastikan tidak ada kontradiksi aturan (*Context Clash*), seluruh 11 klausa `[restored]` utuh, dan aturan kompensasi DS vs GLM tertulis padat dan jelas.

**Adjudikasi Induk:**
- Verifikasi setiap temuan dari GLM dan Claude Sonnet 4.6 terhadap kode dan hasil tes nyata.
- Lakukan maksimal 1 pass revisi jika ada temuan *blocking*, lalu jalankan ulang Gate 1.

---

## 4. Penerapan ke Mesin Live (`--apply`) & Verifikasi Pasca-Instalasi

1. Minta izin manusia 1 kali melalui `ask_user_question` untuk menerapkan:
   - `node v3/install/apply-v3.mjs --apply` (memperbarui `~/Projects/dsh-routingV2/protocol-router.mjs`),
   - `node v4/install-v4-configs.mjs --apply --yes` (memperbarui `~/.agents/skills/ship-protocol/SKILL.md` dan `~/.dsh/AGENTS.md`),
   - Update `max_tokens` (`${NINE_MAX_TOKENS:-8192}`) pada `~/.local/bin/nine-api`.
2. Setelah diterapkan, jalankan verifikasi akhir terhadap plugin yang terpasang di mesin:
   ```bash
   ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node plugin-tests/run.mjs
   node v4/evidence/mutation-check.mjs
   ```
3. Perbarui `HANDOFF.md` di root `/home/rafif/Projects/dst-routing-v3/HANDOFF.md` dengan jumlah tes terbaru dan bukti kelulusan.
