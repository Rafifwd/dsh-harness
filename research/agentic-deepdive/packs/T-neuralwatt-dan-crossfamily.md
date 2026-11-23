# Paket T — Dua GAP Besar Ditutup: Neuralwatt Primer + Studi Review Lintas-Keluarga

> Ditulis 8 November 2026. Menutup dua `[GAP]` yang berdiri sejak paket D dan H:
> 1. **Laporan primer Neuralwatt** — sebelumnya hanya lewat ringkasan Letort. Sekarang dibaca langsung, dan isinya **jauh lebih kaya**.
> 2. **Studi review lintas-keluarga** — sebelumnya "tidak ditemukan". Sekarang ada studi **preregistered** 183 sesi, dan hasilnya **membantah praktik yang saya dokumentasikan di paket E**.

---

## Bagian 1 — Neuralwatt: angka primer dan penyebab per-harness

Sumber: https://neuralwatt.com/news/why-harnesses-matter-for-energy-efficiency — Chad Gibson (Co-founder & CEO), Neuralwatt. `[READ]`

### 1.1 Metodologi yang akhirnya jelas

Sebelumnya kita hanya tahu "1,6%–11,1% uncached". Sekarang metodenya:

| Atribut | Nilai |
|---|---|
| Jendela data produksi | **8 Sep – 7 Okt 2026** (30 hari) |
| Klien | "ratusan"; OpenCode dipakai **1 dari 4 pelanggan** |
| Lab replay | 4 agen open source: **OpenCode 1.18.34, Pi 1.0.4, omp 18.6.3, Kilo Code 7.8.3** (+ OpenCode 2.0.29) |
| Model | DeepSeek V4.1 Flash & GLM-5.3 |
| Skenario | plan → build → ganti effort → spawn sub-agent → idle → restart → connect/disconnect MCP → add skill → compact |
| Request dianalisis | **539 request lanjutan** |

### 1.2 Angka produksi (bukan lagi lewat perantara)

- **1,6%** uncached: `deepseek-harness` (terbaik)
- **11,1%** uncached: aplikasi Node.js (terburuk)
- **92% vs 97% cached = 2,7x prefill** (dikonfirmasi langsung)
- **Cache miss ≈ 2x energi**; pada GLM-5.3 lebih dekat **2,5x**
- **>128k token**: ~3 dari 1000 turn membaca ulang >50% prompt; itu menyumbang **75%** dari semua token re-read pada kedalaman itu; rata-rata **230k token** per kejadian; satu kejadian ≈ **600 turn normal**

### 1.3 ⚠ KOREKSI PENTING pada paket D

Paket D §3.4 mengutip dari Letort: *"1,6–3% uncached = klien sehat"* dan *"3% sebagai alarm"*.

**Primer Neuralwatt memakai ambang berbeda**: yang mereka laporkan sebagai metrik lebih bersih adalah **frekuensi break per turn**:

> "A cleaner measure of the harness is how often a turn breaks the cache: about **1 turn in 100** for deepseek-harness, against about **3 in 100** for OpenCode and Pi."

Jadi:
- `deepseek-harness`: **1%** turn memutus cache
- `OpenCode` & `Pi`: **3%** turn memutus cache

Dan Neuralwatt **secara eksplisit memperingatkan** bahwa hit rate dipengaruhi beban kerja, bukan hanya harness:

> "Hit rate also depends on the workload, not only the harness. Longer sessions score higher, because each turn's new text is a smaller share of the prompt, and **about half of deepseek-harness's lead comes from users who run very long sessions**."

**Ini membatalkan sebagian interpretasi paket D**: keunggulan `deepseek-harness` **50% berasal dari komposisi pengguna**, bukan murni desain harness. Angka 1,6% tidak bisa dikutip sebagai "prestasi harness".

### 1.4 Penyebab spesifik per harness — ini yang paling berharga

Neuralwatt menelusuri **setiap** break ke perubahan konkret. `[READ]`

**OpenCode 1.x — plan-mode reminder**
> "Once you've used plan mode, OpenCode attaches a reminder ('Your operational mode has changed from plan to build') to each new user message. It **removes that reminder from the message on the following turn**. Every turn then re-reads the whole previous turn, including its tool calls and results. In our short sessions, that was **330 to 2,340 tokens a turn**."

OpenCode 2.x memperbaikinya dengan menyimpan reminder di pesannya sendiri.

**omp — pruning file yang dibaca ulang**
> "When a file is read a second time, omp replaces the earlier copy in history with `[Superseded by a newer read of this file]`. In our run, **that one edit landed 62% of the way into the prompt, forcing a re-read of 5,846 of 15,520 tokens**."

Ini **konfirmasi langsung** atas laporan HN yang dikutip paket D ("collapsing a file's history ke satu versi memotong hit ke ~50%"). Sekarang ada angka persisnya: **5.846 dari 15.520 token = 37,7% prompt dibaca ulang karena satu edit**.

Bisa dimatikan: `compaction.supersedeReads: false`, `compaction.dropUseless: false`.

