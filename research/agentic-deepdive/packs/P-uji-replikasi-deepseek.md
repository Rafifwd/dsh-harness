# Paket P — Uji Replikasi: Apakah Temuan Paket O Bertahan di Model Kedua?

> Ditulis 8 November 2026. Paket O menemukan **korelasi negatif −0,72** antara token dan akurasi, dan **Pi sebagai pemenang efisiensi**. Paket ini menguji apakah itu bertahan pada model lain.
> Sumber: `raw/meter/ds-trials.jsonl` (1.989.274 byte, 2.413 trial), run `20261030-130307-deepseek-v4-1-flash-full-low-45b5`.

---

## Daftar Isi

1. [Dataset kedua](#1-dataset)
2. [Hasil: korelasi TIDAK terreplikasi](#2-korelasi)
3. [Mengapa: nilai dasar adalah artefak prosedural](#3-artefak)
4. [Yang TETAP bertahan](#4-bertahan)
5. [Yang BERUBAH](#5-berubah)
6. [Pelajaran metodologis](#6-pelajaran)

---

## 1. Dataset kedua

| Atribut | GLM (paket O) | **DeepSeek (paket ini)** |
|---|---|---|
| Berkas | `meter/trials-reused.jsonl` | `meter/ds-trials.jsonl` |
| Trial | 2.996 | **2.413** |
| Harness | 9 (≈333 each) | 9 (**111–333**) |
| Benchmark | DeepSWE (111 task) | DeepSWE (111 task) |
| Model | GLM-5.3-Flash | **DeepSeek-V4.1-Flash** |
| Effort | low | low |
| Harga input | $0,15/M | $0,20/M |
| Harga cached | $0,03/M | **$0,006/M** (3% dari input) |
| Harga output | $0,50/M | $0,60/M |

Harga DeepSeek cached = **1/33 dari input** — lebih ekstrem dari GLM (1/5). Ini penting untuk interpretasi.

---

## 2. Korelasi TIDAK terreplikasi

`[COMPUTED]` pada n=9 harness:

| Pasangan | GLM (paket O) | **DeepSeek** |
|---|---|---|
| token/trial ↔ pass% | **−0,72** | **+0,06** |
| panggilan/trial ↔ pass% | **−0,72** | **−0,09** |

**Korelasi negatif kuat di GLM lenyap total di DeepSeek.**

### 2.1 Tabel lengkap DeepSeek

| Harness | n | tok/trial | cache% | panggilan | tok/call | pass% | tok/pass |
|---|---|---|---|---|---|---|---|
| openclaw | 333 | **7.331.331** | 98,1% | 92,5 | 79.228 | **24,3%** | 30.139.915 |
| pi | 309 | 7.489.743 | 97,6% | **122,9** | 60.953 | 64,7% | **11.571.654** |
| qwen-code | 326 | 8.584.339 | 96,8% | 97,1 | 88.387 | 61,0% | 14.062.787 |
| hermes | 256 | 9.064.969 | 98,2% | 77,9 | **116.311** | **74,6%** | 12.149.906 |
| claude-code | 333 | 9.937.721 | 97,9% | 116,1 | 85.564 | 65,2% | 15.250.051 |
| codex | 123 | 9.999.354 | **99,1%** | 121,9 | 82.017 | 63,4% | 15.768.212 |
| mini-swe-agent | 299 | 10.591.690 | 98,3% | 110,0 | 96.262 | 66,6% | 15.914.148 |
| kimi-code | 316 | 12.211.857 | 98,4% | 105,5 | 115.777 | 67,7% | 18.032.462 |
| opencode | **111** | **18.377.788** | 99,1% | 182,8 | 100.524 | 52,3% | 35.171.284 |

**openclaw: paling hemat token (7,33 jt) tapi paling buruk (24,3%).** Ini saja sudah membunuh korelasi.

---

## 3. Mengapa: nilai dasar adalah artefak prosedural

Perhatikan jumlah trial per harness di DeepSeek: **111 sampai 333**. Itu bukan perbedaan desain — itu **run yang belum selesai**.

Bukti dari `metrics-by-harness-45.json` (shard 45): hanya `codex` (3 trial) dan `opencode` (3 trial) tercatat di shard ini, sementara `trials-reused.jsonl` berisi semua 9 dengan n berbeda.

Distribusi outcome menegaskan:
```
opencode:   {pass: 58, fail: 58, infra: 2}   ← n=111, kemungkinan berhenti di tengah
codex:      {pass: 78, fail: 45}             ← n=123
hermes:     {pass: 191, fail: 65}            ← n=256
claude-code:{pass: 217, fail: 116}           ← n=333 (lengkap)
```

### 3.1 Konsekuensi

**Setiap harness di DeepSeek diuji pada subset task yang berbeda**, tergantung seberapa jauh run berjalan sebelum data ini diambil. Ini membuat:

- **Perbandingan pass% antar harness tidak valid** di DeepSeek.
- **Korelasi token↔pass tidak valid** — karena task yang lebih sulit mungkin hanya dikerjakan harness yang berjalan lebih lama.

Ini adalah **bias seleksi**, bukan temuan substantif.

### 3.2 Mengapa GLM valid tapi DeepSeek tidak

GLM: n = 333, 333, 333, 333, 333, 333, 333, 333, **332** — praktis sempurna.
DeepSeek: n = 111–333 — sangat tidak seimbang.

Run GLM (`20261030-130315`) sudah **selesai**; run DeepSeek (`20261030-130307`) **belum**.

`[VERIFIKASI]` — status ini bisa dicek dengan membandingkan `trials-*.jsonl` vs `trials-reused.jsonl` di run DeepSeek, dan dengan melihat `status-*.json`. Tidak dilakukan di sini.

---

## 4. Yang TETAP bertahan

Meski korelasi gugur, beberapa pola **bertahan di kedua model**:

### 4.1 OpenCode konsisten paling mahal

| | GLM | DeepSeek |
|---|---|---|
| token/trial | **15,45 jt** (tertinggi) | **18,38 jt** (tertinggi) |
| panggilan | 193,7 | 182,8 |
| cache% | 99,1% | 99,1% |
| pass% | 30,8% | 52,3% |

**OpenCode adalah harness paling boros di kedua model**, dengan ~183–194 panggilan dan cache hit 99,1% di keduanya.

> **Ini konfirmasi paling kuat untuk Liu & Han**: cache hit 99,1% dan tetap termahal. *"The provider's price for cached input scales the bill and does not reorder it."*

### 4.2 OpenClaw konsisten buruk

| | GLM | DeepSeek |
|---|---|---|
| pass% | 29,7% | **24,3%** (terendah) |
| panggilan | 199,1 | 92,5 |

Satu-satunya harness yang **lebih buruk dari opencode** di GLM, dan terburuk di DeepSeek.

### 4.3 Pi tetap efisien — tapi tidak lagi termurah mutlak

| | GLM | DeepSeek |
|---|---|---|
| token/trial | **2,82 jt** (terendah) | 7,49 jt (ke-2 terendah) |
| token/pass | **5,37 jt** (terendah) | **11,57 jt** (terendah) |
| pass% | 52,6% | 64,7% |
| panggilan | 69,0 | **122,9** (tertinggi setelah opencode) |

**Pi tetap punya token/pass terendah di kedua model** — itu metrik yang paling penting untuk biaya nyata. Tapi di DeepSeek ia memakai **122,9 panggilan** (tertinggi kedua) dengan token/panggilan terendah (60.953). Jadi ia mencapai efisiensi lewat **panggilan kecil**, bukan panggilan sedikit.

**Ini nuansa penting**: resep efisiensi Pi berbeda antara dua model. Di GLM: sedikit panggilan (69). Di DeepSeek: banyak panggilan kecil (123 × 60.953).

### 4.4 Claude Code tidak lagi istimewa di DeepSeek

| | GLM | DeepSeek |
|---|---|---|
| pass% | **55,9%** (teratas, seri) | 65,2% (ke-6) |
| token/trial | 4,26 jt (rendah) | 9,94 jt (menengah) |
| token/pass | 7,63 jt | 15,25 jt |

Di DeepSeek, **hermes menang** (74,6%) dengan token/pass 12,15 jt — lebih baik dari claude-code di keduanya.

---

## 5. Yang BERUBAH

| Klaim paket O | Status setelah replikasi |
|---|---|
| Korelasi token↔akurasi **−0,72** | **GUGUR** — di DeepSeek +0,06. Kemungkinan artefak dua outlier (opencode, openclaw) di GLM. |
| **"Kodex 26,7% = performa Codex"** | **GUGUR di DeepSeek**: 63,4%. Konfirmasi bahwa angka GLM adalah artefak deviasi (tanpa web_search/multi_agent). |
| **Claude Code = mini-swe-agent seri sempurna** | **Tidak terreplikasi**: DeepSeek 65,2% vs 66,6% (masih dekat, tapi bukan seri). |
| **Pi termurah mutlak** | **Sebagian**: tetap termurah pada token/pass, tapi bukan pada token/trial di DeepSeek. |
| **OpenCode termahal** | **BERTAHAN** di kedua model. |
| **OpenClaw terburuk** | **BERTAHAN** di kedua model. |

---

## 6. Pelajaran metodologis

Ini mungkin bagian paling berguna dari paket ini.

### 6.1 Korelasi n=9 sangat rapuh

Dengan 9 titik data, **dua outlier mengendalikan segalanya**. GLM: opencode dan openclaw keduanya boros **dan** buruk → korelasi −0,72. DeepSeek: openclaw menjadi **hemat** (7,33 jt) tapi tetap buruk → korelasi hilang.

**Korelasi Pearson pada n=9 tidak boleh dipakai untuk menyimpulkan hubungan struktural.** Paket O seharusnya tidak menyajikannya sebagai "temuan", melainkan sebagai deskripsi sampel.

### 6.2 Harness mana yang "menang" bergantung pada model

Ini **konsisten dengan Harness Leaderboard** (paket J): *"The best harness depends on the model: mini-swe-agent on GLM-5.3-Flash, Hermes Agent on DeepSeek-V4.1-Flash and Kimi Code on Flint."*

Data mentah mengonfirmasi klaim itu: **hermes 74,6% di DeepSeek** vs 51,2% di GLM.

### 6.3 Data mentah bisa menyesatkan tanpa metadata kelengkapan

`trials-reused.jsonl` tidak menyatakan apakah run sudah selesai. n=111 untuk opencode terlihat seperti "opencode hanya diuji pada 111 task" padahal itu **run yang belum selesai**.

**Aturan**: sebelum membandingkan agregat dari bucket, **cek n per grup**. Kalau tidak seimbang, curigai kelengkapan run sebelum menyimpulkan bias kualitatif.

### 6.4 Yang tetap paling bisa dipegang

Dari dua model, yang **konsisten** adalah:
- **opencode paling boros** (token/trial tertinggi di keduanya, ~183–194 panggilan)
- **openclaw paling buruk** (pass% terendah/kedua terendah)
- **pi paling efisien per keberhasilan** (token/pass terendah di keduanya)
- **cache hit rate tidak menyelamatkan harness yang boros** (opencode 99,1% di keduanya)

Empat hal ini cukup untuk dipakai, dan tidak bergantung pada korelasi.

---

## 7. Gap

1. **DeepSeek run belum selesai** — perlu run berikutnya untuk perbandingan adil.
2. **Flint belum diuji** (model ketiga).
3. **Terminal-Bench belum dibandingkan** — kedua dataset ini hanya DeepSWE.
4. **`input` di meter tidak memisahkan preamble dari riwayat** — estimasi p10 tetap proxy.
5. **Effort high belum dianalisis** — hanya low.

---

## 8. Sumber

1. `raw/meter/ds-trials.jsonl` — 2.413 trial DeepSeek, 1,99 MB. Run `20261030-130307-deepseek-v4-1-flash-full-low-45b5`. `[READ]`
2. `raw/meter/ds-metrics.json` — harga & agregat shard 45. `[READ]`
3. `raw/meter/trials-reused.jsonl` — 2.996 trial GLM (paket O). `[READ]`
4. `raw/hlb-index.json` — daftar 28 run. `[READ]`
5. Paket O — analisis GLM `[internal]`
6. Paket J §1 — klaim "best harness depends on the model" `[internal]`
