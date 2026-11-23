# HANDOFF: Laboratorium Riset Agentic AI, Knowledge Graph v2, & Audit DSH v4
> Terakhir diperbarui: 2026-11-09 | Lokasi: `/home/rafif/Projects/dst-routing-v3/research/agentic-deepdive/` | Branch: — (Bukan Git Repo)

> **Peta Handoff Dua Tingkat:**
> - File ini (`research/agentic-deepdive/HANDOFF.md`) khusus untuk **Korpus Riset (`new/` 34 dokumen), Knowledge Graph (`graphify-out/`), Audit Forensik Sesi (`tennis-book`), dan Skrip Telemetri (`raw/measure/`)**.
> - Untuk handoff implementasi kode plugin (`v3/plugin/`, `v4/`, dan 310 tes di `plugin-tests/`), baca **`/home/rafif/Projects/dst-routing-v3/HANDOFF.md`**.

---

### 1. Goal & Definition of Done
- **Goal:** Membangun korpus riset komprehensif berbasis bukti tentang desain *Agent Harness*, *Prompt Caching*, *Context Rot*, *Loop/Graph Engineering*, dan *Model Orchestration*; membedah kode sumber DeepSeek Harness (`v0.2.0-rc.2`) & mengaudit 1.308 sesi nyata di mesin ini (termasuk forensik mendalam 18 sesi proyek `tennis-book`); lalu menerjemahkannya menjadi arsitektur dan alur kerja **DSH v4 ("Ship-Grade Harness")**.
- **Definition of Done (DoD):**
  - [x] Korpus metode dasar (`M1`–`M4`), bedah 13 lapis kode & ADR DSH (`D1`–`D13`), definisi harness bagus (`H1`), dan sintesis (`SINTESIS.md`)
  - [x] Riset mendalam Routing Mahal vs Murah (`R1`), Loop Engineering (`R2`), Graph Engineering (`R3`), Pohon Keputusan Loop/Graph (`S2`), dan Adaptasi 4 Video Praktisi (`V1`)
  - [x] Audit empiris mesin ini tanpa API key: biaya & cache 44 sesi (`P1`), audit optimasi & bug state 89× (`O1`), penilaian 67 tool dari 47.862 panggilan (`O2`), dan audit cakupan orkestrasi (`X2`)
  - [x] **Knowledge Graph v2 (`graphify-out/graph.json` & `new/G1`)**: 67 node, 96 edge, 7 hyperedge, 9 komunitas bernama (`C0`–`C8`), 0 node yatim, mendukung penuh `graphify affected`
  - [x] **Forensik 18 Sesi `tennis-book` & Strategi DSH v4 (`new/A1`)**: Menjawab tuntas 6 masalah utama (tabrakan 4 config, gagal panggil Frontier, monolit 799k token, penyatuan skills tanpa overlap, `/grill-me` gate, dan protokol prompting)
  - [x] **Masterplan Eksekusi (`new/X3`) & Playbook Alur Kerja (`new/X4`)**: Sudah dieksekusi ke sistem nyata dengan hasil **310/310 tes lulus** dan **6/6 mutasi terbunuh**
  - [x] **Pipeline Otomatis "Dreaming" (`raw/measure/dream-audit.py`)**: Menghasilkan `DREAMING-LATEST.md` dalam 1,78 detik

---

### 2. Current State
- **Status Korpus & Perkakas:** **Lengkap, Terverifikasi, dan Terhubung ke Produksi (DSH v4).**
- **Ringkasan Artefak di Direktori Ini:**
  | Komponen | Lokasi | Ukuran / Cakupan |
  |---|---|---|
  | **Modul Metode, Bedah DSH, Audit & Playbook v4** | `new/` (`README.md` indeks) | **34 dokumen** (~10.450 baris), termasuk `A1`, `X3`, dan `X4` |
  | **Knowledge Graph v2** | `graphify-out/` & `raw/graph/bangun-graph.py` | **67 node, 96 edge, 7 hyperedge, 9 komunitas (`C0`–`C8`)** |
  | **Skrip Telemetri & Dreaming (0 Token)** | `raw/measure/*.py` & `DREAMING-LATEST.md` | 4 skrip Python stdlib (`dream-audit.py`, `hitung-biaya.py`, `nilai-tool.py`, `ukur-cache.py`) |
  | **Arsip Komparasi Brand v1 & Bahan Mentah** | `packs/` & `raw/` | 27 dokumen brand (`packs/`) + 270+ berkas sumber primer (`raw/`) |

