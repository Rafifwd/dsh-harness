# G1 — Peta Pengetahuan: Graph Temuan → Arsitektur → Rencana DSH

> **Revisi v2 (setelah audit menyeluruh):** 67 node · 96 edge · 7 hyperedge · 9 komunitas bernama (`C0`–`C8`).
> Mencakup **seluruh 31 dokumen** di `new/` (`M1`–`M4`, `D1`–`D13`, `H1`, `R1`–`R3`, `SINTESIS`, `S2`, `P0`, `P1`, `O1`, `O2`, `G1`, `V1`, `X1`, `X2`).
> Lokasi artefak: `graphify-out/` di root `research/agentic-deepdive/` (otomatis terbaca oleh `graphify` tanpa flag `--graph`).

---

## 0. Audit & Apa yang Direvisi di Graph v2

Saat mengaudit versi v1 dari `bangun-graph.py` dan `G1`, ditemukan **4 cacat struktural** yang kini sudah diperbaiki:

| # | Masalah pada Graph v1 | Perbaikan pada Graph v2 |
|---|---|---|
| **1** | **21 dari 31 dokumen belum masuk graph** (`M1`–`M4`, `D1`–`D2`, `D4`, `D6`–`D12`, `R1`, `SINTESIS`, `X1`, `X2`, `V1` hilang) | Ditambahkan **67 node** yang memetakan seluruh 31 dokumen beserta lokasi `file:baris` |
| **2** | **`graphify affected` gagal ("No affected nodes found")** karena relasi memakai kata bebas (`menyebabkan`, `memuat`) dan arah terbalik | Semua 96 edge memakai relasi standar `DEFAULT_AFFECTED_RELATIONS` (`requires`, `implements`, `uses`, `extends`, `embeds`, `references`) dengan arah `dependent -> dependency` + penjelasan di `context` |
| **3** | **Lokasi `graphify-out/` tersembunyi** di `raw/graph/graphify-out/` sehingga wajib mengetik `--graph ...` | Ditulis langsung ke `research/agentic-deepdive/graphify-out/` (dan disinkronkan ke `raw/graph/graphify-out/`) |
| **4** | **Komunitas tanpa nama domain** (hanya memakai label hub acak dari Louvain) | Dikelompokkan secara deterministik ke **9 domain arsitektur (`C0`–`C8`)** di `.graphify_labels.json` + `.sig` |

---

## 1. Struktur 9 Komunitas Arsitektur (`C0`–`C8`)

`[READ]` `graphify-out/GRAPH_REPORT.md`:

| ID | Nama Komunitas | Dokumen Cakupan | Jumlah Node |
|---|---|---|---|
| **C0** | **Fondasi Harness & Prinsip** | `H1`, `M1`, `M2`, `SINTESIS` | 10 |
| **C1** | **Mikro-kernel Cordis & Lifecycle DSH** | `D1`–`D4`, `D6`–`D8`, `D12` | 8 |
| **C2** | **Prompt Caching, Konteks & Compaction** | `D5`, `D9`–`D11`, `M4`, `P1` | 8 |
| **C3** | **Loop Engineering & Terminasi** | `D13`, `R2`, `S2` | 10 |
| **C4** | **Orkestrasi, Routing & Subagent** | `M3`, `R1`, `X2` | 4 |
| **C5** | **Graph Engineering & Memory/Dreaming** | `R3`, `V1`, `G1` | 6 |
| **C6** | **Masalah Terukur di Mesin Ini** | `P1`, `O1`, `O2`, `X2`, `V1` | 9 |
| **C7** | **Antitesis & Koreksi Diri Empiris** | `README`, `R1`–`R3`, `O1`, `P0`, `V1` | 5 |
| **C8** | **Rencana Sistem & Urutan Eksekusi DSH** | `P0`, `X1`, `V1`, `R3` | 7 |

---

