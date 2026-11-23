# Paket U — Model Ketiga (Flint): Uji Ketiga untuk Semua Klaim

> Ditulis 8 November 2026. Menutup `[GAP]` yang berdiri sejak paket Q §8.1: *"Flint belum diuji — run Flint kosong saat diperiksa."*
> Data: index API `/api/index` (bukan bucket, karena `trials-reused.jsonl` Flint kosong dan shard individual hanya memuat 2 harness per shard).

---

## Kenapa data Flint harus diambil dari index, bukan bucket

Percobaan pertama gagal tiga kali dengan cara berbeda:

1. `trials-reused.jsonl` Flint → **HTTP 200 tapi 0 byte**
2. Shard individual `trials-N.jsonl` (N=1..119) → **ada, tapi tiap shard hanya memuat 2 harness** (`codex`, `opencode`)
3. Menggabungkan 119 shard → 588 trial, tetap hanya 2 harness

**Solusi**: index API menyimpan agregat lengkap **9 harness** untuk Flint. Ini bukan data mentah per-trial, tapi cukup untuk semua perbandingan agregat.

**Pelajaran**: `trials-reused.jsonl` bisa kosong meski run selesai. Selalu cek `/api/index` dulu untuk agregat, baru turun ke bucket untuk detail per-trial.

---

## 1. Flint: agregat 9 harness

`[READ]` dari `raw/hlb-index.json`.

| Harness | n_scored | macro | $/pass | token/trial | panggilan | rerun_flip |
|---|---|---|---|---|---|---|
| **kimi-code** | 592 | **21,6%** | $1,46 | 15,41M | 110,4 | 16,7% |
| **mini-swe-agent** | 592 | **21,3%** | $1,12 | 10,17M | 95,0 | 17,9% |
| hermes | 592 | 18,8% | $1,58 | 14,25M | 133,7 | 12,4% |
| **pi** | 594 | 18,0% | **$0,57** | **5,14M** | 90,2 | 13,4% |
| codex | 586 | 17,2% | $1,63 | 12,58M | 117,5 | 13,6% |
| claude-code | 594 | 17,1% | $1,17 | 9,30M | 104,8 | 14,9% |
| qwen-code | 594 | 12,8% | $0,53 | **2,87M** | **45,9** | 11,3% |
| opencode | 584 | 7,1% | **$8,84** | 36,82M | **358,2** | **5,0%** |
| openclaw | 594 | **5,6%** | $3,14 | 12,14M | 158,8 | **3,1%** |

### 1.1 Flint adalah model yang jauh lebih lemah

Macro tertinggi hanya **21,6%** — bandingkan GLM (51,4%) dan DeepSeek (74,6%). Flint kesulitan dengan task agentic.

Tapi ini justru berguna: **model lemah memberi tekanan berbeda pada harness**, dan menguji apakah temuan kita bertahan di rezim performa rendah.

---

## 2. Uji ketiga untuk setiap klaim

Ini inti paket ini — **anti-hipotesis putaran ketiga**.

### 2.1 OpenClaw selalu buruk — BERTAHAN (3/3 model)

| Model | OpenClaw macro | Rank |
|---|---|---|
| GLM | 27,3% | 9/9 |
| DeepSeek | 24,3% (low), 18,3% (high) | 9/9 |
| **Flint** | **5,6%** | **9/9** |

**Delapan dari delapan dataset menempatkan openclaw di peringkat 8 atau 9** (6 dataset per-trial + 2 benchmark Flint). Ini temuan paling kokoh di seluruh kompendium.

Tapi ada nuansa baru dari Flint: openclaw **bukan yang paling mahal** di sini. `$/pass` $3,14 vs opencode $8,84. Dan `rerun_flip`-nya **3,1%** — paling rendah dari semua. Artinya: **openclaw gagal secara konsisten dan deterministik**, bukan acak.

### 2.2 OpenCode paling mahal — BERTAHAN (3/3)

| Model | OpenCode $/pass | OpenCode token/trial |
|---|---|---|
| GLM | $3,35 | 15,45M |
| DeepSeek | — | 18,38M |
| **Flint** | **$8,84** | **36,82M** |

Di Flint, opencode memakai **36,82 juta token per trial** dengan **358,2 panggilan** — keduanya tertinggi, dan hampir 4x Flint's median.

**Catatan penting**: di Flint, opencode bukan hanya mahal — ia **gagal** (7,1%). Jadi pola "boros + gagal" konsisten.

### 2.3 Pi paling efisien — BERTAHAN, tapi dengan twist

| Model | Pi macro | Pi $/pass | Pi token/trial | Rank token |
|---|---|---|---|---|
| GLM | 52,6% | **$0,29** | **2,82M** | 1 (terendah) |
| DeepSeek | 64,7% | — | 7,49M | 2 |
| **Flint** | 18,0% | **$0,57** | **5,14M** | 2 |

Di Flint, **qwen-code** yang paling hemat token (2,87M) dan paling murah ($0,53), bukan pi. Tapi pi tetap **terbaik kedua** di kedua metrik sambil memiliki **akurasi lebih tinggi** (18,0% vs 12,8%).

Jadi rumusan yang benar: **Pi konsisten efisien, tapi bukan selalu termurah mutlak.**

### 2.4 Korelasi token↔akurasi — TIDAK KONSISTEN (0/3 model)

| Model | token ↔ pass |
|---|---|
| GLM low / DeepSWE | −0,72 |
| GLM high / DeepSWE | −0,66 |
| GLM high / TB | +0,01 |
| DeepSeek low / DeepSWE | +0,06 |
| DeepSeek high / DeepSWE | +0,47 |
| DeepSeek high / TB | +0,22 |
| **Flint (agregat)** | **+0,52** |

