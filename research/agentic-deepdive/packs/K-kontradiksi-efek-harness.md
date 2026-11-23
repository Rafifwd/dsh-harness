# Paket K — Dua Studi yang Saling Membantah: Apakah Efek Harness Nyata?

> Ditulis 7 November 2026. Ini adalah **kontradiksi paling penting** di seluruh kompendium, karena keduanya mengukur hal yang sama dengan metodologi yang sama-sama ketat, dan sampai pada kesimpulan yang bertentangan.

---

## 1. Mengapa ini penting

Sepanjang kompendium ini, tesis #1 adalah *"harness adalah variabel performa kelas satu"*. Tesis itu dibangun dari:
- SWE-agent ACI (2,7% → 18%, model sama) `[READ]`
- Harness-Bench (5.194 trajektori, variasi substansial) `[READ]`
- Synopticon (median 15,6 pp, maks 48 pp) `[VIA — belum terverifikasi]`

Sekarang ada **dua studi 2026 yang jauh lebih ketat**, dan keduanya **tidak sepakat**:

| | **Harness Leaderboard** (Niklaus) | **What Does a Harness Buy?** (Liu & Han) |
|---|---|---|
| arXiv | — (HF Space + blog) | **2610.04433** |
| Tanggal | 5–6 Nov 2026 | Okt 2026 |
| Trial | **28.849** | tidak disebut di abstrak |
| Biaya | $4.746 | — |
| Model | 3 open (GLM-5.3-Flash, DeepSeek-V4.1-Flash, Flint) | **5 model** |
| Harness | **9** | **3** (Claude Code, mini-SWE-agent, OpenCode) |
| Benchmark | Terminal-Bench 2.1 + DeepSWE v1.1 | **SWE-bench Verified** |
| Percobaan/task | 3 | rerun untuk kalibrasi noise |
| **Temuan inti** | selisih **24 poin**; harness swap mengubah **29,1%** task vs **23,4%** rerun | pada 447 task: **Claude Code dan mini-SWE-agent setara dalam 5 poin**; pada subset 45 task: swap mengubah **13%**, rerun juga **13%** |

**Perhatikan**: keduanya memakai **Claude Code** dan **mini-SWE-agent**. Keduanya membandingkan harness swap vs rerun. Hasilnya berlawanan.

---

## 2. Studi A: Harness Leaderboard (Niklaus)

Sumber: https://x.com/joelniklaus/status/2118373808692437403 · https://huggingface.co/spaces/joelniklaus/harness-leaderboard `[READ]`

### Klaim

> "averaged over three open models, that choice moves the score by **24 points**: from 27.3% for OpenClaw to 51.4% for mini-swe-agent... Swapping the harness changes the outcome of **29.1% of tasks, against 23.4% for a rerun**." `[READ]`

### Kekuatan metodologis

- Versi harness **terpin** (bukan latest)
- **Reasoning effort ditegakkan lewat proxy metering** pada setiap call
- **95% CI** + **paired bootstrap** untuk menandai seri
- **3 percobaan** per task
- Trajektori publik
- Deviasi per harness didokumentasikan

### Kelemahan yang bisa dikritik

- Hanya **3 model open**, bukan model frontier proprietary
- Dua benchmark agentic (Terminal-Bench, DeepSWE) — **bukan SWE-bench Verified**
- Rentang harness sangat lebar: dari `mini-swe-agent` (bash-only) ke `openclaw`. Sebagian selisih mungkin berasal dari **satu harness yang buruk**, bukan dari "harness pada umumnya"
- Angka biaya tidak konsisten antara tweet dan blog (OpenCode $3,35 vs $0,829) — lihat paket J §1.4 `[AMBIGU]`

---

## 3. Studi B: Liu & Han, "What Does a Harness Buy? Tokens, Mostly"

Sumber: https://arxiv.org/abs/2610.04433 · kode: https://github.com/YangzeLiu/what-does-a-harness-buy `[READ]` (abstrak, 22 halaman)

**Judulnya sendiri sudah merupakan tesis**: yang dibeli harness terutama adalah **token**, bukan akurasi.

### Klaim 1: harness terberat dan teringan setara

> "We run five models through three production harnesses, Claude Code, mini-SWE-agent, and OpenCode, on SWE-bench Verified, and rerun the same configurations to calibrate how much a score moves when nothing changes but the run. **On 447 tasks and the two models we ran there, Claude Code and mini-SWE-agent, the heaviest and the lightest harness, are equivalent within five points.**" `[READ]`

Ini **berlawanan langsung** dengan narasi "harness menentukan segalanya". Harness paling berat (Claude Code) dan paling ringan (mini-SWE-agent) **setara** pada sampel besar.

### Klaim 2: harness swap = noise

> "On a 45-task hard subset and five models, **swapping the harness flips as many tasks as rerunning the same harness, 13% in both cases**, and **the tasks a harness wins in one run are not the tasks it wins in the next**." `[READ]`