## 2. Sepuluh God Nodes (Simpul Paling Terhubung)

`[READ]` Hasil `graphify god-nodes --top 10`:

| # | Node | Degree | Peran dalam Sistem DSH |
|---|---|---|---|
| 1 | **`S1 Prefix stabil`** | 7 | Jangkar ekonomi KV cache (hemat 94,5%, break 2,12%) |
| 2 | **`P0 Guard anti-pengulangan`** | 7 | Perbaikan utama untuk menghentikan loop gagal berulang |
| 3 | **`Definisi harness bagus`** | 6 | Akar dari kelima sifat terukur S1–S5 dan K1–K9 |
| 4 | **`S2 Konteks tumbuh lambat`** | 6 | Pengendali context rot (`g = 2.376` token/step) & hierarki Hollman |
| 5 | **`S5 Model-visible means logged`** | 6 | Invarian utama log sesi DSH, fondasi replay & Dreaming |
| 6 | **`PromptAssembly satu pintu & suffix volatil`** | 6 | Mekanisme kode DSH penjaga S1 (`SECTION_ORDERS`) |
| 7 | **`Tiga loop bawaan DSH: agent-loop, goal, ralph`** | 6 | Infrastruktur loop DSH yang sudah tersedia |
| 8 | **`Empat sinyal terminasi loop`** | 6 | Standar evaluasi kematangan loop (`R2`) |
| 9 | **`Fase 1: Pesan error korektif & disiplin routing subagent`** | 6 | Langkah eksekusi berdampak tertinggi (10–20% penghematan) |
| 10 | **`Tidak ada deteksi stagnasi`** | 5 | Celah arsitektural DSH penyebab 691 panggilan sia-sia |

---

## 3. Tujuh Rantai Sistem (Hyperedges)

Setiap hyperedge menghubungkan **Teori → Arsitektur DSH → Masalah Terukur → Koreksi → Rencana Eksekusi**:

### 3.1 `h_rantai_stagnasi` — Rantai Stagnasi Loop → Guard P0
* **Alur:** `F_no_stagnasi` (`D13`) ← `P_update_goal_190` (44,8% biaya sesi hangus) & `P_sia_sia_691` (68 sesi) ← dikoreksi oleh `X_koreksi_hash_arg` (wajib signature error, bukan hash argumen) ← dieksekusi oleh `R_P0_repeat_guard` (Fase 2).

### 3.2 `h_rantai_s4b_hollman` — Rantai Kebijakan Tak Diketahui → Feedback On-Demand
* **Alur:** `T_S4_kebijakan` → `T_S4b_pasangan_prompt` + `T_V1_hollman_hierarki` ("Don't pay for what you don't use") ← menjelaskan `P_policy_blindness_261` (521 gagal karena policy) → dikoreksi oleh `X_koreksi_aturan_prompt` (jangan perbengkak `AGENTS.md` 14,4KB; berikan panduan saat guard menolak) ← dieksekusi oleh `R_X1_fase1_korektif` (Fase 1).

### 3.3 `h_rantai_orkestrasi` — Rantai Ekonomi & Reliabilitas Orkestrasi
* **Alur:** `T_M3_prediktor` (F1–F4 & kontrak 6-field) → `T_R1_mahal_murah` (mahal memutuskan, murah mengerjakan) + `F_subagent_cache_isolated` (cache induk aman) ← diuji oleh `A_biaya_induk_anak` (anak 21,2% biaya) namun dilanggar oleh `P_orkestrasi_rawan_69x` (38,7% dari seluruh kegagalan tool) & `P_anak_model_mahal` (45% biaya anak di `gpt-6.1-sol` & `gpt-5.6-terra`).

