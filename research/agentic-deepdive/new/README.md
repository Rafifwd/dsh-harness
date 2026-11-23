# Modul Metode & DeepSeek Harness

Hasil dari `PLAN-v2-metode-dan-dsh.md`. **SELESAI 8 November 2026.**

## Modul metode (4)

| Modul | Berkas | Baris |
|---|---|---|
| M1 Context window problem | `M1-context-window-problem.md` | 267 |
| M2 Metode harness (9 keputusan) | `M2-metode-harness.md` | 333 |
| M3 Metode orkestrasi | `M3-metode-orkestrasi.md` | 218 |
| M4 Metode pengukuran | `M4-metode-pengukuran.md` | 218 |

## Lapisan DeepSeek Harness (7)

| Lapisan | Berkas | Baris |
|---|---|---|
| D1 Cordis (fondasi formal) | `D1-cordis-fondasi.md` | 205 |
| D2 Arsitektur mikro-kernel | `D2-arsitektur-microkernel.md` | 194 |
| D3 Agent lifecycle | `D3-agent-lifecycle.md` | 231 |
| D4 Sistem tool | `D4-sistem-tool.md` | 240 |
| D5 Konteks & compaction | `D5-konteks-dan-compaction.md` | 278 |
| D6 Sesi & persistensi | `D6-sesi-dan-persistensi.md` | 215 |
| D7 Permukaan ekstensi | `D7-permukaan-ekstensi.md` | 234 |

## ADR (2 dokumen)

| Berkas | Isi | Baris |
|---|---|---|
| `D8-adr-ditolak.md` | 8 keputusan yang **ditolak** + alasannya + "what we give up" | 262 |
| `D9-adr-kunci.md` | 2 temuan yang **mengubah D5**: PromptAssembly + compaction tidak cache-aware | 285 |

## ADR tambahan (3 dokumen)

| Berkas | Isi |
|---|---|
| `D10-adr-arsip.md` | 8 ADR arsip: tabel order lengkap, default compaction (0,8/0,16), `Omitted.exact` |
| `D11-plan-mode-terjawab.md` | **Gap plan mode TERTUTUP** — mode tidak menegakkan apa pun, tool catalog stabil |

## Definisi & strategi (1 dokumen)

| Berkas | Isi |
|---|---|
| `H1-definisi-harness-bagus.md` | **Definisi harness bagus** + 5 sifat terukur + cara maksimalkan DSH |

## Riset routing model (1 dokumen)

| Berkas | Isi |
|---|---|
| `R1-orchestrating-mahal-vs-murah.md` | Router vs cascade vs orchestrator-executor + 3 antitesis |

## Loop & graph (4 dokumen)

| Berkas | Isi |
|---|---|
| `D13-loop-bawaan-dsh.md` | **DSH sudah punya 3 loop**: agent loop, goal round (sesi sama), Ralph (child segar). Plus workflow engine sebagai graf-sebagai-kode |
| `R2-loop-engineering.md` | Metode loop engineering: definisi, anatomi, kondisi berhenti, maker/checker |
| `R3-graph-engineering.md` | Graph engineering: disambiguasi 3 arti, kapan menang/kalah |
| `S2-sintesis-loop-graph-dsh.md` | **KEPUTUSAN**: loop mana untuk tugas apa, 5 gap DSH, konfigurasi konkret |

## Pengukuran nyata, Audit, Graph & Rencana Eksekusi (8 dokumen)