Ini adalah temuan yang menghancurkan: kalau task yang dimenangkan harness A di run 1 bukan yang dimenangkan di run 2, maka "harness A lebih baik dari B" **tidak stabil secara individual** — hanya agregat yang bisa dibicarakan, dan agregatnya kecil.

**Bandingkan dengan Niklaus**: 29,1% vs 23,4%. Liu & Han: 13% vs 13%. Perbedaan **5,7 poin** (Niklaus) vs **0 poin** (Liu & Han).

### Klaim 3: satu-satunya efek yang melampaui noise adalah kerugian

> "The one harness effect that clears the noise is **a loss, not a gain**: OpenCode trails by up to 9 points on the large pool, and on one model **half of that gap sits in runs its output cap cut short**." `[READ]`

Ini penting dua kali:
1. Konfirmasi independen bahwa **OpenCode** adalah harness yang lemah (Niklaus juga menempatkannya terakhir).
2. Tapi sebagian kelemahannya **bukan soal desain harness** — melainkan **output cap** yang memotong run. Artinya: kegagalan konfigurasi, bukan kegagalan arsitektur.

### Klaim 4 (PALING PENTING UNTUK KOMPENDIUM INI): yang ditentukan harness adalah **tagihan**

> "What the harness does decide is **the bill**. With the same model, the same tasks, and one price list, **cost per task differs by up to 3x across harnesses**. The gap is set at the first call, by the **preamble of system prompt and tool schemas** each harness sends with every step, and scaled by the number of steps; per-step growth and per-call tool output differ far less."

> "**The provider's price for cached input scales the bill and does not reorder it.**" `[READ]`

Dua kalimat terakhir adalah temuan yang **mengintegrasikan seluruh kompendium**:

1. **Biaya ditentukan di call pertama** oleh **preamble = system prompt + tool schemas**. Ini persis "static prefix" yang dibahas di paket D dan D2. Biaya = preamble × jumlah langkah.
2. **Pertumbuhan per-langkah dan output tool per-call jauh lebih sedikit berpengaruh** — jadi optimasi konteks ala "kurangi tool result" dampaknya kecil dibanding **memperkecil preamble**.
3. **Harga cache input menskalakan tagihan tapi TIDAK mengubah urutan antar harness.** Artinya: prompt caching membuat semua harness lebih murah secara proporsional, tapi **tidak** menyelamatkan harness yang preamble-nya besar.

**Implikasi yang bertentangan dengan paket D**: paket D menempatkan cache hit rate sebagai pengungkit biaya utama (mengikuti Manus). Liu & Han menunjukkan bahwa pada perbandingan antar-harness, **ukuran preamble** lebih menentukan daripada efisiensi cache. Keduanya bisa benar: cache menentukan biaya **di dalam** satu harness sepanjang sesi; preamble menentukan biaya **antar** harness.

### Klaim 5: resolusi yang dibutuhkan untuk klaim harness

> "The rerun data also give the resolution a harness comparison needs: at the discordance we observe, **45 tasks catch a 13-point gap only half the time and no gap with 80% power, and 447 tasks resolve 5 points**, still coarser than the gains many harness changes claim." `[READ]`

Ini adalah kritik metodologis terhadap **seluruh genre** benchmark harness: banyak klaim "harness X meningkat N poin" berada **di bawah resolusi** benchmark yang dipakai.

---

## 4. Bagaimana keduanya bisa sama-sama benar

Empat penjelasan yang mungkin, tidak ada yang bisa dipilih tanpa data tambahan:

### Hipotesis 1: Benchmark berbeda, efek berbeda

- Niklaus: **Terminal-Bench 2.1 + DeepSWE** — tugas terminal dan SWE agentic panjang.
- Liu & Han: **SWE-bench Verified** — patch repo Python, verifikasi test.
- Mungkin efek harness besar pada tugas **terminal/agentic panjang** (di mana perbedaan loop, tool, dan recovery sangat terasa) tapi kecil pada **SWE-bench** (di mana semua harness pada akhirnya menjalankan test yang sama).

**Bukti pendukung**: Kim et al. (paket E) juga menemukan efek arsitektur sangat bergantung task (+80,8% di satu, −70,0% di lain).

### Hipotesis 2: Rentang harness berbeda

- Niklaus menyertakan **openclaw** (27,3%) — jauh di bawah semua yang lain. Kehadiran satu outlier buruk **memperbesar** rentang 24 poin.
- Liu & Han hanya memakai **tiga harness yang semuanya matang** (Claude Code, mini-SWE-agent, OpenCode). Tanpa outlier, selisihnya kecil.
- **Prediksi yang bisa diuji**: kalau openclaw dikeluarkan dari papan Niklaus, apakah selisihnya menyusut ke ~5 poin seperti Liu & Han? Data trajektori publik memungkinkan ini diuji.

### Hipotesis 3: Model frontier vs open