### 3.4 `h_rantai_cache_konteks` — Rantai Stabilitas Cache & Pertumbuhan Konteks
* **Alur:** `T_S1_prefix` & `T_S2_konteks` ← diwujudkan oleh `D_prompt_assembly` (`SECTION_ORDERS` + suffix volatil) ← terbukti di `A_hemat_945` (94,5% hemat) & `A_break_212` (2,12% break), dengan celah di `D_compaction_repeat`, `P_cold_turn_6pct` ($0,48), dan `P_skill_injeksi_2030` (2.030× di `user/message`).

### 3.5 `h_rantai_verifikasi` — Rantai Oracle Deterministik & Anti Reward-Hacking
* **Alur:** `T_oracle_deterministik` & `T_maker_checker` → `T_stopping_4sinyal` ← dibuktikan oleh `A_mast_434` (43,4% gagal agen) & `A_specbench_97_0` (97% visible vs 0% held-out) ← menjadi syarat mutlak `R_X1_fase5_ralph_uji` karena `F_ralph_selfreport`.

### 3.6 `h_rantai_dreaming_state` — Rantai Memori Lintas-Sesi & Dreaming
* **Alur:** `T_S5_log` & `D_session_log` → `T_V1_mukta_dreaming` (Dreaming batch out-of-band + Concurrency Hash) ← memperbaiki `P_state_bocor_89x` (`routing-guard-state.json` duplikat 89×) melalui `R_X1_fase3_state_cas` (Fase 3) dan `R_V1_dreaming_pipeline` (Fase 4).

### 3.7 `h_rantai_graph_dsh` — Rantai Graph Engineering di DSH
* **Alur:** `T_R3_disambiguasi` + `F_workflow_graf_kode` (`pipeline`/`parallel`) + `A_graphrag_tradeoff` (377× token) + `A_hop5_44` (batas 3 hop) → `R_sistem_graph_dsh` (Fase 6: pakai `workflow()` + Graphify lokal 0 token + injeksi di user-suffix).

---

## 4. Cara Memakai Graph untuk Membangun & Mengubah Sistem DSH

Semua perintah dijalankan langsung dari `/home/rafif/Projects/dst-routing-v3/research/agentic-deepdive` **tanpa perlu flag `--graph`**:

```bash
cd /home/rafif/Projects/dst-routing-v3/research/agentic-deepdive

# 1. Lihat 10 simpul arsitektur paling sentral
graphify god-nodes --top 10

# 2. Analisis BLAST RADIUS sebelum mengubah komponen/prinsip (sekarang bekerja penuh!)
graphify affected "Tidak ada deteksi stagnasi" --depth 2
graphify affected "S1 Prefix stabil" --depth 2
graphify affected "Pipeline tool 18 langkah & ToolGuard monotonik" --depth 2

# 3. Lihat detail 1 rencana beserta seluruh prasyarat & masalah yang diselesaikannya
graphify explain "Fase 1: Pesan error korektif & disiplin routing subagent"
graphify explain "P0 Guard anti-pengulangan"

# 4. Lacak jalur terarah dari Rencana Eksekusi ke Teori Dasar
graphify path "P0 Guard anti-pengulangan" "Definisi harness bagus"

# 5. Query bebas dengan anggaran token terkendali (maks 3 hop)
graphify query "bagaimana cara memperbaiki kegagalan subagent dan orkestrasi" --budget 1200

# 6. Bangun ulang graph setelah menambah node/temuan baru
python3 raw/graph/bangun-graph.py
```

---

## 5. Sumber Kebenaran Graph

| Berkas | Fungsi |
|---|---|
| `raw/graph/bangun-graph.py` | Skrip pembangun deterministik (67 node, 96 edge, 7 hyperedge, `assert` bebas node yatim) |
| `graphify-out/graph.json` | File graf utama di root korpus (otomatis dibaca CLI `graphify`) |
| `graphify-out/GRAPH_REPORT.md` | Laporan navigasi komunitas, God Nodes, dan Surprising Connections |
| `graphify-out/graph.html` | Visualisasi interaktif 9 komunitas (`C0`–`C8`) |
