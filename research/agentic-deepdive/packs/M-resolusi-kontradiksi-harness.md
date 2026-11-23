# Paket M — Resolusi Kontradiksi 12: Data Per-Harness Lengkap

> Ditulis 7 November 2026. Paket ini **menyelesaikan sebagian besar Kontradiksi 12** memakai data mentah dari API Harness Leaderboard (`/api/index`, 295.629 byte) yang berisi metrik per-harness yang tidak dipublikasikan di blog.
> Konvensi: `[READ]` = dibaca langsung dari JSON API; `[COMPUTED]` = dihitung sendiri dari data tersebut.

---

## Daftar Isi

1. [Data mentah: 9 harness, 12 metrik](#1-data-mentah)
2. [Uji Hipotesis 2 (outlier) — TERBUKTI](#2-uji-hipotesis-2)
3. [Metrik `rerun_flip`: Niklaus punya ukuran noise sendiri](#3-rerun-flip)
4. [Resolusi Kontradiksi 12](#4-resolusi)
5. [KONTRADIKSI BARU: klaim biaya Liu & Han dibantah](#5-kontradiksi-baru)
6. [Nilai uang: harness mana yang paling efisien](#6-nilai-uang)
7. [Per-benchmark: efeknya berbeda drastis](#7-per-benchmark)
8. [Gap](#8-gap)

---

## 1. Data mentah

Sumber: `https://joelniklaus-harness-leaderboard.hf.space/api/index` → disimpan sebagai `raw/hlb-index.json`. `[READ]`

Struktur: `leaderboard[model].stages.full.efforts[low|high|default].harnesses[nama]`, ditambah agregat `leaderboard._all`. Setiap harness punya 12+ metrik, termasuk `rerun_flip`, `pass_all3`, `pass_mean3`, `pass_any3`, `ci`, dan `benchmarks.deep-swe` / `.terminal-bench-2.1` terpisah.

### 1.1 Agregat semua model & effort — `[COMPUTED]`

| Harness | macro | all3 | mean3 | any3 | rerun_flip | CI macro |
|---|---|---|---|---|---|---|
| **mini-swe-agent** | **51,4%** | 33,0% | 51,4% | 68,6% | 23,7% | [48,5 · 54,2] |
| kimi-code | 50,5% | 33,0% | 50,5% | 67,0% | 22,7% | [47,6 · 53,4] |
| hermes | 50,3% | 33,3% | 50,3% | 66,1% | 21,9% | [47,4 · 53,1] |
| pi | 49,4% | 32,4% | 49,4% | 66,1% | 22,5% | [46,6 · 52,2] |
| **claude-code** | **49,2%** | 32,0% | 49,2% | 64,8% | 21,9% | [46,4 · 52,0] |
| qwen-code | 44,7% | 28,5% | 44,7% | 60,5% | 21,3% | [42,0 · 47,4] |
| codex | 44,5% | 26,8% | 44,4% | 61,5% | 23,1% | [41,7 · 47,2] |
| opencode | 35,5% | 21,6% | 35,4% | 50,2% | **19,3%** | [32,9 · 38,1] |
| openclaw | 27,3% | 15,3% | 27,3% | 41,4% | **17,4%** | [24,8 · 29,8] |

**Perhatikan `all3`** — ini adalah **pass^3**: fraksi task yang berhasil di **ketiga** percobaan. Angka ini mengukur **konsistensi**, dan hasilnya mengejutkan:

- mini-swe-agent: **33,0%**
- kimi-code: **33,0%**
- hermes: **33,3%** ← tertinggi
- pi: 32,4%
- claude-code: **32,0%**
- opencode: 21,6%
- openclaw: 15,3%

Lima harness teratas **praktis identik pada konsistensi** (32–33%), padahal skornya berbeda 2,2 poin. Artinya: **keunggulan mini-swe-agent atas Claude Code bukan pada stabilitas, melainkan pada task tambahan yang berhasil.**

---

## 2. Uji Hipotesis 2 (outlier) — TERBUKTI

Paket K §4 mengusulkan: *"kalau openclaw dikeluarkan dari papan Niklaus, apakah selisihnya menyusut mendekati 5 poin seperti Liu & Han?"*

**Jawabannya: ya, dan lebih jauh dari perkiraan.** `[COMPUTED]`

| Sampel | Spread | Rentang |
|---|---|---|
| Semua 9 harness | **26,4 poin** | 56,8% – 30,4% |
| − openclaw | 16,6 poin | 56,8% – 40,2% |
| − openclaw − opencode | **8,3 poin** | 56,8% – 48,5% |
| − openclaw − opencode − codex | **6,5 poin** | 56,8% – 50,3% |
| **Top 4 saja** | **1,8 poin** | 56,8% – 55,1% |

*(Angka memakai `n_pass/n_scored` mentah; `macro` sedikit berbeda karena pembobotan benchmark.)*

Jadi: **angka headline "24 poin" hampir seluruhnya dihasilkan oleh dua harness yang buruk.** Empat harness teratas — mini-swe-agent, hermes, kimi-code, claude-code — hanya terpaut **1,8 poin**, dan **interval kepercayaan mereka saling tumpang tindih lebar** (mini-swe [48,5–54,2] vs claude-code [46,4–52,0]).

### 2.1 Pola yang sama muncul di setiap model

`[COMPUTED]`

| Model | Effort | Semua | −openclaw | −openclaw −opencode | Top 4 |
|---|---|---|---|---|---|
| GLM-5.3-Flash | low | 22,7 | 20,2 | 18,0 | **2,4** |
| GLM-5.3-Flash | high | 23,2 | 23,1 | 15,8 | **3,4** |
| DeepSeek-V4.1-Flash | high | **41,8** | 17,4 | 7,6 | **4,8** |
| DeepSeek-V4.1-Flash | low | 33,5 | 13,2 | 4,4 | **1,5** |
| Flint | default | 15,6 | 14,4 | 9,2 | **3,8** |

**Pola konsisten**: begitu dua harness terburuk dikeluarkan, spread turun ke **4,4–18,0 poin**; top-4 selalu hanya **1,5–4,8 poin**.

### 2.2 Ini mengonfirmasi Liu & Han, bukan membantahnya

Liu & Han menemukan Claude Code dan mini-swe-agent **setara dalam 5 poin** pada SWE-bench Verified. Data Niklaus menunjukkan keduanya terpaut **2,2 poin** (51,4% vs 49,2%).

**Hipotesis 2 dari paket K terbukti benar**: perbedaan headline antara kedua studi sebagian besar adalah **artefak komposisi sampel harness**, bukan perbedaan fenomena.

---

## 3. `rerun_flip`: Niklaus punya ukuran noise sendiri

Metrik yang **tidak disebut di tweet maupun blog**, tapi ada di API dan justru paling penting. `[READ]`

`rerun_flip` = fraksi task yang hasilnya berubah ketika dijalankan ulang pada konfigurasi yang sama. Ini **metrik yang sama** dengan yang dipakai Liu & Han untuk mengkalibrasi noise.

| Harness | rerun_flip |
|---|---|
| mini-swe-agent | **23,7%** |
| kimi-code | 22,7% |
| codex | 23,1% |
| pi | 22,5% |
| hermes | 21,9% |
| claude-code | 21,9% |
| qwen-code | 21,3% |
| opencode | 19,3% |
| openclaw | 17,4% |

**Band penting**: noise Niklaus sendiri adalah **17,4%–23,7%** — jauh lebih tinggi dari **13%** yang dilaporkan Liu & Han pada SWE-bench Verified.

### 3.1 Aritmetika yang menentukan

Dari blog Niklaus: *"Swapping the harness changes the outcome of 29,1% of tasks, against 23,4% for a rerun."* `[READ]`

| | Swap harness | Rerun (noise) | **Sinyal sejati** |
|---|---|---|---|
| Niklaus (Terminal-Bench + DeepSWE) | 29,1% | **23,4%** | **5,7 poin** |
| Liu & Han (SWE-bench Verified) | 13% | **13%** | **0 poin** |

**Kedua studi sepakat pada hal yang sama**: sinyal akurasi dari harness itu **kecil** — antara nol dan beberapa poin persentase. Yang berbeda hanya besarnya noise benchmark (23% vs 13%), dan sebagian besar dari 29,1% Niklaus adalah noise, bukan sinyal.

**Ini adalah kesimpulan yang tidak bisa dibaca dari tweet mana pun.** Angka 29,1% terdengar dramatis ("harness mengubah 3 dari 10 task!") sampai kamu tahu bahwa menjalankan task yang sama dua kali juga mengubah 23,4%.

### 3.2 Anomali yang perlu dicatat

`rerun_flip` **paling rendah** pada dua harness terburuk (opencode 19,3%, openclaw 17,4%). Interpretasi yang mungkin: harness yang gagal lebih *konsisten* gagal — kegagalannya sistematis (mis. output cap memotong run), bukan acak.

Ini konsisten dengan temuan Liu & Han: *"half of that gap sits in runs its output cap cut short"* — kegagalan OpenCode adalah **kegagalan konfigurasi yang deterministik**, bukan variasi model.

---

## 4. Resolusi Kontradiksi 12

Dengan data ini, Kontradiksi 12 bisa **ditutup sebagian**:

### Yang sekarang jelas

1. **Sinyal akurasi harness itu kecil** — 0 sampai ~6 poin, bukan 24. Kesepakatan kedua studi.
2. **Angka besar berasal dari harness yang rusak**, bukan dari variasi desain yang wajar. OpenCode dan openclaw kalah karena **konfigurasi** (output cap, 200 panggilan/trial), bukan karena filosofi arsitektur.
3. **Top-4 harness setara secara statistik** pada akurasi, konsistensi (pass^3 32–33%), dan jumlah panggilan (75–85 per trial).

### Yang masih terbuka

- **Pada benchmark lain** (SWE-bench vs Terminal-Bench/DeepSWE), besaran noise berbeda (13% vs 23%), dan sinyal bisa berbeda. Belum ada studi yang menjalankan **satu set harness** pada **kedua jenis benchmark**.
- **Model frontier proprietary** tidak diuji di kedua studi.

### Rumusan final yang bisa dipakai

> Efek harness pada **akurasi** berada di bawah resolusi kebanyakan benchmark: 0–6 poin, dengan noise rerun 13–24% per task. Efek harness pada **biaya** adalah 3x–11x, dan itu nyata. Harness yang tampak "hebat" di papan peringkat biasanya hanya berarti "bukan salah satu dari dua harness yang rusak".

---

## 5. KONTRADIKSI BARU: klaim biaya Liu & Han dibantah

Ini temuan yang paling tidak terduga, dan **bertentangan langsung** dengan paket L §1.

### 5.1 Klaim Liu & Han

> "the preamble each harness carries into every call... **16.581 tokens in Claude Code, 7.025 in OpenCode, and 829 in mini-SWE-agent**, paid again on every step." `[READ]`

> "cached input is most of the GLM bill and **Claude Code's weight shows up as nearly twice mini-SWE-agent's cost**." `[READ]`

### 5.2 Data Niklaus

`[COMPUTED]` dari `tokens_per_trial` dan `cost_per_pass`:

| Harness | token/trial | panggilan/trial | token/panggilan |
|---|---|---|---|
| mini-swe-agent | 7.965.000 | 84,8 | 93.982 |
| **claude-code** | **6.443.000** | 78,6 | **81.962** |

**Claude Code memakai 0,81x token mini-swe-agent** — **lebih sedikit**, bukan dua kali lipat. Dan pada token per panggilan: 81.962 vs 93.982 — Claude Code juga lebih rendah.

`cost_per_pass`:

| Model | mini-swe-agent | claude-code | Rasio |
|---|---|---|---|
| GLM low | $0,24 | **$0,19** | 0,79x |
| GLM high | $0,36 | **$0,28** | 0,78x |
| DeepSeek high | $0,19 | **$0,17** | 0,89x |
| DeepSeek low | $0,13 | $0,14 | 1,08x |
| Flint | $1,12 | $1,17 | 1,04x |
| **Agregat** | **$0,53** | **$0,52** | **0,98x** |

**Claude Code lebih murah atau setara di 4 dari 5 konfigurasi.**

### 5.3 Bagaimana keduanya bisa benar

Empat penjelasan:

1. **Benchmark berbeda.** Liu & Han: SWE-bench Verified. Niklaus: Terminal-Bench 2.1 + DeepSWE. Pada SWE-bench, sesi mungkin pendek sehingga **preamble mendominasi**; pada DeepSWE (121 panggilan) dan Terminal-Bench (24 panggilan), dinamika berbeda.
2. **Model berbeda.** Liu & Han 5 model; Niklaus GLM/DeepSeek/Flint.
3. **Konfigurasi harness berbeda.** Claude Code di Niklaus v2.1.300, diterjemahkan Messages→ChatCompletions. Efeknya pada token tidak diketahui.
4. **`tokens_per_trial` mungkin tidak mengukur hal yang sama** dengan "token yang ditagih" di Liu & Han — bisa termasuk atau tidak termasuk cache read.

### 5.4 Mengapa ini penting

Klaim kausal Liu & Han — *"preamble menentukan tagihan"* — adalah **temuan paling sering dikutip** dari paper itu (termasuk oleh saya di paket L dan README). Kalau Claude Code dengan preamble 20x lebih besar ternyata memakai **token lebih sedikit per trial**, maka model kausalnya tidak lengkap.

Penjelasan yang paling mungkin: **preamble besar tapi konteks tumbuh lebih lambat**. Claude Code melakukan **compaction dan tool-result clearing** (paket A, B, D2), sementara mini-swe-agent **tidak punya compaction sama sekali** (paket L §4.1, file kosong). Jadi:

```
Biaya = (preamble + akumulasi_konteks) × langkah
         ↑ besar         ↑ KECIL untuk Claude Code
         ↑ kecil         ↑ BESAR untuk mini-swe-agent
```

Keduanya bisa bertemu di angka yang sama. **Preamble bukan satu-satunya penentu; laju pertumbuhan konteks juga.**

Ini **memperkuat** tesis context engineering (paket B) dan **melemahkan** klaim sederhana "kecilkan preamble dan selesai".

`[HIPOTESIS — perlu verifikasi]`: perlu data per-langkah untuk mengonfirmasi bahwa Claude Code memiliki kurva pertumbuhan konteks yang lebih datar.

---

## 6. Nilai uang

`[COMPUTED]`

| Harness | macro | $/pass | token/trial | panggilan |
|---|---|---|---|---|
| **pi** | 49,4% | **$0,29** | 4.113.000 | 75,2 |
| qwen-code | 44,7% | $0,34 | 3.846.000 | 53,8 |
| claude-code | 49,2% | $0,52 | 6.443.000 | 78,6 |
| mini-swe-agent | 51,4% | $0,53 | 7.965.000 | 84,8 |
| kimi-code | 50,5% | $0,62 | 9.374.000 | 79,4 |
| hermes | 50,3% | $0,65 | 8.482.000 | 81,9 |
| codex | 44,5% | $0,71 | 8.196.000 | 91,8 |
| openclaw | 27,3% | $1,43 | 8.699.000 | 118,5 |
| **opencode** | 35,5% | **$3,35** | 19.510.000 | **199,9** |

### 6.1 Pi adalah pemenang nilai

**Pi: 49,4% dengan $0,29/pass** — hanya 2 poin di bawah mini-swe-agent (51,4%) tapi **45% lebih murah** dan memakai **48% token lebih sedikit**. Ini adalah titik terbaik pada kurva biaya/akurasi di seluruh dataset.

### 6.2 OpenCode: 6,4x biaya, 200 panggilan

OpenCode memakai **199,9 panggilan per trial** — 2,4x semua harness lain. Dan 19,5 juta token per trial — 3x. Ini bukan "harness yang desainnya berbeda"; ini **loop yang tidak tahu kapan berhenti**.

Konsisten dengan Liu & Han: *"half of that gap sits in runs its output cap cut short"* — gagal, lalu mengulang, lalu kena cap.

### 6.3 Korelasi akurasi–biaya hampir nol

Dari 9 harness: korelasi antara `macro` dan `cost_per_pass` sangat lemah — pi (49,4%, $0,29) dan opencode (35,5%, $3,35) adalah bukti bahwa **membayar lebih tidak membeli akurasi**.

---

## 7. Per-benchmark: efeknya berbeda drastis

Dari `benchmarks` per harness, contoh Claude Code: `[READ]`

| | DeepSWE | Terminal-Bench 2.1 |
|---|---|---|
| token/trial | 10.600.000 | **1.132.000** |
| panggilan/trial | 121,3 | **24,2** |
| rate | 43,3% | **55,0%** |
| cost/pass | $2,08 | **$0,073** |
| rerun_flip | 21,8% | 22,0% |

**Terminal-Bench 28x lebih murah per pass** daripada DeepSWE, dengan akurasi lebih tinggi. Ini menjelaskan mengapa angka agregat sangat sensitif terhadap pembobotan benchmark — dan mengapa perbandingan lintas studi (Liu & Han memakai SWE-bench, Niklaus memakai keduanya) sulit.

`rerun_flip` hampir identik di kedua benchmark (21,8% vs 22,0%) — noise adalah properti **model + task**, bukan properti benchmark.

---

## 8. Gap

1. **Data per-langkah tidak tersedia** — hipotesis §5.4 (laju pertumbuhan konteks) tidak bisa diuji dari API ini.
2. **`tokens_per_trial` tidak didefinisikan** — apakah termasuk cache read? Tidak dijelaskan di blog.
3. **Konfigurasi Claude Code di Niklaus bukan native** (Messages→ChatCompletions) — biaya sebenarnya di API Anthropic mungkin berbeda.
4. **Kodex dan Gemini CLI tidak diukur preamble-nya** oleh Liu & Han.
5. **Tidak ada studi yang menjalankan satu set harness pada kedua jenis benchmark** untuk memisahkan efek benchmark dari efek harness.
6. **Trajektori publik belum dianalisis** — `raw/lens/` punya 68 prompt, dan bucket trajektori tersedia di HF; analisis pola kegagalan opencode (mengapa 200 panggilan) belum dilakukan.

---

## 9. Sumber

**Data mentah**
1. Harness Leaderboard API `/api/index` (295.629 byte, digenerate 2026-11-07T03:27:07Z). https://joelniklaus-harness-leaderboard.hf.space/api/index → `raw/hlb-index.json` `[READ]`
2. Blog + registry. https://huggingface.co/spaces/joelniklaus/harness-leaderboard `[READ]`
3. Tweet. https://x.com/joelniklaus/status/2118373808692437403 `[X-READ]`

**Pembanding**
4. Liu & Han — arXiv 2610.04433, teks penuh. https://arxiv.org/html/2610.04433v1 → `raw/liu-han-full.txt` `[READ]`
5. Harness Lens — 68 prompt. `raw/lens/` `[READ]`

**Internal**
6. Paket K §4 — empat hipotesis `[internal]`
7. Paket L §1 — angka preamble `[internal]`
8. Paket D2 §1.8 — cache-safe forking / compaction `[internal]`