**MCP connect/disconnect**
> "OpenCode 1.x and Kilo Code **insert new tools in alphabetical order, in the middle of the tool list**... On GLM-5.3, the tool list is rendered **before the system prompt**, so the change lands very early: **about 1,300 tokens in** for OpenCode 1.x."

OpenCode 2.x: hanya menambahkan catatan (pure append). Pi: menambah tool **dan** mengedit system prompt. omp: menambahkan section ke system message.

**Tanggal berubah**
> "OpenCode 1.x and Kilo Code put today's date in the system prompt, **about 2,000 tokens in**. OpenCode 2.x keeps the session's original date and appends a note when the date changes. omp puts it in the first user message. **Pi doesn't send a date.**"

**Compaction**
> "Pi keeps the last ~20k tokens word for word but **rewrites the summary near the beginning**. The prompt hardly shrinks, and most of it gets re-read anyway. With the same 40k-token window, **OpenCode 2.x compacted three times and re-read 67,850 tokens in total. 1.x compacted once and re-read 29,776.**"

### 1.5 Statistik agregat yang paling berguna

> "Of 539 requests that followed an earlier one in the same conversation, **88% were pure appends**... The other 65 broke the cache. **Every break came from the harness changing something it had already sent; none came from our chat templates.** Idle time caused no breaks in any of the four. Neither did restarting the harness and resuming the session, or using sub-agents."

> "Changing the tool list or effort level makes a cache break **more than 20 times as likely** and costs, on average, about **40% of the previous prompt**. Tool-list changes happen on about **0.5% of turns, yet account for 19% of all re-read tokens**."

**Tabel ringkas penyebab:**

| Penyebab | Frekuensi | Dampak |
|---|---|---|
| Perubahan tool list | 0,5% turn | **19% dari semua re-read token** |
| Perubahan effort | jarang | break 20x lebih mungkin |
| Tidak ada perubahan terlihat | — | 2,8% turn tetap break |
| Ada perubahan terlihat | — | **61–67%** turn break |
| Idle / restart / subagent | — | **0% break** |

Ini **membantalkan** dugaan di paket D bahwa subagent dan idle menyebabkan break. Primer Neuralwatt menyatakan keduanya **tidak** menyebabkan break di lab mereka.

---

## Bagian 2 — Review lintas-keluarga: praktik yang saya dokumentasikan GUGUR

Sumber: Jacob Stephens, "Fresh Eyes Beat a Second Family: A Preregistered Replay Study of Cross-Family AI Code Review in an Unattended Coding Pipeline", 12 Okt 2026, 12 halaman. https://stephens.page/blog/fresh-eyes-beat-a-second-family/paper/fresh-eyes-beat-a-second-family.pdf `[READ]`

### 2.1 Mengapa ini penting

Paket E §5.5 dan paket H §8.1 menyajikan **review lintas-keluarga** sebagai praktik yang dianjurkan, dengan argumen *self-preference bias*. Paket E bahkan sempat memuat klaim "meningkatkan deteksi bug hingga 35%" yang sudah saya tolak sebagai `[UNVERIFIED]`.

**Sekarang ada studi preregistered yang menguji klaim itu secara langsung, dan hasilnya: praktik ini gagal di 3 dari 4 checkpoint.**

### 2.2 Desain

| Atribut | Nilai |
|---|---|
| Sistem | `thirdshift` — pipeline yang mengubah GitHub issue jadi PR self-merging |
| Replay | **183 review historis** dengan bug escaped yang sudah diketahui |
| Isolasi | tiap sesi di repo terpisah, dipotong pada commit yang di-review |
| Kontrol | **setiap arm lintas-keluarga dipasangkan dengan sesi baru model yang sama** |
| Preregistrasi | semua bar pass/fail ditetapkan **sebelum** skrip replay ada (33 pertanyaan desain terekam) |
| Total sesi | 183 + 24 follow-up |

**Kontrol "fresh same-model session" adalah kuncinya.** Studi ini memisahkan dua hal yang biasanya tercampur:
1. Efek **beda keluarga model**
2. Efek **sesi baru yang tidak menyaksikan kode ditulis**

### 2.3 Hasil — empat checkpoint

| Checkpoint | Hasil | Bar |
|---|---|---|
| **RQ1** (dalam Run) | Codex menangkap **1 dari 6** bug timing yang lolos; fresh Claude Opus 5.5 **juga menangkap 1**. Arah sebaliknya: Claude **0 dari 3** | gagal |
| **RQ2** (plan check) | Lolos **hanya** dengan Claude di effort maksimum sebagai checker | sebagian |
| **RQ3** (second look setelah Spec review) | **Berhasil**: menemukan bug nyata di >separuh dari 30 fitur — **Codex 16, fresh Claude 19**, bar 6, temuan **largely disjoint** | **berhasil** |
| **RQ4** (Spec review ke keluarga lain) | **22 vs 23** dari 30 fitur — memindahkan review ke keluarga lain **kehilangan** tangkapan | gagal |

