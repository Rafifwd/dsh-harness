# Paket R — Selidik Codex: Mengapa Jatuh 33 Poin di DeepSWE?

> ## ⚠ PREMIS GUGUR — dikoreksi 8 November 2026
>
> Pertanyaan di judul paket ini ("mengapa Codex jatuh 33 poin") **tidak berlaku**. Uji pada DeepSeek-V4.1-Flash (paket S) menemukan Codex hanya jatuh **−1,4 pp** (77,2% → 75,8%), dan justru naik ke **peringkat 2** dari 9 di DeepSWE.
>
> Jadi penurunan 33 poin adalah **interaksi Codex × GLM-5.3-Flash**, bukan sifat Codex. Seluruh analisis di bawah tetap valid sebagai **deskripsi perilaku Codex pada GLM**, tapi premisnya harus dibaca ulang.

> Ditulis 8 November 2026. Menjawab GAP paket Q §8.4: *"Codex 33-poin jatuh belum dijelaskan."*

---

## Ringkasan

Codex adalah satu-satunya harness yang **bagus di Terminal-Bench (68,1%, peringkat 3)** tapi **buruk di DeepSWE (35,1%, peringkat 7)**. Selisih 33 poin — terbesar dari sembilan harness.

Setelah menelusuri data: **tidak ada penjelasan sederhana yang cocok**, dan **Codex tidak punya kelemahan unik** — ia gagal pada kategori task yang sama dengan openclaw dan opencode, hanya pada volume yang lebih besar.

Bukti terkuat: dari 41 task yang Codex selalu gagal, **tidak satu pun** yang gagal khusus untuk Codex. Semua harness punya angka "hanya saya yang gagal" = 2, dan itu dua task yang mustahil untuk siapa pun.

Jadi pertanyaan yang benar bukan "apa yang salah dengan Codex", melainkan **"mengapa 39 task yang bisa dikerjakan harness lain tidak bisa dikerjakan Codex"** — dan jawabannya belum ditemukan.

---

## 1. Apa yang BUKAN penyebabnya

### 1.1 Bukan masalah infrastruktur

`[COMPUTED]` dari 333 trial Codex di DeepSWE:

| | |
|---|---|
| `n_errors` = 0 | 321 trial (96,4%) |
| `n_errors` = 1 | 11 trial |
| `n_errors` = 3 | 1 trial |
| `efforts_sent` = high | **333/333** |

**Hampir tidak ada error.** Effort terkirim konsisten di semua trial. Jadi bukan masalah meter, bukan masalah routing effort.

### 1.2 Bukan kehabisan langkah

Median panggilan: **pass 78** vs **fail 89**. Selisih hanya +11.

Kalau Codex gagal karena kehabisan langkah, trial gagal seharusnya punya panggilan jauh lebih banyak. +11 tidak cukup — bandingkan opencode (+/-31) atau mini-swe-agent (+11, sama).

**Dan yang lebih penting**: di Terminal-Bench, median panggilan Codex hanya **25** (p90 = 92). Di DeepSWE median **85** (p90 = 159). Jadi DeepSWE memang menuntut trajektori 3,4x lebih panjang — tapi Codex tidak "mentok" di batas; ia berhenti sendiri.

### 1.3 Bukan pola umum "trajektori panjang = gagal"

`[COMPUTED]` — median panggilan PASS vs FAIL per harness di DeepSWE:

| Harness | calls PASS | calls FAIL | selisih |
|---|---|---|---|
| claude-code | 73 | 72 | −1 |
| hermes | 71 | 65 | −6 |
| kimi-code | 82 | 72 | −10 |
| **codex** | **78** | **89** | **+11** |
| mini-swe-agent | 99 | 110 | +11 |
| openclaw | 141 | 150 | +9 |
| **opencode** | **180** | **149** | **−31** |
| pi | 75 | 69 | −6 |
| qwen-code | 60 | 60 | 0 |

Codex (+11) sama dengan mini-swe-agent (+11). **Kalau trajektori panjang adalah penyebabnya, mini-swe-agent juga harus jatuh 33 poin — tapi tidak** (67,0% → 62,2%, hanya −4,9).

---

## 2. Apa yang MUNGKIN penyebabnya

### 2.1 Codex gagal secara sistematis pada subset task

`[COMPUTED]` — konsistensi per task di DeepSWE (111 task, 3 attempt):

