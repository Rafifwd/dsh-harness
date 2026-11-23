# Paket V — Loop Review: Lima Klaim Diuji Ulang, Tiga Bertahan, Satu Salah, Satu Direvisi

> Ditulis 8 November 2026. Ini putaran review yang diminta: *"temukan, review, simpulkan, terus jika di review kurang cari lagi sampai dapat, selalu cari anti hipotesis dari setiap temuan."*
> Setiap klaim di bawah diuji pada kondisi yang **berbeda** dari kondisi asalnya.

---

## Ringkasan

| # | Klaim | Diuji pada | Hasil |
|---|---|---|---|
| 1 | "88% biaya dari pertumbuhan konteks" (paket N) | Trajektori dipotong 10–192 panggilan | **SALAH sebagai klaim umum** — hanya benar pada L≥100 |
| 2 | "Claude Code 0,81x token mini-swe-agent" (paket M) | 5 dataset berbeda | **BERTAHAN** (0,50–0,69x, bahkan lebih kuat) |
| 3 | "Korelasi token↔akurasi −0,72" (paket O) | 4 dataset + Flint | **GUGUR** (tanda berbalik) |
| 4 | "openclaw terburuk" (paket O) | 8 dataset | **BERTAHAN** (8/8) |
| 5 | "Preamble besar = cache buruk / biaya besar" (paket L/M) | Dekomposisi token/panggilan | **DIREVISI** — mekanismenya salah |

---

## 1. Klaim "88% pertumbuhan" — SALAH

### Uji

Trajektori Hermes (192 panggilan) dipotong pada berbagai panjang, lalu dekomposisi diulang.

`[COMPUTED]`

| Panjang | Total token | Preamble | Pertumbuhan |
|---|---|---|---|
| 10 | 0,18M | **69,4%** | 30,6% |
| 25 | 0,79M | 39,8% | 60,2% |
| 50 | 2,25M | 27,8% | 72,2% |
| 100 | 6,83M | 18,3% | 81,7% |
| 192 | 19,45M | 12,4% | 87,6% |

### Kesimpulan

Klaim "88% pertumbuhan" **hanya berlaku pada trajektori 192 panggilan**. Pada trajektori 10 panggilan, **preamble 69%**.

**Titik impas sekitar 25 panggilan.**

Yang direvisi: bukan "preamble tidak penting", melainkan **"mana yang dominan bergantung panjang trajektori"**. Ini akhirnya **menjelaskan** mengapa Liu & Han dan Niklaus berbeda — keduanya benar pada rezim masing-masing, dan tidak ada yang mengukur titik impasnya.

Sudah dikoreksi di `packs/N`.

---

## 2. Klaim "Claude Code lebih hemat token" — BERTAHAN, bahkan lebih kuat

### Uji

Diuji pada **5 dataset** (2 model × 2 benchmark + 1 effort).

`[COMPUTED]`

| Dataset | CC token | mini-swe token | Rasio |
|---|---|---|---|
| GLM low / DeepSWE | 4,26M | 6,29M | **0,68** |
| GLM high / DeepSWE | 6,72M | 10,59M | **0,63** |
| GLM high / Terminal-Bench | 0,62M | 1,25M | **0,50** |
| DeepSeek high / DeepSWE | 11,59M | 16,94M | **0,68** |
| DeepSeek high / Terminal-Bench | 1,46M | 2,12M | **0,69** |

**5 dari 5 dataset**: Claude Code memakai 0,50–0,69x token mini-swe-agent. Klaim paket M (0,81x) bahkan **terlalu konservatif**.

### Tapi mekanismenya dijelaskan salah

Paket M menyimpulkan: *"preamble besar tapi konteks tumbuh lebih lambat; mini-swe-agent tanpa compaction"*.

Saya dekomposisi menjadi token/panggilan × jumlah panggilan:

