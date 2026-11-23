# Paket X — Menutup GAP Latency & Konsistensi, dan Koreksi Metrik

> Ditulis 8 November 2026. Menutup dua `[GAP]` dari paket L §7:
> - *"Kecepatan — tidak diukur dalam studi mana pun di korpus ini"*
> - *"Keandalan (pass^k) — hanya τ-bench yang mengukur ini, bukan studi harness"*
>
> **Keduanya salah.** Data ada di `/api/index` sepanjang waktu; saya tidak melihatnya.

---

## 1. Koreksi metrik yang penting

Sebelum menganalisis, satu koreksi yang memengaruhi paket M:

| Field | Arti |
|---|---|
| `macro` | rata-rata **rate** atas dua benchmark |
| `pass_mean3` | fraksi task yang pass, dirata-ratakan atas 3 attempt |
| `pass_all3` | fraksi task yang pass di **ketiga** attempt = **pass^3** |
| `pass_any3` | fraksi task yang pass di **≥1** attempt |

Diuji: `macro ≈ pass_mean3` untuk **semua** harness (mis. mini-swe-agent 0,5137 vs 0,5141; openclaw 0,2732 vs 0,2732). `[VERIFIED]`

**Jadi `macro` bukan pass^3.** Paket M dan O menyajikan `pass_all3` sebagai metrik konsistensi terpisah — itu benar — tapi saya sempat menyamakan `macro` dengan "pass^3" dalam diskusi. Sudah diperbaiki di sini.

---

## 2. GAP #7 tertutup: latency ADA

`[READ]` dari `/api/index`, agregat semua model.

| Harness | macro | model_s/trial | agent_s/trial | detik per pass |
|---|---|---|---|---|
| qwen-code | 44,7% | **1.203** | **1.424** | **4.989** |
| pi | 49,4% | 1.393 | 1.843 | 5.681 |
| codex | 44,5% | 1.515 | 1.873 | 6.997 |
| openclaw | 27,3% | 1.528 | 2.035 | 13.301 |
| mini-swe-agent | **51,4%** | 1.676 | 2.066 | 6.263 |
| kimi-code | 50,5% | 1.785 | 2.093 | 6.350 |
| claude-code | 49,2% | 1.868 | 2.313 | 7.235 |
| hermes | 50,3% | 1.931 | 2.502 | 7.516 |
| **opencode** | 35,5% | **3.083** | **3.755** | **17.376** |

`model_s_per_trial` = waktu di model; `agent_s_per_trial` = waktu total agen (termasuk tool, setup, verifikasi).

### 2.1 Korelasi latency

`[COMPUTED]` pada n=9:

| Pasangan | Korelasi |
|---|---|
| token/trial ↔ agent_s/trial | **+0,92** |
| macro ↔ agent_s/trial | −0,29 |
| pass^3 ↔ agent_s/trial | −0,26 |

**Token hampir sempurna memprediksi waktu (+0,92)**, tapi akurasi tidak memprediksi waktu (−0,29).

Ini konsisten dengan temuan biaya: yang mahal **bukan** yang bagus, tapi yang **banyak bicara**.

### 2.2 Rasio model-time terhadap agent-time

`model_s / agent_s` mengukur berapa porsi waktu yang dihabiskan di model vs tool/setup:

| Harness | rasio |
|---|---|
| openclaw | 75,1% |
| mini-swe-agent | 81,1% |
| codex | 80,9% |
| qwen-code | 84,5% |
| hermes | 77,2% |
| claude-code | 80,8% |
| pi | 75,6% |
| kimi-code | 85,3% |
| **opencode** | **82,1%** |

Semua di 75–85% — **tidak ada harness yang menghabiskan waktu berlebih di tool/setup**. Jadi keluhan "harness lambat karena overhead-nya" tidak terbukti di data ini; yang lambat adalah yang **memanggil model lebih banyak kali**.

---

## 3. GAP #8 tertutup: pass^k ADA, tapi hasilnya kurang informatif

### 3.1 Data konsistensi

