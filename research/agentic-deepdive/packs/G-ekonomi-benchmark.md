# Ekonomi Agen, Routing Model, dan Benchmark yang Dipakai Harness

> Korpus riset, 7 November 2026. Konvensi: `[READ]` = dibaca langsung; `[VIA-X]` = lewat sumber lain; `[GAP]`.

---

## Daftar Isi

1. [Tesis: benchmark mengukur model, padahal yang menentukan adalah konfigurasi model–harness](#1-tesis)
2. [Harness-Bench: benchmark diagnostik pertama untuk efek harness](#2-harness-bench)
3. ["AI Agents That Matter": kritik metodologis terhadap benchmark agen](#3-ai-agents-that-matter)
4. [Benchmark agentic utama dan apa yang sebenarnya diukur](#4-benchmark-utama)
5. [Ekonomi: harga, rasio token, dan biaya per task](#5-ekonomi)
6. [Routing model dan cascade — dan benturannya dengan prompt caching](#6-routing)
7. [Model kecil untuk subagen](#7-model-kecil)
8. [Metrik yang lebih baik daripada akurasi](#8-metrik)
9. [Pencarian: grep vs vektor, dan mengapa harness menentukan hasilnya](#9-pencarian)
10. [Kontradiksi](#10-kontradiksi)
11. [Sumber](#11-sumber)

---

## 1. Tesis

Klaim yang muncul berulang di 2026 dan punya dukungan empiris:

> Kapabilitas agen seharusnya dilaporkan pada **level konfigurasi model–harness**, bukan diatribusikan pada model dasar saja.

Rumusan ini adalah kalimat penutup abstrak Harness-Bench (arXiv 2605.27922). `[READ]`

Konsekuensi praktis yang keras: **tabel benchmark vendor yang menyebut nama model tanpa menyebut harness-nya tidak reproducible dan tidak dapat dibandingkan.** Ini menyerang langsung praktik pelaporan industri.

---

## 2. Harness-Bench

Sumber: arXiv 2605.27922, "Harness-Bench", 36 halaman, 10 gambar, 28 tabel. `[READ]` (abstrak)

### 2.1 Masalah yang ia serang

> "existing benchmarks typically abstract away execution, compare complete agent systems, or hold the harness fixed, making execution-layer variation difficult to study." `[READ]`

Tiga praktik yang dianggap menghalangi:
1. Abstraksi eksekusi (benchmark menilai jawaban, bukan proses).
2. Membandingkan sistem agen lengkap ( tidak bisa memisahkan kontribusi komponen).
3. **Menahan harness tetap** — sehingga variasi di lapisan eksekusi tak bisa dipelajari.

### 2.2 Desain

- 106 task offline ber-sandbox, dikonstruksi dari pola penggunaan agen nyata, **direview manual** untuk realisme, solvability, oracle-checkability, dan integritas.
- Konfigurasi harness representatif × beberapa backend model, dengan **lingkungan task, budget, dan protokol evaluasi yang sama**, sambil **mempertahankan perilaku eksekusi native tiap harness**.
- Setiap run merekam artefak akhir, trace eksekusi, statistik penggunaan, dan output validator.

### 2.3 Temuan

- **5.194 trajektori** eksekusi.
- Variasi substansial dalam **completion, process quality, efficiency, dan failure behavior** antar pasangan model–harness. `[READ]`
- Pola kegagalan yang berulang dan diberi nama: **execution-alignment failures** — *"plausible reasoning becomes decoupled from tool feedback, workspace state, evidence, or verifiable output contracts."* `[READ]`

**"Execution-alignment failure"** adalah istilah yang layak diadopsi: agen bernalar masuk akal, tapi nalarnya tidak tersambung ke kenyataan (output tool, state workspace, bukti, kontrak output). Ini berbeda dari "halusinasi" dan berbeda dari "loop" — ini kegagalan penyambungan.

### 2.4 Batasan yang diakui

106 task, offline, sandbox. Tidak mengukur tugas dunia nyata berdurasi jam. `[READ]`

---

## 3. "AI Agents That Matter"

Sumber: arXiv 2407.01502. `[READ]` (abstrak) — **catatan: file di raw/ sempat salah nama `routellm-detail.md`, sudah diperbaiki menjadi `ai-agents-that-matter.md`.**

Empat kritik terhadap praktik benchmarking agen:

1. **Fokus sempit pada akurasi tanpa metrik lain.** Akibatnya: *"SOTA agents are needlessly complex and costly, and the community has reached mistaken conclusions about the sources of accuracy gains."* `[READ]`
   → Motivasi tujuan baru: **optimasi bersama akurasi + biaya**.
2. **Kebutuhan benchmarking pengembang model dan pengembang aplikasi dicampur** — sehingga sulit menentukan agen mana yang cocok untuk aplikasi tertentu. `[READ]`
3. **Holdout set tidak memadai, kadang tidak ada sama sekali** → agen jadi rapuh karena mengambil jalan pintas dan overfit ke benchmark. `[READ]`
4. **Tidak ada standardisasi praktik evaluasi** → kurangnya reproduksibilitas secara menyeluruh. `[READ]`

Kritik ini dari 2024, tapi relevansinya **naik** pada 2026: ketika harness menjadi variabel penentu, masalah reproduksibilitas menjadi jauh lebih besar, bukan lebih kecil.

---

## 4. Benchmark utama

| Benchmark | Apa yang diukur | Satuan | Catatan keterkaitan harness |
|---|---|---|---|
| **SWE-bench / Verified** | menyelesaikan GitHub issue nyata di repo Python | % resolved | Scaffold sangat memengaruhi skor; Kim et al. melaporkan single agent 0,522 rata-rata `[VIA-Tekki]` |
| **Terminal-Bench** | task CLI di lingkungan terminal | % solved | — |
| **τ-bench / τ²-bench** | percakapan dengan user simulasi + aturan domain + API | pass^k | Mengukur **konsistensi**, bukan sekali-benar. gpt-4o <50% task, pass^8 <25% di retail `[READ]` |
| **GAIA** | asisten umum multi-langkah | % akurasi | Sensitif harness: 30,9% vs 74,6% vs 92,4% dilaporkan di paket A `[VIA-PAKET-A]` |
| **BrowseComp / BrowseComp-Plus** | mencari info yang sulit ditemukan | % benar | Token usage menjelaskan **80% varians** (Anthropic) `[READ]` |
| **OSWorld** | operasi desktop nyata | % task | — |
| **WebArena** | task web | % task | — |
| **AgentBench** | agen lintas lingkungan | skor | — |
| **MLE-bench** | ML engineering | medal rate | `[GAP]` detail |
| **BFCL v3** | function calling | akurasi + irrelevansi | **Setiap** model lebih buruk dengan >1 tool `[VIA-Breunig]` |
| **CORE-Bench Hard** | tugas komputasi reprodusibel | % | 42% vs 78% antar harness `[VIA-PAKET-A]` |
| **Harness-Bench** | efek konfigurasi harness | multi-metrik | 5.194 trajektori `[READ]` |
| **DeepResearch Bench** | riset web multi-turn | biaya + TTFT | dipakai paper prompt caching `[READ]` |
| **LongMemEval** | memori jangka panjang | akurasi | dipakai paper grep vs vektor `[READ]` |

### 4.1 τ-bench dan metrik pass^k

Kontribusi metodologis yang penting dan sering dilupakan: **pass^k** mengukur **konsistensi** agentic behavior lintas percobaan, bukan sekadar kemampuan sekali jalan.

> "even state-of-the-art function calling agents (like gpt-4o) succeed on <50% of the tasks, and are quite inconsistent (pass^8 <25% in retail)." — arXiv 2406.12045 `[READ]`

Untuk agen produksi, ini metrik yang lebih jujur daripada pass@1: yang mahal bukan gagal sekali, tapi gagal 1 dari 8 kali tanpa pola.

### 4.2 Angka "model sama, harness beda"

Dua sumber yang dikutip paket A (perlu diverifikasi ulang di raw/ bila akan dikutip formal):

- Synopticon Research: 64 pasangan model identik dengan harness berbeda → **median gap 15,6 poin persentase**, maksimum **48 pp**. `[VIA-PAKET-A — belum diverifikasi langsung]`
- SWE-agent ACI: GPT-4 Turbo dari **2,7%** (RAG non-interaktif) ke **18%** murni karena desain antarmuka agent-computer. `[READ]` (arXiv 2405.15793)

Angka SWE-agent ACI adalah bukti paling bersih yang saya verifikasi langsung: **perubahan antarmuka, model tetap, lompatan 6,7x.**

---

## 5. Ekonomi

### 5.1 Rasio token yang membuat agen berbeda dari chat

| Konteks | Rasio / pengali | Sumber |
|---|---|---|
| Manus, agen umum | **input:output ≈ 100:1** | Manus `[READ]` |
| Agen vs chat (Anthropic) | agen ~**4x** token chat | Anthropic `[READ]` |
| Multi-agent vs chat (Anthropic) | ~**15x** token chat | Anthropic `[READ]` |
| Multi-agent vs single-agent (Gao et al., GSM8K) | **34,7x prefill**, 12,8x output | `[VIA-Tekki]` |
| Multi-agent vs single-agent (Gao et al., AIME) | **220x prefill** | `[VIA-Tekki]` |
| Codex CLI | loop pada dasarnya **kuadratik** dalam JSON yang dikirim, kecuali cache hit | OpenAI `[READ]` |

Poin terakhir adalah yang paling penting: **tanpa cache, biaya agen berskala kuadratik terhadap panjang task.** Dengan cache hit, menjadi linear. Jadi prompt caching bukan optimasi opsional — ia penentu kelas kompleksitas. `[READ]`

### 5.2 Harga per 1M token (terverifikasi dari docs, 7 Nov 2026)

**DeepSeek** (https://api-docs.deepseek.com/quick_start/pricing) `[READ]`:

| | deepseek-flash (V4.1-Flash-1017) | deepseek-v4-pro |
|---|---|---|
| Input cache HIT (off-peak) | **$0.003** | $0.022 |
| Input cache HIT (peak) | $0.006 | $0.044 |
| Input cache MISS (off-peak) | **$0.15** | $0.66 |
| Input cache MISS (peak) | $0.30 | $1.32 |
| Output (off-peak) | $0.60 | $1.98 |
| Output (peak) | $1.20 | $3.96 |
| Context | 1M | 1M |
| Max output | 384K | 384K |

Rasio cache hit : miss = **1:50**. Off-peak = setengah peak. Peak = 01:00–04:00 dan 06:00–10:00 UTC, Sen–Jum, kecuali hari libur Tiongkok.

**Anthropic** (docs prompt caching) `[READ]`:
- Sonnet 5.5: input $2/MTok, output $10/MTok, cache write 5m $2.50, write 1h $4, **hit $0.10** → rasio hit:input = **1:20**
- Haiku 5.5: input $0.10/MTok, write 5m $0.125, write 1h $0.20, hit $0.01

**OpenAI** (docs prompt caching) `[READ]`:
- Cache write GPT-5.6+: **1.25x** tarif input untuk TTL default 30 menit; **2.5x** untuk TTL minimum 12 jam.
- Cache read: **0.1x** tarif input pada sebagian besar model, **0.05x** pada GPT-6.1 Sol dan GPT-6.1 Terra.
- Aritmetika yang mereka berikan sendiri: *"At the 0.1× read rate with 30-minute writes, writing a prefix once and fully reusing it once costs 1.35× its ordinary input cost, compared with 2× for processing it twice without caching. Across ten requests, one write and nine full reads cost 2.15× at that rate, compared with 10× without caching."* `[READ]`

→ **Titik impas OpenAI**: satu write + satu read = 1,35x vs 2x tanpa cache. Jadi caching untung **sejak reuse kedua**.

### 5.3 Angka biaya nyata

| Kasus | Angka | Sumber |
|---|---|---|
| Tagihan Bedrock karena cache miss | $37.901,73 gross / ~$29.875 net; 6,47B token uncached | HN 47933355 `[READ]` |
| Token harian peneliti OpenAI (tarif internal) | >$600 median, $7.000 untuk 10% teratas | `[VIA-Reid Marlow — primer belum diverifikasi]` |
| Penghematan prompt caching di Deep Agents | −49% (Gemini Flash), −77% (Haiku), −80% (GPT-mini) | LangChain `[READ]` |
| Penghematan prompt caching (paper) | 41–80% biaya, TTFT 13–31% | arXiv 2601.06007 `[READ]` |
| CodeMonkeys (SWE-bench Verified) | 57,4% resolved dengan budget ~**$2.300** | `[READ]` (arXiv 2501.14723 — catatan: isi ini adalah paper CodeMonkeys, bukan Terminal-Bench sebagaimana diasumsikan saat pengambilan) |
| Sukses per 1000 token (Kim et al.) | single agent **67,7** vs hybrid **13,6** | `[VIA-Tekki]` |
| Revert rate PR agen (Cockroach Labs) | 7 dari 1.238 PR, ~0,57% | `[VIA-Letort]` |
| Task completion agen (EXANTE Codey) | 250 task, 75% berhasil | `[VIA-Letort]` |

### 5.4 Kritik terhadap angka-angka ini

- Angka $37K adalah **satu insiden anekdotal**, bukan sampel.
- Angka $600/$7.000 adalah **tarif internal**, bukan harga publik — tidak bisa dipakai untuk memproyeksikan biaya pihak ketiga.
- Angka "5x engineering output" (SolarWinds) disebut Letort sebagai tanpa metodologi. `[VIA-Letort]`
- Revert rate 0,57% tidak punya pembanding (revert rate PR buatan manusia di repo yang sama). `[VIA-Letort]`

---

## 6. Routing

### 6.1 FrugalGPT (arXiv 2305.05176)

Sumber: https://arxiv.org/abs/2305.05176 `[READ]` (abstrak)

Tiga strategi pengurangan biaya yang mereka rumuskan:
1. **Prompt adaptation**
2. **LLM approximation**
3. **LLM cascade**

Klaim: *"FrugalGPT can match the performance of the best individual LLM (e.g. GPT-4) with up to 98% cost reduction or improve the accuracy over GPT-4 by 4% with the same cost."* `[READ]`

Konteks yang mereka berikan: harga API LLM **berbeda hingga dua orde besaran**. `[READ]`

### 6.2 RouteLLM (arXiv 2406.18665)

Sumber: https://arxiv.org/abs/2406.18665 `[READ]` (abstrak)

- Router yang secara dinamis memilih antara model kuat dan model lemah saat inferensi.
- Dilatih dengan **data preferensi manusia** + augmentasi data.
- Klaim: *"significantly reduces costs—by over 2 times in certain cases—without compromising the quality of responses."* `[READ]`
- Transfer learning: router tetap bekerja saat model kuat/lemah diganti saat test time. `[READ]`

### 6.3 ⚠ Benturan langsung dengan prompt caching

Ini temuan silang yang **tidak dibahas di paper routing mana pun** dalam korpus ini, tapi merupakan konsekuensi langsung dari bukti Claude Code:

> *"if you're 100k tokens into a conversation with Opus and want to ask a question that is fairly easy to answer, it would actually be more expensive to switch to Haiku than to have Opus answer, because we would need to rebuild the prompt cache for Haiku."* — Claude Code blog `[READ]`

Artinya:
- Model routing hemat biaya (FrugalGPT, RouteLLM, cascade) **mengasumsikan** biaya per request adalah harga token × jumlah token.
- Dengan prompt caching, **pindah model di tengah sesi berarti membayar prefill penuh untuk model baru** — sementara tetap di model mahal hanya membayar cache read (1/20 sampai 1/50 harga input).
- Jadi **routing bisa lebih mahal daripada tidak routing**, pada sesi yang sudah dalam.

Solusi yang dipakai Claude Code: **routing lewat subagent**, bukan lewat penggantian model mid-session. Model mahal diminta menulis "hand-off message", model murah melanjutkan di konteks terpisah. `[READ]`

**Ini adalah kontribusi sintesis paling penting di paket ini**: literatur routing dan literatur caching berjalan di jalur paralel dan belum bertemu. Untuk harness yang menjalankan keduanya, aturannya adalah:
- Routing **antar sesi** (session awal → model murah): aman.
- Routing **mid-session**: hampir selalu merugikan bila konteks sudah panjang.
- Routing **lewat subagent**: aman, karena konteks anak adalah konteks baru.

### 6.4 Reasoning effort sebagai knob biaya

Anthropic docs: mengubah `output_config.effort` **selalu meng-invalidasi message blocks**, dengan efek model-specific pada cache tool dan system. `[READ]`

OpenAI GPT-6+: `configuration_update` memungkinkan mengubah effort tanpa menulis ulang prefix. `[READ]`

→ Sebelum ada mekanisme ini, "pakai effort rendah untuk turn mudah" adalah optimasi yang **membunuh cache**. Ini menjelaskan mengapa provider berinvestasi membuat mekanisme append-only untuk knob biaya.

---

## 7. Model kecil

Sumber: arXiv 2506.02153, "Small Language Models are the Future of Agentic AI" (posisi NVIDIA Research). `[READ]` (abstrak)

Argumen posisi:
- Agen menjalankan **sejumlah kecil task terspesialisasi secara berulang dengan sedikit variasi** — profil yang tidak butuh model generalis.
- SLM "sufficiently powerful, inherently more suitable, and necessarily more economical".
- Bila kemampuan percakapan generalis penting, pilihannya adalah **sistem agen heterogen** (beberapa model berbeda).
- Mereka menawarkan "algoritma konversi LLM-to-SLM agent" generik.

Kritik/`[GAP]`: paper posisi, bukan studi empiris baru. Angka pendukungnya diambil dari literatur lain.

**Kaitan dengan cache**: sistem heterogen = banyak model = banyak cache namespace = risiko fragmentasi cache. Trade-off ini tidak dibahas paper tersebut. `[GAP]`

---

## 8. Metrik

Metrik yang muncul berulang di korpus, diurutkan dari paling sering dikritik ke paling berguna:

| Metrik | Masalah |
|---|---|
| **pass@1 / akurasi** | Tidak mengukur konsistensi, tidak mengukur biaya. "AI Agents That Matter" mengkritik fokus sempit ini. |
| **resolve rate** (SWE-bench) | Sangat bergantung scaffold; tidak comparable antar harness |
| **pass^k** (τ-bench) | Lebih jujur: mengukur konsistensi lintas percobaan |
| **cost per resolved task** | Diperkenalkan oleh "AI Agents That Matter"; menggabungkan akurasi + biaya |
| **sukses per 1000 token** | Kim et al.: 67,7 (single) vs 13,6 (hybrid) `[VIA-Tekki]` |
| **tokens per success** | Sama, dibalik |
| **latensi p50/p95** | Jarang dilaporkan; TTFT lebih sering |
| **TTFT** | Dipakai paper prompt caching: 13–31% perbaikan `[READ]` |
| **revert rate PR** | Dipakai Cockroach/EXANTE; tanpa pembanding manusia `[VIA-Letort]` |
| **cache hit rate / uncached share** | Lihat paket D |
| **execution-alignment failure rate** | Diusulkan Harness-Bench `[READ]` |

---

## 9. Pencarian: grep vs vektor

Sumber: arXiv 2605.15184, "Is grep all you need? How agent harnesses reshape agentic search". `[READ]` (abstrak)

Desain:
- **Eksperimen 1**: grep vs vector retrieval pada 116 pertanyaan dari LongMemEval, memakai harness kustom (Chronos) dan harness CLI provider-native (**Claude Code, Codex, Gemini CLI**), untuk dua gaya penyajian hasil tool: **inline** dan **file-based** (model membaca file terpisah).
- **Eksperimen 2**: grep-only vs vector-only sambil **progresif mencampur riwayat percakapan tak relevan** — menguji ketahanan terhadap distraksi.

Hasil:
- *"grep generally yields higher accuracy than vector retrieval in our comparisons in experiment 1"* `[READ]`
- **Tapi**: *"overall scores still depend strongly on which harness and tool-calling style is used, even when the underlying conversation data are the same."* `[READ]`

**Ini adalah bukti kedua (setelah Harness-Bench) bahwa harness adalah variabel penentu**, kali ini pada tugas retrieval. Dan temuan operasionalnya: **cara menyajikan hasil tool (inline vs file) mengubah skor.**

Kaitan dengan cache: hasil inline menambah token ke konteks; hasil file-based memungkinkan model membaca slice yang stabil — yang oleh laporan HN disebut mempertahankan cache lebih baik daripada "latest copy" (`[VIA-Letort]`).

---

## 10. Kontradiksi

### G1. Biaya vs akurasi: apakah ada trade-off?

- **Sisi A** (FrugalGPT, RouteLLM): routing/cascade memberi penghematan besar **tanpa** kehilangan kualitas. `[READ]`
- **Sisi B** (Claude Code): pada sesi panjang, routing bisa lebih mahal. `[READ]`
- **Sisi C** (Kim et al.): multi-agent mengonsumsi token jauh lebih banyak untuk hasil yang tidak lebih baik pada budget setara. `[VIA-Tekki]`

### G2. Apakah benchmark berguna?

- **Sisi A**: SWE-bench, τ-bench, Terminal-Bench adalah satunya cara mengukur kemajuan objektif.
- **Sisi B**: "AI Agents That Matter" — agen SOTA "needlessly complex and costly", komunitas mencapai kesimpulan keliru tentang sumber keuntungan akurasi. `[READ]`
- **Sisi C**: Harness-Bench — benchmark yang menahan harness tetap **tidak bisa** menjawab pertanyaan yang paling penting. `[READ]`

### G3. Model kecil vs model besar untuk subagen

- **Sisi A**: SLM adalah masa depan agen (posisi NVIDIA). `[READ]`
- **Sisi B**: manfaat multi-agent menyusut saat model makin kuat; model murah yang dipakai sebagai pekerja bisa menurunkan kualitas lebih dari yang dihemat. `[VIA-Tekki]`
- **Sisi C**: Claude Code memakai Haiku untuk Explore agents sebagai subagent — jadi dalam praktik, model murah dipakai, tapi **hanya untuk tugas terbatas dan lewat subagent**. `[READ]`

### G4. Grep vs vektor

- Paper: grep umumnya lebih akurat, tapi sangat bergantung harness. `[READ]`
- Komentator HN: *"I wish they also had compared against something like MeiliSearch or Algolia"* — ruang desain lebih luas dari dua opsi yang diuji. `[READ]`
- Perspektif ketiga: data terstruktur (graph/ontology) mengalahkan keduanya untuk domain tertentu. `[READ]`

---

## 11. Sumber

**Dibaca penuh**
1. Harness-Bench. arXiv 2605.27922. https://arxiv.org/abs/2605.27922 `[READ]`
2. AI Agents That Matter. arXiv 2407.01502. https://arxiv.org/abs/2407.01502 `[READ]`
3. τ-bench. arXiv 2406.12045. https://arxiv.org/abs/2406.12045 `[READ]`
4. FrugalGPT. arXiv 2305.05176. https://arxiv.org/abs/2305.05176 `[READ]`
5. RouteLLM. arXiv 2406.18665. https://arxiv.org/abs/2406.18665 `[READ]`
6. SLM position paper. arXiv 2506.02153. https://arxiv.org/abs/2506.02153 `[READ]`
7. Is grep all you need? arXiv 2605.15184. https://arxiv.org/abs/2605.15184 `[READ]`
8. SWE-agent ACI. arXiv 2405.15793. https://arxiv.org/abs/2405.15793 `[READ]`
9. DeepSeek pricing. https://api-docs.deepseek.com/quick_start/pricing `[READ]`
10. Anthropic prompt caching (harga). https://platform.claude.com/docs/en/build-with-claude/prompt-caching `[READ]`
11. OpenAI prompt caching (harga + aritmetika). https://developers.openai.com/api/docs/guides/prompt-caching `[READ]`
12. Claude Code — prompt caching is everything. https://claude.com/blog/lessons-from-building-claude-code-prompt-caching-is-everything `[READ]`
13. Codex agent loop (kuadratik). https://openai.com/index/unrolling-the-codex-agent-loop/ `[READ]`
14. Prompt caching for agentic workloads. arXiv 2601.06007. `[READ]`
15. Kim et al., Towards a Science of Scaling Agent Systems. arXiv 2512.08296. https://arxiv.org/abs/2512.08296 `[READ]`

**Sekunder**
16. Tekki — Splitting an Agent: An Evidence Ledger. https://www.princtekki.com/blog/single-vs-multi-agent (URL tercatat sebagai princetekki.com) `[VIA]`
17. Letort — AI Stack Weekly W42 (revert rate, EXANTE, harga cache). https://www.brianletort.ai/industry/agents/2026-W42 `[VIA]`

**GAP**
- MLE-bench, SWE-Lancer, Aider polyglot, GAIA detail, OSWorld/WebArena angka 2026 — belum diverifikasi langsung.
- Angka Synopticon (64 pasangan, median 15,6 pp) — belum diverifikasi ke sumber primer.
- Laporan OpenAI research acceleration ($600/$7.000) — belum diverifikasi.
- Tidak ada paper yang mempelajari interaksi routing × prompt caching secara langsung.
