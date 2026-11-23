# Paket Q — Efek Benchmark: Terminal-Bench vs DeepSWE pada 9 Harness yang Sama

> ## ⚠ SEBAGIAN GUGUR — dikoreksi 8 November 2026
>
> Uji replikasi pada **DeepSeek-V4.1-Flash** (paket S) membantah dua temuan utama paket ini:
>
> | Temuan di sini (GLM high) | Di DeepSeek high | Status |
> |---|---|---|
> | Codex jatuh **−33,0 pp** TB→DeepSWE | **−1,4 pp** | **GUGUR** — ini interaksi Codex×GLM, bukan sifat Codex |
> | Korelasi DeepSWE **−0,66** | **+0,47** (tanda berbalik) | **GUGUR** |
> | Korelasi TB ~nol (+0,01) | +0,22 | bertahan (tetap lemah) |
> | opencode/openclaw di bawah | konsisten | **BERTAHAN** |
>
> Angka-angka di bawah **tetap valid sebagai deskripsi GLM-5.3-Flash**, tapi **jangan digeneralisasi**. Lihat `packs/S-anti-hipotesis-replikasi-silang.md`.

> Ditulis 8 November 2026. Ini menjawab GAP terakhir dari paket P §7: *"Terminal-Bench belum dibandingkan — kedua dataset hanya DeepSWE."*
> Sumber: run `20261029-230128-glm-5-3-flash-full-high-30ad` — **GLM-5.3-Flash, effort high**, kedua benchmark, model & harness identik.

---

## Daftar Isi

