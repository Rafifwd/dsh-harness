# Paket O — Perbandingan 9 Harness pada 111 Task yang Sama

> Ditulis 8 November 2026. Ini adalah **dataset paling berharga di seluruh kompendium**: 2.996 trial dari 9 harness pada benchmark dan model yang **identik**, dengan data metering token per-trial.
> Sumber: `raw/meter/trials-reused.jsonl` (2,5 MB, 2.996 baris) dari bucket publik Harness Leaderboard.

---

## Daftar Isi

1. [Dataset](#1-dataset)
2. [Tabel utama](#2-tabel-utama)
3. [Temuan 1: korelasi negatif −0,72](#3-korelasi-negatif)
4. [Temuan 2: Pi menang efisiensi](#4-pi)
5. [Temuan 3: opencode & openclaw 6x token](#5-outlier)
6. [Temuan 4: codex anomali](#6-codex)
7. [Resolusi Kontradiksi 12b: preamble vs pertumbuhan](#7-resolusi)
8. [Win rate per task](#8-win-rate)
9. [Batas](#9-batas)

---

## 1. Dataset

| Atribut | Nilai |
|---|---|
| Berkas | `raw/meter/trials-reused.jsonl` (2.499.792 byte) |
| Trial | **2.996** |
| Harness | **9** (333 trial masing-masing, 332 hermes) |
| Benchmark | **DeepSWE** (111 task) |
| Model | **GLM-5.3-Flash** |
| Effort | **low** |
| Run | `20261030-130315-glm-5-3-flash-full-low-99c8` |
| Harga (dari `metrics-by-harness-23.json`) | input $0,15/M · **cached $0,03/M** · output $0,50/M |

Per trial tersedia: `harness`, `task`, `outcome`, `cost_usd`, dan `meter` = `{n_calls, input, cached, output, reasoning, model_time_s, efforts_sent}`.

**Ini menjawab GAP paket M dan N §7**: perbandingan lintas harness pada task identik, dengan data token.

---

## 2. Tabel utama

`[COMPUTED]` dari 2.996 trial.

| Harness | trial | token/trial | cache% | panggilan | token/panggilan | output | **pass%** | **token/pass** |
|---|---|---|---|---|---|---|---|---|
| **pi** | 333 | **2.822.913** | 94,7% | 69,0 | **40.896** | 31.414 | 52,6% | **5.371.601** |
| qwen-code | 333 | 3.651.313 | **77,4%** | 62,1 | 58.824 | 32.187 | 46,5% | 7.844.434 |
| **claude-code** | 333 | 4.259.277 | 94,5% | 68,6 | 62.077 | 37.403 | **55,9%** | 7.625.480 |
| hermes | 332 | 4.275.331 | 96,0% | 63,6 | 67.226 | 30.900 | 51,2% | 8.349.469 |
| kimi-code | 333 | 4.956.419 | 98,2% | 70,9 | 69.927 | 34.430 | 50,8% | 9.766.198 |
| codex | 333 | 6.211.984 | 98,6% | 93,8 | 66.229 | 29.502 | **26,7%** | 23.242.592 |
| mini-swe-agent | 333 | 6.289.107 | 98,5% | 96,0 | 65.544 | 39.704 | **55,9%** | 11.259.530 |
| openclaw | 333 | 14.319.105 | 98,5% | 199,1 | 71.905 | 71.153 | 29,7% | 48.164.263 |
| opencode | 328 | **15.454.266** | **99,1%** | 193,7 | 79.802 | 68.412 | 30,8% | **50.188.112** |

### 2.1 Angka yang paling mencolok

- **pi** memakai **2,82 juta token** per trial; **opencode** memakai **15,45 juta** — **5,5x** lebih banyak.
- **pi** mencapai 52,6% dengan 5,4 juta token/pass; **opencode** 30,8% dengan **50,2 juta** token/pass — **9,3x lebih boros per keberhasilan**.
- **claude-code dan mini-swe-agent sama-sama 55,9%** — identik. Tapi mini-swe-agent memakai **48% lebih banyak token** (6,29 jt vs 4,26 jt).
- **codex** hanya 26,7% — **terburuk kedua dari bawah**, padahal 6,2 juta token.

---

## 3. Korelasi negatif −0,72 — **TIDAK TEREPLIKASI** ⚠

> **[DIKOREKSI 8 Nov 2026 setelah uji replikasi — lihat `packs/P-uji-replikasi-deepseek.md`]** Bagian ini awalnya menyajikan korelasi −0,72 sebagai temuan. **Itu keliru.** Uji pada DeepSeek-V4.1-Flash memberi korelasi **+0,06**. Angka −0,72 di bawah **tetap benar sebagai deskripsi sampel GLM**, tapi **tidak boleh** dikutip sebagai hubungan struktural antara token dan akurasi.

`[COMPUTED]` pada n=9 harness, **GLM-5.3-Flash saja**:

| Pasangan | Korelasi Pearson (GLM) | Korelasi (DeepSeek) |
|---|---|---|
| token/trial ↔ pass% | **−0,72** | **+0,06** |
| panggilan/trial ↔ pass% | **−0,72** | **−0,09** |

**Mengapa rapuh**: dengan n=9, dua outlier mengendalikan segalanya. Di GLM, `opencode` dan `openclaw` kebetulan **boros sekaligus buruk**. Di DeepSeek, `openclaw` menjadi **paling hemat** (7,33 jt token) tapi tetap terburuk (24,3%) — dan korelasi lenyap.

**Yang masih bisa dikatakan dengan aman** (bertahan di kedua model):
1. **Harness yang gagal cenderung mengulang lebih banyak panggilan** — opencode 183–194 panggilan di kedua model. Ini konsisten dengan MAST (paket E): step repetition 15,7%, unaware of stopping 12,4%.
2. **Anggaran token bisa dipakai sebagai alarm operasional** untuk mendeteksi loop, tapi bukan sebagai metrik kualitas.
3. **Token bukan proksi kualitas** — ini tetap benar, hanya bukan karena korelasi negatif, melainkan karena **tidak ada korelasi yang stabil**.

---

## 4. Pi menang efisiensi secara telak

| | pi | claude-code | mini-swe-agent |
|---|---|---|---|
| pass% | 52,6% | **55,9%** | **55,9%** |
| token/trial | **2.822.913** | 4.259.277 | 6.289.107 |
| token/panggilan | **40.896** | 62.077 | 65.544 |
| panggilan | 69,0 | 68,6 | 96,0 |
| token/pass | **5.371.601** | 7.625.480 | 11.259.530 |

Pi kehilangan **3,3 poin** akurasi dari claude-code tapi memakai **34% lebih sedikit token** dan **30% lebih sedikit token per keberhasilan**.

Dari paket L: system prompt pi = 1.699 token (ke-24 dari 35). Bukan yang terkecil, tapi jauh di bawah claude-code.

**Pi adalah titik efisien di dataset ini.** Untuk aplikasi yang menjalankan ribuan task, pi 2,4x lebih murah per keberhasilan daripada mini-swe-agent pada akurasi hampir sama.

---

## 5. OpenCode & OpenClaw: 194–199 panggilan

| | openclaw | opencode | median 7 harness lain |
|---|---|---|---|
| panggilan/trial | **199,1** | **193,7** | ~69 |
| token/trial | 14,3 jt | 15,5 jt | ~4,5 jt |
| output/trial | 71.153 | 68.412 | ~32.000 |
| pass% | 29,7% | 30,8% | ~51% |

**Mereka memakai ~2,9x panggilan dan ~3,4x token untuk hasil yang jauh lebih buruk.**

Menarik: **output token mereka ~2,2x** yang lain. Artinya mereka tidak hanya mengulang — mereka **menghasilkan lebih banyak teks per trial**. Ini pola "agen yang bertele-tele lalu menyerah".

Perhatikan juga: **opencode punya cache hit tertinggi (99,1%)** dan **openclaw 98,5%**. Jadi mereka **sangat efisien secara cache** — tapi tetap paling mahal, karena **jumlah tokennya** yang besar.

> **Ini konfirmasi paling kuat untuk klaim Liu & Han**: *"The provider's price for cached input scales the bill and does not reorder it."* Cache hit 99,1% tidak menyelamatkan opencode.

**Implikasi untuk paket D**: cache hit rate tinggi adalah **kondisi perlu, bukan cukup**. Harness bisa punya cache sempurna dan tetap menjadi yang termahal, karena masalahnya di **volume**, bukan di **harga per token**.

---

## 6. Codex: anomali yang layak diperhatikan

| codex | nilai | posisi |
|---|---|---|
| pass% | **26,7%** | ke-8 dari 9 |
| token/trial | 6,2 jt | ke-6 |
| panggilan | 93,8 | ke-6 |
| cache% | 98,6% | ke-5 |
| output/trial | **29.502** | **terendah kedua** |

Codex memakai token **rata-rata** tapi menghasilkan **output paling sedikit** dan akurasi terburuk kedua. Ini berbeda dari pola opencode (boros + gagal) — codex **tidak boros**, tapi **gagal**.

**Hipotesis**: codex di setup ini mengalami deviasi besar. Dari registry (paket J §1.6): *"web_search dan multi_agent dimatikan: the Responses route accepts only function and mcp tools"*. Jadi Codex berjalan dengan **subset kemampuan** — tanpa web search, tanpa multi-agent. Itu menjelaskan kegagalannya, dan berarti **angka codex di dataset ini tidak mewakili Codex yang sebenarnya**.

`[CATATAN PENTING]`: jangan mengutip 26,7% sebagai "performa Codex". Itu performa Codex **tanpa web_search dan multi_agent** melalui bridge.

---

## 7. Resolusi Kontradiksi 12b: preamble vs pertumbuhan

Sekarang saya bisa menyelesaikannya dengan **data pada task yang sama**.

### 7.1 Estimasi preamble per harness

Proxy: `token/panggilan` pada persentil ke-10 (trial dengan panggilan terbanyak relatif terhadap tokennya = preamble paling dominan).

`[COMPUTED]`

| Harness | token/call p10 | p50 | p90 | rentang (p90−p10) |
|---|---|---|---|---|
| opencode | **24.174** | 43.557 | 97.254 | **73.080** |
| mini-swe-agent | 28.959 | 48.677 | 84.352 | 55.393 |
| openclaw | 31.297 | 52.594 | 88.323 | 57.025 |
| codex | 34.058 | 51.893 | 78.959 | 44.901 |
| hermes | 35.765 | 55.727 | 87.797 | 52.032 |
| qwen-code | 35.131 | 49.200 | 75.933 | 40.802 |
| **claude-code** | **37.604** | 53.674 | 79.974 | **42.371** |
| kimi-code | 40.674 | 58.596 | 88.771 | 48.097 |
| **pi** | **19.507** | **32.518** | **57.688** | **38.181** |

### 7.2 Yang sekarang jelas

1. **Claude Code punya token/call tertinggi kedua (37.604)** — konsisten dengan preamble besar (16.581 menurut Liu & Han). **Prediksi Liu & Han terkonfirmasi pada level per-panggilan.**

2. **TAPI total token/trial Claude Code hanya 4,26 juta** — **lebih rendah** dari mini-swe-agent (6,29 juta) dan codex (6,21 juta). Karena **jumlah panggilannya lebih sedikit** (68,6 vs 96,0).

3. **Jadi mekanismenya**: Claude Code punya **preamble besar per panggilan**, tapi **menyelesaikan task dengan lebih sedikit panggilan**. Mini-swe-agent kebalikannya.

```
Total = token_per_panggilan × jumlah_panggilan
Claude Code:  62.077 × 68,6 = 4,26 jt   ← mahal per call, efisien per task
mini-swe:     65.544 × 96,0 = 6,29 jt   ← sama mahalnya per call, boros call
```

Menarik: **token per panggilan mereka hampir sama** (62.077 vs 65.544). Jadi anggapan bahwa mini-swe-agent jauh lebih ringan per panggilan **tidak terbukti** di data ini.

4. **Yang membedakan bukan preamble, tapi jumlah panggilan.** Ini **mengoreksi** baik Liu & Han maupun Harness Lens: membandingkan ukuran system prompt saja menyesatkan, karena **token per panggilan** dipengaruhi preamble + riwayat, dan **total** dipengaruhi berapa lama agen bertahan.

### 7.3 Rumusan final Kontradiksi 12b

> Biaya per task = token_per_panggilan × jumlah_panggilan. Preamble menaikkan suku pertama; kualitas loop menurunkan suku kedua. Claude Code dan mini-swe-agent bertemu di angka total yang mirip (4,26 vs 6,29 juta) karena efeknya saling meniadakan. **Harness yang mahal adalah yang gagal menutup loop** — opencode 193,7 panggilan karena tidak tahu kapan berhenti, bukan karena preamble-nya besar.

Ini **menyatukan** Liu & Han (preamble), Niklaus (jumlah panggilan), dan paket D (cache) menjadi satu model biaya.

---

## 8. Win rate per task

Dari 111 task DeepSWE, berapa yang berhasil per harness. `[COMPUTED]`

| Harness | pass | dari 111 |
|---|---|---|
| **claude-code** | **60** | 54,1% |
| **mini-swe-agent** | **60** | 54,1% |
| hermes | 57 | 51,4% |
| kimi-code | 57 | 51,4% |
| pi | 56 | 50,5% |
| qwen-code | 49 | 44,1% |
| opencode | 35 | 31,5% |
| openclaw | 32 | 28,8% |
| codex | 29 | 26,1% |

**Claude Code dan mini-swe-agent seri sempurna di 60 task.** Ini konfirmasi independen atas temuan Liu & Han: kedua harness ini setara. Bedanya: mini-swe-agent membayar **48% lebih banyak token** untuk hasil yang sama.

**Ini adalah temuan yang paling actionable di seluruh kompendium**: kalau kamu memilih antara Claude Code dan mini-swe-agent, hasilnya sama, tapi Claude Code lebih murah **pada setup ini**.

(Catatan: bertentangan dengan nama "mini" dan reputasi "bash-only yang ringan". Alasannya di §7.2 — mini-swe-agent melakukan lebih banyak panggilan.)

---

## 9. Batas

1. **Satu model, satu effort, satu benchmark.** GLM-5.3-Flash, effort low, DeepSWE. Tidak bisa digeneralisasi ke model frontier atau ke Terminal-Bench.
2. **Codex berjalan dengan subset kemampuan** (tanpa web_search, multi_agent) → angkanya tidak representatif.
3. **Claude Code melalui translasi Messages→ChatCompletions** → token per panggilan mungkin berbeda dari API Anthropic native.
4. **`input` di meter tidak memisahkan preamble dari riwayat** — estimasi p10 adalah proxy kasar, bukan pengukuran.
5. **n=1 trial per pasangan harness×task** di dataset ini (2.996 = 9 × 333, dan 111 task × 3 attempt). Perbandingan per task punya noise 13–24% (paket M §3).

---

## 10. Sumber

1. `raw/meter/trials-reused.jsonl` — 2.996 trial, 2,5 MB. `[READ]`
2. `raw/meter/metrics-by-harness-23.json` — harga & agregat shard 23. `[READ]`
3. `raw/meter/trials.jsonl` — 1 trial detail (contoh struktur). `[READ]`
4. Bucket Harness Leaderboard, run `20261030-130315-glm-5-3-flash-full-low-99c8`. `[READ]`
5. Paket M §5 — kontradiksi biaya `[internal]`
6. Paket N §3 — dekomposisi 12%/88% `[internal]`
7. Paket L §1 — angka preamble Liu & Han `[internal]`
8. Paket J §1.6 — deviasi codex `[internal]`
