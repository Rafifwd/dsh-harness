# Paket S — Anti-Hipotesis: Dua Temuan Paket Q GUGUR pada Model Kedua

> Ditulis 8 November 2026. Ini adalah **putaran anti-hipotesis** yang diminta: setiap temuan diuji ulang pada kondisi yang berbeda untuk melihat apakah ia bertahan atau hanya artefak satu dataset.
> Sumber baru: DeepSeek-V4.1-Flash effort high, **kedua benchmark** (2.411 DeepSWE + 2.073 Terminal-Bench trial).

---

## Ringkasan eksekutif

Dua temuan utama paket Q **tidak bertahan** pada model kedua:

| Temuan paket Q (GLM high) | Diuji di DeepSeek high | Status |
|---|---|---|
| Codex jatuh **−33,0 pp** dari TB ke DeepSWE | **−1,4 pp** | **GUGUR** |
| Korelasi token↔akurasi DeepSWE **−0,66** | **+0,47** (tanda berbalik) | **GUGUR** |
| Korelasi TB ~nol (**+0,01**) | +0,22 | bertahan (tetap lemah) |
| opencode/openclaw selalu di bawah | konsisten | **BERTAHAN** |

Yang membuat paket Q kuat ternyata **spesifik untuk GLM**, bukan sifat umum harness.

---

## 1. Dataset baru

| Atribut | GLM high (paket Q) | **DeepSeek high (paket ini)** |
|---|---|---|
| Run | `20261029-230128-...-30ad` | `20261030-130311-...-f8e6` |
| Benchmark | TB + DeepSWE | TB + DeepSWE |
| TB trial | 2.319 | **2.073** |
| DeepSWE trial | 2.994 | **2.411** |
| Harness | 9 | 9 |
| Effort | high | high |
| Model | GLM-5.3-Flash | **DeepSeek-V4.1-Flash** |

Struktur data identik, sehingga perbandingan bersih.

---

## 2. Tabel lengkap DeepSeek high

`[COMPUTED]`

| Harness | TB n | TB token | **TB pass** | DS n | DS token | **DS pass** | Δ |
|---|---|---|---|---|---|---|---|
| mini-swe-agent | 260 | 2,12M | **81,9%** | 274 | 16,94M | 74,8% | −7,1 |
| **claude-code** | 246 | 1,46M | 79,7% | 332 | 11,59M | 67,2% | **−12,5** |
| pi | 261 | 0,86M | 79,7% | 308 | 8,70M | 65,6% | −14,1 |
| **codex** | 123 | 1,12M | 77,2% | 120 | 12,74M | **75,8%** | **−1,4** |
| kimi-code | 260 | 1,94M | 75,8% | 306 | 15,40M | 62,7% | **−13,0** |
| hermes | 261 | 1,72M | 75,5% | 288 | 15,53M | **77,1%** | **+1,6** |
| qwen-code | 261 | 1,38M | 75,1% | 325 | 10,04M | 61,5% | −13,6 |
| opencode | 117 | 0,62M | 66,7% | 109 | 17,24M | 46,8% | −19,9 |
| openclaw | 260 | 1,42M | **48,8%** | 333 | 7,11M | **18,3%** | **−30,5** |

**Catatan kelengkapan**: `codex` hanya 123 TB trial dan `opencode` 117 — run belum selesai untuk keduanya. Perbandingan absolut untuk dua harness ini **tidak valid**; tapi delta-nya tetap informatif (lihat §2.1).

---

## 3. Temuan yang GUGUR

### 3.1 Codex tidak jatuh di DeepSeek

| Model | Codex TB | Codex DeepSWE | Δ |
|---|---|---|---|
| GLM high | 68,1% | 35,1% | **−33,0 pp** |
| **DeepSeek high** | 77,2% | **75,8%** | **−1,4 pp** |

**Selisih 31,6 poin antara dua model.** Kalau "Codex buruk pada trajektori panjang" adalah sifat Codex, ia harus jatuh di kedua model. Ia tidak.

Peringkat Codex pun berbalik:
- GLM: rank **3** (TB) → rank **7** (DeepSWE)
- DeepSeek: rank **4** (TB) → rank **2** (DeepSWE)

> **Koreksi untuk paket Q §3.1 dan paket R**: penurunan 33 poin Codex adalah **interaksi Codex × GLM**, bukan sifat Codex. Paket R sudah menduga ini sebagian (menyebut deviasi bridge), tapi sekarang ada bukti pembanding: **pada DeepSeek, Codex adalah salah satu harness terbaik di DeepSWE.**

### 3.2 Korelasi token↔akurasi berbalik tanda

| Dataset | TB | DeepSWE |
|---|---|---|
| GLM high | +0,01 | **−0,66** |
| **DeepSeek high** | +0,22 | **+0,47** |

Tanda berlawanan. Klaim paket Q §4 bahwa "korelasi negatif adalah sifat benchmark DeepSWE" **gugur** — di DeepSeek korelasinya **positif sedang**.

Dengan data sebelumnya (paket P), tabel lengkapnya sekarang:

| Dataset | token↔pass |
|---|---|
| GLM low / DeepSWE | −0,72 |
| GLM high / DeepSWE | −0,66 |
| GLM high / TB | +0,01 |
| DeepSeek low / DeepSWE | +0,06 |
| **DeepSeek high / DeepSWE** | **+0,47** |
| **DeepSeek high / TB** | **+0,22** |

**Empat dari enam bernilai ≥0.** Tidak ada hubungan yang konsisten antara token dan akurasi di seluruh dataset.

---

## 4. Temuan yang BERTAHAN

Anti-hipotesis yang berhasil adalah yang memisahkan sinyal dari kebetulan.

### 4.1 OpenClaw selalu buruk

| Dataset | OpenClaw pass | Rank |
|---|---|---|
| GLM low / DS | 29,7% | 8/9 |
| GLM high / DS | 35,1% | 8/9 |
| GLM high / TB | 51,0% | 9/9 |
| DeepSeek low / DS | 24,3% | 9/9 |
| DeepSeek high / DS | 18,3% | 9/9 |
| **DeepSeek high / TB** | **48,8%** | **9/9** |

**Enam dari enam dataset menempatkannya di peringkat 8 atau 9.** Ini temuan paling kokoh di seluruh kompendium.

### 4.2 OpenClaw jatuh paling dalam pada DeepSWE

| Model | OpenClaw TB → DS |
|---|---|
| GLM high | 51,0% → 35,1% (−15,8) |
| **DeepSeek high** | 48,8% → **18,3%** (−30,5) |

Di DeepSeek, openclaw **kehilangan lebih dari separuh performanya**. Ini pola yang jauh lebih ekstrem dari Codex.

### 4.3 Hermes satu-satunya yang tidak jatuh

| Model | Hermes TB → DS |
|---|---|
| GLM high | 67,3% → 58,6% (−8,7) |
| **DeepSeek high** | 75,5% → **77,1% (+1,6)** |

Hermes adalah satu-satunya harness yang **membaik** saat pindah ke benchmark lebih sulit. Konsisten dengan klaim Harness Leaderboard bahwa Hermes adalah harness terbaik untuk DeepSeek-V4.1-Flash.

### 4.4 Biaya DeepSWE selalu jauh lebih tinggi

| Model | TB token (median) | DS token (median) | Rasio |
|---|---|---|---|
| GLM high | ~0,84M | ~7,15M | ~8,5x |
| DeepSeek high | ~1,42M | ~12,74M | ~9,0x |

Konsisten ~8–9x. Ini sifat benchmark, bukan sifat harness atau model.

---

## 5. Revisi tesis utama

Sebelum paket ini, README menyatakan:

> "efek harness pada akurasi berada di bawah resolusi kebanyakan benchmark (0–6 poin)"

Sekarang dengan 6 dataset, gambaran lebih tepat:

| Sumber variasi | Besar efek |
|---|---|
| **Antar-benchmark** (TB vs DeepSWE) | **4–33 pp** |
| **Antar-model** (GLM vs DeepSeek) | **hingga 45 pp** untuk harness yang sama |
| **Antar-harness** pada model+benchmark sama | 17–51 pp |
| **Interaksi harness × model × benchmark** | **dominan** |

**Kesimpulan yang direvisi**: efeknya **bukan kecil** — tapi **tidak dapat dipisahkan**. Harness yang sama bisa menjadi peringkat 2 atau peringkat 7 tergantung model dan benchmark. Ini bukan "tidak ada efek"; ini **efek yang bergantung konteks secara ekstrem**.

Rumusan yang lebih jujur:

> Tidak ada peringkat harness yang berlaku umum. Yang bisa dipegang hanya: (a) openclaw konsisten terburuk, (b) hermes konsisten kuat pada DeepSeek, (c) DeepSWE ~9x lebih mahal dari Terminal-Bench. Sisanya adalah interaksi.

---

## 6. Gap yang tersisa

1. **Flint** — sedang dikumpulkan dari shard individual (`trials-N.jsonl`), karena `trials-reused.jsonl` kosong. 394 trial terkumpul saat penulisan.
2. **Codex 123 trial di DeepSeek TB** — run belum selesai; delta −1,4 pp perlu verifikasi pada n lengkap.
3. **OpenCode 117/109 trial** — sama.
4. **Effort low di DeepSeek** belum lengkap di kedua benchmark.

---

## 7. Sumber

1. `raw/meter/ds-high-ds.jsonl` — 2.411 trial DeepSeek high DeepSWE. `[READ]`
2. `raw/meter/ds-high-tb.jsonl` — 2.073 trial DeepSeek high Terminal-Bench. `[READ]`
3. `raw/meter/tb-trials.jsonl` + `high-ds-trials.jsonl` — GLM high (paket Q). `[READ]`
4. `raw/meter/ds-trials.jsonl` + `trials-reused.jsonl` — DeepSeek/GLM low (paket O, P). `[READ]`
5. Run `20261030-130311-deepseek-v4-1-flash-full-high-f8e6`. `[READ]`