- **Temuan Kuantitatif Kunci yang Menggerakkan DSH v4:**
  - **Ekonomi KV Cache (`P1`):** Pangsa cache **97,6%** menghemat biaya **94,5%** ($7,88 vs $143,23); break rate **2,12%/step** (<3% lulus); ganti model/subagent **tidak merusak cache induk** (hanya 1 dari 71 break).
  - **Stagnasi Loop (`P1`, `O1`, `P0`):** `update_goal` gagal **88,1%** (190× berulang di sesi `b8ab8a8e` = 44,8% biaya sesi hangus); **691 panggilan sia-sia** di 68 sesi → kini ditutup oleh `repeat-guard.mjs`.
  - **Buta Aturan & Rawan Gagal Orkestrasi (`O2`, `X2`):** **26,1%** kegagalan tool dipicu oleh guard sendiri; tool orkestrasi **6,9× lebih rawan gagal** (19,2% vs 2,8%) → kini ditutup oleh `evaluateToolContractHints` (`S4b`) dan penyelarasan 26 `allowedModels`.
  - **Forensik `tennis-book` (`A1`):** Mengungkap *Context Clash* 4 lapis config, kegagalan 5× beruntun memanggil Sonnet/Argon di `ff8f54a7` (`seq 3284–3347`), konteks monolit **799.788 token** (1.125 step, 12× ketik `"lanjut"`), dan tabrakan `ui-ux-pro-max` vs `better-ui` → kini ditutup oleh `protocol-router.mjs`, `ship-protocol`, dan `ui-craft`.

---

### 3. How to Run & Environment Setup (Reproducibility)
- **Prerequisites:** Python 3 (stdlib), `zstd`, dan CLI `graphify` (`~/.local/bin/graphify`). Tidak membutuhkan API key apa pun.
- **Menjalankan Audit Kesehatan Lintas-Sesi ("Dreaming"):**
  ```bash
  cd /home/rafif/Projects/dst-routing-v3/research/agentic-deepdive
  python3 raw/measure/dream-audit.py --since 7
  cat DREAMING-LATEST.md
  ```
- **Menjalankan Ulang Pengukuran Biaya, Cache, & Rapor Tool:**
  ```bash
  python3 raw/measure/hitung-biaya.py
  python3 raw/measure/nilai-tool.py
  python3 raw/measure/ukur-cache.py
  ```
- **Menjelajahi Knowledge Graph v2:**
  ```bash
  graphify god-nodes --top 10
  graphify affected "S1 Prefix stabil" --depth 2
  graphify path "P0 Guard anti-pengulangan" "Definisi harness bagus"
  ```

---

### 4. Agent Activity & Command Log (High-Signal Audit Trail)
- `[ACT-01]` **Pembangunan Korpus v2 (`M1`–`M4`, `D1`–`D13`, `H1`, `R1`–`R3`, `S2`, `P0`–`P1`, `O1`–`O2`, `X1`–`X2`, `V1`)**: Menyelesaikan 31 modul riset metode & audit empiris DSH serta membangun Knowledge Graph v2 (`67 node, 96 edge`) di `graphify-out/`.
- `[ACT-02]` **Forensik 18 Sesi `tennis-book` (`new/A1`)**: Mengekstrak seluruh panggilan tool, error guard, pemuatan skill, dan lonjakan token di `~/.dsh/sessions/--home-rafif-Projects-tennis-book--`; memetakan 34 model resource pengguna ke arsitektur *Fast Conductor + Delegated Frontier Brain*.
- `[ACT-03]` **Penyusunan Masterplan `new/X3` & Playbook `new/X4`**: Menulis spesifikasi lengkap WP-0 s/d WP-6 (`new/X3-MASTERPLAN-dsh-v4-deepseek1017.md`) dan panduan alur kerja harian (`new/X4-PANDUAN-FLOW-DSH-V4.md`).
- `[CMD-01]` `python3 raw/measure/dream-audit.py` ➔ **PASS (1,78s)**: Memindai 144 file sesi (96.236 baris), mengonfirmasi `writes` di guard state sudah menyusut menjadi 50 entri unik (`437 KB`), cache hit rate `96,9%`, dan pemakaian kuota Opus `0,0%`.

---

### 5. Files In Flight & Changes
#### Files In Flight (Belum selesai / WIP / Perlu Review)
| File | Status | Catatan / Tindakan yang Diperlukan |
|---|---|---|
| *Tidak ada file WIP* | Clean | Seluruh dokumen riset, graph, skrip telemetri, dan panduan alur kerja v4 telah selesai. |