### 2.4 Kesimpulan penulis

> "We conclude that the gain usually attributed to model diversity is **mostly the gain of an independent second look, which a fresh same-model session provides**, and that **where the second look is placed matters more than who takes it**."

Dan temuan tambahan yang lebih penting secara operasional:

> "We also find that the pipeline's original reviews had raised **2 of the 6 escaped bugs** and that the **authoring agent declined both**, which points at **acting on findings, not finding them**, as a lever of similar size."

### 2.5 Implikasi langsung untuk harness

Ini mengubah tiga hal yang sebelumnya saya tulis sebagai praktik baik:

| Praktik lama (paket E, H) | Revisi |
|---|---|
| "Reviewer harus beda keluarga model" | **Tidak didukung bukti.** Yang bekerja adalah **sesi baru** — bisa model yang sama. |
| "Lintas-keluarga memutus bias korelasi" | **Argumen teoretis yang gagal diuji.** Self-preference bias ada (Zheng et al.), tapi tidak otomatis berarti review lintas-keluarga menemukan lebih banyak bug **nyata di kode**. |
| "Verification theater adalah masalah" | **Diperkuat, dengan mekanisme baru**: masalahnya bukan sekadar verifikasi palsu, tapi **agen penulis menolak temuan reviewer**. 1.152 temuan ditolak dari 199 PR; hanya 12 yang dieskalasi ke manusia. |

### 2.6 Angka yang mengubah gambaran

> "authors declined **1.152 review findings** across **199 merged pull requests**, and only **12** of those declines deferred the decision to a human or a later issue."

> "**209 architecture re-views rated their own preferred plan 'Strong' 98% of the time**, publishing **202 plans that nobody else checked**."

Ini adalah bukti kuantitatif paling kuat untuk **verification theater** yang ada di korpus ini — dan lebih spesifik dari yang saya tulis di paket H.

### 2.7 Anti-hipotesis terhadap studi ini sendiri

Supaya tidak mengulang kesalahan yang sama (menerima temuan karena cocok dengan intuisi):

- **Satu sistem, satu penulis, tidak di-peer-review.** `thirdshift` adalah sistem penulis sendiri.
- **n kecil di RQ1**: 6 bug timing, 3 bug arah sebaliknya. Terlalu kecil untuk menyimpulkan arah.
- **Preregistrasi adalah kekuatan**, tapi bar yang ditetapkan sendiri bisa saja terlalu longgar atau terlalu ketat.
- **RQ3 justru menunjukkan second look bekerja** — jadi studi ini **tidak** menyimpulkan "review kedua tidak berguna", melainkan "**penempatannya** lebih penting dari **siapa**".

**Yang bisa diklaim**: pada sistem ini, dengan 183 replay, review lintas-keluarga **tidak mengalahkan** sesi baru model yang sama. Itu bukan bukti universal, tapi **jauh lebih kuat** dari argumen teoretis yang sebelumnya saya dokumentasikan.

---

## 3. Dampak pada paket lain

| Paket | Perubahan |
|---|---|
| **D** §3.4 | Ambang "1,6–3% sehat" adalah interpretasi Letort, bukan Neuralwatt. Primer memakai **break per turn** (1% vs 3%). Dan **50% keunggulan deepseek-harness berasal dari komposisi pengguna**. |
| **D** §4.2 | Subagent & idle **tidak** menyebabkan break — dikonfirmasi primer. Yang menyebabkan: plan-mode reminder, pruning file, MCP tool insert, tanggal, compaction. |
| **E** §5.5 | Review lintas-keluarga **GUGUR** sebagai praktik berbasis bukti. |
| **H** §8.1 | Sama. Ditambah bukti kuantitatif verification theater (1.152 temuan ditolak). |

---

## 4. Sumber

1. Chad Gibson (Neuralwatt) — "Why harnesses matter for energy efficiency". https://neuralwatt.com/news/why-harnesses-matter-for-energy-efficiency → `raw/neuralwatt-primary.md` `[READ]`
2. Jacob Stephens — "Fresh Eyes Beat a Second Family". 12 Okt 2026. https://stephens.page/blog/fresh-eyes-beat-a-second-family/paper/fresh-eyes-beat-a-second-family.pdf → `raw/crossfamily-review.md` `[READ]`
3. Zheng et al. — self-enhancement bias LLM-as-a-judge (dirujuk studi #2) `[VIA]`
4. Panickssery, Bowman, Feng — self-recognition correlates with self-preference (dirujuk studi #2) `[VIA]`

---

## 5. Gap tersisa

- Neuralwatt tidak mempublikasikan tabel lengkap per-klien (hanya chart + narasi). Angka per klien selain deepseek-harness/OpenCode/Pi tidak tersedia.
- Studi cross-family tidak diuji pada harness lain atau bahasa selain Python.
- Tidak ada studi yang menguji apakah **sesi baru model sama** lebih baik dari **reviewer dalam sesi yang sama** pada harness coding yang umum dipakai.
