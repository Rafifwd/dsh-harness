# Paket W — Regresi yang Benar: Preamble vs Pertumbuhan, Diukur Bukan Ditebak

> Ditulis 8 November 2026. Melanjutkan loop review paket V. Paket V menyimpulkan "preamble bukan penentu utama biaya" berdasarkan proxy kasar. Paket ini **mengukur** kedua suku dengan regresi, dan hasilnya **mengganti** kesimpulan itu dengan yang lebih tepat.

---

## 1. Masalah dengan analisis sebelumnya

Paket N memakai dekomposisi sederhana: `preamble = input_panggilan_1 × L`. Itu **mengasumsikan** konteks awal = prompt panggilan pertama.

Masalahnya: panggilan pertama **belum tentu** mewakili konteks dasar. Pada banyak harness, tool schema dan system prompt besar, tapi panggilan pertama mungkin sudah membawa task statement.

Paket V memakai proxy `input/calls` pada trial terpanjang. Itu juga salah — menghasilkan growth **negatif**, tanda proxy tidak valid.

---

## 2. Model yang benar

Asumsikan konteks tumbuh linear:

```
T(L) = L · P + g · L(L-1)/2

T = total token input, L = jumlah panggilan,
P = konteks awal (preamble efektif), g = pertumbuhan per panggilan
```

Bagi dengan L:

```
T/L = P + g · (L-1)/2
```

**Regresi linear `T/L` terhadap `(L-1)/2` memberi intersep = P dan slope = g.**

Ini mengukur keduanya dari **ribuan trial**, bukan satu trajektori.

---

## 3. Hasil: GLM high / DeepSWE

`[COMPUTED]` dari 2.994 trial.

| Harness | P (konteks awal) | g (pertumbuhan/call) | R² | L median | Titik impas |
|---|---|---|---|---|---|
| **claude-code** | **61.384** | **372** | 0,20 | 73 | **165** |
| kimi-code | 51.587 | 922 | 0,44 | 78 | 56 |
| qwen-code | 50.134 | 728 | 0,31 | 60 | 69 |
| openclaw | 46.601 | **190** | 0,52 | 145 | 246 |
| hermes | 40.164 | 1.102 | 0,56 | 70 | **37** |
| opencode | 39.402 | 238 | 0,57 | 164 | 165 |
| pi | 36.590 | 320 | 0,30 | 74 | 114 |
| codex | 34.337 | 588 | 0,63 | 85 | 58 |
| **mini-swe-agent** | **32.801** | 725 | 0,68 | 103 | 45 |

**Titik impas** = panjang trajektori di mana total kontribusi preamble (L·P) sama dengan total pertumbuhan (g·L(L−1)/2), yaitu saat `L ≈ 2P/g`.

### 3.1 Yang langsung terlihat

- **Claude Code punya konteks awal TERTINGGI** (61.384) — konsisten dengan klaim preamble besar Liu & Han.
- **Tapi pertumbuhannya TERENDAH** (372/call) — kedua terendah setelah openclaw.
- **Mini-swe-agent kebalikannya**: konteks awal terendah (32.801), pertumbuhan tinggi (725).

**Ini konfirmasi mekanisme yang saya dugaan di paket M tapi tidak bisa buktikan:** Claude Code menang lewat **konteks tumbuh lambat**, bukan lewat preamble kecil.

---

## 4. Replikasi pada 3 dataset — arah konsisten

`[COMPUTED]`

| Dataset | Harness | P | g/call | R² |
|---|---|---|---|---|
| GLM low / DeepSWE | claude-code | 34.071 | 660 | 0,44 |
| | mini-swe-agent | 16.648 | 779 | 0,78 |
| | **rasio CC/mini** | **2,05x** | **0,85x** | |
| DeepSeek high / DeepSWE | claude-code | 81.864 | **86** | 0,08 |
| | mini-swe-agent | 26.759 | 1.135 | 0,71 |
| | **rasio CC/mini** | **3,06x** | **0,08x** | |
| GLM high / Terminal-Bench | claude-code | 20.780 | 691 | 0,24 |
| | mini-swe-agent | 12.570 | 767 | 0,21 |
| | **rasio CC/mini** | **1,65x** | **0,90x** | |

**Tiga dari tiga dataset**: Claude Code punya **P lebih besar** (1,65–3,06x) tapi **g lebih kecil atau setara** (0,08–0,90x).

Arahnya **konsisten** — ini bukan artefak satu dataset.

### 4.1 Catatan kejujuran tentang R²

R² berkisar **0,08 sampai 0,78**. Model linear hanya menjelaskan sebagian variasi.

Yang paling buruk: **DeepSeek high / claude-code, R² = 0,08**. Artinya pada model itu, hubungan antara panjang dan token per panggilan hampir tidak linear — Claude Code di DeepSeek punya perilaku yang tidak tertangkap model ini (mungkin compaction yang tidak teratur, atau variasi besar antar task).

**Jangan mengutip angka P dan g sebagai konstanta pasti.** Ini estimasi dengan ketidakpastian besar, terutama untuk Claude Code.

---

## 5. Titik impas: angka yang selama ini hilang

Titik impas `L ≈ 2P/g` — panjang trajektori di mana preamble dan pertumbuhan berimbang.