- Niklaus: 3 model **open** (GLM, DeepSeek, Flint).
- Liu & Han: 5 model (tidak dispesifikkan di abstrak).
- Mungkin **model open lebih sensitif terhadap harness** karena mereka kurang terlatih untuk format tool tertentu — sementara model frontier sudah dilatih pada banyak format.
- **Bukti pendukung**: Gao et al. (paket E) — manfaat MAS menyusut seiring model makin kuat. Analoginya: efek harness menyusut seiring model makin kuat. Dan tweet @johntigue (paket J §4.1): *"coding models were gimpy, needing crutches in the harness but no more after many months of RL training."*

### Hipotesis 4: Definisi "efek harness" berbeda

- Niklaus mengukur **skor agregat** (resolve rate).
- Liu & Han mengukur **per-task discordance** (task mana yang berubah).
- Keduanya bisa benar: skor agregat bisa berbeda 24 poin **sementara** discordance per-task hanya 13%. Perbedaan 24 poin dan 13% mengukur hal berbeda (selisih antara dua ujung distribusi vs fraksi task yang berubah).

**Catatan**: ini kelemahan pembacaan saya, bukan kelemahan paper. Angka 24 poin (OpenClaw→mini-swe-agent) dan 29,1% discordance adalah dua statistik berbeda dari dataset yang sama.

---

## 5. Yang tidak dibantah oleh Liu & Han

Penting untuk tidak melebih-lebihkan bantahan ini:

1. **SWE-agent ACI (2,7% → 18%)** tetap valid — itu perubahan **antarmuka** (ACI), bukan sekadar "harness A vs B". Model yang sama, tapi kemampuan edit/navigasi berubah drastis. `[READ]`
2. **Harness-Bench** tetap valid sebagai kritik metodologis: benchmark yang menahan harness tetap tidak bisa menjawab pertanyaan ini. `[READ]`
3. **Tesis biaya** justru **diperkuat**: "cost per task differs by up to 3x" adalah efek harness yang **nyata dan besar**. Hanya **akurasi**-nya yang diperdebatkan.

**Rumusan yang lebih akurat untuk README**: *harness terutama menentukan **biaya**, dan **kadang** menentukan akurasi — bergantung pada benchmark, rentang harness, dan kekuatan model.*

---

## 6. Revisi terhadap README

Kontradiksi baru ini harus masuk sebagai **Kontradiksi 12**, dan tesis #1 di README perlu **dilunakkan**.

**Tesis #1 versi lama**: "Harness adalah variabel performa kelas satu."

**Tesis #1 versi yang lebih akurat**:
> Harness adalah **variabel biaya kelas satu** (3x antar harness, terukur). Efeknya pada **akurasi** masih diperdebatkan: satu studi 28.849 trial menemukan 24 poin, studi lain pada SWE-bench Verified menemukan setara dalam 5 poin dan discordance harness = discordance rerun. Perbedaan paling mungkin berasal dari benchmark, rentang kualitas harness yang dibandingkan, dan kekuatan model.

---

## 7. Cara menyelesaikannya (usulan yang bisa dijalankan)

1. **Uji hipotesis outlier** pada data publik Niklaus: hitung ulang selisih tanpa `openclaw` dan tanpa `opencode`. Kalau menyusut ke ~5 poin, Hipotesis 2 menang.
2. **Jalankan Terminal-Bench 2.1 dengan tiga harness Liu & Han** (Claude Code, mini-SWE-agent, OpenCode) untuk melihat apakah efeknya kembali besar ketika benchmark diganti.
3. **Jalankan SWE-bench Verified dengan sembilan harness Niklaus** untuk melihat apakah efeknya hilang ketika benchmark diganti.
4. Kedua dataset punya trajektori publik — ini pekerjaan yang bisa dilakukan tanpa biaya inference baru, hanya analisis ulang.

---

## 8. Sumber

1. Joël Niklaus — Harness Leaderboard. Blog: https://huggingface.co/spaces/joelniklaus/harness-leaderboard (`docs/blog/post.md`) · tweet https://x.com/joelniklaus/status/2118373808692437403 · data `hlb/data/harnesses.json` `[READ]`
2. Yangze Liu, Han — "What Does a Harness Buy? Tokens, Mostly". arXiv **2610.04433**, 22 halaman. https://arxiv.org/abs/2610.04433 · kode https://github.com/YangzeLiu/what-does-a-harness-buy `[READ]` (abstrak)
3. Harness-Bench — arXiv 2605.27922 `[READ]`
4. SWE-agent ACI — arXiv 2405.15793 `[READ]`
5. Kim et al. — arXiv 2512.08296 `[READ]`
6. @johntigue — komentar tentang decoupling model/harness. 7 Nov 2026 `[X-READ]`

---

## 9. Gap

- Isi lengkap arXiv 2610.04433 (22 halaman) belum dibaca — hanya abstrak. Angka per-model, per-harness, dan analisis "preamble" belum diverifikasi ke tabel.
- Hipotesis 1–4 belum diuji; semuanya spekulasi yang bisa diuji dengan data publik.
- Tidak ada studi ketiga yang independen untuk memutuskan.
