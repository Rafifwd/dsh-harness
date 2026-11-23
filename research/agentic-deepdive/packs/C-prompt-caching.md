# Kompendium Lengkap: Prompt Caching & KV-Cache Economics untuk Sistem Agen (State of the Art — November 2026)

> **Dokumen Investigasi Riset & Corpus Ilmiah**  
> **Penyusun:** AI Systems Research Reader  
> **Tanggal Kurasi:** November 2026  
> **Bahasa:** Prosa Bahasa Indonesia dengan Nomenklatur Teknis Bahasa Inggris (English Technical Terms)  
> **Lokasi File:** `/home/rafif/Projects/dst-routing-v3/research/agentic-deepdive/packs/C-prompt-caching.md`

---

## Daftar Isi
1. [Taksonomi dan Anatomi Mekanisme Prompt Caching](#1-taksonomi-dan-anatomi-mekanisme-prompt-caching)
2. [Matriks Komparasi Mekanika Lintas 11 Provider](#2-matriks-komparasi-mekanika-lintas-11-provider)
3. [Analisis Mendalam Mekanika Per Provider](#3-analisis-mendalam-mekanika-per-provider)
4. [Infrastruktur Self-Hosted & Arsitektur KV Cache](#4-infrastruktur-self-hosted--arsitektur-kv-cache)
5. [Tinjauan Literatur Ilmiah & Paper Kunci](#5-tinjauan-literatur-ilmiah--paper-kunci)
6. [Matematika Ekonomi, Kalkulus Titik Impas, dan Dinamika Agent Loop](#6-matematika-ekonomi-kalkulus-titik-impas-dan-dinamika-agent-loop)
7. [Taksonomi Invalidation Cache: Matriks Matriks Pembatalan Prefiks](#7-taksonomi-invalidation-cache-matriks-pembatalan-prefiks)
8. [Perilaku Khusus Thinking Block & Reasoning Tokens](#8-perilaku-khusus-thinking-block--reasoning-tokens)
9. [Vulnerabilitas Keamanan, Isolasi Tenant, & Side-Channel Timing Attacks](#9-vulnerabilitas-keamanan-isolasi-tenant--side-channel-timing-attacks)
10. [Studi Kasus Kegagalan Nyata (Post-Mortem Analisis)](#10-studi-kasus-kegagalan-nyata-post-mortem-analisis)
11. [Kontradiksi Teridentifikasi dalam Literatur & Dokumentasi](#11-kontradiksi-teridentifikasi-dalam-literatur--dokumentasi)
12. [Sumber & Indeks Bibliografi](#12-sumber--indeks-bibliografi)

---

## 1. Taksonomi dan Anatomi Mekanisme Prompt Caching

*Status Bagian: ACTUALLY READ*

Dalam arsitektur *Large Language Model* (LLM), operasi inferensi terbagi secara fundamental menjadi dua fase: **Prefill Phase** (memproses seluruh token input secara paralel untuk mengkalkulasi matriks atensi) dan **Decode Phase** (menghasilkan token keluaran secara autoregresif, satu per satu). Komputasi pada fase prefill menghasilkan *tensor aktivasi perantara* berupa **Key-Value (KV) states** pada setiap layer transformer. 

Tanpa optimasi, sistem agen multi-turn berhadapan dengan masalah komputasional kuadratik: setiap turn baru mengharuskan model menghitung ulang representasi KV untuk seluruh riwayat interaksi sebelumnya. **Prompt Caching** (atau *KV-Cache Reuse*) adalah mekanisme penyimpanan KV states pada media memori berkecepatan tinggi (VRAM GPU, SRAM LPU, Host RAM, atau NVMe SSD terdistribusi) sehingga request berikutnya yang memiliki **prefiks byte-identik** dapat melompati fase prefill untuk segmen tersebut, langsung memulai decoding atau hanya mengkomputasi token diferensial (*suffix*).

```
┌────────────────────────────────────────────────────────────────────────┐
│                   LLM PROMPT INFERENCE ANATOMY                         │
│                                                                        │
│  REQUEST N:                                                            │
│  ┌──────────────────────┬───────────────────────┬───────────────────┐  │
│  │ System Prompt & Tools│ Project Context & Repo│ Turn 1..k History │  │
│  └──────────────────────┴───────────────────────┴───────────────────┘  │
│            │                       │                      │            │
│            ▼                       ▼                      ▼            │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ KV TENSOR COMPUTATION (Prefill Phase: O(L) FLOPs, O(L) Memory)   │  │
│  └──────────────────────────────────┬───────────────────────────────┘  │
│                                     │ WRITE                            │
│                                     ▼                                  │
│                          ┌─────────────────────┐                       │
│                          │ PROMPT CACHE STORE  │                       │
│                          │ (GPU VRAM / SSD)    │                       │
│                          └──────────┬──────────┘                       │
│                                     │ READ (0.02x - 0.1x cost)         │
│  REQUEST N+1 (Append-Only):         ▼                                  │
│  ┌──────────────────────────────────────────────┐ ┌─────────────────┐  │
│  │ Identical Cached Prefix (Turn 1..k)          │ │ New Turn k+1    │  │
│  │ [CACHE HIT: SKIPS PREFILL FLOPs]             │ │ [FRESH PREFILL] │  │
│  └──────────────────────────────────────────────┘ └─────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

Secara garis besar, implementasi prompt caching di industri terbagi ke dalam dua paradigma kontrol:
1. **Implicit Caching (Automatic Prefix Caching / APC):** Provider atau engine inferensi secara transparan memeriksa hash token dari urutan input. Jika sistem mendeteksi kesamaan prefiks dengan blok KV yang masih aktif di memori, cache hit langsung diaplikasikan tanpa membutuhkan instruksi developer khusus (misal: DeepSeek, Gemini 4, Groq, Fireworks, vLLM).
2. **Explicit Caching (Breakpoint-based Caching):** Developer secara deklaratif menyematkan *cache breakpoints* atau *control markers* pada batas struktur data tertentu dalam payload JSON. Sistem hanya menulis atau mencari cache pada titik potong eksplisit tersebut (misal: Anthropic `cache_control`, OpenAI `prompt_cache_breakpoint`).

---

## 2. Matriks Komparasi Mekanika Lintas 11 Provider

*Status Bagian: ACTUALLY READ*

Tabel komparasi komprehensif di bawah ini memetakan parameter operasional, fitur kontrol, dan mekanisme telemetri dari 11 penyedia LLM utama per November 2026.

| Provider | Model Flagship | Explicit Breakpoint? | TTL Default & Opsi | Prewarm API? | Routing Key? | Minimum Token Threshold | Format Pembacaan Metrik Response |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Anthropic** | Claude Sonnet 5.5 / Opus 5.5 | **Ya** (Maksimal 4 breakpoint per request via `cache_control: {"type": "ephemeral"}`) | **5 Menit** (Default, refresh gratis per hit); **1 Jam** (Opsi write 2.0x input price) | **Ya** (`max_tokens: 0`, mengembalikan `stop_reason: "max_tokens"`) | **Tidak** (Otomatis berbasis org/workspace hash) | **512 token** (Sonnet 5.5, Opus 5.5, Haiku 5.5); **1,024 token** (Sonnet 4.6); **4,096 token** (Opus 4.6, Haiku 4.5) | `usage.cache_read_input_tokens`, `usage.cache_creation_input_tokens`, `usage.input_tokens` |
| **OpenAI** | GPT-5.6 / GPT-6.1 Sol | **Ya** (GPT-5.6+ mode `explicit`, 4 write slots via `prompt_cache_breakpoint`) | **30 Menit** (Default, write 1.25x); **12 Jam** (Responses API, write 2.5x); Model lama: `in_memory` / `24h` | **Ya** (`prompt_cache_options.prewarm: true` di Responses API) | **Ya** (`prompt_cache_key`, wajib di pre-GPT-5.6; opsional/akuntansi di GPT-5.6+) | **1,024 token** (Visible tokens, tidak termasuk hidden system tokens) | `usage.input_tokens_details.cached_tokens`, `usage.input_tokens_details.cache_write_tokens`, `ttl_30m_tokens`, `ttl_12h_tokens` |
| **DeepSeek** | DeepSeek-V4.1-Flash / V4-Pro | **Tidak** (Otonom Context Caching on Disk) | **Beberapa Jam s/d Beberapa Hari** (Manajemen otomatis, LRU disk persist) | **Tidak** (Otomatis persisted pada batas request/interval) | **Tidak** (Otomatis via prefix hashing terdistribusi) | Tidak ada limit kaku (Pola matching berbasis *Cache Prefix Unit*) | `usage.prompt_cache_hit_tokens`, `usage.prompt_cache_miss_tokens` |
| **Google Gemini** | Gemini 4 Argon / Gemini 3.8 Flash | **Tidak** untuk Gemini 4 / Interactions API (Hanya implicit); Ya untuk model lama via `generateContent` | Implisit/Ephemeral; Model lama: 1 jam storage billing | **Tidak** | **Tidak** (Menggunakan `previous_interaction_id` untuk stateful) | **4,096 token** (Gemini 4 Argon, 3.8 Flash, 3.6 Flash); **2,048 token** (Gemini 2.5 Flash/Pro) | `usage.total_cached_tokens` *(Catatan: Turn baru harus $\ge 2.050$ token agar cache penuh digunakan)* |
| **AWS Bedrock** | Claude Opus 4.6 / Sonnet 4.6 on Bedrock | **Ya** (Mengikuti spesifikasi Anthropic `cache_control` pada Converse API) | **5 Menit** (Default); 1 Jam tergantung region/deployment | **Ya** (Untuk backend Claude via `max_tokens: 0`) | **Ya** (Session affinity / endpoint routing) | Mengikuti model Anthropic backend (misal 1,024 / 4,096 token) | `usage.cacheReadInputTokenCount`, `usage.cacheWriteInputTokenCount`, `usage.inputTokens` |
| **Fireworks AI** | Llama-3.3-70B / DeepSeek-V3 | **Tidak** (Automatic Prefix Caching) | Ephemeral di GPU replica memory | **Tidak** | **Ya** (Wajib via HTTP header `x-session-affinity` di Serverless) | [UNVERIFIED] $\sim$512 token boundary | `usage.prompt_tokens_details.cached_tokens` |
| **Groq** | LPU inference / GPT-OSS 120B | **Tidak** (Automatic Prefix Caching pada SRAM/LPU) | Ephemeral in-memory (beberapa menit inaktivitas) | **Tidak** | **Tidak** (Otomatis via prefix hash) | Tergantung model (Tersedia otomatis untuk model enterprise tertentu) | `usage.prompt_tokens_details.cached_tokens` (Diskon 50% untuk input tokens) |
| **OpenRouter** | Multi-provider Gateway | **Pass-through** (Meneruskan header `cache_control` Anthropic & OpenAI) | Mengikuti provider upstream target | **Pass-through** (Jika upstream mendukung) | **Pass-through** | Mengikuti provider upstream | `usage.prompt_tokens_details.cached_tokens` |
| **xAI** | Grok-2 / Grok-3 | **Tidak** (Automatic Prefix Caching pada pesan identik) | Ephemeral in-memory | **Tidak** | **Tidak** (Otomatis exact prefix match) | [UNVERIFIED] $\sim$1,024 token | `usage.prompt_tokens_details.cached_tokens` |
| **Mistral AI** | Mistral Large 2 / Pixtral | **Tidak** (Automatic Prefix Caching pada chat completions) | Ephemeral in-memory | **Tidak** | **Ya** (Parameter `cache_key` / `prompt_mode` pada chat API) | [UNVERIFIED] $\sim$1,024 token | `usage.prompt_tokens_details.cached_tokens` (Ditagih 10% dari standar input) |
| **Together AI** | Together Inference Engine | **Tidak** (Automatic Prefix Caching terdistribusi) | Ephemeral di GPU pool | **Tidak** | Otomatis via prefix hash worker routing | [UNVERIFIED] $\sim$1,024 token | `usage.prompt_tokens_details.cached_tokens` |

---

## 3. Analisis Mendalam Mekanika Per Provider

*Status Bagian: ACTUALLY READ*

### 3.1 Anthropic (Claude Ecosystem)
* Sumber Primer: [Anthropic Prompt Caching Documentation](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) (Aktif per akhir 2026); [Lessons from building Claude Code](https://claude.dev/blog/lessons-from-building-claude-code-prompt-caching-is-everything) (30 April 2026).
* **Mekanisme Breakpoint & Lookback:**
  Anthropic menerapkan hierarki kaku dalam parsing prefiks: `tools` $\rightarrow$ `system` $\rightarrow$ `messages`. Developer dapat menempatkan hingga 4 breakpoint menggunakan objek `cache_control: {"type": "ephemeral"}` atau menggunakan mode otomatis *top-level automatic caching* (yang secara otomatis memindahkan breakpoint ke blok terakhir yang memenuhi syarat).
  
  Mekanisme pencarian cache Anthropic beroperasi dengan **20-block lookback window**. Ketika request masuk, sistem menghitung cryptographic hash pada breakpoint. Jika hash tidak ditemukan di KV store, engine akan melakukan *walk backward* hingga maksimal 20 posisi blok konten sebelumnya untuk menemukan *write* yang pernah dibuat oleh request terdahulu. Pada API Claude, satu rangkaian panggilan tool (`tool_use`) paralel dihitung sebagai satu posisi blok tunggal, demikian pula satu deretan hasil eksekusi tool (`tool_result`), sehingga turn agen dengan eksekusi paralel tidak menguras kuota 20-block window secara prematur.
* **Struktur Harga (Billing Multipliers):**
  - **Base Input / Output:**
    - Claude Opus 5.5: Base Input $4 / MTok, Output $20 / MTok.
    - Claude Sonnet 5.5: Base Input $2 / MTok, Output $10 / MTok.
    - Claude Haiku 5.5: Base Input $0.10 / MTok ($\le$100k) / $0.50 (>100k), Output $0.50 / $2.50 / MTok.
  - **5-Minute TTL Writes:** Ditagih $1.25\times$ dari base input price (misal: Sonnet 5.5 = $2.50 / MTok; Opus 5.5 = $5.00 / MTok).
  - **1-Hour TTL Writes:** Ditagih $2.0\times$ dari base input price (misal: Sonnet 5.5 = $4.00 / MTok; Opus 5.5 = $8.00 / MTok).
  - **Hits and Refreshes (Reads):**
    - Claude Fable 5.1 & Mythos 5.1: $0.025\times$ base input ($0.25 / MTok).
    - Claude Opus 5.5 & Sonnet 5.5: **$0.05\times$ base input** ($0.20 / MTok untuk Opus 5.5; $0.10 / MTok untuk Sonnet 5.5 — diskon 95%).
    - Model Claude lainnya (Opus 5, Sonnet 5, Haiku 5.5): **$0.10\times$ base input** (diskon 90%).
* **Prewarming Cache:** Dilakukan dengan mengirimkan payload lengkap dengan `max_tokens: 0`. Server memproses prefill dan menuliskan KV state ke cache, lalu mengembalikan array `content: []`, `stop_reason: "max_tokens"`, dan blok `usage` terisi penuh tanpa membebankan biaya output tokens. Fitur ini ditolak (`invalid_request_error`) jika request menyertakan `stream: true`, `extended thinking`, atau `structured outputs`.

---

### 3.2 OpenAI (Responses & Chat API)
* Sumber Primer: [OpenAI Prompt Caching Guide](https://developers.openai.com/api/docs/guides/prompt-caching) (Pembaruan GPT-5.6 / GPT-6.1 Sol); [How Long-Horizon Agents Kept Busting the Prompt Cache](https://reidmarlow.com/how-long-horizon-agents-kept-busting-the-prompt-cache/).
* **Mekanisme Breakpoint (Implicit vs Explicit):**
  - Pada model warisan (sebelum GPT-5.6, misal GPT-5, GPT-5.5, GPT-4.1): Caching murni implisit dengan interval reguler per 2,048 token atau kelipatan 128 token.
  - Pada GPT-5.6 dan GPT-6.1: Mendukung mode **Explicit** (`prompt_cache_options.mode: "explicit"`). Developer menandai blok dengan `prompt_cache_breakpoint: {"mode": "explicit", "ttl": "30m" | "12h"}`. Maksimal tersedia 4 slot write per request.
* **Lookup Boundaries:**
  Engine OpenAI memeriksa prefiks yang cocok dari yang terpanjang ke terpendek dengan membatasi kandidat pencarian pada:
  - *Explicit mode:* 2 breakpoint eksplisit pertama dan 50 breakpoint eksplisit terbaru.
  - *Implicit mode:* 2 breakpoint pertama, 50 breakpoint terbaru, breakpoint implisit di akhir pesan eligible terbaru, hingga 20 akhir pesan sebelumnya, serta titik akhir pesan developer inisial.
* **Skema Harga & TTL:**
  - Default TTL: 30 menit (write ditagih $1.25\times$ harga input standar).
  - Extended TTL: 12 jam pada Responses API (write ditagih $2.5\times$ harga input standar).
  - Read Rate: $0.1\times$ (diskon 90%) pada mayoritas model; khusus **GPT-6.1 Sol** dan **GPT-6.1 Terra** ditagih **$0.05\times$** (diskon 95%).
* **Prewarm API:** Dijalankan dengan menetapkan `prompt_cache_options.prewarm: true` pada Responses API.
* **Routing Key (`prompt_cache_key`):**
  Di model sebelum GPT-5.6, request yang melampaui 15 request/menit dapat mengalami *overflow routing* ke node GPU lain. `prompt_cache_key` digunakan untuk menstabilkan affinity routing. Pada GPT-5.6+, routing dioptimalkan secara otomatis oleh OpenAI, dan parameter `prompt_cache_key` difungsikan untuk akuntansi terisolasi antar penyewa (*tenant accounting*) guna mencegah *cache probing attacks*.

---

### 3.3 DeepSeek (Context Caching on Disk)
* Sumber Primer: [DeepSeek API Docs — Context Caching](https://api-docs.deepseek.com/guides/kv_cache/); [DeepSeek Models & Pricing](https://api-docs.deepseek.com/quick_start/pricing) (5 November 2026).
* **Arsitektur Disk-Backed KV Cache:**
  DeepSeek mengimplementasikan Context Caching pada media penyimpanan sekunder (High-Speed NVMe Solid-State Disk) yang terintegrasi secara transparan. Setiap request pengguna memicu konstruksi disk cache. Berkat arsitektur **Multi-Head Latent Attention (MLA)**, representasi KV dikompresi ke dalam ruang laten berdimensi rendah ($d_c = 512$), memangkas ukuran fisik KV cache hingga 93.3% dibanding arsitektur Multi-Head Attention (MHA) konvensional. Hal ini memungkinkan DeepSeek mempertahankan jutaan token KV di level disk cluster dengan biaya sangat rendah.
* **Mekanisme Cache Prefix Unit:**
  Karena beroperasi dengan mekanisme atensi sliding window, cache dicatat dalam bentuk unit independen (*Cache Prefix Unit*):
  1. *Persistence pada batas request:* Unit dibuat pada posisi akhir input pengguna dan posisi akhir output asisten.
  2. *Deteksi prefiks bersama:* Jika sistem mendeteksi kesamaan prefiks pada multi-request (misal $A+B$ dan $A+C$), sistem secara otomatis memotong dan menyimpan $A$ sebagai Cache Prefix Unit mandiri.
  3. *Persistence interval token:* Untuk konteks super-panjang, unit dipotong secara berkala pada interval token tetap.
* **Diskon Ekstrem (Rasio 1:50):**
  - Model `deepseek-flash` (DeepSeek-V4.1-Flash-1017):
    - Cache Hit (Off-Peak): **$0.003 / 1M token** ($0.006 peak).
    - Cache Miss (Off-Peak): **$0.15 / 1M token** ($0.30 peak).
    - **Rasio Diskon: Tepat 1:50 (Penghematan 98%!)**.
    - Output: $0.60 / 1M token (off-peak).
  - Model `deepseek-v4-pro` (DeepSeek-V4-Pro-0813):
    - Cache Hit (Off-Peak): $0.022 / 1M token ($0.044 peak).
    - Cache Miss (Off-Peak): $0.66 / 1M token ($1.32 peak).
    - **Rasio Diskon: 1:30 (Penghematan 96.67%)**.

---

### 3.4 Google Gemini & Interactions API
* Sumber Primer: [Google AI Studio — Context Caching](https://aistudio.google.com/docs/caching); [LangChain Deep Agents Caching](https://www.langchain.com/blog/deep-agents-prompt-caching).
* **Aturan Ambang Batas Minimum:**
  Gemini menerapkan batas token minimum yang ketat agar cache aktif:
  - 4,096 token: Gemini 4 Argon, Gemini 3.8 Flash, Gemini 3.6 Flash, Gemini 3.1 Pro Preview.
  - 2,048 token: Gemini 2.5 Flash, Gemini 2.5 Pro.
* **Paradoks Agent Loop Gemini 4 (Threshold 2.050 Token):**
  Dokumentasi resmi Google AI Studio menegaskan aturan khusus untuk multi-turn dan agent loop pada lini **Gemini 4 (Argon dan model setelahnya)**:
  > *"Gemini caches the full previous request only if the new request adds at least 2,050 tokens. Model output, thought, and function results all count toward this total. For smaller additions, Gemini re-processes the last 2,050 tokens of the previous request at the standard input rate."*
  
  Implikasi arsitektural: Jika sebuah agen melakukan turn kecil (misal hanya mengirimkan tool result pendek 200 token), sistem **tidak melakukan full cache hit**, melainkan mengenakan biaya komputasi input standar pada 2.050 token terakhir dari request sebelumnya!

---

### 3.5 AWS Bedrock, Fireworks AI, Groq, dan Ekosistem Gateway
* Sumber: [HN Discussion $38k Bedrock Bill](https://news.ycombinator.com/item?id=47933355); [Groq Prompt Caching Docs](https://console.groq.com/docs/prompt-caching); [Fireworks Prompt Caching Guide](https://docs.fireworks.ai/guides/prompt-caching).
* **AWS Bedrock:** Menggunakan Converse API. Mendukung prompt caching untuk model Claude dengan menerjemahkan struktur pesan. Namun, integrasi melalui abstraction layer pihak ketiga (seperti LiteLLM atau generic OpenAI wrappers) kerap kali secara diam-diam membuang blok `cache_control` jika format payload tidak dikonversi secara sempurna, memicu kegagalan hening (*silent failure*) yang berujung pada tagihan uncached penuh.
* **Fireworks AI:** Menyediakan APC berbasis cluster GPU memory. Pada mode *serverless deployment*, KV cache bersifat lokal per replika GPU. Tanpa menyertakan HTTP header `x-session-affinity`, load balancer akan merutekan request agen secara acak ke berbagai replika, mengakibatkan cache hit rate merosot drastis mendekati 0%.
* **Groq LPU:** Menggunakan memori SRAM on-chip berkecepatan terabit per detik. Menawarkan pemotongan harga 50% untuk cache hit pada model seperti `openai/gpt-oss-120b` ($0.075/M cached vs $0.15/M uncached), memberikan latensi TTFT di bawah 30 milidetik.

---

## 4. Infrastruktur Self-Hosted & Arsitektur KV Cache

*Status Bagian: ACTUALLY READ*

Bagi organisasi yang mengoperasikan infrastruktur inferensi mandiri (on-premise atau private cloud), pemahaman atas alokasi fisik KV-cache dan algoritma manajemen memori GPU menjadi penentu kelayakan ekonomi sistem agen.

### 4.1 Matematika dan Biaya Memori KV Cache (VRAM Overhead)
Pada model transformer standar berbasis Multi-Head Attention (MHA), memori yang dibutuhkan untuk menyimpan KV cache bagi satu token ditentukan oleh parameter dimensi model:

$$\text{Bytes per Token} = 2 \times n_{\text{layers}} \times n_{\text{kv\_heads}} \times d_{\text{head}} \times b_{\text{precision}}$$

Di mana faktor 2 merepresentasikan tensor Key dan Value.

**Studi Kasus: LLaMA-3-70B (Grouped-Query Attention / GQA)**
- $n_{\text{layers}} = 80$
- $n_{\text{kv\_heads}} = 8$
- $d_{\text{head}} = 128$
- Presisi FP16 ($b_{\text{precision}} = 2$ bytes)

$$\text{Ukuran Memori per Token} = 2 \times 80 \times 8 \times 128 \times 2 = 327,680\text{ bytes} \approx 320\text{ KB/token}$$

Untuk satu sesi agen dengan context window terisi penuh sebesar 128,000 token:

$$\text{Total VRAM KV Cache} = 320\text{ KB} \times 128,000 = 40,960,000\text{ KB} \approx \mathbf{40.96\text{ GB VRAM}}$$

Artinya, satu sesi percakapan panjang menghabiskan lebih dari setengah kapasitas memori satu kartu GPU NVIDIA A100/H100 (80GB) hanya untuk menampung KV cache, di luar bobot model! Inilah alasan mendasar mengapa provider menerapkan batas TTL (5 hingga 30 menit) dan mengenakan surcharge biaya write ($1.25\times - 2.5\times$).

---

### 4.2 vLLM: Automatic Prefix Caching (APC) via PagedAttention
* Sumber: [vLLM Documentation — Automatic Prefix Caching](https://docs.vllm.ai/en/stable/features/automatic_prefix_caching/) (2024–2026).
* **Mekanisme PagedAttention:** Terinspirasi dari virtual memory paging pada sistem operasi, PagedAttention memecah KV cache menjadi blok-blok berukuran tetap (*KV Blocks*, umumnya 16 atau 32 token). Blok-blok ini tidak perlu dialokasikan pada memori GPU yang contiguous.
* **Block Hashing & LRU Eviction:**
  Ketika `--enable-prefix-caching` diaktifkan, `BlockManager` vLLM menghitung hash kriptografis dari setiap blok token:
  $$\text{Hash}_{\text{block } i} = \text{Hash}(\text{Tokens in block } i, \text{Hash}_{\text{block } i-1})$$
  Jika request baru membawa urutan token yang cocok dengan hash blok yang telah ada di GPU, vLLM memetakan tabel halaman logis request tersebut ke blok fisik yang sama dan menaikkan *reference count*. 
  Ketika sebuah request selesai, reference count diturunkan. Blok dengan reference count 0 tidak langsung dimusnahkan, melainkan dipindahkan ke antrean **Least Recently Used (LRU)**. Jika alokasi VRAM mencapai ambang batas kritis, vLLM melakukan evict pada blok-blok berstatus LRU tertua.

---

### 4.3 SGLang: RadixAttention
* Sumber: [SGLang: Efficient Execution of Structured Language Model Programs](https://arxiv.org/abs/2312.07104) (Lianmin Zheng et al., arXiv:2312.07104, Desember 2023 / Juni 2024).
* **Struktur Data Radix Tree:**
  Berbeda dari vLLM yang mengelola blok secara linear di tabel halaman, SGLang memformalkan manajemen KV cache ke dalam struktur pohon terkompresi (**Radix Tree** atau Compacted Trie). Node dalam pohon merepresentasikan titik percabangan, sedangkan edge merepresentasikan urutan token arbitrary yang memetakan ke halaman memori KV.
* **Keunggulan untuk Pola Agenik:**
  RadixAttention secara alami mengoptimalkan pola-pola komputasi agen yang kompleks:
  1. *Multi-turn Chat:* Riwayat percakapan membentuk lintasan linear lurus di pohon.
  2. *Parallel Forking / Tree Search:* Sesi agen yang melakukan eksplorasi bercabang (misal beam search atau memanggil subagen untuk mencoba 3 solusi berbeda) berbagi node induk yang sama secara instan tanpa duplikasi memori.
  3. *Few-shot Caching:* Prompt sistem dan sekumpulan contoh dievaluasi sekali dan menjadi simpul akar permanen.
  Pembersihan memori dilakukan melalui algoritma rekursif LRU eviction yang memotong daun-daun terluar (*leaf nodes*) terlebih dahulu saat memori penuh.

```
       [Root: System Prompt + Tool Schemas]
                     │
       [User Message: Initial Task]
             /               \
   [Branch A: Attempt 1]    [Branch B: Attempt 2]
         │                        │
   [Tool Result A]          [Tool Result B]
```

---

### 4.4 llama.cpp: Slot-Based Prompt Cache Reuse
* Sumber: [GitHub ggml-org/llama.cpp — Discussions #13606 & #8860](https://github.com/ggml-org/llama.cpp/discussions/13606) (Mei 2024 / Mei 2025).
* **Slot Management:** `llama-server` mengelola memori konteks melalui alokasi slot konkuren (`-np / --parallel`).
* **Parameter Operasional:**
  - `cache_prompt = true`: Menginstruksikan server untuk tidak membuang KV state setelah inferensi turn selesai.
  - `--prompt-cache [file]`: Menyimpan snapshot KV cache ke media penyimpanan disk lokal dalam format file biner GGML/GGUF untuk dapat dimuat kembali secara instan saat server direstart.
  - Evaluasi prefix matching dilakukan dengan membandingkan token input dengan array token di slot. Server mengidentifikasi titik divergensi pertama, mempertahankan state hingga indeks `n_past`, dan hanya mengevaluasi token baru yang berada setelah indeks tersebut.

---

## 5. Tinjauan Literatur Ilmiah & Paper Kunci

*Status Bagian: ACTUALLY READ*

### 5.1 Prompt Cache: Modular Attention Reuse (arXiv:2311.04934)
* Sumber: [Prompt Cache: Modular Attention Reuse for Low-Latency Inference](https://arxiv.org/abs/2311.04934) (In Gim, Guojun Chen, Seung-seob Lee, Peter Chen, Baris Kasikci; arXiv:2311.04934, November 2023 / April 2024).
* **Konsep Inti:** Mengidentifikasi bahwa banyak aplikasi LLM menyusun prompt dari segmen teks yang dapat digunakan kembali (*prompt modules*), seperti deklarasi schema, instruksi domain, dan context document.
* **Inovasi Teknis:** Penulis memecahkan ketergantungan posisi absolut dari mekanisme atensi standar. Dengan memanfaatkan format komputasi atensi termodulasi dan modifikasi indeks posisi rotasional (RoPE), Prompt Cache memungkinkan penyimpanan status atensi dari modul-modul independen dan menggabungkannya secara dinamis pada saat inferensi dengan overhead latensi minimal, menghasilkan penurunan TTFT hingga $8\times$ hingga $60\times$ pada beban kerja dokumen terstruktur.

---

### 5.2 CacheBlend: Fast LLM Serving for CAG (arXiv:2405.16444 / EuroSys 2025)
* Sumber: [CacheBlend: Fast Large Language Model Serving for RAG with Cached Knowledge Fusion](https://arxiv.org/abs/2405.16444) (Jiayi Yao et al., arXiv:2405.16444, Mei 2024; Konferensi EuroSys, Maret–April 2025).
* **Masalah:** Pada sistem Retrieval-Augmented Generation (RAG) dan Context-Augmented Generation (CAG), potongan dokumen eksternal di-retrieve secara dinamis. Urutan dokumen yang berubah-ubah merusak prinsip strict prefix matching.
* **Mekanisme Solusi:** CacheBlend memungkinkan penggabungan (*blending*) status KV dari potongan teks yang telah di-cache secara terpisah. Sistem mengidentifikasi bahwa hanya sebagian kecil dari bobot cross-attention yang terdistorsi akibat pergeseran posisi konteks. CacheBlend melakukan komputasi selektif untuk memperbarui representasi KV yang terdampak tanpa menjalankan proses prefill penuh dari awal, menghemat waktu prefill hingga 2.8–7.4$\times$.

---

### 5.3 Algoritma KV Cache Eviction: H2O & StreamingLLM
* Sumber:
  - H2O: [H2O: Heavy-Hitter Oracle for Efficient Generative Inference of Large Language Models](https://arxiv.org/abs/2306.14048) (Zhenyu Zhang et al., NeurIPS 2023, arXiv:2306.14048).
  - StreamingLLM: [Efficient Streaming Language Models with Attention Sinks](https://arxiv.org/abs/2309.17453) (Guangxuan Xiao et al., ICLR 2024, arXiv:2309.17453).
* **H2O (Heavy-Hitter Oracle):**
  Para peneliti menemukan bahwa matriks atensi sangat *sparse*; akumulasi bobot atensi terkonsentrasi pada sebagian kecil token penting yang disebut **Heavy Hitters ($H_2$)**. H2O mempertahankan budget memori KV tetap dengan menyimpan:
  1. Sekumpulan kecil token $H_2$ yang memiliki skor atensi kumulatif tertinggi.
  2. Buffer token lokal terbaru (*recent sliding window*).
  Token di luar kedua kelompok tersebut di-evict dari VRAM. H2O memangkas kebutuhan memori KV hingga 80% dengan degradasi akurasi di bawah 1%.
* **StreamingLLM & Attention Sinks:**
  Menyingkap fenomena kritis dalam arsitektur LLM: model autoregresif menempatkan bias atensi yang sangat masif pada token inisial pertama (posisi 0 hingga 4), terlepas dari apakah token tersebut bermakna semantik atau hanya token newline/whitespace (*Attention Sink phenomenon*). Jika token inisial ini terbuang saat sliding window berjalan, stabilitas komputasi atensi runtuh dan perplexity model meledak menuju kegagalan total.
  StreamingLLM merancang strategi pemotongan memori permanen:
  $$\text{Retained KV} = [\text{Initial 4 Tokens (Sinks)}] + [\text{Recent } K \text{ Tokens (Sliding Window)}]$$
  Formula ini memungkinkan model transformer memproses jutaan token streaming tanpa out-of-memory (OOM) dan tanpa memerlukan fine-tuning ulang.

---

### 5.4 Evaluasi Empiris Prompt Caching Agen: arXiv:2601.06007
* Sumber: [Don't Break the Cache: An Evaluation of Prompt Caching for Long-Horizon Agentic Tasks](https://arxiv.org/abs/2601.06007) (Elias Lumer et al., arXiv:2601.06007, Januari/Agustus 2026).
* **Temuan Utama:**
  Evaluasi komprehensif pertama pada beban kerja agen otonom jangka panjang (*DeepResearch Bench*, melibatkan 500+ sesi agen dengan system prompt 10,000 token lintas OpenAI, Anthropic, dan Google).
  - Prompt caching memotong biaya API sebesar **41% hingga 80%**.
  - Mengakselerasi Time-To-First-Token (TTFT) sebesar **13% hingga 31%**.
  - *Temuan Kontra-Intuitif:* Caching seluruh konteks secara naif (*naive full-context caching*) dapat secara paradoksikal meningkatkan latensi sistem jika terjadi cache thrashing. Sebaliknya, kontrol blok strategis (menempatkan konten dinamis di akhir prompt dan mengecualikan hasil tool dinamis yang bervolume tinggi) memberikan hasil efisiensi yang paling konsisten.

---

## 6. Matematika Ekonomi, Kalkulus Titik Impas, dan Dinamika Agent Loop

*Status Bagian: ACTUALLY READ*

### 6.1 Simulasi Agent Loop 50-Turn dengan Harga Nyata
Sistem agen otonom modern (seperti Codex CLI, Claude Code, atau SWE-agent) mengeksekusi puluhan siklus *Action-Observation*. Mari kita formulasikan dinamika biaya pada loop 50-turn menggunakan model **Claude Sonnet 5.5** (Base Input: $2.00 / MTok, 5m Cache Write: $2.50 / MTok, Cache Read: $0.10 / MTok, Output: $10.00 / MTok).

**Asumsi Parameter Beban Kerja:**
- Komponen Statis (System Instructions, Tool Schemas, Project Repository Map): **15,000 token**.
- Akumulasi Pesan Baru per Turn (User guidance, Tool call, Tool output JSON): **1,000 token per turn**.
- Output yang dihasilkan model per turn: **500 token**.
- Total Turn: **$N = 50$**.

```
Turn 1:  [15,000 static] + [1,000 turn 1]                                 = 16,000 tokens
Turn 2:  [15,000 static] + [1,000 turn 1] + [1,000 turn 2]                = 17,000 tokens
...
Turn 50: [15,000 static] + [50 x 1,000 history]                           = 65,000 tokens
```

#### A. Biaya Tanpa Prompt Caching (Uncached Baseline)
Setiap turn memproses ulang seluruh akumulasi token dari awal:

$$\text{Total Input Tokens} = \sum_{k=1}^{50} (15,000 + 1,000 \times k) = 50 \times 15,000 + 1,000 \times \frac{50 \times 51}{2}$$

$$\text{Total Input Tokens} = 750,000 + 1,275,000 = 2,025,000\text{ tokens } (2.025\text{ MTok})$$

$$\text{Biaya Input} = 2.025\text{ MTok} \times \$2.00 = \mathbf{\$4.050}$$

$$\text{Biaya Output} = (50 \times 500\text{ tokens}) \times \$10.00 / 1\text{M} = 0.025\text{ MTok} \times \$10.00 = \mathbf{\$0.250}$$

$$\mathbf{\text{Total Biaya Eksekusi Tanpa Cache}} = \$4.050 + \$0.250 = \mathbf{\$4.300}$$

#### B. Biaya Dengan Prompt Caching Stabil (Append-Only)
- **Turn 1:** Prefiks 16,000 token ditulis ke cache ($16,000 \times \$2.50 / 1\text{M} = \$0.040$).
- **Turn 2 s/d 50:** Prefiks turn sebelumnya dibaca dari cache pada tarif read ($0.05\times = \$0.10 / \text{MTok}$), sedangkan diferensial 1,000 token baru ditulis ke cache pada tarif write ($1.25\times = \$2.50 / \text{MTok}$).

$$\text{Total Write Tokens} = 16,000 + (49 \times 1,000) = 65,000\text{ tokens } (0.065\text{ MTok})$$

$$\text{Biaya Cache Writes} = 0.065\text{ MTok} \times \$2.50 = \mathbf{\$0.1625}$$

$$\text{Total Read Tokens} = \sum_{k=1}^{49} (15,000 + 1,000 \times k) = 49 \times 15,000 + 1,000 \times \frac{49 \times 50}{2}$$

$$\text{Total Read Tokens} = 735,000 + 1,225,000 = 1,960,000\text{ tokens } (1.960\text{ MTok})$$

$$\text{Biaya Cache Reads} = 1.960\text{ MTok} \times \$0.10 = \mathbf{\$0.1960}$$

$$\text{Total Biaya Input Ter-cache} = \$0.1625 + \$0.1960 = \mathbf{\$0.3585}$$

$$\text{Biaya Output} = \mathbf{\$0.2500}$$

$$\mathbf{\text{Total Biaya Eksekusi Dengan Cache}} = \$0.3585 + \$0.2500 = \mathbf{\$0.6085}$$

$$\mathbf{\text{Penghematan Finansial}} = \frac{\$4.300 - \$0.6085}{\$4.300} = \mathbf{85.85\% \text{ Cost Reduction!}}$$

Komponen biaya input terpangkas secara radikal dari **$4.050** menjadi **$0.3585** (penurunan sebesar **91.15%**).

---

### 6.2 Kalkulus Titik Impas (Break-Even Analysis)
Surcharge penulisan cache ($1.25\times$ hingga $2.5\times$) memunculkan pertanyaan mendasar: berapa kali sebuah prefiks ter-cache harus digunakan kembali (*reuse count*) agar developer mencapai titik impas finansial?

Mari kita definisikan:
- $P_{\text{base}}$ = Harga token input standar tanpa cache.
- $w$ = Pengali harga cache write ($w = 1.25$ untuk 5m Anthropic / 30m OpenAI; $w = 2.0$ untuk 1h Anthropic; $w = 2.5$ untuk 12h OpenAI).
- $r$ = Pengali harga cache read ($r = 0.10$ untuk diskon 90%; $r = 0.05$ untuk diskon 95%).
- $N$ = Total jumlah request yang memanfaatkan prefiks yang sama (1 request inisial write + $N-1$ request read).

Persamaan biaya komparatif:

$$\text{Biaya Uncached} = N \times P_{\text{base}}$$

$$\text{Biaya Cached} = w \times P_{\text{base}} + (N - 1) \times r \times P_{\text{base}}$$

Titik impas tercapai ketika $\text{Biaya Cached} \le \text{Biaya Uncached}$:

$$w + (N - 1)r \le N \implies w - r \le N(1 - r) \implies N \ge \frac{w - r}{1 - r}$$

| Skenario Provider & TTL | Write Multiplier ($w$) | Read Multiplier ($r$) | Kalkulasi $\frac{w - r}{1 - r}$ | Ambang Batas Titik Impas ($N$) |
| :--- | :--- | :--- | :--- | :--- |
| **Anthropic / OpenAI (Standard Short TTL)** | $1.25\times$ | $0.10\times$ | $\frac{1.25 - 0.10}{1 - 0.10} = \frac{1.15}{0.90} \approx 1.278$ | **$N = 2$ Request** (Cukup 1 kali reuse!) |
| **Sonnet 5.5 / GPT-6.1 Sol (Ultra-Discount)** | $1.25\times$ | $0.05\times$ | $\frac{1.25 - 0.05}{1 - 0.05} = \frac{1.20}{0.95} \approx 1.263$ | **$N = 2$ Request** (Cukup 1 kali reuse!) |
| **Anthropic 1-Hour Extended TTL** | $2.00\times$ | $0.10\times$ | $\frac{2.00 - 0.10}{1 - 0.10} = \frac{1.90}{0.90} \approx 2.111$ | **$N = 3$ Request** (Butuh minimal 2 kali reuse) |
| **OpenAI 12-Hour Extended TTL** | $2.50\times$ | $0.10\times$ | $\frac{2.50 - 0.10}{1 - 0.10} = \frac{2.40}{0.90} \approx 2.667$ | **$N = 3$ Request** (Butuh minimal 2 kali reuse) |

#### Ambang Batas Ekspansi Prefiks (Prefix Length Expansion Break-Even)
Dokumentasi OpenAI memformalkan dilema arsitektural: jika sebuah prefiks yang dapat digunakan kembali memiliki panjang $L$ yang berada di bawah batas minimum provider ($M = 1,024$), apakah developer sebaiknya membiarkannya tidak ter-cache, atau sengaja memperpanjangnya (*padding* dengan few-shot examples / dokumentasi) hingga mencapai $M$?

Formula panjang prefiks batas impas:

$$L_{\text{break-even}} = M \left( r + \frac{w - r}{N} \right)$$

Untuk parameter standar OpenAI ($M = 1,024, r = 0.1, w = 1.25$):

$$L_{\text{break-even}} = 1024 \left( 0.1 + \frac{1.15}{N} \right) = 102.4 + \frac{1177.6}{N}$$

Jika sistem direncanakan berjalan sebanyak $N = 10$ request:

$$L_{\text{break-even}} = 102.4 + 117.76 = \mathbf{220.16\text{ token}}$$

**Aturan Keputusan:** Jika panjang prefiks asli $L > 221$ token, sengaja memperpanjang instruksi hingga 1,024 token agar memenuhi syarat caching adalah **jauh lebih murah** daripada mengirimkan 221 token tanpa cache sebanyak 10 kali!

---

### 6.3 Mengapa "Hit Rate" Menyesatkan vs "Uncached Share" (Bukti Neuralwatt)
* Sumber Primer: [Neuralwatt — Why harnesses matter for energy efficiency](https://neuralwatt.com/news/why-harnesses-matter-for-energy-efficiency) (16 Oktober 2026); [Brian Letort Issue 26](https://www.brianletort.ai/industry/agents/2026-W42) (17 Oktober 2026).

Dalam metrik operasional software konvensional, perbedaan antara **97% cache hit rate** dan **92% cache hit rate** sering kali dianggap sebagai variasi marjinal yang dapat diabaikan (hanya selisih 5 poin persentase). Namun, Neuralwatt membuktikan secara empiris bahwa dalam inferensi transformer LLM, rasio ini menyembunyikan realitas komputasi yang kontras.

Metrik yang sebenarnya menentukan beban kerja komputasi prefill pada GPU cluster dan konsumsi energi server bukanlah persentase yang ter-cache, melainkan **Uncached Share (Sisa yang Tidak Ter-cache)**:

$$\text{Uncached Share} = 100\% - \text{Hit Rate}$$

- Pada Hit Rate 97%: $\text{Uncached Share} = 100\% - 97\% = \mathbf{3\%}$
- Pada Hit Rate 92%: $\text{Uncached Share} = 100\% - 92\% = \mathbf{8\%}$

Rasio pelipatgandaan komputasi prefill:

$$\text{Beban Komputasi Prefill Relatif} = \frac{8\%}{3\%} = \mathbf{2.667\times \approx 2.7\times!}$$

> **Hukum Asimetri Prefill:** Penurunan hit rate sebesar 5 poin persentase (dari 97% ke 92%) melipatgandakan beban komputasi prefill server, waktu tunggu TTFT, dan konsumsi energi listrik GPU sebesar **2.7 kali lipat**.

Pada konteks panjang melampaui 128K token, satu turn agen yang merusak cache dan membaca ulang lebih dari separuh prompt-nya memakan komputasi prefill yang setara dengan **$\sim$600 turn agen normal**.

Secara asimptotik:
- **Harness Stabil (Append-only):** Total biaya komputasi input berskala linear terhadap panjang tugas: $\mathcal{O}(N)$.
- **Harness Tidak Stabil (Prefix-busting):** Total biaya komputasi input berskala kuadratik terhadap panjang tugas: $\mathcal{O}(N^2)$.

---

## 7. Taksonomi Invalidation Cache: Matriks Pembatalan Prefiks

*Status Bagian: ACTUALLY READ*

Karena mekanisme prompt caching bergantung pada **pencocokan prefiks biner yang identik secara kriptografis**, modifikasi sekecil apa pun pada posisi awal token akan membatalkan (*invalidate*) seluruh token yang berada di belakangnya.

### 7.1 Matriks Invalidation Komparatif: Anthropic vs OpenAI

| Parameter / Tindakan Modifikasi | Dampak pada Anthropic | Dampak pada OpenAI | Penjelasan Teknis & Solusi Rekayasa Harness |
| :--- | :--- | :--- | :--- |
| **Perubahan Definisi Tools (Nama, Deskripsi, Skema JSON)** | **Total Cache Bust** (✘ Tools, ✘ System, ✘ Messages) | **Total Cache Bust** (Prefix tools berubah) | Tools berada di lapisan terdepan hierarki. **Solusi:** Di Anthropic gunakan header beta `inline-tools-2026-09-15` (`tool_addition` mid-conversation). Di OpenAI gunakan parameter `allowed_tools` untuk membatasi eksekusi tanpa mengubah skema global. |
| **Toggle Web Search / Perplexity Server Tools** | ✘ System, ✘ Messages (✓ Tools) | ✘ System, ✘ Messages | Mengaktifkan/menonaktifkan search menyuntikkan instruksi baru ke dalam *system instructions*. |
| **Toggle Citations Feature** | ✘ System, ✘ Messages (✓ Tools) | Tidak berlaku langsung | Menyuntikkan formatting guidelines ke system prompt. |
| **Perubahan Speed Setting (`speed: "fast"`)** | ✘ System, ✘ Messages (✓ Tools) | Tidak berlaku langsung | Fast mode dan standard speed di-serve oleh cluster/cache VRAM yang terpisah secara fisik. |
| **Perubahan `tool_choice` (`"auto"` vs `"required"` vs `"none"`)** | ✘ Messages (✓ Tools, ✓ System) | ✘ Messages / Prefix downstream | Di Anthropic, `tool_choice` dirender pada blok pesan. Mengubahnya tidak merusak layer tools dan system. Di OpenAI, menyetel `tool_choice: "none"` menjaga deklarasi skema tetap utuh. |
| **Penyisipan / Penghapusan Gambar (Images / Multimodal)** | ✘ Messages (✓ Tools, ✓ System) | ✘ Messages downstream | Mengubah deretan token vision di blok pesan. Membatalkan cache dari posisi gambar pertama yang berubah. |
| **Perubahan Thinking Budget / Mode Reasoning** | ✘ Messages; Model-specific pada Tools/System | ✘ Messages & Downstream (kecuali via update) | Konfigurasi thinking dirender ke prompt. Di OpenAI GPT-6+, gunakan **`configuration_update`** di body pesan untuk mengubah effort tanpa merusak prefiks. |
| **Perubahan Nilai Effort (`output_config.effort`)** | ✘ Messages (Kecuali jika di-set ke default model = aman) | ✘ Downstream | Di Anthropic Opus 5.5 / Sonnet 5.5 / Haiku 5.5, cache tetap utuh secara default. Pada model lain, gunakan pesan peran `system` di dalam `messages`. |
| **Penyuntingan File / Kode di Disk** | **Aman** (✓ Cache Terjaga) | **Aman** (✓ Cache Terjaga) | Konten file hanya masuk konteks saat dibaca oleh tool. File lama yang diedit tidak mengubah sejarah percakapan lampau; pembaruan disuntikkan via `<system-reminder>` di turn baru. |
| **Penyuntingan CLAUDE.md / Instruksi Proyek Mid-Session** | **Aman tapi Diabaikan** | **Aman tapi Diabaikan** | Berkas dibaca sekali saat startup sesi dan di-cache. Modifikasi di disk tidak membatalkan cache, namun tidak akan dibaca oleh model hingga `/compact` atau restart. |
| **Compaction / Summarization Konteks** | ✘ Conversation History; ✓ Tools & System | ✘ Conversation History; ✓ Reusable Prefix | Menggantikan riwayat pesan dengan ringkasan pendek. Membatalkan cache riwayat percakapan. **Solusi:** Jalankan *cache-safe forking* saat melakukan komputasi ringkasan. |
| **Switching Model (`/model`)** | **Total Cache Bust** (100% Recompute) | **Total Cache Bust** (100% Recompute) | Cache KV-states terikat pada arsitektur bobot tensor spesifik satu model. Beralih dari Opus ke Haiku mengharuskan prefill ulang seluruh riwayat. |

---

## 8. Perilaku Khusus Thinking Block & Reasoning Tokens

*Status Bagian: ACTUALLY READ*

Integrasi model penalaran laten (*In-Weights Reasoning / Extended Thinking*) memperkenalkan kompleksitas baru dalam siklus hidup prompt caching:

### 8.1 Anthropic (Thinking Blocks)
1. **Ketidakmampuan Penandaan Langsung:** Developer dilarang menyematkan `cache_control` secara eksplisit langsung di dalam sebuah `thinking` content block.
2. **Caching Turunan pada Tool Loops:** Walaupun tidak dapat ditandai langsung, blok thinking yang dihasilkan oleh model pada turn $k$ **secara otomatis ikut ter-cache** bersama riwayat percakapan saat harness mengirimkannya kembali pada turn $k+1$ untuk memproses hasil tool call.
3. **Penagihan Token Input:** Ketika sebuah thinking block dibaca kembali dari cache pada turn berikutnya, token tersebut dihitung dan ditagih sebagai **`cache_read_input_tokens`**, bukan lagi sebagai output tokens.
4. **Divergensi Generasional (Stripping vs Preserving):**
   - *Model Legacy (Opus 4.1, Sonnet 4, Haiku 4.5):* Jika sebuah request baru menyertakan konten pengguna yang bukan merupakan hasil tool (`non-tool-result`), API Anthropic secara agresif menghapus (*strip*) seluruh blok thinking sebelumnya dari konteks. Tindakan ini memotong urutan token historis dan memicu **cache bust total** untuk seluruh pesan downstream.
   - *Model Frontier (Opus 4.5+, Sonnet 4.6+, Haiku 5.5, Opus 5.5, Sonnet 5.5):* Seluruh thinking blocks dipertahankan secara utuh (*preserved by default*), menjaga kelangsungan prefiks ter-cache meskipun diselingi interaksi pengguna non-tool.

### 8.2 OpenAI (Reasoning Context & Configuration Update)
1. **Reasoning State Preservation:** Melalui Responses API, penalaran model disimpan menggunakan parameter `reasoning: { "context": "all_turns" }`.
2. **Konflik Request-Level Effort:** Jika harness mengubah parameter request-level `reasoning.effort` (misal dari `high` saat perencanaan arsitektur ke `low` saat eksekusi bash), OpenAI menyuntikkan instruksi kontrol reasoning yang berbeda ke dalam *hidden system prompt*. Hal ini mengubah byte awal request dan memicu cache miss total.
3. **Pola Penyelamatan `configuration_update`:** Untuk model GPT-6 dan setelahnya, OpenAI merilis mekanisme append-only:
   ```json
   {
     "type": "configuration_update",
     "reasoning": { "effort": "high" }
   }
   ```
   Item ini disematkan di ujung array `input`, memungkinkan harness mengubah intensitas penalaran model tanpa menyentuh prefiks tersembunyi yang telah di-cache.

---

## 9. Vulnerabilitas Keamanan, Isolasi Tenant, & Side-Channel Timing Attacks

*Status Bagian: ACTUALLY READ*

Pemanfaatan kembali memori komputasi pada sistem multi-tenant membuka vektor serangan keamanan siber yang spesifik pada lapisan infrastruktur inferensi:

### 9.1 Kebijakan Isolasi Multi-Tenant
* **Anthropic:** Caches diisolasi secara mutlak antar entitas organisasi (*Organization Isolation*). Organisasi yang berbeda tidak akan pernah berbagi cache, meskipun prompt yang dikirimkan 100% identik. Lebih jauh, pada Claude API, Claude Platform on AWS, dan Microsoft Foundry, isolasi diperketat hingga ke level **Workspace**. Namun, pada deployment *Amazon Bedrock* dan *Google Cloud (Google-managed)*, isolasi hanya ditegakkan di level organisasi.
* **OpenAI:** Menegakkan isolasi organisasi dan batas pemrosesan regional (*regional processing boundaries*). Caching sepenuhnya kompatibel dengan kebijakan **Zero Data Retention (ZDR)** karena tensor KV hanya disimpan sebagai state aplikasi terenkripsi di GPU/host storage dengan masa retensi maksimal 24 jam.

### 9.2 Cache-Timing Side-Channel Attacks (Prompt Probing & Stealing)
* Literatur Kunci: [Auditing Prompt Caching in Language Model APIs](https://arxiv.org/abs/2502.07776) (arXiv:2502.07776, Feb 2025); [The Early Bird Catches the Leak: Unveiling Timing Side Channels](https://arxiv.org/abs/2409.20002) (arXiv:2409.20002, Sep 2024); [CacheProbe: Auditing Prompt Cache Isolation](https://arxiv.org/html/2605.30613v1) (arXiv:2605.30613, Mei 2026).
* **Mekanisme Eksploitasi:**
  Karena cache hit memangkas proses prefill FLOPs, respons dengan cache hit menunjukkan Time-To-First-Token (TTFT) yang sangat cepat (misal 20 milidetik vs 1,800 milidetik pada prefiks 15,000 token). 
  Pada sistem serving yang menerapkan *cross-tenant shared prefix caching* secara tidak aman (atau implementasi vLLM tanpa namespace partition), seorang penyerang dapat melancarkan serangan **Membership Inference / Prompt Stealing**:
  1. Penyerang menduga korban telah mengunggah dokumen sensitif tertentu (misal: "Draft Akuisisi Perusahaan X").
  2. Penyerang mengirimkan prompt yang diawali dengan kutipan teks dokumen dugaan tersebut.
  3. Penyerang mengukur TTFT. Jika TTFT berada di ambang hit (<50ms), penyerang memperoleh kepastian matematis bahwa dokumen tersebut telah berada di dalam memori server akibat interaksi pengguna lain.
* **Mitigasi:** Partisi hash berbasis kunci rahasia tenant, penambahan random jitter/delay pada TTFT, dan penegakan strict workspace-bound routing key.

### 9.3 Persistent Cache Poisoning
Dalam arsitektur agen dengan TTL panjang (seperti 12 jam pada OpenAI atau disk cache DeepSeek), jika data untrusted dari pihak ketiga (misal: halaman web hasil scraping atau email masuk) disuntikkan ke dalam prefiks sistem sebelum cache breakpoint, payload serangan *Prompt Injection* tersebut akan **ter-persist di dalam KV-cache**. Setiap request downstream yang dipicu oleh pengguna sah akan terus-menerus mengeksekusi instruksi berbahaya yang terpatri di dalam tensor KV tanpa perlu membaca ulang payload aslinya dari internet.

---

## 10. Studi Kasus Kegagalan Nyata (Post-Mortem Analisis)

*Status Bagian: ACTUALLY READ*

### 10.1 Tragedi $38,000 AWS Bedrock & Claude Opus
* Sumber: [Hacker News — $38k AWS Bedrock bill caused by a simple prompt caching miss](https://news.ycombinator.com/item?id=47933355).
* **Insiden:** Seorang praktisi menjalankan alur kerja agen coding lokal:
  $$\text{Droid Harness} \longrightarrow \text{OpenAI-Compatible API} \longrightarrow \text{LiteLLM} \longrightarrow \text{AWS Bedrock} \longrightarrow \text{Claude Opus 4.6}$$
* **Temuan Tagihan:**
  Pengguna berasumsi prompt caching berjalan otomatis. Namun dalam 1 bulan operasional intensif, invoice AWS Bedrock membengkak menjadi **$37,901.73 gross** (setelah kredit: $29,875.19 net).
  - Uncached input tokens: **~6.47 Milyar tokens ($\sim$\$35,600)**.
  - Cache read input tokens: **~1.67 Milyar tokens ($\sim$\$918)**.
  - Cache write tokens: **~101 Juta tokens ($\sim$\$698)**.
  - Output tokens: **~25 Juta tokens ($\sim$\$698)**.
* **Akar Masalah (Root Cause):**
  Lapisan middleware proxy (LiteLLM / translator bridge) secara diam-diam membuang atau mendegradasi penanda `cache_control` Anthropic saat memetakan skema OpenAI ke Converse API Bedrock. Akibatnya, setiap iterasi loop agen mengirimkan seluruh basis kode repo dan riwayat turn sebagai **fresh uncached input** seharga $5.50/MTok. 
* **Pelajaran Kunci:** Prompt caching bukan sekadar fitur konfigurasi deklaratif, melainkan metrik telemetri yang wajib diverifikasi secara aktif (*soft signals vs hard rails*). Kegagalan caching pada model tier atas adalah mode kegagalan finansial katastropik.

### 10.2 Jebakan Idle Compaction & File History Collapse
* Sumber: [Brian Letort Issue 26](https://www.brianletort.ai/industry/agents/2026-W42); [Claude Code Changelog v2.1.299](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md).
* **File History Collapse Trap:** Di forum Hacker News dan r/LocalLLaMA, para pengembang mencoba "mengoptimalkan" konteks agen dengan hanya mempertahankan salinan file terbaru (*latest copy view*) dan menghapus log perubahan file sebelumnya. Modifikasi retrospektif ini justru mengubah token di tengah prefiks riwayat, memangkas cache hit rate dari 95% menjadi **$\sim$50%**. Harness produksi modern beralih ke pola *grep-plus-offset* yang bersifat murni append-only.
* **Claude Code Idle Compaction:** Pada Claude Code v2.1.299 (Oktober 2026), Anthropic merilis fitur *idle compaction*: percakapan di atas 200K token yang menganggur selama $\sim$54 menit secara otomatis diringkas tepat sebelum cache 1-jam kedaluwarsa. Dengan demikian, saat developer kembali ke terminal setelah 1 jam, request berikutnya hanya membayar komputasi prefill untuk ringkasan kecil alih-alih membayar cold prefill untuk 200,000 token penuh.

---

## 11. Kontradiksi Teridentifikasi dalam Literatur & Dokumentasi

*Status Bagian: ACTUALLY READ*

Sesuai metodologi riset ketat, kontradiksi antarsumber primer tidak diselesaikan secara spekulatif, melainkan didokumentasikan sebagaimana ditemukan dalam literatur:

1. **Dukungan Explicit Breakpoints pada OpenAI:**
   - *Klaim LangChain Deep Agents (Mei 2026):* Dalam tabel resminya di `lc-deepagents-caching.md`, LangChain menyatakan bahwa OpenAI memiliki **Explicit Breakpoints: ❌** dan **Cache Prewarm: ❌**.
   - *Klaim Dokumentasi Resmi OpenAI (Pembaruan GPT-5.6 / GPT-6.1):* Dokumentasi resmi di `openai-prompt-caching.md` secara gamblang mendokumentasikan fitur `prompt_cache_options.mode: "explicit"`, penanda konten `prompt_cache_breakpoint`, serta fitur `prewarm: true`.
   - *Catatan Kurasi:* Kontradiksi ini berakar pada disparitas versi temporal; LangChain mengevaluasi `gpt-5.4-mini`, sedangkan fitur kontrol eksplisit baru diresmikan OpenAI pada lini GPT-5.6 ke atas.
2. **Status Caching Eksplisit pada Google Gemini:**
   - *Klaim LangChain Deep Agents:* Menyatakan Gemini mendukung **Explicit Breakpoints: ✅** dan **Configurable TTL: ✅**.
   - *Klaim Dokumentasi Google AI Studio (`gemini-caching.md`):* Menyatakan secara tegas bahwa **Interactions API hanya mendukung implicit caching**. Caching eksplisit (membuat dan mengelola cache objects secara manual) *tidak lagi didukung* untuk model Gemini 4 Argon dan model-model frontier setelahnya.
3. **Masa Berlaku dan Refresh Lifetime pada Anthropic:**
   - *Dokumentasi Anthropic API (`anthropic-prompt-caching.md`):* Menyatakan bahwa cache lifetime 5 menit dihitung dari **awal request** yang menulis/membaca cache, bukan dari akhir respons streaming ("*Time spent generating a response counts against the lifetime*").
   - *Dokumentasi Claude Code (`cc-caching.md`):* Menyatakan bahwa cache tetap warm selama satu periode TTL setelah "*Claude Code last sent a request or Claude last responded*".
4. **Perilaku Invalidation Effort Level pada Anthropic:**
   - *Dokumentasi API Umum (`anthropic-prompt-caching.md`):* Tabel invalidation mencatat bahwa mengubah `output_config.effort` selalu membatalkan blok pesan (✘ Messages) dan berdampak model-specific pada tools/system.
   - *Dokumentasi Claude Code (`cc-caching.md`):* Mengklaim bahwa pada Claude Opus 5.5, Sonnet 5.5, Haiku 5.5, dan Fable 5.1 (dengan API key atau langganan Claude), mengubah level effort **tetap mempertahankan cache secara utuh secara default** (*"the cache stays intact by default"*).
5. **Klaim Efektivitas Naive Caching vs Selective Caching:**
   - *Dokumentasi Vendor (Anthropic / DeepSeek):* Menyarankan aktivasi automatic prompt caching seluas mungkin untuk seluruh alur kerja multi-turn.
   - *Temuan Paper Lumer et al. (arXiv:2601.06007):* Menunjukkan bahwa pada lingkungan agen nyata (*DeepResearch Bench*), *naive full-context caching* sering kali secara paradoksikal meningkatkan latensi sistem, dan hanya *selective breakpoint control* (mengecualikan dynamic tool output) yang secara konsisten memangkas biaya dan latensi.

---

## 12. Sumber & Indeks Bibliografi

### Sumber Primer (Dokumentasi Resmi Vendor & API Guides)
1. **Anthropic:** *Prompt Caching Documentation & API Reference*, Platform Claude Docs, URL: `https://platform.claude.com/docs/en/build-with-claude/prompt-caching` (Diakses November 2026).
2. **Anthropic Engineering:** *Lessons from building Claude Code: Prompt caching is everything*, Claude Dev Blog, 30 April 2026, URL: `https://claude.dev/blog/lessons-from-building-claude-code-prompt-caching-is-everything/`.
3. **Anthropic Claude Code:** *How Claude Code uses prompt caching*, Claude Code Documentation, URL: `https://code.claude.com/docs/en/prompt-caching.md` (Oktober 2026).
4. **OpenAI:** *Prompt Caching Guide & API Reference*, OpenAI Developers Documentation, URL: `https://developers.openai.com/api/docs/guides/prompt-caching` (Pembaruan GPT-5.6 / GPT-6.1 Sol, 2026).
5. **DeepSeek:** *Context Caching on Disk Technology*, DeepSeek API Documentation, URL: `https://api-docs.deepseek.com/guides/kv_cache/`.
6. **DeepSeek:** *Models & Pricing (Off-Peak vs Peak KV Cache)*, DeepSeek API Documentation, 5 November 2026, URL: `https://api-docs.deepseek.com/quick_start/pricing`.
7. **Google Cloud / AI Studio:** *Context Caching in Gemini API*, Google AI Studio Documentation, URL: `https://aistudio.google.com/docs/caching`.
8. **LangChain:** *Prompt Caching with Deep Agents: Feature matrix and evaluation suite*, LangChain Blog, URL: `https://www.langchain.com/blog/deep-agents-prompt-caching`.
9. **Groq:** *Prompt Caching Documentation & Changelog (GPT-OSS 120B)*, Groq Console Docs, 21 Oktober 2025, URL: `https://console.groq.com/docs/prompt-caching`.
10. **Fireworks AI:** *Prompt Caching Guide (Serverless Session Affinity)*, Fireworks Docs, URL: `https://docs.fireworks.ai/guides/prompt-caching`.
11. **Mistral AI:** *Prompt Caching & Chat Completion Reference*, Mistral Docs, URL: `https://docs.mistral.ai/studio/conversations/advanced/prompt-caching`.
12. **Together AI:** *Inference Metrics & Prompt Caching*, Together AI Documentation, URL: `https://docs.together.ai/docs/inference/chat/prompt-caching`.
13. **xAI:** *Prompt Caching & Multi-Turn Message Integrity*, SpaceXSI / xAI Docs, URL: `https://docs.x.ai/developers/advanced-api-usage/prompt-caching`.

### Makalah Ilmiah (Academic Papers & Preprints)
14. **Lumer et al. (2026):** *Don't Break the Cache: An Evaluation of Prompt Caching for Long-Horizon Agentic Tasks*, arXiv:2601.06007 [cs.CL], Januari/Agustus 2026, URL: `https://arxiv.org/abs/2601.06007`.
15. **Gim et al. (2023):** *Prompt Cache: Modular Attention Reuse for Low-Latency Inference*, arXiv:2311.04934, November 2023 / April 2024, URL: `https://arxiv.org/abs/2311.04934`.
16. **Zheng et al. (2023):** *SGLang: Efficient Execution of Structured Language Model Programs (RadixAttention)*, arXiv:2312.07104, Desember 2023 / Juni 2024, URL: `https://arxiv.org/abs/2312.07104`.
17. **Yao et al. (2024):** *CacheBlend: Fast Large Language Model Serving for RAG with Cached Knowledge Fusion*, EuroSys 2025 / arXiv:2405.16444, Mei 2024, URL: `https://arxiv.org/abs/2405.16444`.
18. **Zhang et al. (2023):** *H2O: Heavy-Hitter Oracle for Efficient Generative Inference of Large Language Models*, NeurIPS 2023, arXiv:2306.14048, URL: `https://arxiv.org/abs/2306.14048`.
19. **Xiao et al. (2023):** *Efficient Streaming Language Models with Attention Sinks (StreamingLLM)*, ICLR 2024, arXiv:2309.17453, URL: `https://arxiv.org/abs/2309.17453`.
20. **Auditing Prompt Caching Team (2025):** *Auditing Prompt Caching in Language Model APIs: Side-Channel Timing Attacks*, arXiv:2502.07776, Februari/Juli 2025, URL: `https://arxiv.org/abs/2502.07776`.
21. **Early Bird Authors (2024):** *The Early Bird Catches the Leak: Unveiling Timing Side Channels in LLM Serving Systems*, arXiv:2409.20002, September 2024, URL: `https://arxiv.org/abs/2409.20002`.
22. **CacheProbe Authors (2026):** *CacheProbe: Auditing Prompt Cache Isolation in Gateway APIs*, arXiv:2605.30613, Mei 2026, URL: `https://arxiv.org/html/2605.30613v1`.
23. **Shadow in the Cache Authors (2025):** *Shadow in the Cache: Unveiling and Mitigating Privacy Risks of KV-cache in LLM Inference*, arXiv:2508.09442, Agustus 2025 / Maret 2026, URL: `https://arxiv.org/html/2508.09442v4`.

### Literatur Industri, Post-Mortem, & Repositori Open Source
24. **Neuralwatt:** *Why harnesses matter for energy efficiency: Measuring uncached share across agent clients*, Neuralwatt News, 16 Oktober 2026, URL: `https://neuralwatt.com/news/why-harnesses-matter-for-energy-efficiency`.
25. **Brian Letort:** *Issue 26 — Cache-stable harnesses: every cache break the provider measured was the harness's own edit*, Industry Agents Newsletter, 17 Oktober 2026, URL: `https://www.brianletort.ai/industry/agents/2026-W42`.
26. **Reid Marlow:** *How Long-Horizon Agents Kept Busting the Prompt Cache: Configuration updates, allowed tools, and explicit breakpoints in GPT-6*, Blog Post, 2026, URL: `https://reidmarlow.com/how-long-horizon-agents-kept-busting-the-prompt-cache/`.
27. **Hacker News Community:** *$38k AWS Bedrock bill caused by a simple prompt caching miss*, HN Item 47933355, 2026, URL: `https://news.ycombinator.com/item?id=47933355`.
28. **vLLM Team:** *Automatic Prefix Caching Design & Implementation*, vLLM GitHub & Docs, URL: `https://docs.vllm.ai/en/stable/design/prefix_caching/`.
29. **ggml-org (llama.cpp):** *KV Cache Reuse with llama-server & Slot Management*, GitHub Discussions #13606 & #8860, 2024–2025, URL: `https://github.com/ggml-org/llama.cpp/discussions/13606`.
30. **Manus AI:** *Context Engineering for AI Agents: Lessons from Building Manus*, Manus Blog, Juli 2025, URL: `https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus`.
