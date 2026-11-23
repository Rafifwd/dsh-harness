# Cache Problem: Mengapa Harness Sendiri yang Menghancurkan Prompt Cache — dan Bagaimana Mengukurnya

> Korpus riset, disusun 7 November 2026. Bagian ini **tidak menyelesaikan** kontradiksi; semua sisi dicatat.
> Konvensi coverage: `[READ]` = isi sumber benar-benar dibaca; `[INVENTORIED]` = hanya judul/snippet; `[GAP]` = belum tercakup.

---

## Daftar Isi

1. [Tesis inti: cache break adalah kesalahan harness, bukan model](#1-tesis-inti)
2. [Doktrin asal: Manus dan KV-cache hit rate](#2-doktrin-asal-manus)
3. [Bukti terukur dari sisi provider: Neuralwatt](#3-bukti-terukur-neuralwatt)
4. [Taksonomi penyebab cache bust](#4-taksonomi-penyebab)
5. [Konfirmasi dari harness production (Codex, Claude Code, LangChain)](#5-konfirmasi-harness-production)
6. [Interaksi dengan fitur harness lain](#6-interaksi-fitur-lain)
7. [Metrik dan cara mengukur](#7-metrik-dan-pengukuran)
8. [Studi kasus biaya nyata](#8-studi-kasus-biaya)
9. [Kontradiksi dan perdebatan](#9-kontradiksi)
10. [Sumber](#10-sumber)

---

## 1. Tesis inti

Klaim yang paling banyak diulang di literatur praktisi 2025–2026: **prompt cache bukan fitur yang "dinyalakan", melainkan properti dari cara harness menyusun prompt setiap turn.** Cache hanya hit kalau prefix byte-identik. Karena itu, penyebab cache miss paling sering bukan provider, bukan model, bukan user — melainkan harness yang mengedit konten yang sudah pernah dikirim. `[READ]`

Rumusan paling tajam datang dari ringkasan industri Brian Letort (17 Okt 2026):

> "every cache break the provider measured was the harness's own edit" — dan "any token the harness has sent is now part of the model's working memory on the server, and changing it is the most expensive operation a harness can perform, more expensive than sending a new one."
> — https://www.brianletort.ai/industry/agents/2026-W42 `[READ]`

Konsekuensi aritmetiknya (dinyatakan Letort sebagai ekstrapolasi rumah, bukan angka Neuralwatt):

- Prefix **tidak stabil** → tagihan input berskala **kuadratik** terhadap panjang task, karena setiap turn membaca ulang semuanya.
- Prefix **stabil** → tagihan input berskala **linear**. `[READ]`

Pembingkaian ini penting: cache problem bukan soal "hemat beberapa persen", tapi soal **kelas kompleksitas biaya** dari loop agentic.

---

## 2. Doktrin asal: Manus

Sumber kanonik: Yichao 'Peak' Ji, "Context Engineering for AI Agents: Lessons from Building Manus", 18 Juli 2025 — https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus `[READ]`

### 2.1 Angka yang membuat ini mendesak

- Rasio rata-rata **input:output token ≈ 100:1** di Manus. Prefill sangat dominan dibanding decoding — kebalikan dari chatbot.
- Harga saat itu dengan Claude Sonnet: cached input **$0.30/MTok** vs uncached **$3/MTok** — selisih **10x**.
- Klaim pemilihan metrik: *"If I had to choose just one metric, I'd argue that the KV-cache hit rate is the single most important metric for a production-stage AI agent."* `[READ]`

### 2.2 Tiga praktik yang Manus tetapkan

1. **Jaga prefix prompt stabil.** Kesalahan umum: menaruh timestamp — terutama sampai detik — di awal system prompt. Model jadi tahu jam, tapi hit rate mati.
2. **Buat konteks append-only.** Jangan memodifikasi action/observation sebelumnya. **Pastikan serialisasi deterministik** — banyak bahasa/library tidak menjamin urutan key stabil saat men-serialisasi JSON, dan itu diam-diam memutus cache.
3. **Tandai cache breakpoint eksplisit bila perlu.** Minimal pastikan breakpoint mencakup akhir system prompt, dan perhitungkan expiry. `[READ]`

### 2.3 "Mask, Don't Remove" — aturan yang paling sering dilanggar

Manus secara eksplisit menolak dynamic tool loading yang populer:

> "unless absolutely necessary, avoid dynamically adding or removing tools mid-iteration."

Dua alasan yang mereka berikan, keduanya relevan untuk cache:

1. Definisi tool biasanya berada **dekat awal konteks** (sebelum/sesudah system prompt). Setiap perubahan meng-invalidasi KV-cache untuk **semua** action dan observation sesudahnya.
2. Kalau action/observation lama masih merujuk tool yang sudah tidak didefinisikan, model bingung → schema violation atau halusinasi action (tanpa constrained decoding).

Solusi Manus: **state machine sadar-konteks yang mem-mask logit** saat decoding, alih-alih menghapus tool. Mereka juga sengaja memberi prefix konsisten pada nama tool (`browser_*`, `shell_*`) supaya bisa menegakkan subset tool per state tanpa stateful logits processor. `[READ]`

> Catatan penting untuk pembaca yang sedang membangun tool-search: doktrin Manus ini **berlawanan arah** dengan doktrin Anthropic "code execution with MCP" dan "tool search" yang justru mendorong pemuatan tool on-demand. Lihat §9.

---

## 3. Bukti terukur dari sisi provider: Neuralwatt

Ini adalah **satu-satunya pengukuran sisi-provider** yang ditemukan dalam korpus ini yang memisahkan sebab dari akibat. Dilaporkan 16 Oktober 2026 oleh Neuralwatt (provider inference), dirangkum dan dikontekstualisasi oleh Letort. `[READ]` (via ringkasan Letort; laporan primer Neuralwatt sendiri **belum berhasil dibaca langsung** `[GAP]`)

### 3.1 Angka

| Metrik | Nilai |
|---|---|
| Rentang token input uncached lintas klien agen | **1,6% – 11,1%** |
| Energi request pada <10% cached | ~**2x** (≈2,5x pada GLM-5.3) |
| 92% cached vs 97% cached | ~**2,7x** pekerjaan prefill |
| Satu turn yang membaca ulang >50% prompt setelah 128K token | ≈**600 turn** prefill normal |
| Penyebab cache break di lab mereka | **100% harness mengedit konten yang sudah dikirim** |
| Penyebab yang terkonfirmasi di klien produksi | 2 dari 4 (perubahan daftar tool, perubahan effort) |
| Penyebab yang **tidak** memicu break di lab | idle timeout, restart, spawn subagent |

Sumber angka: https://www.brianletort.ai/industry/agents/2026-W42 (mengutip Neuralwatt, 16 Okt 2026) `[READ]`

### 3.2 Empat penyebab yang diidentifikasi Neuralwatt

1. **System prompt assembly** — tanggal, banner environment, `git status` yang di-refresh tiap turn.
2. **Tool registration** — subagent attach, MCP server reconnect, skill dimuat → daftar tool berubah.
3. **History management** — compaction, de-duplikasi, tampilan file "latest copy".
4. **Idle resumption** — sesi dilanjutkan setelah TTL cache provider habis. `[READ]`

### 3.3 Poin metodologis yang paling berguna

Bukan hit rate yang penting, tapi **uncached remainder**. Karena biaya sebanding dengan sisa yang tidak ter-cache, naik dari 97% → 92% cached berarti **2,7x** prefill — bukan "turun 5%". `[READ]`

### 3.4 Band referensi untuk audit

Letort membagi rentang Neuralwatt menjadi dua band operasional:

- Klien sehat: **1,6–3%** uncached.
- Klien bocor: **8–11%** uncached.
- Alarm kerja: **>5%** uncached. `[READ]`

> **[DIKOREKSI 8 Nov 2026 — laporan primer Neuralwatt sudah dibaca]** Pembagian band di atas adalah **interpretasi Letort**, bukan angka Neuralwatt. Laporan primer memakai metrik yang lebih bersih: **frekuensi break per turn** — `deepseek-harness` ~**1%**, OpenCode & Pi ~**3%**. Lebih penting lagi, Neuralwatt menyatakan bahwa **sekitar separuh keunggulan deepseek-harness berasal dari komposisi pengguna** (banyak pengguna sesi sangat panjang), bukan dari desain harness. **Jangan kutip 1,6% sebagai prestasi desain.** Lihat `packs/T`. `[READ]`

### 3.5 Uji lulus/gagal: first-changed-byte diff

Prosedur yang diusulkan (dan disebut sebagai "langkah berikutnya" Neuralwatt): ambil prompt penuh turn N dan turn N+1, diff, temukan **byte pertama yang berubah**. Semua setelah titik itu dihitung ulang.

> "A harness passes when the first changed byte is at the start of the newest appended block on every turn of a 50-turn run." `[READ]`

Ini adalah tes yang bisa dijalankan sendiri tanpa data provider — nilai praktisnya tinggi.

---

## 4. Taksonomi penyebab

Gabungan dari Manus `[READ]`, Anthropic docs `[READ]`, OpenAI docs `[READ]`, Codex loop post `[READ]`, Neuralwatt via Letort `[READ]`, dan thread HN `[READ]`.

### 4.1 Penyebab tingkat-prompt (harness menulis ulang prefix)

| # | Penyebab | Mekanisme | Sumber |
|---|---|---|---|
| 1 | Timestamp di system prompt | 1 token berubah → seluruh suffix invalid | Manus; HN 50125430 |
| 2 | `git status` / env banner di-refresh | idem | Neuralwatt; HN 48257820 |
| 3 | Working directory berubah | Codex menyisipkan pesan `role=user` baru dengan format `<environment_context>` | OpenAI Codex loop |
| 4 | Urutan enumerasi tool tidak konsisten | Bug nyata di Codex saat pertama menambahkan MCP (PR #2611) → cache miss | OpenAI Codex loop |
| 5 | MCP `notifications/tools/list_changed` dihormati mid-conversation | daftar tool berubah di tengah percakapan panjang | OpenAI Codex loop; MCP spec |
| 6 | Ganti mode plan/build | daftar tool berubah | HN 48257820 |
| 7 | Serialisasi JSON tidak deterministik | urutan key berubah → hash prefix berubah | Manus |
| 8 | Memory system menyuntik data di kepala prompt | trade-off sadar: prefix stabil vs memori segar | HN 50125430 (penulis Neuralwatt) |
| 9 | Reasoning effort / thinking budget berubah | Anthropic: meng-invalidasi message blocks selalu | Anthropic docs (tabel) |
| 10 | `tool_choice`, images, speed fast, citations, web search toggle | masing-masing meng-invalidasi level tertentu | Anthropic docs (tabel) |
| 11 | Pergantian model / provider di tengah sesi | cache terisolasi per model | Anthropic/OpenAI docs |
| 12 | Compaction | menulis ulang seluruh riwayat | Codex loop; Anthropic docs (`context_management`) |
| 13 | Tampilan file "latest copy" (collapse history ke satu versi) | laporan praktisi: hit turun ke ~50%; grep+offset mempertahankan cache | HN via Letort |

### 4.2 Hierarki invalidasi Anthropic (paling terperinci, berguna sebagai model mental)

Cache mengikuti hierarki `tools` → `system` → `messages`. Perubahan di satu level meng-invalidasi level itu **dan semua sesudahnya**. `[READ]`

| Yang berubah | Tools | System | Messages |
|---|---|---|---|
| Definisi tool (nama, deskripsi, parameter) | ✘ | ✘ | ✘ |
| Web search toggle | ✓ | ✘ | ✘ |
| Citations toggle | ✓ | ✘ | ✘ |
| Speed setting (`fast` vs standar) | ✓ | ✘ | ✘ |
| `tool_choice` | ✓ | ✓ | ✘ |
| Images ditambah/dihapus | ✓ | ✓ | ✘ |
| Thinking parameters (mode, `budget_tokens`) | model-specific | model-specific | ✘ |
| `output_config.effort` | model-specific | model-specific | ✘ |

Sumber: https://platform.claude.com/docs/en/build-with-claude/prompt-caching `[READ]`

**Mitigasi yang disediakan provider** (penting, sering terlewat):

- Anthropic beta `inline-tools-2026-09-15`: tambah/ubah tool **di tengah percakapan** lewat `tool_addition` block di mid-conversation system message, tanpa menyentuh array `tools` → prefix tetap cocok. `[READ]`
- Anthropic: effort bisa diubah lewat pesan `role: "system"` di dalam `messages` pada model yang mendukung per-message effort → prefix utuh. `[READ]`
- OpenAI GPT-6+: `configuration_update` untuk mengubah reasoning effort tanpa menulis ulang prefix; `allowed_tools` untuk membatasi tool yang boleh dipanggil tanpa mengubah skema statis. `[READ]` (via https://reidmarlow.com/how-long-horizon-agents-kept-busting-the-prompt-cache/)
- OpenAI: `prompt_cache_options.mode = explicit` + `prompt_cache_breakpoint` per blok; maksimum 4 cache write per request. `[READ]`

### 4.3 Hierarki invalidasi OpenAI

Setting yang perlu dicek: `model`, `tools`, `parallel_tool_calls`, `text.format`, `reasoning.effort`, `text.verbosity`, `context_management` (compaction). "Replaces earlier conversation content with a compacted context that can prevent reuse from the first changed token onward." `[READ]`

Catatan teknis: `cached_tokens` yang dilaporkan dihitung dengan mengurangkan token sistem tersembunyi dari breakpoint terakhir yang cocok, lalu **dibulatkan ke bawah ke kelipatan 128**. Dan minimum cacheable untuk GPT-5.6+ adalah **1.024 token**; token di hidden system content **tidak** dihitung. `[READ]`

### 4.4 Klasifikasi menurut "siapa yang menulis"

Letort mengusulkan klasifikasi komponen penulis byte pertama yang berubah — ini yang membuat insiden bisa diatribusikan: `[READ]`

1. **System-prompt banner** (tanggal, git status, environment)
2. **Tool registration** (server/subagent attach, skema diurutkan ulang)
3. **History rewrite** (compaction, dedupe, "latest copy")
4. **Memory injection** di kepala prompt

Tanpa atribusi ini, "cache kita buruk" tidak bisa ditindaklanjuti.

---

## 5. Konfirmasi harness production

### 5.1 OpenAI Codex — pengakuan eksplisit

Dari "Unrolling the Codex agent loop" (https://openai.com/index/unrolling-the-codex-agent-loop/) `[READ]`:

- Pertanyaan retoris yang mereka ajukan sendiri: *"Wait, isn't the agent loop quadratic in terms of the amount of JSON sent to the Responses API over the course of the conversation?"* — jawabannya: **ya**.
- Karena itu: *"This is why prompt caching is so important... When we get cache hits, sampling the model is linear rather than quadratic."*
- Mereka menyebut secara eksplisit daftar operasi yang bisa menyebabkan cache miss, dan menyebut bug enumerasi tool MCP yang tidak konsisten (PR #2611) sebagai contoh nyata.
- Catatan desain: Codex **tidak** memakai `previous_response_id`, memilih request stateless penuh demi mendukung Zero Data Retention (ZDR). Artinya seluruh riwayat dikirim ulang tiap turn — yang membuat caching bukan optimasi, tapi syarat agar biaya tidak meledak. `[READ]`
- Compaction: kini otomatis memakai endpoint `/responses/compact` saat `auto_compact_limit` terlampaui; hasilnya menyertakan item `type=compaction` dengan `encrypted_content` opaque yang mempertahankan pemahaman laten model. `[READ]`

Ini adalah bukti paling kuat bahwa **cache adalah masalah arsitektur harness, bukan sekadar konfigurasi**: tim yang menulis harness-nya sendiri pun harus mendisiplinkan fitur baru agar tidak memutus prefix.

### 5.2 Claude Code — cache-aware compaction

Dari ringkasan rilis Letort: `[READ]`

- Claude Code 2.1.299 menambahkan **idle compaction**: percakapan >200K token yang idle ~54 menit di-compact **sebelum** prompt cache 1 jam kedaluwarsa → turn berikutnya membayar ringkasan pendek, bukan prefill 200K yang dingin. Kebijakan bisa dipin di `settings.json`.
- 2.1.302: meng-compact percakapan kepanjangan alih-alih menolak semua tool call di bawah classifier sisi-server.
- Rilis lain di minggu yang sama menambahkan atribut OTel `classifier_verdict`, `permission_mode`, `classifier_category` pada event `tool_decision`.
- Catatan penting: **fork subagent default-on** di `claude -p`, Agent SDK, desktop, VS Code. Letort memberi peringatan langsung: pada harness cache-stabil, fork = cache hit; pada yang tidak, fork = cold prefill kedua. Ukur sebelum/sesudah. `[READ] ⚠`

### 5.3 Goose, Hermes, Codex — konvergensi vendor

Bukti bahwa ini bukan teori tunggal, melainkan konvergensi: `[READ]`

- **Hermes Agent v0.22.0**: `cache_ttl` opt-in agar operator menyatakan berapa lama prefix harus dijaga hangat; ~19 tool jarang-dipakai dimuat on-demand (menjaga daftar tool pendek dan stabil).
- **Goose 1.55.0**: auto-compaction dibatasi 225K token; subagent terikat ke hooks/mode/approval parent; propagasi W3C trace context dari ACP prompt ke MCP tool call — inilah yang membuat diff cache per-turn bisa diatribusikan ke komponen.
- **Codex 0.163**: tool read-only independen berjalan paralel — *"adds tokens to the suffix without editing sent ones"* (bentuk yang benar untuk cache stability).

### 5.4 LangChain Deep Agents — caching sebagai middleware

Dari https://www.langchain.com/blog/deep-agents-prompt-caching `[READ]`:

- Harness membuat upaya best-effort: (1) set breakpoint eksplisit bila didukung, (2) opt-in ke implicit caching provider bila tidak, (3) menyusun prompt untuk memaksimalkan cache read.
- Tabel dukungan fitur yang mereka publikasikan (per Juni 2026):

| | Anthropic | OpenAI | Gemini | Bedrock | Fireworks |
|---|---|---|---|---|---|
| Explicit Breakpoints | ✅ | ❌ | ✅ | Per-provider | ❌ |
| Configurable TTL | ✅ | Per-model | ✅ | Per-provider | ❌ |
| Cache Prewarm | ✅ | ❌ | ❌ | Anthropic | ❌ |
| Routing Key | ❌ | ✅ | ❌ | OpenAI | ✅ |

- Hasil eval mereka pada trajektori agen nyata: **claude-haiku-4-5 −77%**, **gpt-5.4-mini −80%**, **gemini-3.5-flash −49%** biaya token.
- Poin desain yang relevan: skill atau tool yang dimuat **bisa mengubah prompt lebih awal** → cache bust. Solusi mereka: "minimize the blast radius" dengan menyusun prompt dan breakpoint sehingga bila memori diperbarui, subset prefix tetap ter-cache. `[READ]`

---

## 6. Interaksi dengan fitur harness lain

### 6.1 Compaction vs cache — trade-off yang tidak bisa dihindari

Compaction menulis ulang riwayat → memutus cache. Tapi tidak melakukan compaction → konteks membengkak → context rot + prefill mahal.

Posisi yang ditemukan di korpus:

- **Anthropic**: compaction adalah "lever pertama" context engineering untuk long-horizon; tuning prompt compaction untuk recall maksimum dulu, baru presisi. Bentuk paling ringan dan paling aman: **tool result clearing** (fitur `context management` di Claude Developer Platform). `[READ]`
- **OpenAI**: `context_management` digambarkan sebagai pengganti konten percakapan sebelumnya dengan konteks ter-compact, yang "can prevent reuse from the first changed token onward" — diakui sebagai biaya cache. `[READ]`
- **Letort/Neuralwatt**: resepnya adalah **"late compaction whose summariser reuses the exact prefix"** — compact pada jadwal harness sendiri, **di bawah** TTL cache provider, bukan saat window penuh. `[READ]`
- **Claude Code**: implementasi konkret dari resep itu (idle compaction 54 menit < TTL 1 jam). `[READ]`

Kontradiksi yang belum terselesaikan: apakah compaction sebaiknya dijadwalkan berbasis **token threshold** (Codex: `auto_compact_limit`; Goose: 225K) atau berbasis **waktu relatif TTL** (Claude Code: idle 54 menit). Keduanya hidup di produk berbeda. `[GAP]`

### 6.2 Subagent dan fork

- Fork subagent mewarisi konteks parent. Pada harness cache-stabil → hit. Pada yang tidak → prefill dingin penuh. `[READ]` (Letort)
- Neuralwatt **tidak** menemukan spawn subagent sebagai penyebab break di lab mereka `[READ]` — tapi **tool-list change** yang sering menyertai subagent attach adalah penyebab. Ini nuansa penting: yang merusak bukan subagent-nya, tapi perubahan daftar tool yang menyertainya.

### 6.3 Skills / progressive disclosure / tool search

Ketegangan desain yang eksplisit di korpus:

- Anthropic Agent Skills: metadata skill (name+description) dimuat di system prompt saat startup; body dimuat **saat dibutuhkan** lewat pembacaan file. Level 3+: file tambahan. Progressive disclosure ini secara alami **menambah token ke suffix**, bukan mengedit prefix — jadi kompatibel dengan cache. `[READ]`
- Tapi bila harness memuat skill dengan **menyisipkan konten ke system prompt** (bukan sebagai tool result), itu edit prefix → bust.
- Manus: melarang dynamic tool add/remove karena alasan cache. `[READ]`
- Anthropic code-execution-with-MCP & tool search: justru mendorong pemuatan tool on-demand; klaim penghematan 150.000 → 2.000 token (98,7%). `[READ]`

Resolusi yang muncul (belum diformalkan di satu tempat): **muat tool/skill lewat mekanisme yang menambah ke akhir konteks** (tool result / pembacaan file), bukan dengan merombak array `tools` di depan. Anthropic menyediakan mekanisme persis untuk ini: `inline-tools-2026-09-15` (tool ditambahkan via pesan mid-conversation). Hanya saja, ini beta dan hanya di Anthropic. `[READ]`

### 6.4 Memory

Penulis Neuralwatt di HN: *"when we debug low cache rates with users probably culprit #1 is usually some memory system. Many of those memory systems are trading a stable prefix for the ability to augment the current turn's request with some new memory data. For some this may be the right trade-off, but the impact is slower response times due to the extra prefill compute."* `[READ]`

Ini adalah salah satu kutipan paling berguna di seluruh korpus: **memory system dan cache-stability adalah trade-off eksplisit**, dan vendor memory hampir selalu memasarkannya tanpa menyebut sisi biaya ini. `[READ]`

---

## 7. Metrik dan pengukuran

### 7.1 Field yang harus dibaca per provider

| Provider | Field | Catatan |
|---|---|---|
| Anthropic | `cache_creation_input_tokens`, `cache_read_input_tokens`, `input_tokens` | `input_tokens` = token **setelah** breakpoint terakhir. Semua 0 → prompt tidak ter-cache (kemungkinan di bawah minimum). |
| OpenAI | `cached_tokens` | dihitung dari breakpoint terakhir yang cocok dikurangi hidden system tokens, dibulatkan ke bawah kelipatan 128. |
| DeepSeek | `prompt_cache_hit_tokens`, `prompt_cache_miss_tokens` | |
| Gemini | `usage.total_cached_tokens` | |
| Self-hosted | metrik prefix-cache vLLM / llama.cpp | |

Sumber: docs provider masing-masing `[READ]`

### 7.2 Metrik turunan yang lebih baik daripada "hit rate"

**Uncached share per turn** = uncached_input_tokens / total_input_tokens. Diplot terhadap kedalaman turn. Band referensi: 1,6–3% sehat, 8–11% bocor, alarm >5%. `[READ]`

Alasan hit rate menyesatkan: 97% → 92% terdengar seperti "turun 5 poin", padahal prefill naik 2,7x. `[READ]`

### 7.3 Tes first-changed-byte

Prosedur audit 1 minggu yang diusulkan Letort: `[READ]`

1. Pilih satu agen dengan loop panjang; aktifkan logging field cache provider.
2. Jalankan task 50 turn, plot uncached share vs nomor turn. Setiap lompatan = break.
3. Untuk tiap break, ambil prompt penuh turn N dan N+1, diff ke **byte pertama yang berubah**, klasifikasikan komponen penulisnya.
4. Target: byte pertama yang berubah selalu berada di awal blok terbaru yang ditambahkan, di **setiap** turn.

Eskalasi: bila uncached share melewati ambang, atau satu turn membaca ulang >50% prompt setelah 128K token, log byte pertama + komponen penulisnya, dan pemilik on-call adalah **tim harness**, bukan tim model. `[READ]`

### 7.4 Catatan penting soal observability

Letort mencatat bahwa **tidak ada harness yang melaporkan cached-token ratio atau offset byte-pertama-berubah kepada operator**, dan menyebut ini sebagai gap produk. `[READ]`

Itu berarti: kalau kamu memakai harness apa pun hari ini, pengukuran ini harus kamu pasang sendiri di lapisan proxy/log.

---

## 8. Studi kasus biaya nyata

### 8.1 Tagihan Bedrock $37.901,73 karena satu cache miss

Thread HN: https://news.ycombinator.com/item?id=47933355 (28 Apr 2026) `[READ]`

Rantai: Droid → API kompatibel-OpenAI → LiteLLM → AWS Bedrock → Claude Opus 4.6. Setiap lapisan "terlihat mendukung prompt caching", jadi diasumsikan bekerja.

Angka yang dilaporkan:

| Item | Token | Biaya |
|---|---|---|
| Uncached input | ~6,47 M | **~$35.600** |
| Cache read input | ~1,67 M | ~$918 |
| Cache write input | ~101 M | ~$698 |
| Output | ~25 M | ~698 |
| **Gross** | | **$37.901,73** |
| Ditutup kredit AWS | | ~$8.026,54 |
| **Net** | | **~$29.875,19** |

Pelajaran yang dirumuskan penulisnya sendiri: *"If caching is misconfigured or partially effective, the failure mode is not a small inefficiency. It is a runaway cloud bill."* Dan: *"Credits are applied" is not the same as "you will notice the bad cost structure early."* `[READ]`

Catatan skeptis: ini laporan anekdotal satu insiden, bukan pengukuran terkontrol. Tapi rasionya (uncached 6,47B vs cache read 1,67B ≈ 3,9:1) konsisten dengan pola "caching sebagian" yang digambarkan Neuralwatt. `[READ]`

### 8.2 Token burn internal OpenAI

Dikutip Reid Marlow: pada tarif API internal, token harian melebihi **$600** untuk median peneliti dan **$7.000** untuk 10% teratas. `[READ]` (via https://reidmarlow.com/how-long-horizon-agents-kept-busting-the-prompt-cache/ — sumber primer laporan OpenAI **belum diverifikasi** `[GAP]`)

### 8.3 Hasil eval Deep Agents

−49% sampai −80% biaya token pada trajektori agen nyata hanya dari prompt caching yang benar. `[READ]`

### 8.4 Paper prompt caching untuk beban agentic

arXiv 2601.06007: evaluasi lintas OpenAI/Anthropic/Google pada DeepResearch Bench, >500 sesi agen, system prompt 10.000 token. Hasil: **biaya turun 41–80%**, **TTFT membaik 13–31%**. Temuan yang berlawanan dengan intuisi: **naive full-context caching bisa justru menaikkan latensi**; strategi yang lebih konsisten adalah menaruh konten dinamis di akhir system prompt, menghindari dynamic traditional function calling, dan mengecualikan tool result dinamis. `[READ]`

---

## 9. Kontradiksi

Dicatat apa adanya; tidak diselesaikan di sini.

### K1. "Cache adalah masalah provider" vs "cache adalah masalah harness"

- **Sisi A**: cache diurus provider; harness tinggal memanggil API. (Posisi implisit banyak tim; tidak ada dokumen tunggal yang membelanya secara eksplisit di korpus ini.)
- **Sisi B**: Neuralwatt mengukur bahwa **semua** break di lab mereka berasal dari harness. Codex menulis sendiri bahwa mereka "go to great lengths to ensure cache hits". `[READ]`

### K2. Apakah hit rate metrik yang layak dikejar?

- **Sisi A (Manus)**: KV-cache hit rate adalah metrik **tunggal terpenting** untuk agen produksi. `[READ]`
- **Sisi B (komentator HN)**: *"I don't think that cache hit rate is a very useful metric to optimize for, much better to come up with an approximate cost model and benchmark task completions."* `[READ]`
- **Sisi C (Letort)**: metrik yang benar bukan hit rate, tapi **uncached share** — dan itu tetap layak dikejar karena non-linear. `[READ]`

### K3. Dynamic tool loading: hemat konteks vs bunuh cache

- **Manus**: jangan pernah menambah/menghapus tool mid-iteration; pakai masking. `[READ]`
- **Anthropic**: dorong tool search / progressive disclosure / code execution with MCP; klaim 98,7% penghematan token. `[READ]`
- **Anthropic juga**: menyediakan `inline-tools-2026-09-15` supaya tool bisa ditambah tanpa merusak prefix. `[READ]`
- **Sintesis yang mungkin (belum ditegaskan sumber mana pun)**: keduanya bisa benar bila tool dimuat ke **suffix** ketimbang merombak array `tools`. `[GAP — perlu verifikasi eksplisit]`

### K4. Compaction: threshold token vs timer TTL

- Codex: threshold `auto_compact_limit`. Goose: cap 225K. `[READ]`
- Claude Code: idle compaction 54 menit (< TTL 1 jam). `[READ]`
- Tidak ada sumber yang membandingkan keduanya secara langsung. `[GAP]`

### K5. Apakah cache-stability membatasi kemampuan produk

- Neuralwatt/Letort memperlakukan setiap edit prefix sebagai kesalahan. `[READ]`
- Tapi komentator HN membalik: *"it can be very strategic to break context. E.g., after chasing a bug for a while it does make sense to summarise all the approaches that did not work."* `[READ]`
- Artinya: **cache break yang disengaja dan terukur** berbeda dari **cache break karena kelalaian**. Korpus ini tidak menemukan sumber yang memformalkan perbedaan itu. `[GAP]`

### K6. Efektivitas caching sebagian

- Manfaat caching besar (−49% s/d −80%). `[READ]`
- Tapi insiden $38K menunjukkan caching **sebagian** bisa lebih berbahaya daripada tidak caching sama sekali, karena memberi rasa aman palsu sambil tetap membakar biaya. `[READ]` (inferensi dari angka, bukan pernyataan penulis)

---

## 10. Sumber

**Primer / dokumen resmi**
1. Anthropic — Prompt caching docs. https://platform.claude.com/docs/en/build-with-claude/prompt-caching `[READ]`
2. OpenAI — Prompt caching guide. https://developers.openai.com/api/docs/guides/prompt-caching `[READ]`
3. DeepSeek — Context Caching. https://api-docs.deepseek.com/guides/kv_cache `[READ]`
4. DeepSeek — Models & Pricing. https://api-docs.deepseek.com/quick_start/pricing `[READ]`
5. Gemini API — Context caching. https://ai.google.dev/gemini-api/docs/caching `[READ]`
6. OpenAI — Unrolling the Codex agent loop. https://openai.com/index/unrolling-the-codex-agent-loop/ `[READ]`

**Blog praktisi / analisis**
7. Manus (Yichao 'Peak' Ji) — Context Engineering for AI Agents. 18 Jul 2025. https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus `[READ]`
8. Brian Letort — "Cache-stable harnesses: every cache break the provider measured was the harness's own edit" (AI Stack Weekly W42). 17 Okt 2026. https://www.brianletort.ai/industry/agents/2026-W42 `[READ]`
9. Reid Marlow — How Long-Horizon Agents Kept Busting the Prompt Cache. 23 Sep 2026. https://reidmarlow.com/how-long-horizon-agents-kept-busting-the-prompt-cache/ `[READ]`
10. LangChain — Prompt Caching with Deep Agents. 26 Jun 2026. https://www.langchain.com/blog/deep-agents-prompt-caching `[READ]`

**Paper**
11. Prompt caching for agentic workloads (arXiv 2601.06007). `[READ]` (abstrak)

**Diskusi komunitas**
12. HN — "$38k AWS Bedrock bill caused by a simple prompt caching miss". 28 Apr 2026. https://news.ycombinator.com/item?id=47933355 `[READ]`
13. HN — komentar tentang harness yang mengubah konteks sebelumnya. https://news.ycombinator.com/item?id=48257820 `[READ]`
14. HN — komentar "the thing that surprises me is that any of the popular harnesses break cache". https://news.ycombinator.com/item?id=50125430 `[READ]`

**Belum tercakup (GAP)**
- Laporan primer Neuralwatt (16 Okt 2026) — belum dibaca langsung, hanya lewat ringkasan Letort.
- Laporan OpenAI "research acceleration" yang mengutip $600/$7.000 token burn — belum diverifikasi.
- Perbandingan formal compaction berbasis threshold vs berbasis TTL.
- Formalisasi "disengaja vs kelalaian" untuk cache break.
- Data privacy/tenant isolation prompt cache (lihat paket C).