| Harness | Titik impas | L median aktual | Interpretasi |
|---|---|---|---|
| **hermes** | **37** | 70 | pertumbuhan mendominasi (L > impas) |
| mini-swe-agent | 45 | 103 | pertumbuhan mendominasi |
| kimi-code | 56 | 78 | pertumbuhan mendominasi |
| codex | 58 | 85 | pertumbuhan mendominasi |
| qwen-code | 69 | 60 | **preamble** mendominasi (L < impas) |
| pi | 114 | 74 | **preamble** mendominasi |
| **claude-code** | **165** | 73 | **preamble** mendominasi |
| opencode | 165 | 164 | seimbang |
| openclaw | 246 | 145 | **preamble** mendominasi |

**Ini menjelaskan segalanya:**

- **Claude Code**: titik impas 165, tapi trajektori median hanya 73 → **preamble mendominasi**. Karena itu ia punya token/panggilan tinggi.
- **Hermes**: titik impas 37, trajektori median 70 → **pertumbuhan mendominasi**.
- **OpenCode**: titik impas 165, trajektori median 164 → **tepat di titik impas**, yang mungkin menjelaskan mengapa ia paling tidak efisien — tidak ada rezim yang menguntungkannya.

### 5.1 Dan ini menjelaskan kontradiksi Liu & Han vs Niklaus

| | Liu & Han (SWE-bench) | Niklaus (DeepSWE) |
|---|---|---|
| Panjang trajektori | lebih pendek | median **70–164** |
| Rezim | preamble dominan | pertumbuhan dominan |
| Temuan | preamble menentukan | preamble tidak menentukan |

**Keduanya benar, pada rezim panjang trajektori masing-masing.** Titik impas adalah konsep yang hilang dari kedua paper.

---

## 6. Revisi paket V

Paket V §5 menyimpulkan: *"preamble bukan penentu utama biaya antar-harness"*.

**Itu terlalu jauh.** Yang benar:

> Preamble **adalah** penentu besar untuk harness dengan titik impas tinggi (Claude Code: 165). Tapi pada trajektori panjang, pertumbuhan konteks mengalahkannya. Mana yang dominan **bisa dihitung dari P dan g**, bukan ditebak.

Paket V §5.3 sudah menduga rumus ini, tapi tidak mengukurnya. Paket W mengukurnya.

---

## 7. Implikasi praktis

Untuk memilih/mendesain harness, ukur **dua angka**:

1. **P** = konteks awal (system prompt + tool schemas + wrapper)
2. **g** = pertumbuhan per panggilan

Lalu bandingkan dengan **panjang trajektori yang kamu harapkan (L)**:

- Kalau `L << 2P/g` → optimasi **P** (kecilkan system prompt, defer tool schemas).
- Kalau `L >> 2P/g` → optimasi **g** (compaction, tool-result clearing, ringkas hasil tool).

**Kebanyakan coding agent di dataset ini berada di rezim `L ≈ 70–160`**, dan titik impas mereka 37–246. Artinya **keduanya penting**, dan mana yang dioptimasi bergantung pada harness spesifik.

---

## 8. Gap

1. **R² rendah** untuk Claude Code (0,08–0,44) → model linear tidak menangkap perilakunya. Perlu model non-linear atau data per-langkah.
2. **P dan g diasumsikan konstan per harness** — padahal compaction membuat g tidak konstan (turun saat compact).
3. **Belum diukur untuk Flint** (tidak ada data per-trial).
4. ~~**Titik impas belum diuji secara langsung**~~ — **SUDAH DIUJI 8 Nov 2026, dan hasilnya mengungkap batasan penting.**

### 8.1 Uji langsung titik impas (gap #4 ditutup)

Trajektori Hermes 192 panggilan dipotong pada berbagai L, dekomposisi dihitung nyata:

| L | Total | Preamble | Pertumbuhan |
|---|---|---|---|
| 10 | 0,18M | 69,4% | 30,6% |
| 20 | 0,56M | **45,1%** | **54,9%** |
| 37 | 1,42M | 32,6% | 67,4% |
| 75 | 4,29M | 21,9% | 78,1% |
| 192 | 19,45M | 12,4% | 87,6% |

**Impas (50/50) terjadi sekitar L=22–25 untuk trial ini.**

Prediksi dari regresi paket W untuk Hermes: `2P/g = 2(40.164)/1.102 = 72,9`. **Prediksi meleset 3x.**

### 8.2 Mengapa meleset — dan ini penting

P untuk trial ini = **12.512** token (konteks pada panggilan pertama). P dari regresi lintas-trial Hermes = **40.164**.

**Selisih 3,2x.** Artinya:

> **P bukan konstanta per harness.** Ia bervariasi besar antar trial, kemungkinan karena panjang issue statement, ukuran file yang dibaca, dan isi tool result awal.

Regresi lintas-trial mengukur **P rata-rata**, bukan P yang berlaku pada trajektori tertentu. Model linear `T = L·P + g·L(L−1)/2` adalah **aproksimasi agregat**, bukan hukum per-trajektori.

**Konsekuensi**: titik impas tidak bisa dihitung sekali per harness. Ia harus diukur per proyek/task, atau setidaknya disadari sebagai rentang.

`[BATASAN PENTING untuk paket ini]`

---

## 9. Sumber

1. `raw/meter/high-ds-trials.jsonl` (2.994 trial), `trials-reused.jsonl` (2.996), `ds-high-ds.jsonl` (2.411), `tb-trials.jsonl` (2.319). `[READ]`
2. `raw/meter/trials.jsonl` vs `hermes-meter.jsonl` — verifikasi bahwa `input` termasuk cache. `[READ]`
3. Liu & Han, arXiv 2610.04433 — angka preamble. `[READ]`
4. Paket N, V — analisis yang direvisi. `[internal]`