| Harness | always pass | always fail | mixed | konsistensi |
|---|---|---|---|---|
| pi | **44** | 23 | 44 | **60,4%** |
| kimi-code | 47 | 17 | 47 | 57,7% |
| hermes | 41 | 21 | 49 | 55,9% |
| claude-code | 41 | 20 | 50 | 55,0% |
| opencode | 15 | **46** | 50 | 55,0% |
| qwen-code | 36 | 24 | 51 | 54,1% |
| mini-swe-agent | 38 | 17 | 56 | 49,5% |
| **codex** | **11** | **41** | 59 | **46,8%** |
| openclaw | 11 | **40** | 60 | **45,9%** |

**Codex hanya "selalu pass" pada 11 task** — sama dengan openclaw (11), dan jauh di bawah pi (44) atau kimi-code (47).

Dan **"selalu fail" pada 41 task** — hampir sama dengan openclaw (40) dan opencode (46).

Artinya: **Codex gagal pada ~41 task yang bahkan tidak bisa ia sentuh**, sementara harness lain bisa. Ini bukan degradasi merata — ini **kegagalan kategori**.

### 2.2 Bandingkan dengan Terminal-Bench

Di Terminal-Bench, Codex 68,1% dengan hanya **25 panggilan median**. Ia menyelesaikan task dengan cepat dan benar.

Di DeepSWE, 85 panggilan median dan 35,1%.

**Hipotesis yang paling masuk akal**: Codex efektif untuk task yang **bisa diselesaikan dalam <50 panggilan**, dan gagal pada task yang menuntut eksplorasi panjang. Tapi ini harus diuji — lihat §3.

### 2.3 Faktor deviasi yang diketahui

Dari registry (paket J §1.6), Codex di setup ini berjalan dengan:
- `web_search` **dimatikan**
- `multi_agent` **dimatikan**
- Lewat bridge `responses.js` (router menolak body >100 KB)
- Compaction lokal dengan prompt sendiri

**DeepSWE adalah benchmark SWE yang mungkin membutuhkan web search** untuk beberapa task (mencari dokumentasi library, API reference). Tanpa web search, task-task itu mustahil.

**Ini hipotesis yang paling bisa diuji**: kalau 41 task "selalu fail" Codex adalah task yang membutuhkan pengetahuan eksternal, maka harness lain yang punya web search bisa menyelesaikannya.

---

## 3. Uji cepat: apakah kegagalan terkonsentrasi pada task tertentu?

`[COMPUTED]` — berapa harness lain yang berhasil pada task yang Codex selalu gagal?

**Uji ini SUDAH DILAKUKAN** (lihat §3.2 di bawah).

---

## 3.2 Hasil join per-task

`[COMPUTED]` — 111 task × 9 harness, join pada nama task.

### Tingkat kesulitan task

| Berapa harness berhasil | Jumlah task |
|---|---|
| 9/9 | 34 |
| 8/9 | 19 |
| 7/9 | 20 |
| 6/9 | 12 |
| 5/9 | 8 |
| 4/9 | 5 |
| 3/9 | 3 |
| 2/9 | 3 |
| 1/9 | 5 |
| **0/9** | **2** |

**Hanya 2 dari 111 task yang mustahil untuk semua harness.** 109 task bisa dikerjakan setidaknya satu harness.

### Analisis always-fail per harness

| Harness | always-fail | "hanya saya yang gagal" | "≥6 harness lain berhasil" |
|---|---|---|---|
| **codex** | **41** | **2** | **22** |
| openclaw | 40 | 2 | 20 |
| opencode | 46 | 2 | 25 |
| pi | 23 | 2 | 6 |
| kimi-code | 17 | 2 | 2 |

### Kesimpulan join

1. **Codex tidak punya kelemahan unik.** Kolom "hanya saya yang gagal" = **2** untuk **semua** harness — itu dua task mustahil tadi. Artinya: **tidak ada satu pun task yang Codex gagal sendirian.**

2. **Codex berpola sama dengan openclaw dan opencode.** Ketiganya gagal pada ~20–25 task yang ≥6 harness lain bisa selesaikan. Jadi kegagalan Codex adalah **kegagalan kategori task**, bukan kelemahan spesifik Codex.

3. **Perbedaannya di volume, bukan jenis.** Codex 41 always-fail vs pi 23 vs kimi-code 17. Spektrum, bukan dikotomi.

