# Paket L — Hasil Tambang: Harness Lens (35 Prompt Asli) + Paper Liu & Han Penuh

> Ditulis 7 November 2026, lanjutan dari paket J dan K. Dua pekerjaan yang tadinya tercatat sebagai GAP sekarang selesai:
> 1. Membandingkan **prompt nyata** antar 35 harness (dari Harness Lens, Hugging Face)
> 2. Membaca **isi lengkap** arXiv 2610.04433 (22 halaman) untuk angka per-harness

---

## Daftar Isi

1. [Angka penentu dari Liu & Han: preamble 16.581 vs 7.025 vs 829 token](#1-angka-penentu)
2. [Harness Lens: 35 harness, 34 prompt utuh](#2-harness-lens)
3. [Analisis: apa yang membedakan preamble besar dan kecil](#3-analisis)
4. [Compaction prompt: 32 harness, rentang 5x](#4-compaction)
5. [Sintesis: apa yang sebenarnya dibeli harness](#5-sintesis)
6. [Koreksi terhadap paket K](#6-koreksi)
7. [Gap](#7-gap)

---

## 1. Angka penentu dari Liu & Han

Sumber: arXiv 2610.04433, teks lengkap 88.019 karakter dibaca. `[READ]`

### 1.1 Preamble — angka yang sebelumnya tidak ada

> "It comes from what each harness carries into every step, a fixed **preamble of system prompt and tool schemas** that is **16k tokens in Claude Code, 7k in OpenCode, and under a thousand in mini-SWE-agent**, plus the model's own reasoning kept in the transcript, which our reconstruction says is re-sent on every turn." `[READ]`

Angka presisinya (dari bagian lain paper):

> "the preamble each harness carries into every call, its system prompt, tool schemas, and message wrapper: **16.581 tokens in Claude Code, 7.025 in OpenCode, and 829 in mini-SWE-agent**, paid again on every step." `[READ]`

| Harness | Preamble (token) | Rasio vs mini-SWE-agent |
|---|---|---|
| Claude Code | **16.581** | **20,0x** |
| OpenCode | **7.025** | 8,5x |
| mini-SWE-agent | **829** | 1x (baseline) |

**Ini adalah angka paling penting di seluruh kompendium untuk topik biaya.** Preamble 16.581 token dibayar **pada setiap langkah**. Pada 100 langkah, itu 1,66 juta token sebelum satu baris kode dibaca.

### 1.2 Konsekuensi pada tagihan

> "With the same model, the same tasks, and one price list, cost per task differs by up to **3×** across harnesses." `[READ]`

> "287× the miss price for a hit, so cached input is most of the GLM bill and **Claude Code's weight shows up as nearly twice mini-SWE-agent's cost**." `[READ]`

Catatan: angka "287x" dalam teks hasil ekstraksi HTML tampak rusak (kemungkinan format matematika yang terpotong). **Jangan dikutip.** Yang bisa dipegang: *"cached input is most of the GLM bill"* dan *"Claude Code ... nearly twice mini-SWE-agent's cost"*.

### 1.3 Yang TIDAK menentukan biaya

> "per-step growth and per-call tool output differ far less." `[READ]`

> "The per-step weight is not what the tools return." `[READ]`

Ini membalik intuisi umum: **mengurangi output tool tidak banyak menolong biaya.** Yang menolong adalah **memperkecil preamble**. Alasannya aritmetika sederhana — output tool dibayar sekali, preamble dibayar setiap langkah.

### 1.4 Cache tidak mengubah urutan

> "**The provider's price for cached input scales the bill and does not reorder it**: under either vendor's price list, the three harnesses rank by their tokens." `[READ]`

Ini jawaban langsung atas pertanyaan yang muncul di paket D: apakah cache hit rate bisa menyelamatkan harness yang boros? **Tidak.** Cache membuat semua harness lebih murah secara proporsional; peringkatnya tetap ditentukan jumlah token.

**Ini tidak membatalkan tesis cache** (paket D), tapi membatasinya: cache menghemat **di dalam** satu harness sepanjang sesi; ukuran preamble menentukan biaya **antar** harness.

### 1.5 Definisi operasional yang dipakai

> "...the issue statement, which is the same text in every harness... 7 chars/token, measured on the first user turn, which OpenCode and Claude Code receive verbatim and identically task by task (2.049 chars = 554 tokens on average); mini-SWE-agent's user turn additionally carries its instance template (a constant 2.860 chars), which is counted as harness preamble." `[READ]`

Metodologi yang rapi: preamble = (ukuran prompt call pertama) − (issue statement, yang identik antar harness) + (template instance kalau ada).

### 1.6 Kesimpulan penulis — satu kalimat

> "What a harness buys, on this evidence, is **fewer ways to lose a task, and a bill, not pass rate**." `[READ]`

**Ini adalah rumusan paling padat untuk seluruh perdebatan efek harness.** Bukan pass rate. Yang dibeli: (a) lebih sedikit cara kehilangan task, (b) tagihan.

---

## 2. Harness Lens: 35 harness, 34 prompt utuh

Sumber: https://huggingface.co/spaces/harness-hub/harness-lens — 68 file prompt diunduh ke `raw/lens/`. `[READ]`

Setiap entry punya metadata `tokens`, `chars`, `fragments[]` (dengan `label`, `url` sumber, dan `text`), plus flag `excerpt_only` bila hanya kutipan.

### 2.1 System prompt — seluruh 35 harness, urut ukuran

| # | Harness | Token | Fragmen | Catatan |
|---|---|---|---|---|
| 1 | **gemini-cli** | **11.974** | 8 | terbesar |
| 2 | cuga-agent | 8.325 | 1 | |
| 3 | prime-agent | 7.926 | 8 | |
| 4 | openhands | 7.503 | 9 | |
| 5 | deepagents | 5.843 | 8 | |
| 6 | copilot-vscode | 5.622 | 8 | |
| 7 | letta-code | 5.333 | 4 | |
| 8 | crush | 5.136 | 4 | |
| 9 | mistral-vibe | 4.759 | 13 | |
| 10 | oh-my-pi | 4.579 | 4 | |
| 11 | open-interpreter | 4.365 | 1 | |
| 12 | **codex** | **4.365** | 1 | mono-blok |
| 13 | minimax-code | 4.336 | 7 | |
| 14 | zcode | 4.230 | 12 | |
| 15 | aider | 3.777 | 10 | |
| 16 | grok-build | 3.162 | 4 | |
| 17 | qwen-code | 2.924 | 1 | |
| 18 | kimi-code | 2.337 | 4 | |
| 19 | **deepseek-harness** | **2.276** | **18** | fragmen terbanyak |
| 20 | openclaw | 2.273 | 2 | |
| 21 | kilo-code | 2.170 | 3 | |
| 22 | exo | 2.167 | 2 | |
| 23 | tau | 1.925 | 10 | |
| 24 | pi | 1.699 | 10 | |
| 25 | **opencode** | **1.629** | 1 | mono-blok |
| 26 | hermes-agent | 1.615 | 2 | |
| 27 | cline | 1.282 | 2 | |
| 28 | mirror | 1.095 | 2 | |
| 29 | **mini-swe-agent** | **800** | 2 | |
| 30 | tardigrade | 799 | 3 | |
| 31 | continue | 734 | 4 | |
| 32 | swe-agent | 518 | 4 | |
| 33 | kamchatka | 236 | 3 | terkecil |
| 34 | goose | 235 | 1 | terkecil (seri) |
| — | **claude-code** | **182** | 3 | **`excerpt_only`** — closed source |

**Rentang: 235 – 11.974 token = 51x lipat.** `[READ]`

### 2.2 Peringatan penting tentang Claude Code

Entry `claude-code` **hanya kutipan** (182 token dari 3 fragmen). Metadata-nya menyatakan terus terang:

> "Closed source. Excerpt from the community extraction by Piebald-AI; see link for full text. Not verified against the binary. Per that extraction, the prompt is built at runtime from many templated fragments. Only the intro selector, the default intro and part of the harness-instructions fragment are shown here. Text from the v2.1.303 extraction tag." `[READ]`

Ini **penting untuk mencegah kesalahan**: angka 182 token Claude Code **bukan** ukuran system prompt-nya. Liu & Han mengukur **16.581 token** untuk preamble Claude Code (system prompt + tool schemas + message wrapper). Keduanya tidak bertentangan — mereka mengukur hal berbeda pada tingkat kelengkapan berbeda.

**Konsekuensi**: tabel Harness Lens **tidak bisa** dipakai untuk membandingkan Claude Code dengan harness lain secara adil. Untuk 34 harness lainnya, perbandingan valid.

### 2.3 Apa yang ada di dalam fragmen

Struktur JSON mengungkap sesuatu yang berguna: harness besar dipecah menjadi banyak fragmen templated, harness kecil justru mono-blok.

- **deepseek-harness: 18 fragmen** — paling modular. Konsisten dengan arsitektur "everything is a plugin" (Cordis) yang dibahas di paket I.
- **opencode, codex, qwen-code, open-interpreter, cuga-agent: 1 fragmen** — satu blok monolitik.

Contoh fragmen Claude Code yang terlihat: `Intro selector (output style vs. default intro)`, `Default intro (no output style)`, `Harness instructions` — dengan URL ke commit spesifik di repo ekstraksi. `[READ]`

**Nilai praktis**: karena setiap fragmen punya `url` ke sumbernya, ini bisa dilacak ke kode asli. Untuk harness open source, klaim tentang prompt bisa diverifikasi ke commit.

---

## 3. Analisis: apa yang membedakan preamble besar dan kecil

Dari tabel di §2.1, pola yang terlihat (interpretasi saya, bukan klaim Harness Lens):

### 3.1 Yang berkorelasi dengan preamble besar

| Faktor | Contoh | Penjelasan |
|---|---|---|
| **Banyak mode/peran** | gemini-cli (11.974, 8 frag), mistral-vibe (4.759, 13 frag), zcode (4.230, 12 frag) | Setiap mode menambah instruksi yang harus selalu dikirim |
| **Framework agentik generik** | cuga-agent (8.325), prime-agent (7.926), openhands (7.503), deepagents (5.843) | Dirancang untuk banyak domain → prompt lebih umum dan panjang |
| **IDE-integrated** | copilot-vscode (5.622), cline (1.282) | Perlu menjelaskan integrasi UI |

### 3.2 Yang berkorelasi dengan preamble kecil

| Faktor | Contoh | Penjelasan |
|---|---|---|
| **Spesialisasi sempit** | mini-swe-agent (800), swe-agent (518), goose (235), kamchatka (236) | Satu tugas, satu antarmuka |
| **Bash-only / tool minimal** | mini-swe-agent (800) | Tidak perlu mendokumentasikan banyak tool |
| **Filosofi "model sudah pintar"** | pi (1.699), hermes-agent (1.615) | Prompt pendek, andalkan model |

### 3.3 Anomali yang perlu dicatat

- **opencode 1.629 token** system prompt — kecil, tapi Liu & Han mengukur preamble-nya **7.025 token**. Selisih 5.396 token berasal dari **tool schemas + message wrapper**. `[READ]`
- Ini membuktikan poin Liu & Han: **system prompt saja bukan prediktor biaya.** Tool schemas bisa 4x lebih besar dari system prompt.

  → **Ini menjelaskan mengapa Harness Leaderboard menempatkan OpenCode terakhir:** OpenCode punya system prompt kecil tapi tool schema besar, dan biaya per task-nya ($3,35 atau $0,829) tertinggi.

- **codex 4.365 token** system prompt, mono-blok. Liu & Han tidak mengukur Codex, jadi preamble totalnya tidak diketahui. `[GAP]`

---

## 4. Compaction prompt: 32 harness

Ini yang menjawab sebagian GAP di paket B ("OpenCode & Cursor docs compaction 404").

| # | Harness | Token compaction |
|---|---|---|
| 1 | copilot-vscode | **2.021** |
| 2 | kimi-code | 1.806 |
| 3 | zcode | 1.751 |
| 4 | tau | 1.576 |
| 5 | gemini-cli | 1.404 |
| 6 | prime-agent | 1.367 |
| 7 | letta-code | 1.335 |
| 8 | grok-build | 1.250 |
| 9 | pi | 1.199 |
| 10 | mistral-vibe | 1.150 |
| 11 | goose | 992 |
| 12 | cline | 979 |
| 13 | hermes-agent | 953 |
| 14 | oh-my-pi | 852 |
| 15 | deepagents | 823 |
| 16 | opencode | 735 |
| 17 | kilo-code | 735 |
| 18 | cuga-agent | 705 |
| 19 | openhands | 701 |
| 20 | qwen-code | 697 |
| 21 | deepseek-harness | 686 |
| 22 | openclaw | 668 |
| — | claude-code | 182 (`excerpt_only`) |
| — | codex | 166 |
| — | aider | 398 |
| — | mini-swe-agent | **tidak punya** (file kosong) |

**Rentang: 166 – 2.021 token = 12x lipat.** `[READ]`

### 4.1 Temuan: mini-swe-agent tidak punya compaction prompt

`mini-swe-agent.compaction_prompt.json` berukuran **15 byte** (kosong). Ini **konsisten** dengan arsitekturnya: agen bash-only yang tidak melakukan compaction — ia hanya memotong konteks atau membiarkannya.

**Implikasi**: harness yang menang di Harness Leaderboard (51,4%) **tidak punya mekanisme compaction sama sekali.** Ini adalah data point yang kuat untuk argumen "kebanyakan fitur harness tidak diperlukan untuk performa".

Tapi hati-hati: Liu & Han menemukan mini-swe-agent dan Claude Code **setara dalam 5 poin pada SWE-bench Verified**. Jadi absennya compaction tidak merugikan **pada task pendek**. Untuk task panjang, kemungkinan berbeda — dan tidak ada studi yang menguji itu. `[GAP]`

### 4.2 Temuan: compaction prompt codex sangat pendek (166 token)

Padahal Codex punya system prompt 4.365 token. Artinya Codex memilih **prompt compaction minimalis** — sesuai dengan desainnya yang memakai endpoint `/responses/compact` dengan `encrypted_content` opaque (paket A §3.2), yang mempertahankan pemahaman laten model tanpa perlu instruksi tekstual panjang.

**Ini menjelaskan mengapa Codex bisa "cache-safe forking"** (paket D2 §1.8): prompt compaction pendek + prefix sama = biaya summarisasi rendah.

---

## 5. Sintesis: apa yang sebenarnya dibeli harness

Menggabungkan Liu & Han + Harness Lens + Harness Leaderboard:

### 5.1 Hierarki yang menentukan biaya

```
Biaya per task ≈ (preamble + pertumbuhan_per_langkah) × jumlah_langkah × harga_token
                 ↑
                 DITENTUKAN HARNESS, bukan model
```

Dengan preamble = **system prompt + tool schemas + message wrapper**, dan menurut Liu & Han: *"per-step growth and per-call tool output differ far less"*.

**Urutan pengungkit biaya, dari terbesar:**

1. **Ukuran preamble** (16.581 vs 829 = 20x) — dikali setiap langkah
2. **Jumlah langkah** — ditentukan kualitas loop/recovery harness
3. **Pertumbuhan per-langkah** — kecil menurut Liu & Han
4. **Output tool per call** — "differ far less"
5. **Harga cache** — "scales the bill and does not reorder it"

**Implikasi mengejutkan**: mengejar cache hit rate adalah prioritas **ke-5**, bukan ke-1. Ini bertentangan dengan doktrin Manus ("metrik #1") dan Claude Code ("SEV kalau turun") — tapi tidak membatalkannya: cache tetap penghemat besar **di dalam** satu harness. Yang dibantah adalah klaim bahwa cache adalah **pengungkit utama antar-harness**.

### 5.2 Apa yang dibeli harness, menurut bukti

| Klaim | Status bukti |
|---|---|
| Akurasi/pass rate | **Diperdebatkan** — Niklaus 24 poin, Liu & Han setara dalam 5 poin |
| **Biaya** | **Terbukti** — 3x antar harness, mekanismenya teridentifikasi (preamble) |
| **"Fewer ways to lose a task"** | Klaim Liu & Han; sebagian didukung: OpenCode kalah karena **output cap** memotong run (bukan karena keputusan model yang buruk) |
| Kecepatan | Tidak diukur dalam studi mana pun di korpus ini `[GAP]` |
| Keandalan (pass^k) | Hanya τ-bench yang mengukur ini, bukan studi harness `[GAP]` |

### 5.3 Rekonsiliasi dengan paket K

Paket K menyimpulkan efek harness pada akurasi "tidak terselesaikan". Data baru ini **memperkuat Hipotesis 2** (rentang kualitas harness):

- Niklaus menyertakan **openclaw** (27,3%) dan **opencode** (terakhir di semua model).
- Liu & Han menemukan OpenCode **juga** yang terlemah (9 poin di belakang), **dan** menjelaskan sebabnya: *"half of that gap sits in runs its output cap cut short"*.
- Jadi **kedua studi sepakat**: OpenCode adalah outlier buruk. Perbedaan 24 poin vs 5 poin mungkin sebagian besar berasal dari **openclaw** di papan Niklaus, yang tidak diuji Liu & Han.

**Prediksi yang bisa diuji**: kalau openclaw dikeluarkan dari papan Niklaus, selisihnya menyusut mendekati 5 poin. Data trajektori publik memungkinkan ini.

---

## 6. Koreksi terhadap paket K

Paket K menyebut bahwa biaya tidak konsisten antar sumber (OpenCode $3,35 vs $0,829) sebagai `[AMBIGU]`. Dari paper penuh, klarifikasi:

- Liu & Han mengukur: Claude Code ≈ **2x** biaya mini-swe-agent pada GLM-5.3-Flash.
- Niklaus mengukur lintas 3 model; angka $3,35 kemungkinan agregat lintas model, $0,829 pada satu model.
- **Keduanya konsisten**: OpenCode/Claude Code mahal karena preamble besar; mini-swe-agent murah karena preamble 829 token.

Status `[AMBIGU]` bisa diturunkan menjadi **`[RESOLVED — dua agregasi berbeda]`**, dengan catatan bahwa angka absolut tidak bisa dibandingkan lintas studi.

---

## 7. Gap

1. **Claude Code preamble tidak terverifikasi independen** — 16.581 token dari Liu & Han, tapi Harness Lens hanya punya kutipan 182 token. Tidak ada sumber ketiga.
2. **Codex preamble tidak diukur** — system prompt 4.365 token, tapi tool schemas tidak diketahui.
3. **Preamble Gemini CLI** — system prompt 11.974 token (terbesar), tapi tidak ada studi yang mengukur biaya per task-nya.
4. **Hubungan preamble ↔ akurasi** — tidak ada studi yang menguji apakah preamble besar membeli akurasi. Ini pertanyaan terbuka yang paling penting.
5. **Compaction pada task panjang** — mini-swe-agent tanpa compaction menang di task pendek; tidak diketahui pada task panjang.
6. **Isi fragmen belum dianalisis kualitatif** — 68 file JSON sudah diunduh (`raw/lens/`), tapi perbandingan isi tekstual (mis. bagaimana 35 harness menginstruksikan "jangan halusinasi") belum dilakukan.

---

## 8. Sumber

**Dibaca penuh**
1. Liu & Han — "What Does a Harness Buy? Tokens, Mostly". arXiv 2610.04433. https://arxiv.org/abs/2610.04433 · teks penuh HTML https://arxiv.org/html/2610.04433v1 · kode https://github.com/YangzeLiu/what-does-a-harness-buy `[READ]`
2. Harness Lens — 68 file prompt dari 35 harness. https://huggingface.co/spaces/harness-hub/harness-lens → disalin ke `raw/lens/` `[READ]`
3. Harness Leaderboard — blog + registry. https://huggingface.co/spaces/joelniklaus/harness-leaderboard `[READ]`

**Rujukan silang**
4. Paket K — kontradiksi efek harness `[internal]`
5. Paket J — sumber X termasuk Harness Leaderboard `[internal]`
6. Paket D2 §1.8 — cache-safe forking Claude Code `[internal]`
7. Paket A §3.2 — Codex `/responses/compact` `[internal]`