1. [Dataset](#1-dataset)
2. [Tabel utama](#2-tabel)
3. [Temuan 1: peringkat berubah, Codex anjlok 33 poin](#3-peringkat)
4. [Temuan 2: korelasi token↔akurasi bergantung benchmark](#4-korelasi)
5. [Temuan 3: hipotesis "token meledak → akurasi jatuh" SALAH](#5-hipotesis-salah)
6. [Temuan 4: biaya per benchmark 8–22x](#6-biaya)
7. [Resolusi akhir Kontradiksi 12](#7-resolusi)
8. [Gap](#8-gap)

---

## 1. Dataset

Ini dataset **terbaik** di seluruh kompendium karena mengontrol model, effort, dan harness sekaligus memvariasikan benchmark.

| Atribut | Nilai |
|---|---|
| Run | `20261029-230128-glm-5-3-flash-full-high-30ad` |
| Model | GLM-5.3-Flash, effort **high** |
| Harness | 9 (identik di kedua benchmark) |
| **Terminal-Bench 2.1** | 87 task, **2.319 trial** (`meter/tb-trials.jsonl`, 1,90 MB) |
| **DeepSWE** | 111 task, **2.994 trial** (`meter/high-ds-trials.jsonl`, 2,51 MB) |

---

## 2. Tabel utama

`[COMPUTED]`

| Harness | TB token | TB call | **TB pass** | DS token | DS call | **DS pass** | Δ pass |
|---|---|---|---|---|---|---|---|
| **pi** | **0,35M** | 17,9 | **70,4%** | 4,63M | 85,6 | 61,3% | −9,1 |
| kimi-code | 0,91M | 20,4 | 68,2% | 8,59M | 86,1 | **63,7%** | −4,5 |
| **codex** | 2,01M | 40,5 | 68,1% | 7,15M | 98,1 | **35,1%** | **−33,0** |
| hermes | **0,60M** | 19,7 | 67,3% | 7,33M | 78,0 | 58,6% | −8,7 |
| mini-swe-agent | 1,25M | 34,5 | 67,0% | 10,59M | 119,3 | 62,2% | −4,9 |
| claude-code | 0,62M | 19,3 | 65,4% | 6,72M | 83,0 | 61,3% | −4,1 |
| qwen-code | 0,66M | 20,6 | 60,2% | 5,30M | 67,4 | 54,7% | −5,5 |
| opencode | 0,84M | 28,7 | 55,7% | 18,31M | 209,0 | 33,4% | −22,3 |
| openclaw | 1,06M | 31,9 | 51,0% | 15,55M | 201,4 | 35,1% | −15,8 |

### 2.1 Skala biaya berbeda drastis

| | Terminal-Bench | DeepSWE | Rasio |
|---|---|---|---|
| Token/trial (median) | ~0,84M | ~7,33M | **~9x** |
| Panggilan/trial (median) | ~20,6 | ~86,1 | **~4x** |
| Pass% (median) | 67,0% | 58,6% | −8,4 pp |

**DeepSWE jauh lebih mahal**: 9x token, 4x panggilan, dan akurasi lebih rendah. Ini konsisten dengan paket O §7 yang mengutip $2,08 vs $0,073 per pass (28x).

---

## 3. Peringkat berubah, Codex anjlok 33 poin

| Rank | Terminal-Bench | DeepSWE |
|---|---|---|
| 1 | **pi 70,4%** | **kimi-code 63,7%** |
| 2 | kimi-code 68,2% | mini-swe-agent 62,2% |
| 3 | **codex 68,1%** | claude-code 61,3% |
| 4 | hermes 67,3% | pi 61,3% |
| 5 | mini-swe-agent 67,0% | hermes 58,6% |
| 6 | claude-code 65,4% | qwen-code 54,7% |
| 7 | qwen-code 60,2% | **codex 35,1%** |
| 8 | opencode 55,7% | openclaw 35,1% |
| 9 | openclaw 51,0% | opencode 33,4% |

**Spearman peringkat = +0,58** — korelasi sedang, bukan tinggi. Urutan berubah bermakna.

### 3.1 Codex: dari peringkat 3 ke peringkat 7

| | TB | DeepSWE |
|---|---|---|
| pass% | **68,1%** (rank 3) | **35,1%** (rank 7) |
| token/trial | 2,01M | 7,15M |
| panggilan | 40,5 | 98,1 |

Delta **−33,0 poin** — terbesar dari semua harness.

**Ini menjelaskan kontradiksi yang membingungkan di paket O**: Codex tampak buruk (26,7%) di satu dataset dan baik (63,4%) di dataset lain. Sekarang jelas: **Codex sangat sensitif terhadap panjang trajektori**. Pada Terminal-Bench (19–40 panggilan) ia kompetitif; pada DeepSWE (98 panggilan) ia gagal.

**Hipotesis**: Codex punya masalah pada trajektori panjang — mungkin compaction, mungkin manajemen konteks. Ini layak diuji lebih jauh.

### 3.2 OpenCode & OpenClaw: jatuh paling dalam setelah Codex

| | TB | DeepSWE | Delta | Token ratio |
|---|---|---|---|---|
| codex | 68,1% | 35,1% | −33,0 | 3,6x |
| **opencode** | 55,7% | 33,4% | **−22,3** | **21,8x** |
| **openclaw** | 51,0% | 35,1% | **−15,8** | **14,6x** |

**OpenCode memakai 21,8x lebih banyak token** saat pindah dari Terminal-Bench ke DeepSWE — dari 0,84M ke 18,31M. OpenClaw 14,6x.

Sebaliknya: **claude-code hanya 10,8x**, kimi-code 9,4x, mini-swe-agent 8,5x, qwen-code 8,1x.

---

## 4. Korelasi token↔akurasi bergantung benchmark

`[COMPUTED]` pada n=9 harness:

| Dataset | token ↔ pass | panggilan ↔ pass | spread pass | spread token |
|---|---|---|---|---|
| GLM **low** / DeepSWE | **−0,72** | −0,72 | 29,1 pp | 5,47x |
| GLM **high** / DeepSWE | **−0,66** | −0,74 | 30,2 pp | 3,95x |
| GLM **high** / **Terminal-Bench** | **+0,01** | −0,23 | 19,4 pp | 5,79x |
| DeepSeek low / DeepSWE | **+0,06** | −0,09 | 50,3 pp | 2,51x |

**Kesimpulan yang bisa dipegang**: korelasi negatif hanya muncul di **DeepSWE**. Di Terminal-Bench korelasinya **nol**.

### 4.1 Mengapa

DeepSWE punya trajektori panjang (median 86 panggilan), di mana harness yang gagal **mengulang berkali-kali** sehingga token membengkak. Terminal-Bench punya trajektori pendek (median 20,6 panggilan), sehingga anggaran untuk mengulang terbatas — harness yang gagal tidak sempat meledak tokennya.

**Jadi korelasi −0,72 di paket O bukan artefak murni**: ia nyata, tapi **spesifik untuk benchmark dengan trajektori panjang**. Ini menyelamatkan sebagian temuan paket O, dengan syarat yang lebih ketat.

---

## 5. Hipotesis saya SALAH

Setelah melihat §3.2, saya menduga: *"harness yang tokennya meledak saat pindah benchmark juga yang akurasinya jatuh paling dalam."*

**Diuji, dan salah:**

| Prediktor (n=9) | Korelasi dengan delta pass |
|---|---|
| token ratio DS/TB | **−0,02** |
| Rank Spearman | **−0,23** |

**Nol.** Prediktor yang benar-benar bekerja hanya setelah Codex dikeluarkan:

| Prediktor | n=9 | n=8 (tanpa codex) |
|---|---|---|
| TB pass% | +0,22 | **+0,71** |
| TB token/trial | −0,70 | −0,10 |
| TB calls/trial | −0,72 | — |

**Interpretasi**: tanpa Codex, harness yang **sudah bagus di Terminal-Bench cenderung tetap bagus di DeepSWE** (+0,71). Codex satu-satunya yang melanggar pola itu secara ekstrem.

**Pelajaran metodologis kedua** (setelah paket P): dengan n=9, **satu outlier bisa membalik kesimpulan sepenuhnya**. Korelasi +0,71 menjadi +0,22 hanya karena satu titik.

---

## 6. Biaya per benchmark

Menggunakan harga GLM (dari `metrics-by-harness-23.json`): input $0,15/M, cached $0,03/M, output $0,50/M.

Rasio token DeepSWE/Terminal-Bench per harness: `[COMPUTED]`

| Harness | rasio token |
|---|---|
| qwen-code | **8,1x** |
| mini-swe-agent | 8,5x |
| kimi-code | 9,4x |
| claude-code | 10,8x |
| hermes | 12,2x |
| pi | 13,3x |
| openclaw | 14,6x |
| **opencode** | **21,8x** |
| codex | 3,6x |

Median ~11x. Artinya: **memilih benchmark mengubah tagihan lebih dari satu orde besaran**, sebelum mempertimbangkan harness.

Ini penting untuk interpretasi Harness Leaderboard: skor agregat mereka (macro average atas kedua benchmark) **mencampur dua rezim biaya yang berbeda 11x**. Angka agregat menyembunyikan ini.

---

## 7. Resolusi akhir Kontradiksi 12

Sekarang kita punya 4 dataset independen. Rumusan final:

### 7.1 Efek harness pada akurasi — bergantung benchmark

| Rezim | Spread pass (9 harness) | Korelasi token↔pass |
|---|---|---|
| **Terminal-Bench** (trajektori pendek, 20 call) | **19,4 pp** | **+0,01** (nol) |
| **DeepSWE** (trajektori panjang, 86 call) | **29–30 pp** | **−0,66 s/d −0,72** |

**Terminal-Bench lebih "adil" terhadap harness**: spread 19,4 pp, dan token tidak memprediksi hasil. **DeepSWE lebih menghukum**: spread 30 pp, dan harness yang gagal membakar token.

### 7.2 Harness terbaik bergantung benchmark DAN model

| Dataset | Pemenang |
|---|---|
| GLM low / DeepSWE | mini-swe-agent & claude-code (seri, 55,9%) |
| GLM high / DeepSWE | kimi-code (63,7%) |
| GLM high / Terminal-Bench | **pi (70,4%)** |
| DeepSeek low / DeepSWE | hermes (74,6%) |

**Tidak ada harness yang menang di semua kondisi.** Ini konfirmasi paling kuat untuk klaim Harness Leaderboard sendiri: *"The best harness depends on the model."* — dan kita bisa menambahkan: **dan pada benchmark**.

### 7.3 Yang konsisten di semua dataset

| Temuan | Status |
|---|---|
| **opencode & openclaw selalu di 2 peringkat terbawah** | ✅ 4/4 dataset |
| **pi selalu efisien** (token/pass terendah atau kedua) | ✅ 4/4 |
| **cache hit tinggi tidak menyelamatkan harness boros** | ✅ opencode 99,1% di semua dataset |
| **korelasi token↔akurasi negatif** | ⚠️ hanya DeepSWE, bukan Terminal-Bench |
| **harness terbaik** | ❌ tidak ada yang universal |

---

## 8. Gap

1. **Flint belum diuji** — run Flint kosong saat diperiksa (`tree` mengembalikan `[]`). Model ketiga belum bisa dibandingkan.
2. **DeepSeek Terminal-Bench belum diambil** — baru GLM yang punya kedua benchmark.
3. **Effort low di Terminal-Bench belum diambil**.
4. **Codex 33-poin jatuh belum dijelaskan** — perlu analisis trajektori untuk melihat di mana ia gagal pada DeepSWE.
5. **openCode 21,8x token** — perlu dilihat apakah ia mengulang tool call tertentu.

---

## 9. Sumber

1. `raw/meter/tb-trials.jsonl` — 2.319 trial Terminal-Bench 2.1. `[READ]`
2. `raw/meter/high-ds-trials.jsonl` — 2.994 trial DeepSWE. `[READ]`
3. `raw/meter/trials-reused.jsonl` — 2.996 trial GLM low DeepSWE (paket O). `[READ]`
4. `raw/meter/ds-trials.jsonl` — 2.413 trial DeepSeek (paket P). `[READ]`
5. Bucket run `20261029-230128-glm-5-3-flash-full-high-30ad`. `[READ]`
6. Paket O §7 — biaya per benchmark `[internal]`
7. Paket P §6 — pelajaran metodologis n=9 `[internal]`