| Berkas | Isi |
|---|---|
| `P1-pengukuran-nyata.md` | **P, g, cache, biaya dari 44 sesi DSH nyata.** 190 pengulangan identik = 44,8% biaya |
| `P0-RENCANA-guard-anti-pengulangan.md` | **Rencana perbaikan P0.** 691 panggilan sia-sia di 68/813 sesi |
| `O1-audit-optimasi.md` | **Audit optimasi lanjutan.** Bug state bocor 89×, cache dingin 6%, batching 82% single. §0 = peta sumber tiap angka |
| `O2-nilai-tool.md` | **Penilaian 67 tool dari 47.862 panggilan.** 26,1% kegagalan karena guard sendiri |
| `G1-peta-pengetahuan.md` | **Graph v2: 67 node / 96 edge / 7 hyperedge / 9 komunitas (`C0`–`C8`) dari 31 dokumen.** Semua perintah `graphify` (`god-nodes`, `affected`, `path`, `explain`, `query`) jalan langsung dari root korpus |
| `X1-urutan-eksekusi.md` | **Urutan eksekusi dari graph.** Feedback on-demand dulu (Fase 1), baru repeat-guard (Fase 2), dedup state (Fase 3), Dreaming (Fase 4) |
| `X2-orkestrasi-cakupan.md` | **Orkestrasi: masuk atau tidak?** 8,4% panggilan = 38,7% gagal (6,9× lebih rawan). 45% biaya anak habis di model premium |
| `V1-adaptasi-video-llm-usage.md` | **4 video (Karpathy, Cherny, Hollman, Mukta).** Prinsip "jangan bayar yang tak dipakai" + hierarki Hook + Dreaming |
| `A1-evaluasi-dan-jawaban-strategis.md` | **⭐ Evaluasi Forensik `tennis-book` & Jawaban Strategis 6 Pertanyaan User** — bedah 18 sesi `tennis-book`, alokasi 34 model untuk Main Model `deepseek-1017`, penyatuan skill Matt Pocock + Superpowers + UI/UX Pro Max + Better-UI tanpa tabrakan, gate `/grill-me`, & protokol prompting |
| `X3-MASTERPLAN-dsh-v4-deepseek1017.md` | **⭐ MASTERPLAN EKSEKUSI DSH v4 (WP-0 s/d WP-6)** — blueprint teknis lengkap (`protocol-router.mjs`, `repeat-guard.mjs`, dedup state, konsolidasi `ship-protocol` & `ui-craft`, allowlist 34 model) khusus untuk dieksekusi oleh `hive/deepseek-ai/deepseek-v4.1-flash-1017` |
| `X4-PANDUAN-FLOW-DSH-V4.md` | **⭐ PANDUAN ALUR KERJA (WORKFLOW PLAYBOOK) DSH v4** — cara pakai harian (Mode Auto-Pilot vs Mode Dual-Gear `Argon` + `deepseek-1017`), diagram 9 langkah end-to-end, kamus perintah `/grill` `/spec` `/ship` `/goal`, dan peta tugas 26 model aktif |
| `X5-PLAN-OPTIMASI-DS-GLM-BENCHMARK.md` | **⭐ MASTERPLAN OPTIMASI DSH v4.1 PASCA-BENCHMARK (`DeepSeek 1017` vs `GLM 5.3`)** — blueprint WP-A (perbaikan 3 false-positive/gap `protocol-router.mjs`), WP-B (kompensasi silang peran DS vs GLM + *Parent Adjudication* di `ship-protocol` & `AGENTS.md`), dan WP-C (`nine-api` `NINE_MAX_TOKENS`), lengkap dengan alur review 2-model (`GLM 5.3` + `Claude Sonnet 4.6`) |

## Verifikasi kode (1 dokumen)

| Berkas | Isi |
|---|---|
| `D12-verifikasi-kode.md` | **7 dari 9 klaim terverifikasi ke kode.** 2 salah: 32 seksi (bukan 18), `TOOL_CORDIS` tidak ada |

## Penutup

`SINTESIS.md` — 10 hal yang ditiru, 5 yang dihindari, checklist membangun.

## Bahan

`raw/dsh/docs/` — 19 file arsitektur (1,1 MB), diunduh dari repo.
`raw/lens/deepseek-harness.*.json` — system prompt + compaction prompt asli.

Sudah diambil: 8 ADR `rejected/` + 6 ADR kunci (`proposed/`, `implemented/`, `archived/`).
Belum: 185 ADR di `archived/` dan sisa `proposed/`/`implemented/`.

## Pertanyaan yang terjawab

| Pertanyaan | Jawaban | Di mana |
|---|---|---|
| Bagaimana DSH jaga cache stabil? | `SECTION_ORDERS` + fakta volatil ke pesan user | D5 §1–2 |
| Bagaimana compaction tanpa merusak cache? | Prefix identik, instruksi di pesan user terakhir | D5 §3 |
| Apakah system prompt 18 fragmen stabil? | Ya, kecuali plan mode (order 500) | D5 §1.4 |
| Apa invarian inti? | "Model-visible means logged" | D3 §3.1 |
| Berapa service dan seam? | 109 service, 36 seam | D2 §1 |
| Apakah review beda keluarga perlu? | Tidak — sesi baru cukup | M3 §5 |

## Masalah yang ditemukan, belum terselesaikan

1. ~~**Plan mode memutus cache**~~ — **TERJAWAB** di `D11`: break diterima sadar, tool catalog dijaga tetap
2. **Invarian "model-visible means logged" tidak ditemukan assertion-nya di kode** — mungkin ditegakkan lewat tipe atau test
3. **`TOOL_CORDIS` tidak ada** meski ADR menyebutnya — ADR usang atau dipindahkan
2. **`replayable single-node surface replacements`** — apakah mempertahankan cache?
3. **Tidak ada seam untuk verifikasi** — apakah sengaja?
4. **Tanpa angka latensi** untuk arsitektur event
5. **Tanpa garbage collection** untuk generasi sesi