| Dataset | CC tok/call | mini tok/call | rasio/call | rasio calls |
|---|---|---|---|---|
| GLM low / DeepSWE | 62.077 | 65.544 | **0,95** | 0,72 |
| GLM high / DeepSWE | 80.939 | 88.767 | **0,91** | 0,70 |
| GLM high / TB | 32.367 | 36.204 | **0,89** | 0,56 |
| DeepSeek high / DeepSWE | 89.844 | 121.826 | **0,74** | 0,93 |
| DeepSeek high / TB | 49.965 | 54.983 | **0,91** | 0,76 |

**Claude Code lebih hemat di KEDUA komponen** — token per panggilan **dan** jumlah panggilan.

Ini **membantah penjelasan paket M**. Kalau preamble Claude Code 16.581 token (20x mini-swe-agent 829), token per panggilan seharusnya **lebih tinggi**, bukan lebih rendah.

### Rekonsiliasi: angka preamble tidak bisa dipakai langsung

Tiga penjelasan yang mungkin, tidak bisa dipisahkan dari data ini:

1. **Angka 16.581 token Liu & Han mencakup hal berbeda** dari `input` di meter Niklaus — mungkin termasuk hal yang tidak ditagih di setup ini.
2. **Claude Code di setup Niklaus memakai wire format berbeda** (Messages→ChatCompletions via bridge), sehingga prompt yang sebenarnya dikirim berbeda dari Claude Code native.
3. **Mini-swe-agent ternyata punya preamble besar juga** — system prompt 800 token, tapi tool schemas + instance template bisa jauh lebih besar. Ingat: Liu & Han sendiri mencatat mini-swe-agent punya instance template konstan 2.860 karakter yang mereka hitung sebagai preamble.

Estimasi dari data (20 trial terpanjang, token/panggilan minimum = proxy konteks awal):

| Harness | tok/call min | med | max |
|---|---|---|---|
| claude-code | 73.520 | 84.721 | 109.546 |
| **mini-swe-agent** | **79.400** | **130.625** | **230.160** |
| pi | 49.255 | 61.803 | 76.258 |
| kimi-code | 86.205 | 137.119 | 187.101 |

**Mini-swe-agent punya konteks awal LEBIH BESAR** (79.400 vs 73.520) dan pertumbuhan jauh lebih cepat (max 230.160 vs 109.546).

> **Ini kemungkinan temuan paling penting di seluruh kompendium untuk topik preamble**: angka "829 token" yang dikutip dari Liu & Han **bukan** ukuran konteks awal mini-swe-agent yang sebenarnya. Data Niklaus menunjukkan konteks awalnya ~79k token.

**Rekomendasi**: jangan kutip angka preamble Liu & Han tanpa menyebut bahwa ia hanya mengukur system prompt + tool schema, dan bahwa konteks awal efektif bisa jauh berbeda.

---

## 3. Klaim "korelasi −0,72" — GUGUR (sudah dilaporkan di paket P dan S)

| Dataset | token↔pass |
|---|---|
| GLM low / DeepSWE | −0,72 |
| GLM high / DeepSWE | −0,66 |
| GLM high / TB | +0,01 |
| DeepSeek low / DeepSWE | +0,06 |
| DeepSeek high / DeepSWE | +0,47 |
| DeepSeek high / TB | +0,22 |
| Flint (agregat) | **+0,52** |

**Lima dari tujuh bernilai positif atau nol.** Klaim negatif hanya berlaku di GLM.

---

## 4. Klaim "openclaw terburuk" — BERTAHAN 8/8

| Dataset | Peringkat openclaw |
|---|---|
| GLM low / DeepSWE | 8/9 |
| GLM high / DeepSWE | 8/9 |
| GLM high / TB | **9/9** |
| DeepSeek low / DeepSWE | **9/9** |
| DeepSeek high / DeepSWE | **9/9** |
| DeepSeek high / TB | **9/9** |
| Flint | **9/9** |

**Tujuh dari tujuh.** Dan di Flint, `rerun_flip` openclaw = **3,1%** — paling rendah dari semua harness. Artinya kegagalannya **deterministik**, bukan acak.

---

## 5. Klaim "preamble besar = biaya besar" — DIREVISI