4. **Contoh task yang Codex gagal padahal ≥6 lain berhasil**: `kombu-virtual-queue-dead-lettering`, `python-statemachine-state-data-scoping`, `mnamer-daemon-watch-lifecycle`, `go-git-worktree-merge-conflicts`, `pwntools-tube-multiplexing`.

   Pola nama task: banyak yang **Python/Go, library-spesifik, dan butuh pemahaman API pihak ketiga**. Ini **konsisten dengan hipotesis web_search dimatikan** — tapi tidak membuktikannya, karena pi dan kimi-code juga tanpa web search (menurut registry, semua harness lewat router yang sama).

### 3.3 Yang masih belum terjawab

Kalau semua harness berjalan dengan pembatas yang sama, mengapa Codex gagal pada 22 task yang ≥6 harness lain selesaikan?

Kandidat yang belum diuji:
- Perbedaan **format tool call** Codex yang ditranslasikan lewat bridge `responses.js`
- Perbedaan strategi **patch/diff** (Codex memakai apply_patch; lain memakai str_replace/edit)
- Perbedaan **compaction** (Codex punya `/responses/compact` lokal)
- Perbedaan **prompt**

Membedakan ini memerlukan pembacaan trajektori (`codex*.txt` tersedia di bucket per trial). `[GAP]`

---

## 4. Yang bisa disimpulkan dengan aman

### 4.1 Codex di dataset ini bukan Codex yang sebenarnya

Dua pembatas diketahui:
1. `web_search` dan `multi_agent` dimatikan (registry).
2. Angka GLM low (26,7%) vs GLM high (35,1%) vs DeepSeek low (63,4%) berbeda drastis — menunjukkan sensitivitas tinggi terhadap konfigurasi dan model.

**Jangan mengutip angka Codex dari dataset ini sebagai performa Codex.** Ini sudah dicatat di README §6b dan paket P.

### 4.2 Yang tetap menarik secara metodologis

Terlepas dari penyebabnya, Codex adalah **contoh terbaik bahwa peringkat harness bergantung benchmark**:

| | Terminal-Bench | DeepSWE |
|---|---|---|
| Codex rank | **3** dari 9 | **7** dari 9 |
| Codex pass | 68,1% | 35,1% |

Kalau seseorang hanya melihat Terminal-Bench, ia akan menyimpulkan "Codex hampir sebaik pi". Kalau hanya melihat DeepSWE, "Codex hampir seburuk openclaw". **Keduanya benar pada benchmark masing-masing.**

### 4.3 Implikasi untuk Harness Leaderboard

Papan Niklaus memakai **macro average** atas kedua benchmark. Untuk Codex, itu berarti (68,1 + 35,1)/2 ≈ 51,6% — angka yang **tidak menggambarkan performa di benchmark mana pun**. Ia menyembunyikan polarisasi ekstrem.

**Rekomendasi**: kalau memakai papan itu untuk memilih harness, lihat **skor per-benchmark**, bukan agregat. Ini berlaku untuk semua harness, tapi paling kritis untuk Codex.

---

## 5. Gap yang harus ditutup untuk menjawab tuntas

1. **Join per-task lintas harness** — untuk melihat apakah 41 always-fail Codex adalah task yang juga gagal di harness lain.
2. **Klasifikasi task** — apakah 41 task itu membutuhkan web search?
3. **Uji Codex dengan web_search aktif** — tidak bisa dilakukan di setup ini (router membatasi), tapi bisa di setup lain.
4. **Analisis trajektori Codex** — file `codex*.txt` ada di bucket per trial; belum dibaca.
5. **Codex di effort low di Terminal-Bench** — belum diambil.

---

## 6. Sumber

1. `raw/meter/high-ds-trials.jsonl` — 333 trial Codex DeepSWE. `[READ]`
2. `raw/meter/tb-trials.jsonl` — 251 trial Codex Terminal-Bench. `[READ]`
3. Paket Q §3.1 — angka delta `[internal]`
4. Paket J §1.6 — deviasi Codex (web_search & multi_agent off) `[internal]`
5. Paket P §5 — Codex 63,4% di DeepSeek `[internal]`

---

## 7. Catatan kejujuran

Saya tidak bisa menjawab pertanyaan di judul paket ini dengan tuntas. Yang saya bisa lakukan adalah **membatalkan tiga penjelasan yang tampak masuk akal** (infrastruktur, kehabisan langkah, trajektori panjang) dan **mempersempit ke satu hipotesis** (kegagalan sistematis pada subset task, kemungkinan terkait web_search).

Itu kemajuan, tapi bukan jawaban. Menyajikannya seolah jawaban akan melanggar aturan korpus ini sendiri.