| Harness | macro (=mean3) | **pass^3** | pass any^3 | gap any−all |
|---|---|---|---|---|
| mini-swe-agent | 51,4% | **33,0%** | 68,6% | 35,6 pp |
| kimi-code | 50,5% | 33,0% | 67,0% | 34,1 |
| hermes | 50,3% | **33,3%** | 66,1% | 32,8 |
| pi | 49,4% | 32,4% | 66,1% | 33,7 |
| claude-code | 49,2% | 32,0% | 64,8% | 32,9 |
| qwen-code | 44,7% | 28,5% | 60,5% | 32,0 |
| codex | 44,5% | 26,8% | 61,5% | 34,7 |
| opencode | 35,5% | 21,6% | 50,2% | 28,6 |
| openclaw | 27,3% | 15,3% | 41,4% | 26,1 |

### 3.2 Temuan yang mengejutkan

**`pass^3` berkorelasi 1,00 dengan `macro`** (n=9). Artinya: **konsistensi bukan dimensi terpisah**. Harness yang akurasinya tinggi juga yang paling konsisten, hampir sempurna linier.

Ini **membantah harapan** bahwa pass^k akan mengungkap "harness yang kadang bagus kadang tidak". Tidak ada harness seperti itu di dataset ini.

### 3.3 Gap any−all hampir konstan

Gap antara "pernah berhasil" dan "selalu berhasil" berada di **26,1–35,6 pp** untuk semua harness. Ini hampir seragam.

Interpretasi: **sifat task lebih menentukan inkonsistensi daripada harness.** Task yang sulit gagal 1–2 dari 3 kali untuk harness apa pun.

Kontras dengan τ-bench (paket G §4.1) yang menemukan pass^8 <25% di retail untuk GPT-4o — di sana konsistensi adalah masalah besar. Di dataset harness ini, konsistensi **bukan pembeda**.

### 3.4 Yang tetap berguna

`pass^3` memberi angka absolut untuk perencanaan kapasitas: kalau kamu butuh **jaminan** hasil (bukan sekadar peluang), hanya **15–33%** task yang akan lolos di setiap percobaan. Untuk SLA, **pakai pass^3, bukan macro**.

---

## 4. GAP lain: status setelah audit

| GAP | Paket | Status |
|---|---|---|
| Latency tidak diukur | L §7 | **TERTUTUP** (§2 di atas) |
| pass^k tidak diukur | L §7 | **TERTUTUP** (§3 di atas) |
| Perbandingan compaction threshold vs TTL | D §9 K4 | **MASIH TERBUKA** — tidak ada sumber, tidak ada data |
| Thread Reddit r/AI_Agents | F §6.1 | **MASIH TERBUKA** — 403 WAF, hanya snippet |
| V2EX tidak relevan | F §7 | **TERTUTUP SEBAGAI "TIDAK RELEVAN"** — bukan kegagalan, memang tidak ada materi |
| MLE-bench detail | G §4 | **MASIH TERBUKA** — tidak diambil |
| Sumber formal negative/boundary test | H §8.2 | **MASIH TERBUKA** — praktik umum, tanpa sitasi |
| Sumber formal UI verification | H §8.2 | **MASIH TERBUKA** — idem |
| Penjelasan tuntas Codex | R §5 | **MASIH TERBUKA** — butuh baca trajektori mentah |
| Flint per-trial | U §5 | **MASIH TERBUKA** — hanya agregat tersedia |

---

## 5. Kesimpulan audit

Dari 10 GAP yang dideklarasikan:
- **3 tertutup** dalam paket ini dan paket T/U sebelumnya
- **1 direklasifikasi** (V2EX: bukan gagal, memang tidak relevan)
- **6 masih terbuka**, semuanya butuh data yang tidak tersedia atau usaha yang berbeda jenis

**Tidak ada GAP yang bisa saya tutup hanya dengan menulis lebih banyak** — sisanya butuh data baru (trajektori mentah, akses Reddit) atau sumber yang belum ada.

---

## 6. Sumber

1. `raw/hlb-index.json` — agregat 9 harness, termasuk `model_s_per_trial`, `agent_s_per_trial`, `pass_all3`, `pass_mean3`, `pass_any3`. `[READ]`
2. Paket L §7 — GAP yang ditutup. `[internal]`
3. Paket M, O — penggunaan `macro` yang dikoreksi. `[internal]`
4. Paket G §4.1 — τ-bench pass^k. `[internal]`