#### Files Touched (Sesi Terakhir)
- **Created:** `new/A1-evaluasi-dan-jawaban-strategis.md` — evaluasi forensik `tennis-book` & jawaban strategis 6 pertanyaan user
- **Created:** `new/X3-MASTERPLAN-dsh-v4-deepseek1017.md` — masterplan implementasi teknis DSH v4 (WP-0 s/d WP-6)
- **Created:** `new/X4-PANDUAN-FLOW-DSH-V4.md` — panduan alur kerja praktis (Auto-Pilot vs Dual-Gear `Argon` + `deepseek-1017`)
- **Created:** `raw/measure/dream-audit.py` & `DREAMING-LATEST.md` — generator laporan kesehatan lintas-sesi otomatis
- **Created/Updated:** `AGENTS.md`, `HANDOFF.md`, `new/README.md`

---

### 6. Failed Attempts & Lessons Learned (Koreksi Empiris yang Wajib Diingat)
- **Klaim Gugur #1 — "44 tool DSH mubazir dan harus dipangkas":** Diuji di `O1` §5.3 terhadap 1.305 sesi → **32 dari 33 tool nyata dipakai**. Jangan memangkas tool secara global; gunakan *skill distillation* (`ui-craft` + `ship-protocol`) dan `ToolRestriction` per profil bila perlu.
- **Klaim Gugur #2 — "Guard anti-pengulangan cukup membandingkan hash argumen tool":** Diuji di `P0` §2 pada sesi `b8ab8a8e` (190× `update_goal`) → model **selalu mengubah kalimat `blocked_reason`** di setiap percobaan, sementara yang identik adalah **pesan error-nya**. Karena itu `repeat-guard.mjs` menggunakan `(sessionId, toolName, normalizeErrorSignature(errorText))`.
- **Klaim Gugur #3 — "Semua aturan guard harus ditulis panjang lebar di `AGENTS.md`":** Menumpuk larangan panjang di prompt permanen melanggar prinsip Hollman (`V1`: *"Don't pay for what you don't use"*). Solusi terbaik adalah **On-Demand Corrective Hint (`S4b`)**: pesan penolakan guard langsung menyertakan contoh payload yang benar tepat saat model melakukan kesalahan (0 token saat tidak dilanggar).
- **Klaim Gugur #4 — "Graph Engineering = Graph of Loops (Arti C)":** Diuji di `R3` §1.2 → terbukti jargon pemasaran vendor dengan klaim hibah palsu. Hanya dua arti yang sah secara teknis: *Workflow DAG* (sudah dicukupi `workflow()` DSH tanpa butuh LangGraph) dan *Knowledge Graph Memory* (hanya unggul di multi-hop reasoning +10,5pp namun 377× lebih mahal jika berbasis LLM; gunakan Graphify AST/deterministik lokal 0 token dan suntikkan di *user-suffix* maksimal 3 hop).

---

### 7. Next Steps & Immediate Priorities
1. **[Prioritas 1 — Audit Dampak DSH v4 ("Before vs After")]** Setelah Anda memakai DSH v4 pada 1–2 proyek nyata berikutnya (dimulai dari sesi `/new`), jalankan:
   ```bash
   python3 /home/rafif/Projects/dst-routing-v3/research/agentic-deepdive/raw/measure/dream-audit.py --since 7
   ```
   Bandingkan dengan baseline `DREAMING-LATEST.md` saat ini (target: laju gagal `subagent` turun dari `30,7%` ke `<10%`, 0 sesi baru yang menembus konteks `>150.000` token berkat pemecahan *Vertical Slice Workers*, dan `ag/claude-sonnet-4-6` tercatat aktif sebagai reviewer produk/UI).
2. **[Prioritas 2 — Eksperimen Prospektif `ralph` vs `goal` (`X1` Fase 5, Opsional)]** Jika Anda membutuhkan loop otonom sangat panjang (>30 ronde) dengan objektif tetap dan tes deterministik penuh, mount `@deepseek-ai/dsh-tool-ralph` dan ukur titik impas biaya cache dingin per ronde `ralph` vs pertumbuhan konteks `g` pada `goal`.
3. **[Prioritas 3 — Pembaruan Knowledge Graph (`bangun-graph.py`, Opsional)]** Jika ingin memasukkan node baru untuk `A1`, `X3`, dan `X4` ke dalam `graphify-out/graph.json`, tambahkan tuple node & edge-nya di `raw/graph/bangun-graph.py` lalu jalankan `python3 raw/graph/bangun-graph.py`.

⚠️ **Blockers:** Tidak ada.
