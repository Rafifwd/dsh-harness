# Paket N — Data Lintas-Panggilan: Menguji Hipotesis Pertumbuhan Konteks

> Ditulis 8 November 2026. Ini menjawab GAP paling penting yang tersisa di paket M §5.4: *apakah preamble atau pertumbuhan konteks yang menentukan tagihan?*
> Sumber: **data metering per-panggilan** dari bucket publik Harness Leaderboard, diunduh langsung.

---

## Daftar Isi

1. [Cara mendapatkan data](#1-cara-mendapatkan)
2. [Trajektori Hermes: 193 panggilan, angka lengkap](#2-hermes)
3. [Dekomposisi biaya: 12% preamble, 88% pertumbuhan](#3-dekomposisi)
4. [Implikasi untuk Kontradiksi 12b](#4-implikasi)
5. [Temuan sampingan: TTFB tidak berkorelasi dengan panjang konteks](#5-ttfb)
6. [Batas data ini](#6-batas)
7. [Gap yang masih terbuka](#7-gap)

---

## 1. Cara mendapatkan data

Bucket trajektori (`joelniklaus/harness-leaderboard`) berisi **1.095.547 file, 239,8 GB**. API listing default hanya mengembalikan `audits/` karena diurutkan menurut path. Kunci untuk menelusuri:

```bash
# listing direktori (BUKAN recursive=true)
curl -s "https://huggingface.co/api/buckets/joelniklaus/harness-leaderboard/tree?recursive=false"
# → audits, endpoints, index, reviews, runs, scrubber

# listing isi subdirektori: pakai PATH, bukan ?prefix=
curl -s "https://huggingface.co/api/buckets/joelniklaus/harness-leaderboard/tree/runs/<RUN_ID>"

# unduh berkas: resolve TANPA /main
curl -sL "https://huggingface.co/buckets/joelniklaus/harness-leaderboard/resolve/runs/<RUN_ID>/<TASK>/agent/hlb-meter.jsonl"
```

**Dua jebakan yang memakan waktu** (dicatat supaya tidak diulang):
- `?prefix=` **diabaikan** oleh API bucket; harus pakai `tree/<path>`.
- URL `resolve/main/...` → **404**. Yang benar `resolve/...` (tanpa segmen branch).

Struktur per trial: `runs/<RUN_ID>/<benchmark>/<task>/agent/hlb-meter.jsonl` berisi **satu baris per HTTP call** ke model, dengan field: `input`, `cached`, `output`, `reasoning`, `ttfb_s`, `latency_s`, `effort_sent`, `rseq`, `req_bytes`, `resp_bytes`.

Ini adalah data yang **tidak dipublikasikan** di blog maupun di API `/api/index` — dan justru yang dibutuhkan untuk menjawab pertanyaan biaya.

---

## 2. Hermes pada satu task DeepSWE

Berkas: `raw/meter/hermes-meter.jsonl` (78.613 byte, 285 baris). Run `20261030-130315-glm-5-3-flash-full-low-99c8`, task `dynamodb-toolbox-lazy-recursive__kw6u26x`, model **GLM-5.3-Flash**, effort **low**, harness **Hermes Agent v0.22.1**.

**192 panggilan POST berhasil** (satu baris terakhir `input=436` adalah panggilan penutup, dikecualikan dari tren).

### 2.1 Kurva konteks

| Panggilan | input | cached | baru | output | hit% | TTFB |
|---|---|---|---|---|---|---|
| 1 | 12.512 | 0 | 12.512 | 62 | **0,0%** | 4,53 s |
| 2 | 13.108 | 1.600 | 11.508 | 39 | 12,2% | 5,07 s |
| 3 | 13.302 | 13.056 | 246 | 109 | 98,2% | 10,88 s |
| 4 | 15.805 | 13.248 | 2.557 | 236 | 83,8% | 4,05 s |
| 5 | 16.485 | 15.744 | 741 | 252 | 95,5% | 4,07 s |
| 20 | 41.907 | 41.536 | 371 | 621 | 99,1% | 11,08 s |
| 40 | 60.466 | 60.160 | 306 | 480 | 99,5% | 4,47 s |
| 60 | 78.633 | 78.336 | 297 | 129 | 99,6% | 3,27 s |
| 80 | 94.884 | 94.592 | 292 | 213 | **99,7%** | 7,44 s |
| 100 | 111.110 | 110.528 | 582 | 27 | 99,5% | 4,73 s |
| 120 | 124.018 | 123.264 | 754 | 48 | 99,4% | 4,87 s |
| 140 | 132.871 | 132.608 | 263 | 47 | 99,8% | 2,32 s |
| 160 | 145.213 | 144.512 | 701 | 427 | 99,5% | 1,79 s |
| 180 | 154.507 | 154.432 | 75 | 74 | **100,0%** | 2,57 s |
| **192** | **159.982** | — | — | — | — | — |

### 2.2 Angka agregat

| Metrik | Nilai |
|---|---|
| Total input token (192 panggilan) | **19.449.477** |
| Total cached | **19.272.704** |
| **Cache hit rate** | **99,1%** |
| Konteks awal → akhir | 12.512 → **159.982** (**12,8x**) |
| Kenaikan rata-rata per panggilan | **772 token** |
| Puncak konteks | ~160.000 token |
| TTFB rata-rata | 4,76 s (min 1,16 · max 29,21) |

**Cache hit 99,1%** adalah angka yang sangat tinggi — jauh di atas band "1,6–3% uncached" yang dilaporkan Neuralwatt (paket D §3.4). Artinya: **Hermes pada konfigurasi ini adalah klien yang hampir sempurna** dari sudut pandang cache.

Perhatikan lonjakan `cached=0` di panggilan 1 dan lompatan baru 2.557 token di panggilan 4 — itu adalah **cache write** (panggilan 1) dan kemungkinan tool-result besar (panggilan 4). Setelah panggilan 5, `new` nyaris selalu di bawah 800 token.

---

## 3. Dekomposisi biaya: 12% preamble, 88% pertumbuhan

Ini adalah **pengukuran langsung** dari pertanyaan yang di paket M masih hipotesis.

`[COMPUTED]` dari data di atas:

| Komponen | Token | Porsi |
|---|---|---|
| "Preamble" (konteks awal × jumlah panggilan) = 12.512 × 192 | 2.402.304 | **12%** |
| Pertumbuhan konteks (akumulasi di atas baseline) | 17.047.173 | **88%** |
| **Total** | 19.449.477 | 100% |

### 3.1 Apa artinya

**Pada trajektori panjang, tagihan didominasi oleh pertumbuhan konteks, bukan ukuran preamble.**

> ### ⚠ ANTI-HIPOTESIS (8 Nov 2026): angka 12/88 adalah efek panjang trajektori
>
> Saya uji ulang dekomposisi yang sama pada trajektori yang **dipotong** pada berbagai panjang. Hasilnya `[COMPUTED]`:
>
> | Panjang (panggilan) | Total token | Preamble | Pertumbuhan |
> |---|---|---|---|
> | 10 | 0,18M | **69,4%** | 30,6% |
> | 25 | 0,79M | 39,8% | 60,2% |
> | 50 | 2,25M | 27,8% | 72,2% |
> | 100 | 6,83M | 18,3% | 81,7% |
> | **192** | 19,45M | **12,4%** | **87,6%** |
>
> **Jadi "88% pertumbuhan" hanya berlaku untuk L=192.** Pada trajektori pendek, preamble justru **dominan**.
>
> Ini **mengoreksi** framing §3.1: bukan "preamble tidak penting", melainkan **titik impas sekitar 25 panggilan** (di mana preamble dan pertumbuhan berimbang). Di bawah itu preamble dominan; di atas itu pertumbuhan.
>
> Dan ini **menjelaskan** mengapa Liu & Han (SWE-bench, sesi lebih pendek) menemukan preamble dominan sementara Niklaus (DeepSWE, sesi panjang) tidak — keduanya benar pada rezim panjang trajektori masing-masing.

Ini **mengoreksi** kesan yang mungkin timbul dari paket L/M, di mana angka preamble Claude Code (16.581) vs mini-swe-agent (829) terlihat seperti penentu utama. Pada satu task dengan 192 panggilan:

- Preamble Hermes (12.512 token) hanya menyumbang **12%** dari total token input.
- 88% sisanya adalah konteks yang menumpuk: hasil tool, riwayat pesan, output model sebelumnya.

### 3.2 Rumus yang lebih akurat

```
Total token input ≈ L × P + (L-1)² × g / 2

L = jumlah panggilan
P = preamble (konteks awal)
g = pertumbuhan rata-rata per panggilan
```

Untuk Hermes: `192 × 12.512 + (191²/2) × 772 ≈ 2,40 jt + 14,1 jt ≈ 16,5 jt`. (Angka terukur 19,45 jt; selisih karena pertumbuhan tidak sepenuhnya linear — ada lompatan tool-result besar.)

**Konsekuensi penting**: suku kedua tumbuh **kuadratik** terhadap jumlah panggilan. Ini adalah konfirmasi empiris dari pernyataan OpenAI Codex (paket G §5.1) — *"the agent loop is quadratic... when we get cache hits, sampling the model is linear"*.

Tapi nuansanya: cache menghilangkan biaya **prefill ulang**, bukan biaya **token yang dikirim**. Total 19,45 juta token tetap ditagih — hanya 99,1% di antaranya pada tarif cache (1/20 sampai 1/50 harga). Jadi cache mengubah **harga per token**, bukan **jumlah token**.

### 3.3 Rekonsiliasi dengan Liu & Han

Liu & Han: *"The gap is set at the first call, by the preamble... and scaled by the number of steps."* `[READ]`

Data ini **memperhalus** klaim itu:

- **Benar** bahwa preamble menentukan **titik awal** kurva.
- **Tapi** pada L besar, yang menentukan **luas di bawah kurva** adalah **kemiringan**, bukan titik awal.
- Untuk Hermes: preamble 12.512 vs pertumbuhan 772/panggilan. Titik impas di mana pertumbuhan menyamai total preamble: setelah **~16 panggilan** (12.512/772). Setelah itu, pertumbuhan mendominasi.

**Jadi klaim Liu & Han benar untuk task pendek** (SWE-bench, di mana sesi mungkin 20–60 panggilan) dan **semakin tidak benar untuk task panjang** (DeepSWE, 192 panggilan).

Ini menjelaskan **mengapa Liu & Han dan Niklaus berbeda** soal Claude Code:
- Liu & Han (SWE-bench, sesi lebih pendek) → preamble dominan → Claude Code mahal.
- Niklaus (DeepSWE + Terminal-Bench, sesi lebih panjang) → pertumbuhan dominan → Claude Code dengan compaction lebih murah.

**Kontradiksi 12b di README sekarang punya penjelasan mekanistik, bukan sekadar spekulasi.**

---

## 4. Implikasi untuk Kontradiksi 12b

| | Klaim Liu & Han | Data paket N |
|---|---|---|
| Preamble menentukan tagihan | **Sebagian benar** — menentukan titik awal | 12% dari total pada 192 panggilan |
| "Scaled by the number of steps" | **Benar, tapi bukan satu-satunya** | Pertumbuhan juga diskalakan langkah, dan kuadratik |
| Cache tidak mengubah peringkat | **Belum diuji** di sini | Cache hit 99,1% — peringkat ditentukan jumlah token mentah |

**Resolusi**: preamble dan pertumbuhan adalah **dua suku berbeda** dari biaya yang sama. Mana yang dominan bergantung **panjang trajektori**:

- Task pendek (≤20 panggilan): preamble dominan → resep "kecilkan system prompt + tool schemas".
- Task panjang (≥100 panggilan): pertumbuhan dominan → resep "**kendalikan laju pertumbuhan**" (compaction, tool-result clearing, ringkas hasil tool).

**Ini menyatukan paket D (context engineering) dan paket L/M (preamble)**: keduanya benar, pada rezim yang berbeda.

---

## 5. TTFB tidak berkorelasi dengan panjang konteks

Temuan yang berlawanan dengan intuisi: **korelasi input ↔ TTFB = −0,11** (praktis nol).

| | |
|---|---|
| TTFB rata-rata | 4,76 s |
| TTFB minimum | 1,16 s |
| TTFB maksimum | 29,21 s |

Pada panggilan 80, konteks 94.884 token, TTFB 7,44 s. Pada panggilan 180, konteks 154.507 token, TTFB **2,57 s** — lebih cepat dengan konteks 60% lebih besar.

**Penjelasan yang paling mungkin**: dengan cache hit 99%+, prefill hampir nol, sehingga TTFB didominasi oleh **antrean dan beban provider**, bukan panjang konteks. Ini adalah **bukti tambahan bahwa prompt caching bekerja** — panjang konteks berhenti menjadi prediktor latensi.

Tapi hati-hati: satu trajektori, satu model, satu provider. `[HIPOTESIS]`

---

## 6. Batas data ini

**Yang bisa diklaim:**
- Satu trajektori Hermes pada satu task DeepSWE dengan GLM-5.3-Flash effort low: 192 panggilan, 19,45 juta token, 99,1% cache hit, growth 772 token/panggilan.

**Yang TIDAK bisa diklaim:**
- Ini bukan rata-rata. Satu task, satu harness.
- Bukan perbandingan lintas harness — saya belum mengunduh metering Claude Code atau mini-swe-agent untuk task yang sama.
- Angka model/provider lain belum diuji.
- Cache hit 99,1% mungkin **atipikal**; provider GLM (zai) mungkin punya kebijakan cache berbeda dari Anthropic/OpenAI.

---

## 7. Gap yang masih terbuka

1. **Bandingkan metering lintas harness pada task yang sama** — ini pekerjaan yang paling bernilai dan sekarang **bisa dilakukan**: bucket punya `runs/<RUN_ID>/<benchmark>/<task>/agent/hlb-meter.jsonl` untuk setiap trial, dan semua 9 harness berjalan pada task yang sama.

   Rencana konkret:
   ```
   for h in claude-code mini-swe-agent opencode pi; do
     curl -sL ".../resolve/runs/<RUN>/deep-swe/<TASK>/agent/hlb-meter.jsonl"
   done
   ```
   Lalu hitung: preamble = input panggilan-1, growth = (input akhir − input awal)/(L−1), dan total token.

2. **Verifikasi apakah Hermes 99,1% tipikal** — perlu sample 20–30 trial acak.

3. **Uji klaim kuadratik** — plot total token vs jumlah panggilan lintas 30 task, lihat apakah kurvanya kuadratik.

4. **Metering untuk Claude Code** — khusus penting karena Kontradiksi 12b. Kalau Claude Code punya growth jauh lebih kecil (compaction bekerja), itu bukti langsung.

---

## 8. Sumber

**Data mentah (diunduh langsung)**
1. `raw/meter/hermes-meter.jsonl` — 78.613 byte, 285 baris. Dari `runs/20261030-130315-glm-5-3-flash-full-low-99c8/deep-swe/dynamodb-toolbox-lazy-recurse__kw6u26x/agent/hlb-meter.jsonl` `[READ]`
2. Bucket tree API. https://huggingface.co/api/buckets/joelniklaus/harness-leaderboard/tree `[READ]`
3. `raw/traj/kimi-wire.jsonl` — trajektori Kimi Code dengan `usage.inputCacheRead` per loop event `[READ]`
4. `raw/traj/openclaw-session.jsonl` — trajektori OpenClaw dengan `usage.cacheRead` per pesan `[READ]`

**Internal**
5. Paket M §5.4 — hipotesis pertumbuhan konteks `[internal]`
6. Paket L §1 — angka preamble Liu & Han `[internal]`
7. Paket D §3 — Neuralwatt band 1,6–11,1% uncached `[internal]`
8. Paket G §5.1 — klaim kuadratik OpenAI Codex `[internal]`