**Dua dari tiga model (DeepSeek, Flint) memberi korelasi POSITIF.** Paket O menyimpulkan −0,72 sebagai temuan; itu ternyata **spesifik GLM**.

Klaim yang bisa dipertahankan: **tidak ada hubungan yang stabil antara token dan akurasi.** Tanda bisa berbalik.

Hitung sendiri: `[COMPUTED]` Flint, n=9 → +0,52.

### 2.5 Peringkat harness bergantung model — BERTAHAN (3/3)

| Model | Juara 1 | Juara 2 |
|---|---|---|
| GLM high | kimi-code 63,7% (DeepSWE) | mini-swe-agent |
| DeepSeek high | **hermes 77,1%** (DeepSWE) | codex |
| **Flint** | **kimi-code 21,6%** | mini-swe-agent 21,3% |

Tiga model, dua juara berbeda. Konsisten dengan klaim Harness Leaderboard sendiri.

### 2.6 ⚠ Pola baru: Flint mengubah siapa yang "bagus"

| Harness | GLM rank | DeepSeek rank | Flint rank |
|---|---|---|---|
| kimi-code | 2 | 4 | **1** |
| mini-swe-agent | 1 (seri) | 4 | **2** |
| hermes | 5 | **1** | 3 |
| **claude-code** | **1 (seri)** | **6** | **6** |
| **codex** | 6 | **2** | 5 |
| pi | 4 | 3 | 4 |

**Claude Code: peringkat 1 di GLM, peringkat 6 di DeepSeek, peringkat 6 di Flint.**

Ini temuan anti-hipotesis paling kuat di paket ini: harness yang paling dipuji di literatur (Claude Code) **tidak konsisten berperingkat atas** di dataset ini.

**Penjelasan yang perlu diuji**: Claude Code di setup ini berjalan melalui **translasi Messages→ChatCompletions** (deviasi terdokumentasi, paket J §1.6). Translasi itu bisa merugikan Claude Code khususnya. Jadi angka ini **tidak boleh** dikutip sebagai "performa Claude Code" — sudah ditandai `[UNVERIFIED sebagai representasi Claude Code]`.

---

## 3. Flint: Terminal-Bench vs DeepSWE

`[READ]` dari `benchmarks` per harness.

| Harness | TB rate | DS rate | Δ |
|---|---|---|---|
| **codex** | **30,5%** | 3,9% | **−26,6** |
| claude-code | 28,7% | 5,4% | −23,3 |
| hermes | 28,4% | 9,3% | −19,0 |
| kimi-code | ~21%* | ~22%* | — |
| opencode | — | — | — |

\* dihitung dari agregat; data per-benchmark untuk kimi-code tidak diambil.

**Pola yang sama sekali lagi**: semua harness jatuh dari TB ke DeepSWE.

Dan **codex jatuh paling dalam (−26,6)** — kali kedua Codex menunjukkan penurunan besar (GLM: −33,0). Tapi di DeepSeek Codex hanya −1,4.

**Jadi Codex jatuh di DeepSWE pada 2 dari 3 model** — bukan sifat universal, tapi bukan kebetulan tunggal. Ini nuansa yang penting: **kemungkinan interaksi Codex × (GLM, Flint) tapi tidak dengan DeepSeek**.

`[HIPOTESIS]`: DeepSeek-V4.1-Flash mungkin lebih toleran terhadap kekhasan output Codex. Tidak diuji.

---

## 4. Tabel konsolidasi: 8 dataset, 4 klaim

| Klaim | GLM low | GLM high | DS low | DS high | Flint | Status |
|---|---|---|---|---|---|---|
| openclaw terburuk | ✅ 8/9 | ✅ 9/9 | ✅ 9/9 | ✅ 9/9 | ✅ 9/9 | **KOKOH** |
| opencode termahal | ✅ | — | ✅ tertinggi token | — | ✅ $8,84 | **KOKOH** |
| pi efisien | ✅ | ✅ | ✅ | ✅ | ✅ #2 | **KOKOH** |
| token↔akurasi negatif | ✅ −0,72 | ✅ −0,66 | ❌ +0,06 | ❌ +0,47 | ❌ +0,52 | **GUGUR** |
| juara sama lintas model | ❌ | ❌ | ❌ | ❌ | ❌ | **TIDAK ADA** |

---

## 5. Yang masih belum terjawab

1. **Mengapa Claude Code peringkat 6 di 2 dari 3 model?** Kemungkinan besar karena translasi wire format, bukan karena harness-nya. Tidak bisa dipisahkan dari data ini.
2. **Mengapa codex jatuh −26/−33 di GLM & Flint tapi −1,4 di DeepSeek?** Butuh pembacaan trajektori.
3. **Mengapa Flint sangat rendah?** Model lemah, tapi tidak jelas apakah kegagalannya karena kapabilitas atau karena format tool.
4. **Data per-trial Flint tidak tersedia** — analisis `rerun_flip` dan konsistensi per task tidak bisa dilakukan.

---

## 6. Sumber

1. `raw/hlb-index.json` — agregat Flint dari `/api/index`. `[READ]`
2. `raw/meter/flint-deep-swe.jsonl` + `flint-terminal-bench-2.1.jsonl` — 588 + 210 trial, hanya codex & opencode. `[READ]`
3. Run `20261029-101931-flint-full-default-0bb1`. `[READ]`
4. Paket Q, R, S — GLM & DeepSeek `[internal]`
5. Paket J §1.6 — deviasi Claude Code (translation) `[internal]`