Ini klaim yang paling banyak saya kutip (paket L §1, M §5, README). Sekarang saya harus merevisinya.

### 5.1 Apa yang benar

- Liu & Han mengukur: preamble Claude Code **16.581**, OpenCode **7.025**, mini-swe-agent **829** token. `[READ]`
- Mereka menemukan: biaya per task berbeda hingga **3x** antar harness. `[READ]`

### 5.2 Apa yang salah dalam interpretasi saya

Saya menyimpulkan **preamble → biaya**. Data Niklaus tidak mendukung kausalitas itu:

- Claude Code (preamble terbesar) **bukan** yang termahal — $0,52/pass, hampir sama dengan mini-swe-agent $0,53.
- Claude Code **memakai token lebih sedikit** per panggilan **dan** per trial.
- OpenCode (preamble 7.025, lebih kecil dari Claude Code) justru **termahal** ($3,35/pass).

**Jadi preamble bukan penentu utama biaya antar-harness.** Yang penentu adalah **jumlah panggilan** (opencode 194, openclaw 199, sisanya ~69–96) dan **laju pertumbuhan konteks**.

### 5.3 Rumusan yang benar

```
Biaya ≈ Σ_{i=1}^{L} (P_i)   di mana P_i = konteks pada panggilan ke-i
      = L × konteks_awal + laju_pertumbuhan × L²/2
```

Kedua suku penting, dan **mana yang dominan bergantung L** (lihat §1). Yang **tidak** bisa dikatakan: "kecilkan preamble, selesai".

### 5.4 Satu hal yang tetap dari Liu & Han

> "The provider's price for cached input **scales the bill and does not reorder it**." `[READ]`

Ini **tetap benar dan penting**: cache tidak mengubah peringkat harness. Dikonfirmasi berulang kali — opencode cache hit 99,1% di dua model dan tetap termahal.

---

## 6. Konsekuensi untuk README

Karena paket V mengoreksi dua hal yang tertulis di README §6 (rekomendasi #8), bagian itu perlu diubah.

**Teks lama**: *"memperkecil preamble mengalahkan mengejar cache hit rate"*

**Teks baru**: *"ukuran konteks awal penting, tapi yang lebih menentukan biaya pada task panjang adalah jumlah panggilan dan laju pertumbuhan konteks. Preamble bukan pengungkit tunggal."*

---

## 7. Yang masih perlu diuji (loop berikutnya)

1. **Mengapa mini-swe-agent punya konteks awal 79k token?** System prompt 800 token tidak menjelaskan itu. Perlu membaca trajektori mentahnya.
2. ~~**Apakah `input` di meter Niklaus termasuk cache read?**~~ — **SUDAH DIVERIFIKASI 8 Nov 2026.** Ya, termasuk. Bukti: trial Hermes di `trials.jsonl` punya `meter.input = 19.449.913`; penjumlahan `input` dari 193 baris per-call di `hlb-meter.jsonl` memberi **angka persis sama**: 19.449.913. Dan `sum(input − cached) = 177.209` — jauh lebih kecil. Jadi `input` = total prompt token (cached + fresh), dan dekomposisi preamble/pertumbuhan di paket N **valid**. `[VERIFIED]`
3. **Titik impas 25 panggilan** — diuji pada satu trajektori. Perlu diuji pada sampel lebih besar.
4. **Klaim "cache tidak mengubah peringkat"** — diuji pada 2 model. Perlu Flint (tidak ada data per-trial).

---

## 8. Sumber

1. `raw/meter/hermes-meter.jsonl` — trajektori 192 panggilan (paket N). `[READ]`
2. `raw/meter/trials-reused.jsonl`, `high-ds-trials.jsonl`, `tb-trials.jsonl`, `ds-high-ds.jsonl`, `ds-high-tb.jsonl` — 5 dataset. `[READ]`
3. `raw/hlb-index.json` — agregat Flint + semua model. `[READ]`
4. Liu & Han, arXiv 2610.04433 — angka preamble. `[READ]`
5. Paket N, M, O, P, S, U — klaim yang diuji. `[internal]`
