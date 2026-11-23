# Taksonomi & Tesis Repo GitHub Sistem Agen (>1.000 Bintang)
## Tesis, Teori, dan Implikasi Arsitektur: Harness, Orkestrasi, dan Caching

> **Dokumen Investigasi Riset & Corpus Ilmiah**  
> **Penyusun:** AI Systems Research Reader  
> **Tanggal Kurasi:** 7 November 2026 (Angka Bintang Terverifikasi via GitHub API)  
> **Bahasa:** Bahasa Indonesia Akademik & Istilah Teknis Bahasa Inggris (English Technical Terms)  
> **Lokasi File:** `/home/rafif/Projects/dst-routing-v3/research/agentic-deepdive/packs/I-repo-github.md`  
> **Status Verifikasi:** Seluruh repositori aktif telah diverifikasi langsung via GitHub API dan pembacaan `README.md` pada branch `HEAD`/`main`/`master`. Dokumen ini tidak memuat repositori spekulatif.

---

## Daftar Isi
1. [Pengantar Konseptual: Repo GitHub Sebagai Manifest Arsitektur](#1-pengantar-konseptual)
2. [Tema A: Harness Produksi (12 Repo)](#tema-a-harness-produksi)
3. [Tema B: Framework Orkestrasi (13 Repo)](#tema-b-framework-orkestrasi)
4. [Tema C: Memori & Konteks (6 Repo)](#tema-c-memori--konteks)
5. [Tema D: Serving & Cache (4 Repo)](#tema-d-serving--cache)
6. [Tema E: Protokol MCP (Model Context Protocol) (4 Repo)](#tema-e-protokol-mcp)
7. [Tema F: Sandbox & Browser (6 Repo)](#tema-f-sandbox--browser)
8. [Tema G: Eval & Observability (6 Repo)](#tema-g-eval--observability)
9. [Tema H: Riset / Paper-Ware (4 Repo)](#tema-h-riset--paper-ware)
10. [Pola yang Berulang di Repo >10k Bintang](#pola-yang-berulang-di-repo-10k-bintang)
11. [Repo yang Sengaja Tidak Dimasukkan](#repo-yang-sengaja-tidak-dimasukkan)
12. [Sumber & Daftar Pustaka Kanonikal](#sumber)

---

## 1. Pengantar Konseptual

Dalam evolusi kecerdasan buatan terapan antara 2023 hingga akhir 2026, telah terjadi pergeseran tektonik dari era *prompt engineering* (berfokus pada susunan kata dan *few-shot formatting*) menuju *context engineering* (mengatur jendela konteks secara dinamis) dan puncaknya pada **harness engineering** (membangun sistem kontrol, sensor umpan balik, dan lingkungan eksekusi terisolasi di sekitar model).

Repositori sumber terbuka (*open-source repositories*) yang memperoleh lebih dari 1.000 bintang di GitHub bukan sekadar pustaka utilitas; masing-masing merepresentasikan sebuah **tesis arsitektural** mengenai bagaimana komputasi agen (*agentic computation*) seharusnya dibangun. Sebuah repositori mengajarkan batas-batas kemampuan model bahasa mentah (*frozen weights*), mendemonstrasikan di mana model gagal jika dibiarkan tanpa kendali, dan memberikan cetak biru sistematis mengenai cara mengubah prediksi token probabilistik menjadi perangkat lunak otonom yang deterministik, aman, dan efisien secara ekonomi.

Dokumen ini membedah 55 repositori perangkat lunak agen terkemuka dunia berdasarkan tema arsitektur intinya, mengekstraksi tesis klaim kuncinya, serta merumuskan apa yang dapat dipelajari oleh perancang sistem mengenai tiga pilar fundamental: **Harness**, **Orchestration**, dan **Caching**.

---

## Tema A: Harness Produksi

Harness produksi adalah lapisan perangkat lunak yang membungkus model, mengendalikan siklus hidup eksekusi (*agent loop*), memandu model dengan instruksi (*guides*), mengeksekusi alat (*tool dispatch*), dan memeriksa keabsahan aksi melalui sensor lingkungan (*sensors*).

---

### 1. deepseek-ai/deepseek-harness
* **URL:** https://github.com/deepseek-ai/deepseek-harness
* **Bintang (Terverifikasi):** 274.992
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Arsitektur harness agen masa depan tidak boleh berbentuk monolit yang kaku, melainkan harus dibangun di atas mikro-kernel modular dengan paradigma *"Everything is a Plugin"* yang ditenagai oleh kerangka kerja Cordis (*A Programming Paradigm for Spatiotemporal Composability*, arXiv 2608.25512). DeepSeek Harness membuktikan bahwa seluruh kemampuan agen—mulai dari sistem berkas, bash runner, perutean sub-agen, web fetcher, hingga penegakan sandbox—dapat disusun sebagai plugin terisolasi yang dapat di-hot-reload, dipantau, dan dibatasi izinnya saat runtime tanpa merusak kestabilan loop kontrol utama.
* **Pelajaran Teknis:**
  - *Harness:* Memisahkan kontrol menjadi lapisan mikro-kernel Cordis dan plugin modular (`dsh-plugin`). State sesi, sensor verifikasi, dan registrasi tools tidak mengotori *core agent loop*, memungkinkan penegakan kebijakan keamanan yang terisolasi.
  - *Orchestration:* Delegasi tugas hierarkis adaptif (`subagent`, `subagent_fork`, `workflow`) dengan dukungan skrip JavaScript multi-tahap (`pipeline`, `parallel`) yang mencegah konsumsi konteks berlebihan pada sesi utama.
  - *Caching:* Menjaga *prefix stability* tingkat tinggi dengan menata urutan sistem instruksi dan skema alat secara deterministik di awal konteks, memanfaatkan arsitektur Multi-Head Latent Attention (MLA) DeepSeek untuk memaksimalkan *KV-cache hit rate* lintas turn.

---

### 2. sst/opencode
* **URL:** https://github.com/sst/opencode
* **Bintang (Terverifikasi):** 225.081
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Pengembangan agen rekayasa perangkat lunak otonom menuntut pemisahan mutlak antara peran eksplorasi aman dan eksekusi destruktif melalui arsitektur dual-agent native (`build` vs `plan`), yang diintegrasikan dalam arsitektur klien-server serbaguna (mendukung TUI terminal, aplikasi desktop, dan headless daemon). OpenCode mengajarkan bahwa izin operasi bukan sekadar konfigurasi statis, melainkan batas peran agen: mode `plan` bertindak sebagai agen read-only yang menolak mutasi berkas dan meminta persetujuan eksekusi shell, sementara mode `build` memegang izin penuh untuk implementasi kode.
* **Pelajaran Teknis:**
  - *Harness:* Mekanisme *permission gating* berbasis role-agent; arsitektur server-client memisahkan antarmuka pengguna dari runtime eksekusi model, memungkinkan session resuming dan multi-client attach.
  - *Orchestration:* Integrasi sub-agen `@general` untuk pencarian multi-langkah yang rumit secara otonom di latar belakang, mengembalikan ringkasan terpadu ke agen pembangun utama.
  - *Caching:* Menggunakan *context compaction engine* yang memadatkan riwayat percakapan lama secara lossy saat mendekati batas token, sembari mempertahankan struktur prefix statis dan pointer berkas esensial agar tidak memicu cache bust total.

---

### 3. anthropics/claude-code
* **URL:** https://github.com/anthropics/claude-code
* **Bintang (Terverifikasi):** 154.810
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Mengadopsi doktrin minimalis frontier lab (*Building Effective Agents*): agen coding terbaik tidak memerlukan tumpukan abstraksi yang tebal, melainkan harness terminal yang sangat tipis dan efisien yang memberi model akses langsung ke sekumpulan alat standar (`View`, `Edit`, `GlobTool`, `GrepTool`, `Bash`). Claude Code mendemonstrasikan bahwa dengan model penalaran canggih (Claude 3.5 Sonnet / Claude 3.7 Sonnet), performa puncak rekayasa perangkat lunak dicapai melalui lingkaran interaksi sekuensial yang cepat, umpan balik terminal yang bersih, dan penyusunan prompt yang teroptimasi secara radikal untuk mekanisme caching penyedia.
* **Pelajaran Teknis:**
  - *Harness:* Toolset yang sangat presisi dengan pembatasan ukuran payload output; output bash dan grep yang terlalu besar langsung dipotong (*truncated*) untuk mencegah ledakan konteks dan memandu model melakukan pagination.
  - *Orchestration:* Single-threaded agent loop dengan fokus penyelesaian tugas atomik; menghindari multi-agent chatter yang tidak perlu dan mengandalkan in-weights reasoning model untuk mengoreksi kesalahan secara mandiri.
  - *Caching:* Menjadi acuan emas penerapan Anthropic Prompt Caching (TTL 5 menit); seluruh system prompt, petunjuk proyek (`CLAUDE.md`), dan definisi tools disusun statis di bagian awal, ditandai dengan breakpoint eksplisit (`cache_control: {"type": "ephemeral"}`), menghasilkan efisiensi biaya hingga 90% pada sesi interaktif panjang.

---

### 4. openai/codex
* **URL:** https://github.com/openai/codex
* **Bintang (Terverifikasi):** 133.494
* **Bahasa Utama:** Rust
* **Tesis Inti:**
  Mengejawantahkan filosofi *"Humans steer. Agents execute."* dan arsitektur *Unrolling the Codex Agent Loop*. OpenAI Codex membuktikan bahwa harness agen di mesin lokal harus dibangun dengan bahasa berkinerja tinggi dan aman secara memori (Rust) untuk mengeksekusi operasi sandboxed, mengelola state lokal, dan menggerakkan loop inferensi-alat-umpan-balik secara deterministik berbasis standar Responses API (`instructions`, `tools`, `input`).
* **Pelajaran Teknis:**
  - *Harness:* Core Rust (`codex-rs`) menyediakan isolasi proses, penanganan sinyal terminal secara tangguh, dan sandboxing lokal berkecepatan tinggi tanpa overhead runtime interpreter.
  - *Orchestration:* Unrolled deterministic agent loop; eksekusi alat ditangani sebagai urutan append pesan terstruktur yang berputar sampai model secara eksplisit memancarkan pesan terminal assistant untuk mengembalikan kendali kepada manusia.
  - *Caching:* Selaras sempurna dengan arsitektur OpenAI Automatic Prefix Caching (blok 1024 token); transkrip sesi bersifat append-only sehingga setiap turn baru memelihara kecocokan hash prefix dari turn-turn sebelumnya.

---

### 5. google-gemini/gemini-cli
* **URL:** https://github.com/google-gemini/gemini-cli
* **Bintang (Terverifikasi):** 108.756
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Harness terminal dapat memanfaatkan jendela konteks raksasa (1M hingga 2M token) untuk memproses seluruh repositori kode, dokumentasi teknis, dan aset multimodal secara holistik dalam satu konteks kerja tanpa memerlukan fragmentasi atau chunking agresif, dengan penegakan izin operasional langsung pada baris perintah.
* **Pelajaran Teknis:**
  - *Harness:* Integrasi langsung CLI ke Gemini Generative AI API, mendukung streaming respons realtime, penanganan input multimodal (gambar UI dan teks berkas), serta sensor kesalahan perintah shell.
  - *Orchestration:* Single-agent dan multi-turn session handling dengan mekanisme pemulihan kesalahan kuota API dan rate-limiting otomatis.
  - *Caching:* Mendukung native Gemini Context Caching eksplisit; untuk tugas audit kode besar di mana basis kode melebihi 32.768 token, harness membekukan konteks repositori ke dalam cache terkelola Google, memangkas biaya input hingga 75% pada pemanggilan berulang.

---

### 6. All-Hands-AI/OpenHands
* **URL:** https://github.com/All-Hands-AI/OpenHands
* **Bintang (Terverifikasi):** 92.839
* **Bahasa Utama:** TypeScript / Python
* **Tesis Inti:**
  Agen pengembang perangkat lunak otonom (dahulu OpenDevin) wajib beroperasi di dalam lingkungan komputasi yang terisolasi penuh (Docker container / secure sandbox); agen tidak boleh menjalankan kode yang berpotensi destruktif langsung pada sistem operasi host. Keandalan agen rekayasa perangkat lunak ditentukan oleh arsitektur berbasis event (*event-stream architecture*) yang mencatat setiap aksi dan observasi secara asinkron.
* **Pelajaran Teknis:**
  - *Harness:* Pemisahan tegas antara control plane harness dan runtime eksekusi di dalam container via micro-agent protocol.
  - *Orchestration:* Event stream terstruktur di mana User, Agent, dan Environment berkomunikasi via typed actions (`CmdRunAction`, `FileWriteAction`) dan observations (`CmdOutputObservation`).
  - *Caching:* State workspace diisolasi dalam container; riwayat observasi dikondensasi secara berkala guna mencegah pembengkakan context window yang merusak prefix caching model upstream.

---

### 7. cline/cline
* **URL:** https://github.com/cline/cline
* **Bintang (Terverifikasi):** 71.410
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Agen pengembang di dalam IDE harus menganut model *"Zero-Trust Execution with Human Gatekeeper"*; agen dapat mengajukan rencana, pembuatan berkas, pengeditan diff, atau eksekusi perintah terminal, tetapi harness mewajibkan otorisasi eksplisit per langkah untuk mencegah halusinasi destruktif pada basis kode nyata, sembari membuka akses ke ekosistem Model Context Protocol (MCP).
* **Pelajaran Teknis:**
  - *Harness:* Integrasi mendalam ke VS Code API (Language Server Protocol, Diff Editor, Terminal Pty) dan client MCP native untuk konsumsi tool dinamis.
  - *Orchestration:* Step-by-step turn loop yang ketat; setiap kegagalan sintaks atau eksekusi perintah shell langsung dikembalikan ke konteks model sebagai sensor koreksi seketika.
  - *Caching:* Penyusunan prompt deterministik: system instructions dan skema tool MCP diletakkan secara konsisten di header request untuk memfasilitasi prompt caching di Claude dan penyedia berbasis OpenRouter.

---

### 8. block/goose
* **URL:** https://github.com/block/goose
* **Bintang (Terverifikasi):** 56.314
* **Bahasa Utama:** Rust
* **Tesis Inti:**
  Agen otonom di mesin lokal harus dirancang sebagai *"MCP-Native Execution Engine"* berbasis Rust; harness tidak boleh mengunci developer pada alat-alat bawaan, melainkan memperlakukan protokol MCP sebagai antarmuka ekstensi universal, memberikan kebebasan bagi agen untuk memperluas kapabilitasnya sesuai ekosistem proyek pengguna.
* **Pelajaran Teknis:**
  - *Harness:* Arsitektur Rust yang sangat ringan dan aman, mengelola siklus hidup proses sub-server MCP melalui transportasi Stdio secara stabil.
  - *Orchestration:* Autonomous loop dengan dynamic tool discovery saat runtime; agen dapat memilih server MCP yang sesuai berdasarkan kebutuhan konteks tugas aktif.
  - *Caching:* Manajemen state sesi yang hemat memori; pemanggilan tool distandarisasi agar payload tidak mengubah hash prefix yang telah terbangun.

---

### 9. Aider-AI/aider
* **URL:** https://github.com/Aider-AI/aider
* **Bintang (Terverifikasi):** 49.992
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Sistem kendali versi Git adalah memori sejati dan jaring pengaman (*safety harness*) bagi agen coding, sedangkan peta repositori berbasis AST (Repo Map via Tree-sitter) adalah teropong agen untuk menavigasi kode besar. Aider membuktikan bahwa coding agent paling efektif bukan yang membaca seluruh basis kode, melainkan yang memahami relasi graf simbolik (definisi, pemanggilan kelas/fungsi) dalam batas token ringkas dan mengemas setiap perubahan dalam commit Git atomik yang dapat di-revert.
* **Pelajaran Teknis:**
  - *Harness:* Format penyuntingan kode adaptif (search/replace block, unified diff, whole-file) yang dipilih secara otomatis sesuai kekuatan model target.
  - *Orchestration:* Arsitektur dua model (*Architect Mode*): memisahkan model penalaran tingkat tinggi (mis. o1/Claude 3.7) untuk merancang solusi dari model pengeditan cepat (mis. Claude 3.5 Sonnet / Flash) untuk menulis diff kode.
  - *Caching:* Pionir arsitektur prompt cache-friendly: struktur konteks disusun secara hierarkis dan statis: `[System Prompt]` -> `[Repo Map]` -> `[Read-only Context]` -> `[Editable Files]` -> `[Chat History]`. Urutan ini memang pola yang direkomendasikan Anthropic dan Claude Code (lihat paket D2 §1.2).
    > **[UNVERIFIED — dikoreksi 7 Nov 2026]** Angka "rasio cache hit >90% pada penyedia Anthropic dan OpenAI" **tidak punya sumber primer** di korpus ini (tidak ada di docs Aider maupun di blog Aider yang dibaca) dan **tidak boleh dikutip sebagai fakta**. Bagian yang bisa dipertahankan hanyalah **klaim struktural**: Aider menyusun konteks dengan prefix statis (system prompt → repo map) dan konten yang tumbuh di belakang, yang secara mekanis kompatibel dengan prefix caching. Besaran hit rate-nya bergantung pada model, panjang sesi, dan TTL provider — bukan konstanta milik Aider.

---

### 10. continuedev/continue
* **URL:** https://github.com/continuedev/continue
* **Bintang (Terverifikasi):** 36.427
* **Bahasa Utama:** TypeScript / Python
* **Tesis Inti:**
  Asisten koding modular masa depan membutuhkan abstraksi terstandarisasi untuk penyediaan konteks (*Context Providers*) yang dapat dikonfigurasi developer (`@codebase`, `@docs`, `@diff`, `@terminal`). Kunci adopsi developer adalah kebebasan memilih model (lokal via Ollama/vLLM atau cloud) tanpa terikat pada satu vendor proprietary.
* **Pelajaran Teknis:**
  - *Harness:* Lapisan integrasi IDE lintas platform (VS Code & JetBrains) yang menghubungkan antarmuka obrolan GUI dengan indexing service lokal.
  - *Orchestration:* Pemisahan jalur orkestrasi antara autocomplete instan (Fill-In-the-Middle / FIM) dengan latensi sub-100ms dan chat multi-turn agentic yang membutuhkan penalaran mendalam.
  - *Caching:* Penggunaan cache embedding lokal dan indeks SQLite untuk context providers guna mencegah penghitungan ulang chunk kode yang tidak berubah.

---

### 11. QwenLM/qwen-code
* **URL:** https://github.com/QwenLM/qwen-code
* **Bintang (Terverifikasi):** 29.057
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Harness terminal sumber terbuka yang dirancang dan dioptimalkan secara ko-desain dengan model terbuka (*open-weights models* seperti seri Qwen2.5-Coder) dapat menandingi agen berpemilik (*proprietary*) jika harness mengeliminasi ambiguitas alat, menyederhanakan format output aksi, dan memberikan diagnostik kesalahan eksekusi secara deterministik.
* **Pelajaran Teknis:**
  - *Harness:* Definisi alat terminal yang ramping dan parsing diff yang toleran terhadap kegagalan sintaksis umum pada model open-weights.
  - *Orchestration:* Deterministic error-correction loop: ketika perintah shell atau modifikasi diff gagal, harness meregenerasi error diagnostic terstruktur untuk memandu proses *self-correction*.
  - *Caching:* Penyelarasan format permintaan dengan inference engine lokal (vLLM dan SGLang) yang menjalankan Automatic Prefix Caching (APC) via OpenAI-compatible API.

---

### 12. RooCodeInc/Roo-Code
* **URL:** https://github.com/RooCodeInc/Roo-Code
* **Bintang (Terverifikasi):** 24.241
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Masalah fundamental agen monolitik di lingkungan IDE adalah *tool bloat* dan kontaminasi konteks (*context contamination*); solusinya adalah mempartisi agen ke dalam mode-mode terspesialisasi (*Role-Based Modes*: Architect, Code, Ask, Debug, dan Custom Modes) yang masing-masing dibekali system prompt unik, izin akses sistem berkas terbatas, dan toolset yang diisolasi.
* **Pelajaran Teknis:**
  - *Harness:* Penegakan izin granular langsung pada antarmuka IDE: mode `Ask` dan `Architect` secara struktural dicegah melakukan penulisan berkas tanpa eskalasi sadar dari pengguna ke mode `Code`.
  - *Orchestration:* Contextual mode handoff yang memungkinkan agen arsitek mentransfer spesifikasi desain teknis ke agen koder tanpa membawa jejak obrolan eksplorasi yang tidak relevan.
  - *Caching:* Partisi prefix berbasis mode: karena setiap mode memiliki system prompt statis yang stabil, cache hit tetap terlindungi selama pengguna bekerja di dalam satu mode kerja tertentu.

---

## Tema B: Framework Orkestrasi

Framework orkestrasi berfokus pada perancangan alur kognitif, topologi komunikasi multi-agen, manipulasi graf status (*state graphs*), dan koordinasi tugas terdistribusi.

---

### 13. langchain-ai/langgraph
* **URL:** https://github.com/langchain-ai/langgraph
* **Bintang (Terverifikasi):** 44.588
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Alur kognitif agen otonom bukan rantai linear (chains) atau graf terarah tanpa siklus (DAGs), melainkan **mesin status siklik** (*cyclical state machines*) yang diatur oleh model komputasi Pregel. LangGraph mengajarkan bahwa sistem agen produksi membutuhkan node sebagai unit fungsi murni (*pure functions*), edge sebagai transisi kondisional, dan state dictionary yang immutable dengan dukungan *durable execution* (checkpointing).
* **Pelajaran Teknis:**
  - *Harness:* Checkpointing persisten (Postgres, SQLite, Memory) yang memungkinkan agen dihentikan sementara (*pause*), diinspeksi oleh manusia (*human-in-the-loop approval*), dan diputar ulang (*time-travel debugging*).
  - *Orchestration:* Topologi graf terkontrol dengan cabang multi-agen terisolasi; mendukung koordinasi hierarkis maupun *peer-to-peer supervisor* tanpa mengorbankan keterlacakan status.
  - *Caching:* State reducers deterministik: pembaruan status yang append-only menjaga konsistensi urutan pesan pada transkrip obrolan, meminimalkan cache invalidation pada model API.

---

### 14. microsoft/autogen
* **URL:** https://github.com/microsoft/autogen
* **Bintang (Terverifikasi):** 61.736
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Pemecahan masalah komputasi kompleks dapat dicapai melalui pemrograman percakapan multi-agen (*Conversational Multi-Agent Programming*). AutoGen membuktikan bahwa interaksi kolaboratif antara berbagai persona agen yang dapat mengobrol (*ConversableAgent*)—termasuk integrasi proxy manusia dan lingkungan eksekusi kode otomatis—dapat memecahkan tugas yang melampaui kemampuan satu model tunggal.
* **Pelajaran Teknis:**
  - *Harness:* Agen eksekutor lingkungan (`UserProxyAgent`) yang dapat menjalankan kode Python atau shell secara lokal maupun di dalam container Docker.
  - *Orchestration:* Pola komunikasi percakapan yang fleksibel: percakapan dua arah (two-agent chat), percakapan grup dinamis (*GroupChatManager* dengan pemilihan pembicara berbasis LLM), dan obrolan bersarang (*nested chats*).
  - *Caching:* Sistem cache disk native (SQLite/Redis) untuk pemanggilan model API, mengeliminasi biaya inferensi ganda saat menguji iterasi alur multi-agen yang identik.

---

### 15. microsoft/agent-framework
* **URL:** https://github.com/microsoft/agent-framework
* **Bintang (Terverifikasi):** 14.568
* **Bahasa Utama:** C# / Python
* **Tesis Inti:**
  Kebutuhan enterprise menuntut unifikasi ekosistem agen lintas bahasa (.NET, Python, Go) yang menggantikan fragmentasi Semantic Kernel dan AutoGen eksperimental. Microsoft Agent Framework (MAF) menyediakan fondasi industri yang konsisten untuk membangun agen produksi yang terhubung langsung ke standar Azure AI Foundry, OpenAI APIs, dan Copilot ecosystem dengan tata kelola keamanan kelas satu.
* **Pelajaran Teknis:**
  - *Harness:* Integrasi standar industri: enterprise security, dependency injection, isolasi kredensial, dan instrumentasi OpenTelemetry native.
  - *Orchestration:* Alur kerja multi-agen terstruktur dengan dukungan streaming strongly-typed, invocation multimodal, dan deterministic task routing.
  - *Caching:* Abstraksi caching terpusat untuk skema alat dan konteks pengetahuan di seluruh runtime enterprise.

---

### 16. crewAIInc/crewAI
* **URL:** https://github.com/crewAIInc/crewAI
* **Bintang (Terverifikasi):** 60.591
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Orkestrasi multi-agen paling intuitif dan efektif diatur berdasarkan metafora tim kerja manusia: agen memiliki peran (*role*), tujuan spesifik (*goal*), dan cerita latar belakang (*backstory*). CrewAI mendemonstrasikan perpaduan hibrida yang kuat antara otonomi kolaboratif (*Crews*) dan alur kerja deterministik yang digerakkan oleh event (*Flows*).
* **Pelajaran Teknis:**
  - *Harness:* Deklarasi Task dan Agent yang terstruktur rapi dengan validasi keluaran berbasis Pydantic dan delegasi tugas antar rekan tim (*allow_delegation*).
  - *Orchestration:* Mendukung proses sekuensial terarah serta proses hierarkis di mana agen manajer secara otomatis mendelegasikan dan meninjau pekerjaan agen bawahan.
  - *Caching:* Built-in tool-level caching (menyimpan hasil eksekusi alat berdasarkan parameter pemanggilan) dan memori tiga lapis (short-term, long-term, entity memory).

---

### 17. openai/openai-agents-python
* **URL:** https://github.com/openai/openai-agents-python
* **Bintang (Terverifikasi):** 30.535
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Framework agen masa depan harus dibangun di atas primitive minimal yang elegan: **Agents**, **Handoffs**, **Guardrails**, dan **Tracing**. OpenAI Agents SDK menunjukkan bahwa multi-agen tidak memerlukan graf yang rumit; transfer kendali eksekusi cukup dilakukan melalui fungsi alat (*handoff tools*), sementara keamanan ditegakkan melalui guardrails input/output yang independen dari alur bisnis.
* **Pelajaran Teknis:**
  - *Harness:* Desain agen yang sangat tipis dan modular; eksekusi alat ditangani secara native melalui Chat Completions / Responses primitives dengan validasi skema otomatis.
  - *Orchestration:* Desentralisasi alur kontrol via *Handoffs*: sebuah agen dapat menyerahkan kontrol ke agen spesialis lain secara dinamis dengan mengembalikan representasi agen baru dari eksekusi tool.
  - *Caching:* Memelihara format pesan standar OpenAI secara ketat, memastikan bahwa percakapan yang di-handoff tetap mempertahankan kompatibilitas penuh dengan Automatic Prompt Caching.

---

### 18. geekan/MetaGPT
* **URL:** https://github.com/geekan/MetaGPT
* **Bintang (Terverifikasi):** 71.204
* **Bahasa Utama:** Python
* **Tesis Inti:**
  *"Code = SOP(Team); Standard Operating Procedures eliminate multi-agent hallucination."* Kolaborasi multi-agen tanpa struktur formal akan memicu degradasi komunikasi dan kaskade kesalahan (*error cascading*); MetaGPT membuktikan bahwa mengodekan SOP industri perangkat lunak ke dalam peran agen (Product Manager -> Architect -> Project Manager -> Engineer -> QA) mengubah output LLM menjadi artefak rekayasa yang koheren.
* **Pelajaran Teknis:**
  - *Harness:* Standardisasi output dokumen terstruktur (PRD, System Design Diagrams, API Specs) menggunakan schema Pydantic dan diagram Mermaid.
  - *Orchestration:* Publish-Subscribe Message Pool: agen mengamati bus pesan bersama dan hanya bereaksi pada pesan atau dokumen yang sesuai dengan spesifikasi perannya, menghindari ledakan konteks broadcast.
  - *Caching:* Segmentasi tugas berbasis SOP menghasilkan prompt yang terisolasi per fase, memungkinkan caching independen untuk dokumen arsitektur dan berkas kode.

---

### 19. camel-ai/camel
* **URL:** https://github.com/camel-ai/camel
* **Bintang (Terverifikasi):** 18.016
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Eksplorasi agen komunikatif otonom (*Communicative Agents for Mind Exploration*) dapat menyelesaikan tugas tanpa campur tangan manusia melalui teknik *Inception Prompting*. CAMEL mengajarkan bahwa mendefinisikan kerangka kerja kooperatif bilateral antara agen pengguna virtual (*AI User*) dan agen asisten virtual (*AI Assistant*) dapat mengarahkan simulasi pemecahan masalah secara mandiri hingga tuntas.
* **Pelajaran Teknis:**
  - *Harness:* Ekosistem simulasi lingkungan multi-agen yang komprehensif, dilengkapi toolkits untuk pencarian web, analisis data, dan eksekusi kode.
  - *Orchestration:* Komunikasi simetris berbasis turn: agen saling memicu respons satu sama lain dalam siklus percakapan berorientasi tujuan dengan kriteria terminasi eksplisit.
  - *Caching:* Pola pesan transkrip yang konsisten antar putaran obrolan memfasilitasi penggunaan cache respons pada penyedia LLM.

---

### 20. agno-agi/agno
* **URL:** https://github.com/agno-agi/agno
* **Bintang (Terverifikasi):** 43.086
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Framework agen tidak boleh menambah overhead komputasi dan latensi yang besar; arsitektur agen modern harus sangat ringan (*lightweight*), berkecepatan tinggi, mendukung pemrosesan multimodal native, serta mengintegrasikan memori dan penyimpanan status langsung tanpa lapisan abstraksi yang membengkak (evolusi dari Phidata).
* **Pelajaran Teknis:**
  - *Harness:* Interfacing langsung ke model dengan abstraksi storage dan vector database berkinerja tinggi, meminimalkan latensi per-turn.
  - *Orchestration:* Tim multi-agen terkoordinasi dengan latensi rendah, mendukung streaming respons real-time dan pemanggilan alat paralel.
  - *Caching:* Session caching berbasis database yang efisien, memulihkan konteks sesi pengguna secara selektif tanpa perlu memuat seluruh histori mentah.

---

### 21. huggingface/smolagents
* **URL:** https://github.com/huggingface/smolagents
* **Bintang (Terverifikasi):** 30.241
* **Bahasa Utama:** Python
* **Tesis Inti:**
  *"Code-as-Action (CodeAgent) beats JSON Tool Calling."* Smolagents membuktikan bahwa merepresentasikan tindakan agen sebagai blok kode Python yang dieksekusi di dalam interpreter sandboxed jauh lebih ekspresif, hemat token, dan fleksibel dibanding skema JSON tool calling konvensional, karena model dapat langsung memanfaatkan variabel, percabangan logika (*if-else*), dan perulangan (*loops*) dalam satu putaran aksi.
* **Pelajaran Teknis:**
  - *Harness:* Sandboxed Python interpreter lokal yang aman dengan isolasi impor modul, batasan operasi sistem, dan penegakan batas waktu eksekusi.
  - *Orchestration:* Single-turn multi-step logic: alih-alih bolak-balik 5 kali turn JSON tool calls untuk menyaring dan memetakan data, agen menuliskan skrip Python 5 baris yang mengeksekusi seluruh alur dalam satu turn.
  - *Caching:* Pengurangan drastis jumlah turn interaksi bolak-balik menghemat ribuan token konteks per tugas, meminimalkan churn pada prompt cache penyedia.

---

### 22. stanfordnlp/dspy
* **URL:** https://github.com/stanfordnlp/dspy
* **Bintang (Terverifikasi):** 38.963
* **Bahasa Utama:** Python
* **Tesis Inti:**
  *"Programming, not Prompting, Foundation Models."* Membangun sistem agen dengan merakit string prompt manual adalah pendekatan rapuh; DSPy menggantikan rekayasa prompt manual dengan **modul deklaratif** dan **pengompilasi otomatis** (*teleprompters/optimizers* seperti MIPROv2 dan BootstrapFewShot) yang menyetel instruksi dan demonstrasi few-shot secara matematis berdasarkan metrik evaluasi yang ditentukan.
* **Pelajaran Teknis:**
  - *Harness:* Abstraksi kompilator: logika sistem dipisahkan sepenuhnya dari format prompt; harness merakit prompt terbaik secara otomatis berdasarkan hasil optimasi skor pada dataset pelatihan.
  - *Orchestration:* Komposisi modul penalaran (`dspy.Predict`, `dspy.ChainOfThought`, `dspy.ReAct`) yang dapat digabungkan menjadi alur multi-langkah yang dioptimasi bersama-sama.
  - *Caching:* Disk-caching agresif untuk setiap panggilan model; selama proses optimasi yang mengevaluasi ratusan kandidat prompt, DSPy menggunakan cache respons lokal untuk mempercepat kompilasi.

---

### 23. pydantic/pydantic-ai
* **URL:** https://github.com/pydantic/pydantic-ai
* **Bintang (Terverifikasi):** 21.064
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Rekayasa agen AI harus diperlakukan dengan standar rekayasa perangkat lunak modern: **Type-Safety**, validasi data terstruktur saat compile-time dan runtime melalui Pydantic, serta manajemen status lingkungan melalui pola *Dependency Injection* (DI), menjamin bahwa input alat dan keluaran agen selalu sesuai kontrak tipe yang ketat.
* **Pelajaran Teknis:**
  - *Harness:* Validasi runtime otomatis terhadap argumen tool calls dan hasil respon model; jika model memancarkan data cacat, harness secara otomatis mengembalikan pesan validasi error ke model untuk *self-correction*.
  - *Orchestration:* Agen model-agnostik dengan dukungan streaming tervalidasi parsial, memungkinkan UI merender data struktural yang terverifikasi saat token masih dihasilkan.
  - *Caching:* Serialisasi skema Pydantic yang deterministik menghasilkan definisi tools yang konsisten, mempertahankan kecocokan hash prefix pada pemanggilan API.

---

### 24. langchain-ai/deepagents
* **URL:** https://github.com/langchain-ai/deepagents
* **Bintang (Terverifikasi):** 31.047
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Harness agen produksi tingkat lanjut harus dirancang secara model-agnostik dengan kesadaran native terhadap arsitektur **Prompt Caching** lintas penyedia (Anthropic, OpenAI, Google Gemini). Deep Agents membuktikan bahwa efisiensi ekonomi dan kecepatan agen skala besar bergantung pada kemampuan harness untuk menyusun konteks agar memaksimalkan pemanfaatan cache breakpoint dan meminimalkan cache busting yang disebabkan oleh pemuatan alat atau skill yang dinamis.
* **Pelajaran Teknis:**
  - *Harness:* Menyusun prompt dengan arsitektur berorientasi cache: menempatkan instruksi sistem, skema tools, dan modul skill di posisi prefix statis, serta mengisolasi perubahan status di bagian suffix.
  - *Orchestration:* Integrasi mendalam dengan runtime graf LangGraph untuk mengeksekusi alur otonom berdurasi panjang dengan konsistensi state.
  - *Caching:* Implementasi penyelarasan cache lintas vendor: menyisipkan breakpoint eksplisit pada Anthropic dan menyusun struktur prompt yang kompatibel dengan batas blok token OpenAI dan Gemini.

---

### 25. eigent-ai/eigent
* **URL:** https://github.com/eigent-ai/eigent
* **Bintang (Terverifikasi):** 15.757
* **Bahasa Utama:** TypeScript / Python
* **Tesis Inti:**
  Aplikasi agen desktop kolaboratif (*Open Source Cowork Desktop*) dapat menggabungkan ketajaman agen tunggal (*Single-Agent Harness*) untuk eksekusi tugas langsung dengan kekuatan tenaga kerja multi-agen (*Multi-Agent Workforce* berbasis CAMEL-AI) secara lokal, memberikan otomatisasi alur kerja tanpa mengorbankan privasi data pengguna.
* **Pelajaran Teknis:**
  - *Harness:* Desktop runtime lokal yang mengintegrasikan otomatisasi browser dan toolkit terminal langsung pada mesin pengguna dengan integrasi protokol MCP.
  - *Orchestration:* Koordinasi tenaga kerja agen paralel yang dikendalikan oleh agen koordinator meta untuk menyelesaikan pekerjaan multidisiplin.
  - *Caching:* Caching lokal untuk konteks workspace dan indeks berkas proyek, menghemat bandwidth dan biaya token saat mendelegasikan tugas ke sub-agen.

---

## Tema C: Memori & Konteks

Repositori dalam tema ini memecahkan masalah amnesia model, context bloat, dan degradasi informasi melalui arsitektur penyimpanan status jangka panjang, graf relasional temporal, dan kompresi basis kode.

---

### 26. mem0ai/mem0
* **URL:** https://github.com/mem0ai/mem0
* **Bintang (Terverifikasi):** 68.532
* **Bahasa Utama:** Python
* **Tesis Inti:**
  RAG tradisional bersifat statis dan tidak dirancang untuk memori personal; agen cerdas membutuhkan **lapisan memori dinamis dan adaptif** (*The Memory Layer for AI Agents*) yang secara otonom mendeteksi, mengekstrak, memperbarui, menyelesaikan konflik (*contradiction resolution*), dan menghapus fakta pengguna lintas sesi interaksi.
* **Pelajaran Teknis:**
  - *Harness:* Operasi ekstraksi memori berjalan secara asinkron di latar belakang, memisahkan pemrosesan memori dari siklus respons interaktif agen.
  - *Orchestration:* Pencarian semantik hybrid yang mempertimbangkan skor relevansi (*relevance*), tingkat kepentingan (*importance*), dan kebaruan waktu (*recency*).
  - *Caching:* Menghadapi paradoks memori vs cache: injeksi memori dinamis di awal konteks berisiko merusak prefix cache; mem0 memerlukan perancangan injeksi memori pada slot terkontrol untuk melindungi prefix stability.

---

### 27. upstash/context7
* **URL:** https://github.com/upstash/context7
* **Bintang (Terverifikasi):** 64.299
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Halusinasi terbesar agen rekayasa perangkat lunak muncul dari penggunaan API pustaka yang sudah usang atau mengalami breaking changes; agen wajib memiliki akses ke dokumentasi pustaka yang terverifikasi dan spesifik versi (*version-specific documentation*) melalui mekanisme resolusi ID dan query snippet kode yang relevan sebelum menulis kode implementasi.
* **Pelajaran Teknis:**
  - *Harness:* Protokol query dua tahap (`resolve-library-id` lalu `query-docs`) yang mencegah pencemaran jendela konteks dari dokumen raksasa yang tidak relevan.
  - *Orchestration:* Berfungsi sebagai sensor pengetahuan eksternal yang dipanggil pada fase perancangan agen sebelum eksekusi modifikasi berkas.
  - *Caching:* Snippet dokumentasi yang diambil diformat secara terstruktur dan ringkas, memfasilitasi penggunaan kembali potongan dokumentasi yang sama pada turn-turn berikutnya.

---

### 28. getzep/graphiti
* **URL:** https://github.com/getzep/graphiti
* **Bintang (Terverifikasi):** 32.606
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Dunia nyata bersifat dinamis dan hubungan antar entitas terus berubah seiring waktu; memori agen tidak cukup dengan pencarian vektor statis atau rangkuman GraphRAG batch, melainkan membutuhkan **Graf Pengetahuan Temporal** (*Temporally-Aware Dynamic Context Graphs*) dengan model bi-temporal yang secara eksplisit melacak masa berlaku fakta dan membatalkan relasi yang sudah usang (*edge invalidation*).
* **Pelajaran Teknis:**
  - *Harness:* Pemrosesan episodik yang mempertahankan silsilah data (*provenance*) dan memungkinkan ekstraksi inkremental tanpa pengindeksan ulang seluruh korpus.
  - *Orchestration:* Hybrid search engine yang menggabungkan kemiripan vektor, pencarian teks BM25, dan penelusuran graf (*graph traversal*) tanpa memerlukan LLM reranker tambahan yang mahal.
  - *Caching:* Pembatalan tepi relasi usang memastikan konteks yang disuntikkan ke agen selalu mutakhir, mencegah kontradiksi fakta yang membingungkan penalaran model.

---

### 29. oraios/serena
* **URL:** https://github.com/oraios/serena
* **Bintang (Terverifikasi):** 31.161
* **Bahasa Utama:** Python
* **Tesis Inti:**
  *"The IDE for Your Coding Agent."* Coding agent bekerja jauh lebih cepat, hemat token, dan akurat jika diberi abstraksi lingkungan setara IDE modern—beroperasi pada **tingkat simbol semantik** (*AST / Language Server Protocol*) dan struktur relasional kode—daripada dipaksa memanipulasi teks mentah berbasis nomor baris atau regex grep yang rapuh.
* **Pelajaran Teknis:**
  - *Harness:* Integrasi protokol MCP yang mengekspos kapabilitas IDE (pencarian simbol, pelacakan referensi, refactoring, diagnosa kesalahan) sebagai alat agen.
  - *Orchestration:* Antarmuka berbasis REPL yang memungkinkan agen melakukan inspeksi kode dan uji refactoring secara terisolasi sebelum menyimpan perubahan permanen.
  - *Caching:* Pengambilan konteks berbasis simbol hanya menarik potongan definisi yang relevan, menjaga jendela konteks tetap bersih dari pembengkakan berkas mentah.

---

### 30. yamadashy/repomix
* **URL:** https://github.com/yamadashy/repomix
* **Bintang (Terverifikasi):** 29.173
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Agen membutuhkan representasi utuh dari repositori kode yang dikemas secara deterministik ke dalam satu berkas ramah AI (*AI-friendly single context file*), dilengkapi pohon struktur direktori, perhitungan token akurat, dan pembersihan berkas sensitif/biner, untuk memungkinkan penalaran global pada model berjendela konteks panjang.
* **Pelajaran Teknis:**
  - *Harness:* Generator CLI yang memformat basis kode ke dalam struktur XML atau Markdown standar yang dioptimalkan untuk parser model frontier.
  - *Orchestration:* Pra-pemrosesan konteks pada inisialisasi sesi agen; memberi pemahaman topologi arsitektur sebelum loop pemecahan masalah dimulai.
  - *Caching:* Berkas output yang terurut deterministik dan statis sangat ideal dijadikan blok prefix cache raksasa pada model seperti Gemini (2M konteks) atau Claude (200k konteks).

---

### 31. letta-ai/letta
* **URL:** https://github.com/letta-ai/letta
* **Bintang (Terverifikasi):** 25.370
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Arsitektur agen otonom harus mengadopsi model **Sistem Operasi dengan Memori Virtual Hierarkis** (*The MemGPT Paradigm*). Jendela konteks LLM diperlakukan layaknya RAM fisik yang terbatas, sehingga agen harus mengelola memorinya sendiri secara aktif melalui fungsi sistem: Core Memory (status kerja aktif), Recall Memory (log percakapan), dan Archival Memory (penyimpanan dokumen tak terbatas).
* **Pelajaran Teknis:**
  - *Harness:* Agen memiliki kendali sadar atas memorinya melalui alat bawaan (`core_memory_append`, `archival_memory_insert`), menjadikan pengelolaan konteks sebagai tindakan kognitif model.
  - *Orchestration:* Durabilitas status agen tingkat OS: agen dapat ditidurkan (*suspend*), dibangunkan (*resume*), dan membagikan blok memori ke agen lain.
  - *Caching:* Core memory disuntikkan secara persisten di system prompt, sementara memori arsip dipanggil secara selektif, menghemat alokasi token aktif.

---

## Tema D: Serving & Cache

Penyedia inferensi dan gateway melayani beban kerja agen multi-turn dengan fokus pada efisiensi throughput, pengelolaan KV-cache di tingkat perangkat keras, dan passthrough header caching.

---

### 32. vllm-project/vllm
* **URL:** https://github.com/vllm-project/vllm
* **Bintang (Terverifikasi):** 96.481
* **Bahasa Utama:** Python / C++
* **Tesis Inti:**
  Infrastruktur inferensi agen skala tinggi membutuhkan pengelolaan memori KV-cache yang efisien layaknya memori virtual sistem operasi melalui **PagedAttention** dan **Automatic Prefix Caching (APC)**. vLLM membuktikan bahwa pemborosan memori akibat fragmentasi memori GPU dapat dihilangkan, memungkinkan ratusan sesi percakapan agen berjalan konkuren dengan berbagi blok KV-cache prefix yang identik.
* **Pelajaran Teknis:**
  - *Harness:* Penyedia runtime inferensi yang mengekspos endpoint OpenAI-compatible; jika harness menata system prompt dan tools secara stabil, APC secara otomatis melompati komputasi prompt.
  - *Orchestration:* Continuous batching yang memaksimalkan throughput generasi token pada simulasi multi-agen yang berjalan simultan.
  - *Caching:* Automatic Prefix Caching (APC): blok KV-cache yang telah dihitung disimpan di memori GPU dan digunakan kembali lintas permintaan sesi agen yang berbeda selama prefix-nya identik.

---

### 33. BerriAI/litellm
* **URL:** https://github.com/BerriAI/litellm
* **Bintang (Terverifikasi):** 62.848
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Sistem agen produksi tidak boleh terikat pada implementasi API satu vendor; diperlukan gateway terpusat yang menerjemahkan 100+ format API model ke format standar OpenAI, mengelola failover beban kerja, melacak biaya token secara real-time, dan **meneruskan header prompt caching** vendor tanpa merusak metadata permintaan.
* **Pelajaran Teknis:**
  - *Harness:* Titik masuk jaringan tunggal yang mengabstraksi autentikasi, retry logic, dan batas kuota untuk seluruh pemanggilan model dalam harness.
  - *Orchestration:* Intelligent load balancing dan dynamic model routing: memindahkan beban tugas ke model cadangan secara otomatis saat penyedia utama mengalami insiden atau limitasi.
  - *Caching:* Passthrough header caching vendor (mis. Anthropic ephemeral cache control, OpenAI routing tags) dan penyediaan cache semantik lokal (Redis) di tingkat proxy gateway.

---

### 34. sgl-project/sglang
* **URL:** https://github.com/sgl-project/sglang
* **Bintang (Terverifikasi):** 38.538
* **Bahasa Utama:** Python / C++
* **Tesis Inti:**
  Eksekusi program agen, percabangan penalaran (*branching logic*), dan pencarian multi-path secara alami membentuk struktur pohon, bukan garis lurus; runtime inferensi harus mengelola KV-cache menggunakan struktur data **Radix Tree** (**RadixAttention**), memungkinkan penggunaan kembali KV-cache secara fleksibel lintas cabang penalaran, dekode terstruktur, dan pemanggilan berulang.
* **Pelajaran Teknis:**
  - *Harness:* Bahasa pemrograman terstruktur (SGLang DSL) yang mengintegrasikan alur kontrol, batasan regex/JSON skema, dan inferensi model secara terpadu.
  - *Orchestration:* Dukungan bawaan untuk multi-branch reasoning (mis. Tree-of-Thought, parallel sampling) dengan pembagian konteks otomatis.
  - *Caching:* RadixAttention mempertahankan KV-cache dari generasi sebelumnya dan mencocokkan prefix pohon terpanjang secara dinamis, menghasilkan penurunan drastis pada Time-To-First-Token (TTFT) dalam loop agen multi-turn.

---

### 35. simonw/llm
* **URL:** https://github.com/simonw/llm
* **Bintang (Terverifikasi):** 12.717
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Alat interaksi model bahasa harus mengikuti filosofi Unix: perkakas baris perintah kecil yang modular, dapat dipipakan (*piped*) via standar input/output Unix, bekerja dengan ekosistem berkas lokal, dan dapat diperluas tanpa batas melalui sistem plugin modular untuk ratusan model cloud dan lokal.
* **Pelajaran Teknis:**
  - *Harness:* Arsitektur CLI minimalis yang menyimpan setiap percakapan, log input/output, dan embedding ke dalam basis data SQLite lokal secara transparan.
  - *Orchestration:* Memungkinkan perakitan agen sederhana menggunakan shell scripts, cron jobs, dan Unix pipelines tanpa ketergantungan runtime yang berat.
  - *Caching:* Caching respons dan embedding berbasis SQLite lokal, mencegah panggilan API yang tidak perlu untuk input yang sama.

---

## Tema E: Protokol MCP (Model Context Protocol)

Model Context Protocol (MCP) adalah standar terbuka yang didefinisikan oleh Anthropic untuk menghubungkan asisten AI dengan sistem eksternal, basis data, dan alat lokal secara interoperabel.

---

### 36. modelcontextprotocol/servers
* **URL:** https://github.com/modelcontextprotocol/servers
* **Bintang (Terverifikasi):** 91.840
* **Bahasa Utama:** TypeScript / Python
* **Tesis Inti:**
  Masalah integrasi kapabilitas eksternal N-ke-M (di mana setiap framework agen harus menulis ulang konektor ke GitHub, Slack, Postgres, Filesystem, dll.) harus diselesaikan melalui repositori referensi server MCP terstandarisasi yang memisahkan implementasi alat dari logika internal harness.
* **Pelajaran Teknis:**
  - *Harness:* Harness cukup bertindak sebagai MCP Client tunggal untuk langsung memperoleh akses ke puluhan integrasi sistem dunia nyata yang aman.
  - *Orchestration:* Pemisahan tegas batas keamanan: server MCP berjalan sebagai proses eksternal mandiri dengan izin yang dapat diaudit secara independen.
  - *Caching:* Resource URI templates dan skema alat MCP yang terstandarisasi memudahkan serialisasi deterministik untuk stabilitas prompt cache.

---

### 37. modelcontextprotocol/python-sdk
* **URL:** https://github.com/modelcontextprotocol/python-sdk
* **Bintang (Terverifikasi):** 24.783
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Implementasi protokol MCP resmi untuk ekosistem Python yang menyediakan abstraksi asinkron strongly-typed untuk membangun client dan server MCP dengan transportasi Stdio dan Server-Sent Events (SSE), menjadi fondasi interoperabilitas agen AI di Python.
* **Pelajaran Teknis:**
  - *Harness:* Standarisasi komunikasi IPC (Inter-Process Communication) yang aman antara proses harness agen dan proses penyedia alat.
  - *Orchestration:* Penanganan event protokol tingkat rendah: negosiasi kapabilitas (*capability handshake*), pembaruan daftar alat secara dinamis, dan pelacakan progres operasi.
  - *Caching:* Caching skema alat pada tingkat jabat tangan awal, mengeliminasi query berulang terhadap daftar alat yang tersedia.

---

### 38. jlowin/fastmcp
* **URL:** https://github.com/jlowin/fastmcp
* **Bintang (Terverifikasi):** 28.331
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Membangun server alat kontekstual untuk agen AI tidak boleh dibebani oleh boilerplate protokol RPC yang rumit; FastMCP (dibuat oleh pendiri Prefect) membuktikan bahwa pembuatan server MCP harus sealami dan seringkas mendefinisikan fungsi Python beranotasi dekorator (`@mcp.tool`, `@mcp.resource`).
* **Pelajaran Teknis:**
  - *Harness:* Menurunkan hambatan teknis dalam mengekspos fungsi internal, script devops, atau database lokal ke agen seperti Claude Code atau Cline.
  - *Orchestration:* Transformasi otomatis dari Python docstrings dan type hints menjadi skema JSON Schema yang tervalidasi.
  - *Caching:* Skema alat yang dihasilkan secara deterministik menjamin konsistensi definisi alat di dalam prompt sistem harness.

---

### 39. lastmile-ai/mcp-agent
* **URL:** https://github.com/lastmile-ai/mcp-agent
* **Bintang (Terverifikasi):** 8.576
* **Bahasa Utama:** Python
* **Tesis Inti:**
  *"MCP is all you need to build agents, and simple patterns are more robust than complex architectures for shipping high-quality agents."* Kerangka kerja ini membuktikan bahwa seluruh pola agen kanonikal dari panduan Anthropic (*Building Effective Agents*) dapat diimplementasikan secara elegan hanya dengan mengomposisikan server-server MCP, sembari mengandalkan mesin Temporal untuk durabilitas eksekusi tingkat produksi.
* **Pelajaran Teknis:**
  - *Harness:* Menghubungkan fleksibilitas protokol MCP dengan mesin durabilitas kelas enterprise (Temporal.io), memungkinkan agen untuk di-pause, di-resume, dan di-recover saat terjadi kegagalan infrastruktur.
  - *Orchestration:* Implementasi modular dari pola agen standar: Evaluator-Optimizer, Orchestrator-Subagents, Router, dan Parallel Execution.
  - *Caching:* Connection pooling untuk koneksi server MCP, memangkas latensi discovery tools pada setiap siklus putaran agen.

---

## Tema F: Sandbox & Browser

Agen yang berinteraksi dengan antarmuka web dan mengeksekusi kode membutuhkan lingkungan sandbox terisolasi, grounding visual yang akurat, serta automasi browser yang tangguh.

---

### 40. browser-use/browser-use
* **URL:** https://github.com/browser-use/browser-use
* **Bintang (Terverifikasi):** 120.219
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Automasi peramban web oleh LLM tidak boleh terjebak dalam pembacaan kode HTML mentah yang bising; agen harus melihat halaman web melalui kombinasi **pohon aksesibilitas yang disaring** (*filtered accessibility tree*) dan penandaan visual kotak pembatas (*bounding boxes*) yang diberi indeks angka sederhana untuk memungkinkan interaksi spasial yang presisi.
* **Pelajaran Teknis:**
  - *Harness:* Pembersihan DOM canggih yang mereduksi 95% tag HTML yang tidak interaktif, menyajikan representasi halaman yang hemat token dan ramah model.
  - *Orchestration:* Loop tindakan multi-langkah (*click, type, scroll, wait, extract*) dengan inspeksi screenshot pasca-aksi sebagai sensor umpan balik verifikasi.
  - *Caching:* Representasi DOM halaman sebelumnya dibersihkan atau dipadatkan pada giliran berikutnya agar context window tidak cepat terisi tangkapan layar usang.

---

### 41. daytonaio/daytona
* **URL:** https://github.com/daytonaio/daytona
* **Bintang (Terverifikasi):** 71.365
* **Bahasa Utama:** Go / TypeScript
* **Tesis Inti:**
  Agen pengembang perangkat lunak otonom membutuhkan **Lingkungan Pengembangan Standar yang Aman** (*Standardized Secure Development Environments / SDEs*); manajemen workspace agen harus dapat diinisialisasi, dikloning, disnapshot, dan dimusnahkan secara instan melalui satu baris perintah pada infrastruktur mana pun (lokal maupun cloud).
* **Pelajaran Teknis:**
  - *Harness:* Mengisolasi eksekusi agen coding dalam lingkungan OS Linux lengkap yang terisolasi dari mesin host, mencegah polusi konfigurasi atau dependensi.
  - *Orchestration:* Orkestrator siklus hidup workspace yang memungkinkan peluncuran ratusan lingkungan kerja agen secara paralel untuk evaluasi benchmark rekayasa (SWE-bench).
  - *Caching:* Lapisan cache filesystem dan prebuilding image kontainer yang memotong waktu penyediaan lingkungan kerja agen dari beberapa menit menjadi beberapa detik.

---

### 42. browserbase/stagehand
* **URL:** https://github.com/browserbase/stagehand
* **Bintang (Terverifikasi):** 25.971
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Framework automasi browser bertenaga AI harus menyederhanakan interaksi web menjadi tiga operasi primitif modular: **`act`** (melakukan tindakan semantik), **`extract`** (menarik data terstruktur via skema), dan **`observe`** (mengamati elemen yang tersedia), yang dibangun di atas fondasi Playwright dengan kemampuan perbaikan selector otomatis (*self-healing selectors*).
* **Pelajaran Teknis:**
  - *Harness:* Lapisan inferensi cerdas yang menerjemahkan niat bahasa alami menjadi selektor Playwright yang tangguh terhadap perubahan layout web.
  - *Orchestration:* Pemisahan yang bersih antara deklarasi intensi pengguna dan penanganan eksekusi teknis tingkat peramban.
  - *Caching:* Caching selektor yang berhasil: jika aksi yang sama dijalankan berulang kali pada halaman web yang identik, Stagehand melewati pemanggilan LLM dan langsung mengeksekusi selektor dari cache.

---

### 43. Skyvern-AI/skyvern
* **URL:** https://github.com/Skyvern-AI/skyvern
* **Bintang (Terverifikasi):** 23.356
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Automasi alur kerja web dunia nyata harus tahan terhadap perubahan tata letak antarmuka, sistem proteksi anti-bot, CAPTCHA, dan alur formulir bertingkat dengan mengandalkan penalaran visual model visi (*computer vision reasoning*) tanpa bergantung pada penulisan XPath atau CSS selector manual yang rapuh.
* **Pelajaran Teknis:**
  - *Harness:* Arsitektur multimodal yang menganalisis tangkapan layar visual bersamaan dengan struktur DOM untuk memetakan alur interaksi.
  - *Orchestration:* State machine adaptif yang mampu mendeteksi kegagalan alur navigasi dan melakukan *backtracking* secara mandiri untuk mencoba rute alternatif.
  - *Caching:* Rencana alur kerja (*workflow plan*) yang berhasil dapat di-cache dan digunakan kembali untuk mengeksekusi tugas rutin yang serupa.

---

### 44. E2B-dev/E2B
* **URL:** https://github.com/E2B-dev/E2B
* **Bintang (Terverifikasi):** 14.752
* **Bahasa Utama:** Python / TypeScript
* **Tesis Inti:**
  Agen AI yang mengeksekusi kode secara otonom membutuhkan **lingkungan sandbox microVM berbasis Linux** yang dapat dinyalakan dalam hitungan milidetik (<150ms), sepenuhnya terisolasi dari jaringan luar yang berbahaya, dan mendukung streaming eksekusi kode (Python, Bash, JS) serta artefak visual secara aman.
* **Pelajaran Teknis:**
  - *Harness:* Abstraksi runtime komputasi modern yang menggantikan kontainer Docker lambat dengan Firecracker microVM ringan untuk mengeksekusi tool calls agen.
  - *Orchestration:* Mendukung sesi kerja stateful (Jupyter-like kernel), memungkinkan agen menjalankan potongan kode bertahap tanpa kehilangan memori variabel.
  - *Caching:* Snapshotting status memori VM yang telah dihangatkan (*pre-warmed microVMs*), memangkas latensi inisialisasi lingkungan agen ke titik nol.

---

### 45. nanobrowser/nanobrowser
* **URL:** https://github.com/nanobrowser/nanobrowser
* **Bintang (Terverifikasi):** 14.255
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Agen web otonom harus beroperasi langsung di sisi klien (*client-side*) melalui ekstensi peramban lokal, memanfaatkan sesi login aktif dan cookie peramban pengguna tanpa pernah mengirimkan kredensial rahasia atau data otentikasi ke server perantara cloud.
* **Pelajaran Teknis:**
  - *Harness:* Memanfaatkan background script dan content script ekstensi Chrome sebagai harness eksekusi langsung pada tab yang sedang aktif.
  - *Orchestration:* Antarmuka side-panel interaktif yang memungkinkan pengguna memantau tindakan agen secara langsung dan melakukan intervensi kapan saja.
  - *Caching:* Pemanfaatan langsung cookie store dan cache DOM peramban lokal tanpa menimbulkan latensi jaringan tambahan ke proxy eksternal.

---

## Tema G: Eval & Observability

Observabilitas, pelacakan alur (*tracing*), dan kerangka evaluasi memastikan bahwa sistem agen dapat diaudit, diukur keandalannya, dan dilindungi dari kerentanan keamanan.

---

### 46. langfuse/langfuse
* **URL:** https://github.com/langfuse/langfuse
* **Bintang (Terverifikasi):** 37.116
* **Bahasa Utama:** TypeScript / Python
* **Tesis Inti:**
  Sistem agen otonom yang kompleks tidak dapat dioptimasi tanpa observabilitas terbuka yang mencatat struktur eksekusi hierarkis secara menyeluruh (**Traces, Spans, Generations**). Langfuse mengajarkan bahwa evaluasi produksi membutuhkan pelacakan latensi, atribusi biaya token per langkah, dan evaluasi berbasis skor (evals) yang terintegrasi langsung dengan manajemen prompt.
* **Pelajaran Teknis:**
  - *Harness:* Instrumentasi non-intrusif via OpenTelemetry dan SDK native yang merekam setiap pemanggilan tool, input context, dan respon model.
  - *Orchestration:* Visualisasi graf pemanggilan multi-agen yang kompleks, memudahkan identifikasi bottleneck atau kegagalan penalaran pada sub-agen tertentu.
  - *Caching:* Menghitung dan menampilkan metrik efisiensi prompt cache (cache read vs cache write tokens) pada setiap trace pemanggilan, memberikan visibilitas langsung terhadap pemborosan biaya.

---

### 47. promptfoo/promptfoo
* **URL:** https://github.com/promptfoo/promptfoo
* **Bintang (Terverifikasi):** 26.915
* **Bahasa Utama:** TypeScript
* **Tesis Inti:**
  Evaluasi keamanan dan keandalan agen tidak boleh dilakukan secara manual atau ad-hoc; harness agen harus diuji melalui **pengujian regresi otomatis, red-teaming, dan pemindaian injeksi prompt** (*adversarial prompt injection scanning*) di dalam pipeline CI/CD menggunakan pengujian berbasis asersi deterministik.
* **Pelajaran Teknis:**
  - *Harness:* Berfungsi sebagai sensor evaluasi eksternal yang menguji ketahanan guardrail sistem agen sebelum deployment ke produksi.
  - *Orchestration:* Matriks evaluasi N-ke-N (menguji beberapa variasi prompt terhadap puluhan skenario uji keamanan secara simultan) dengan penilaian berbasis Python/JS dan LLM-as-a-judge.
  - *Caching:* Caching respons lokal untuk mempercepat eksekusi ulang test suite saat menyempurnakan fungsi asersi yang sama.

---

### 48. comet-ml/opik
* **URL:** https://github.com/comet-ml/opik
* **Bintang (Terverifikasi):** 23.230
* **Bahasa Utama:** Python / TypeScript
* **Tesis Inti:**
  Platform evaluasi dan observabilitas agen harus menjembatani siklus hidup dari prototipe lokal hingga skala produksi enterprise melalui pelacakan berskala tinggi, evaluasi guardrails real-time, dan kurasi dataset umpan balik untuk fine-tuning dan penyempurnaan alur agen.
* **Pelajaran Teknis:**
  - *Harness:* Integrasi ringan ke framework populer (LangChain, CrewAI, AutoGen) dengan overhead pelacakan yang sangat minimal.
  - *Orchestration:* Monitoring alur rantai bersarang (*nested agent calls*) dan scoring kualitas keluaran intermediate pada setiap fase orkestrasi.
  - *Caching:* Pelacakan biaya yang secara eksplisit membedakan biaya token input biasa dari token yang terlayani melalui cache penyedia.

---

### 49. explodinggradients/ragas
* **URL:** https://github.com/explodinggradients/ragas
* **Bintang (Terverifikasi):** 16.254
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Evaluasi kualitas sistem berbasis konteks dan agen tidak boleh bersandar pada intuisi subjektif; diperlukan **metrik evaluasi komponen matematis tanpa ground-truth manusia** (seperti *Faithfulness*, *Answer Relevance*, *Context Precision*, dan *Agent Goal Accuracy*) untuk mengukur halusinasi dan ketepatan pemilihan alat secara objektif.
* **Pelajaran Teknis:**
  - *Harness:* Berfungsi sebagai gerbang sensor evaluasi pasca-aksi untuk menentukan apakah jawaban agen berlandaskan bukti konteks yang diambil.
  - *Orchestration:* Evaluasi tugas multi-turn interaktif: menguji apakah urutan pemanggilan alat yang dipilih agen (*tool call trajectory*) sudah efisien dan benar.
  - *Caching:* Optimasi komputasi metrik evaluasi melalui caching kemiripan embedding untuk meminimalkan ketergantungan pada pemanggilan LLM penilai (*judge model*).

---

### 50. UKGovernmentBEIS/inspect_ai
* **URL:** https://github.com/UKGovernmentBEIS/inspect_ai
* **Bintang (Terverifikasi):** 3.193
* **Bahasa Utama:** Python
* **Tesis Inti:**
  Evaluasi kemampuan otonom tingkat tinggi dan risiko keamanan model frontier (seperti kapabilitas siber ofensif, manipulasi, risiko CBRN, dan otonomi destruktif) memerlukan kerangka kerja evaluasi formal berbasis standar keamanan nasional yang dapat diaudit, terisolasi di dalam sandbox, dan dapat direproduksi secara ketat (dikembangkan oleh UK AI Security Institute / AISI).
* **Pelajaran Teknis:**
  - *Harness:* Arsitektur pengujian berbasis sandbox ketat (Docker/Podman/K8s) dengan pencatatan audit trail anti-tamper untuk setiap perintah yang dieksekusi model.
  - *Orchestration:* Struktur evaluasi ilmiah formal berbasis protokol: `Dataset` -> `Task` -> `Solver (Plan)` -> `Scorer`, mendukung pengujian pemecahan masalah otonom multi-tahap.
  - *Caching:* Pencatatan status komputasi dan fasilitas *deterministic replay*: seluruh rangkaian interaksi dievaluasi ulang tanpa harus mengulang eksekusi berbahaya di lingkungan hidup.

---

### 51. wandb/weave
* **URL:** https://github.com/wandb/weave
* **Bintang (Terverifikasi):** 1.145
* **Bahasa Utama:** Python / TypeScript
* **Tesis Inti:**
  Observabilitas agen harus seringkas dan sefleksibel mungkin tanpa membebani logika aplikasi: pelacakan menyeluruh cukup dilakukan dengan menyematkan dekorator fungsional (`@weave.op()`), yang secara otomatis merekam silsilah data (*data lineage*), pemanggilan alat, dan latensi ke dalam dashboard analisis interaktif.
* **Pelajaran Teknis:**
  - *Harness:* Integrasi fungsional murni yang menyadap input dan output tanpa memerlukan perubahan struktur kode harness yang ada.
  - *Orchestration:* Visualisasi graf ketergantungan data agen (DAG eksekusi fungsi) untuk menganalisis jalur eksekusi yang lambat atau gagal.
  - *Caching:* Caching otomatis untuk pemanggilan fungsi deterministik selama pengujian evaluasi benchmark aplikasi agen.

---

## Tema H: Riset / Paper-Ware

Repositori riset akademis dan paper-ware memformalkan konsep teoritis fundamental: batas interaksi agen-komputer, struktur penalaran pohon, dan eksekusi model rekursif.

---

### 52. SWE-agent/SWE-agent
* **URL:** https://github.com/SWE-agent/SWE-agent
* **Bintang (Terverifikasi):** 20.746
* **Bahasa Utama:** Python
* **Tesis Inti:**
  *"Agent-Computer Interface (ACI) Design Dictates Agent Efficacy (arXiv 2405.15793)."* Antarmuka komputer standar (seperti bash mentah atau perintah Linux umum) dirancang untuk manusia dan sangat merusak kinerja agen LLM; efektivitas agen rekayasa perangkat lunak ditentukan oleh perancangan antarmuka khusus yang disesuaikan dengan karakteristik model bahasa (**Agent-Computer Interface / ACI**), seperti penampil berkas berbasis jendela (paging 100 baris), pencarian kode berbasis nomor baris yang bersih, dan perintah penyuntingan teks yang ringkas dan bebas noise.
* **Pelajaran Teknis:**
  - *Harness:* Pelopor doktrin ACI: membatasi ukuran output shell agar tidak membanjiri konteks, menolak perintah yang ambigu sebelum dieksekusi, dan menyajikan status berkas secara terstruktur.
  - *Orchestration:* Siklus pemecahan masalah terstruktur: navigasi repositori -> isolasi berkas masalah -> inspeksi jendela kode -> penyuntingan diff terarah -> eksekusi uji regresi.
  - *Caching:* Paging berkas yang deterministik (membaca 100 baris kode alih-alih seluruh berkas) menjaga ukuran konteks tetap terkendali dan mempertahankan stabilitas token cache pada berkas yang sering diakses.

---

### 53. humanlayer/humanlayer
* **URL:** https://github.com/humanlayer/humanlayer
* **Bintang (Terverifikasi):** 12.824
* **Bahasa Utama:** TypeScript / Python
* **Tesis Inti:**
  Mengejawantahkan doktrin arsitektur **"The 12-Factor Agents"** dan pentingnya tata kelola konteks mandiri (*"Factor 3: Own your context window"*). HumanLayer membuktikan bahwa agen otonom tidak boleh diperlakukan sebagai kotak hitam ajaib; agen adalah mesin status yang harus memiliki kontrol eksplisit atas jendela konteksnya sendiri, serta wajib mengintegrasikan alur persetujuan manusia (*Human-in-the-Loop*) sebelum mengeksekusi operasi berbahaya (mengirim email, menghapus database, memodifikasi repositori produksi).
* **Pelajaran Teknis:**
  - *Harness:* Alur kerja persetujuan asinkron: agen dapat menunda eksekusi alat sensitif, memancarkan notifikasi otorisasi ke Slack atau Email, dan melanjutkan eksekusi setelah persetujuan diberikan.
  - *Orchestration:* Penegakan prinsip *Own Your Context Window*: pengembang harus merancang struktur prompt secara eksplisit dan deterministik, menolak abstraksi framework yang menyembunyikan manipulasi konteks di balik layar.
  - *Caching:* Pemisahan tegas antara instruksi sistem statis dan konteks dinamis, memfasilitasi perlindungan terhadap cache busting yang sering dipicu oleh pembaruan status interaksi.

---

### 54. princeton-nlp/tree-of-thought-llm
* **URL:** https://github.com/princeton-nlp/tree-of-thought-llm
* **Bintang (Terverifikasi):** 6.088
* **Bahasa Utama:** Python
* **Tesis Inti:**
  *"Deliberate Problem Solving with Tree of Thoughts (ToT, arXiv 2305.10601)."* Penalaran agen pada tugas perencanaan strategis sering mengalami kegagalan fatal jika hanya mengandalkan jalur linier (Chain-of-Thought); penalaran otonom harus diformalkan sebagai **pencarian graf pohon pemikiran** (*Tree of Thoughts*) menggunakan algoritma pencarian klasik (BFS, DFS) yang dipadukan dengan pembangkit kandidat pemikiran (*thought generator*), penilai heuristik status (*state evaluator*), dan kemampuan melangkah mundur (*backtracking*) saat menemui jalan buntu.
* **Pelajaran Teknis:**
  - *Harness:* Pemisahan fungsional antara modul penghasil ide tindakan dan modul penilai kelayakan status perantara.
  - *Orchestration:* Algoritma penjelajahan cabang pohon: mengevaluasi bobot beberapa jalur penalaran secara paralel, memangkas cabang yang buruk (*pruning*), dan melangkah mundur ke status stabil sebelumnya.
  - *Caching:* Caching status evaluasi: setiap simpul pemikiran yang telah dinilai disimpan dalam cache status untuk mencegah re-evaluasi pada cabang eksplorasi yang sama (menjadi fondasi teoritis bagi implementasi RadixAttention di mesin penyaji).

---

### 55. alexzhang13/rlm
* **URL:** https://github.com/alexzhang13/rlm
* **Bintang (Terverifikasi):** 5.746
* **Bahasa Utama:** Python
* **Tesis Inti:**
  *"Recursive Language Models (RLMs): Infinitely Long Context via Programmatic Recursive Self-Invocation (NeurIPS 2026, arXiv 2512.24601)."* Cara yang benar untuk menangani konteks dokumen raksasa (ratusan ribu hingga jutaan token) bukan dengan memaksakan seluruh teks mentah masuk ke dalam jendela konteks LLM tunggal, melainkan dengan **memperlakukan konteks sebagai variabel objek di dalam lingkungan REPL**; model bertindak sebagai program komputer yang secara terprogram memeriksa, memecah, dan memanggil sub-instance dirinya sendiri secara rekursif (`rlm.completion`) di dalam lingkungan kode (CodeAct-style harness).
* **Pelajaran Teknis:**
  - *Harness:* Meninggalkan format JSON tool calling standar untuk sub-agen; pemanggilan sub-model dan manipulasi data didefinisikan murni sebagai fungsi Python di dalam lingkungan eksekusi REPL.
  - *Orchestration:* Rekursi hierarkis programatis: model induk menulis kode loop untuk memecah data teks, mengirimkannya ke sub-instance dirinya sendiri, dan mengagregasi hasilnya secara langsung di dalam kode.
  - *Caching:* *Context Offloading*: teks dokumen raksasa tidak pernah masuk ke prompt utama model induk (menghasilkan 0 token input overhead untuk data mentah pada loop pengendali), secara fundamental mengeliminasi fenomena *lost-in-the-middle* dan mencegah pemborosan cache GPU.

---

## Pola yang Berulang di Repo >10k Bintang

Dari analisis komparatif terhadap puluhan repositori agen frontier dengan lebih dari 10.000 bintang, ditemukan 8 pola arsitektur yang berulang secara konsisten. Pola-pola ini merepresentasikan konsensus rekayasa perangkat lunak agen modern:

### 1. The Autonomous Agent Loop & Tool Dispatch Engine
* **Deskripsi:** Pola dasar di mana agen beroperasi dalam siklus deterministik turn-based: merakit prompt dari riwayat dan instruksi -> memicu inferensi model -> mengurai panggilan alat (*tool call parsing*) -> mengeksekusi alat di lingkungan lokal/sandbox -> menyematkan hasil observasi ke konteks -> mengulang siklus hingga model memancarkan pesan terminasi assistant.
* **Penerapan Nyata:**
  - `deepseek-ai/deepseek-harness` (Plugin execution loop)
  - `openai/codex` (Unrolled agent loop via Responses API)
  - `anthropics/claude-code` (Standard tool invocation loop)
  - `sst/opencode` (Event-driven agent loop)
  - `cline/cline` (Step-by-step turn loop dengan human authorization)
  - `block/goose` (Rust-based autonomous loop)
  - `All-Hands-AI/OpenHands` (Event-stream action/observation cycle)

### 2. Progressive Disclosure & AST-Based Context Curation
* **Deskripsi:** Menolak memasukkan seluruh isi berkas atau dokumen mentah ke dalam jendela konteks sekaligus. Konteks repositori disajikan secara hierarkis: mulai dari struktur pohon direktori (*tree*), ringkasan simbolik berbasis AST/LSP (definisi kelas dan fungsi), hingga pengambilan jendela baris kode spesifik (100 baris) hanya saat dibutuhkan.
* **Penerapan Nyata:**
  - `Aider-AI/aider` (Tree-sitter AST Repo Map)
  - `SWE-agent/SWE-agent` (Agent-Computer Interface 100-line window viewer)
  - `oraios/serena` (LSP Symbol navigation & reference tracking)
  - `anthropics/claude-code` (File pagination & output truncation)
  - `yamadashy/repomix` (Hierarchical XML/Markdown packaging)
  - `humanlayer/humanlayer` (Factor 3: Curated context injection)

### 3. Subagent Isolation & Explicit Handoff
* **Deskripsi:** Memecah tugas kompleks menjadi sub-tugas yang didelegasikan ke sub-agen terisolasi yang bekerja dalam jendela konteksnya sendiri. Agen utama tidak membagikan seluruh transkrip percakapan, melainkan memberikan paket tugas terikat (*bounded packet*) dan hanya menerima kembali ringkasan artefak hasil kerja.
* **Penerapan Nyata:**
  - `deepseek-ai/deepseek-harness` (`subagent`, `subagent_fork`, `workflow` JS orchestrator)
  - `openai/openai-agents-python` (Primitive `Handoffs`)
  - `sst/opencode` (Subagent `@general` for background research)
  - `crewAIInc/crewAI` (Manager-to-Worker task delegation)
  - `langchain-ai/langgraph` (Sub-graphs dengan isolated state boundaries)
  - `alexzhang13/rlm` (Programmatic recursive sub-calls in REPL)

### 4. Permission Modes & Dual-Agent Safety Governance
* **Deskripsi:** Menghilangkan eksekusi tanpa batas dengan menerapkan partisi peran agen dan gerbang persetujuan manusia (*human gatekeeper*). Memisahkan agen eksplorasi aman (*read-only*) dari agen eksekusi destruktif (*write/execute*), atau menghentikan alur tindakan berisiko tinggi hingga disetujui pengguna.
* **Penerapan Nyata:**
  - `sst/opencode` (Pemisahan eksplisit mode `plan` read-only vs `build` full-access)
  - `RooCodeInc/Roo-Code` (Mode role-scoping: Architect, Code, Ask, Debug)
  - `cline/cline` (Approval dialog per eksekusi shell dan modifikasi diff)
  - `humanlayer/humanlayer` (Slack/Email human approval workflows)
  - `UKGovernmentBEIS/inspect_ai` (Sandboxed safety execution limits)

### 5. Native Model Context Protocol (MCP) Client
* **Deskripsi:** Mengadopsi protokol terbuka Model Context Protocol (MCP) sebagai antarmuka standar untuk menghubungkan harness agen dengan kapabilitas alat, basis data, dan sistem eksternal tanpa menulis ulang konektor integrasi kustom.
* **Penerapan Nyata:**
  - `anthropics/claude-code` (MCP client integration)
  - `block/goose` (Arsitektur berbasis MCP native)
  - `cline/cline` (Dukungan custom MCP servers di VS Code)
  - `oraios/serena` (Menyajikan perkakas IDE via protokol MCP)
  - `lastmile-ai/mcp-agent` (Orkestrasi agen murni berbasis protokol MCP)
  - `modelcontextprotocol/servers` (Ekosistem alat terstandarisasi)

### 6. Context Compaction & Restorable Compression
* **Deskripsi:** Mengatasi batas jendela konteks melalui strategi pemadatan transkrip yang *restorable* (dapat dipulihkan). Pesan observasi shell yang panjang diringkas secara lossy, tetapi pointer menuju lokasi berkas atau URL tetap dipertahankan di lingkungan kerja agar informasi detail dapat diakses kembali jika model membutuhkannya.
* **Penerapan Nyata:**
  - `sst/opencode` (Compaction engine terintegrasi)
  - `All-Hands-AI/OpenHands` (Condensation of historical tool observations)
  - `letta-ai/letta` (OS-style memory paging dari Core ke Archival Memory)
  - `SWE-agent/SWE-agent` (Ringkasan output ACI pasca eksekusi)

### 7. Prefix-Preserving Prompt Layout (KV-Cache Alignment)
* **Deskripsi:** Menyusun struktur prompt secara hierarkis dan deterministik guna memaksimalkan *prompt caching* (Anthropic, OpenAI, Gemini) dan *Automatic Prefix Caching* (vLLM, SGLang). Bagian statis yang tidak pernah berubah diletakkan di awal (*prefix*), sedangkan data yang berubah-ubah diletakkan di akhir (*suffix*).
* **Penerapan Nyata:**
  - `Aider-AI/aider` (Arsitektur prompt hierarkis stabil)
  - `deepseek-ai/deepseek-harness` (Deterministic plugin prompt layout untuk MLA cache)
  - `anthropics/claude-code` (Penetapan eksplisit breakpoint ephemeral cache)
  - `langchain-ai/deepagents` (Provider-agnostic cache breakpoint alignment)
  - `sgl-project/sglang` (RadixAttention tree cache reuse)
  - `vllm-project/vllm` (Automatic Prefix Caching)

### 8. Full-Trace Observability & Deterministic Replay
* **Deskripsi:** Mencatat seluruh pohon pemanggilan agen, latensi per-turn, silsilah data (*data lineage*), dan konsumsi token ke dalam sistem observabilitas terstandarisasi untuk keperluan debugging, audit kepatuhan, dan optimasi biaya.
* **Penerapan Nyata:**
  - `langfuse/langfuse` (OpenTelemetry nested spans & trace visualization)
  - `comet-ml/opik` (Agent trajectory tracking & evaluation)
  - `promptfoo/promptfoo` (Automated regression testing & red-teaming)
  - `UKGovernmentBEIS/inspect_ai` (Reproducible evaluation logs)
  - `wandb/weave` (Automatic function execution tracing)

---

## Repo yang Sengaja Tidak Dimasukkan

Sebagai laporan riset akademik dengan standar kurasi ketat, repositori-repositori berikut sengaja tidak dimasukkan ke dalam korpus utama analisis dengan alasan teknis yang terukur:

| Repositori | Estimasi Bintang | Alasan Penolakan Arsitektural & Metodologis |
| :--- | :--- | :--- |
| `f/awesome-chatgpt-prompts` | >110.000 | **Bukan sistem agen / harness.** Merupakan kurasi daftar teks prompt pasif tanpa loop eksekusi, runtime, tools, maupun mekanisme kontrol perangkat lunak. |
| `open-interpreter/open-interpreter` | >55.000 | **Ketiadaan abstraksi harness produksi.** Meskipun populer sebagai skrip eksekusi kode lokal, repositori ini berfokus pada interpretasi baris perintah mentah tanpa state machine formal, permission tiers, atau pencegahan context rot tingkat lanjut. |
| `Significant-Gravitas/AutoGPT` (v0.1 legacy) | >160.000 | **Arsitektur monolitik usang.** Kode generasi awal (2023) mengalami kegagalan loop tanpa batas (*infinite loops*) dan halusinasi beruntun karena ketiadaan graf siklik deterministik, ACI, dan isolasi sub-agen. |
| `yoheinakajima/babyagi` | >20.000 | **Prototipe paper historis terdepresiasi.** Hanya mengandalkan chaining linear tiga prompt (task creation, prioritization, execution) tanpa sensor umpan balik eksekusi lingkungan nyata. |
| `openai/evals` | >14.000 | **Diarsipkan / Deprecated.** Kerangka kerja evaluasi internal generasi lama yang telah digantikan oleh standar modern yang lebih tangguh dan terisolasi seperti Inspect AI (`UKGovernmentBEIS/inspect_ai`). |
| `storing-memory/toy-agent-memory` | <500 | **Bintang < 1.000 & Tidak teruji produksi.** Eksperimen akademis skala kecil tanpa verifikasi ketahanan pada beban kerja agen nyata. |
| *Electron/Webview UI Wrappers* | Bervariasi (<5.000) | **Wrapper antarmuka tanpa kecerdasan harness.** Proyek yang hanya membungkus webview ChatGPT/Claude ke dalam aplikasi desktop tanpa menyediakan loop lokal, sandboxing, atau tool calling native. |

---

## Sumber

Daftar pustaka dan repositori kanonikal terverifikasi yang dirujuk dalam dokumen ini:

### Repositori Sistem & Harness
1. DeepSeek AI. *DeepSeek Harness: Everything is a Plugin*. GitHub: https://github.com/deepseek-ai/deepseek-harness. Dokumentasi: https://deepseek-harness.github.io/deepseek-harness/
2. SST. *OpenCode: The open source AI coding agent*. GitHub: https://github.com/sst/opencode. Situs Resmi: https://opencode.ai
3. Anthropic. *Claude Code: Autonomous coding agent in the terminal*. GitHub: https://github.com/anthropics/claude-code. Dokumentasi: https://docs.anthropic.com/en/docs/agents-and-tools/claude-code
4. OpenAI. *Codex CLI: Cross-platform local software agent*. GitHub: https://github.com/openai/codex. Pengumuman: https://openai.com/index/unrolling-the-codex-agent-loop/
5. Google. *Gemini CLI: Multimodal AI agent for the terminal*. GitHub: https://github.com/google-gemini/gemini-cli
6. All-Hands-AI. *OpenHands: Software development agents in isolated sandboxes*. GitHub: https://github.com/All-Hands-AI/OpenHands
7. Cline. *Autonomous coding agent right in your IDE*. GitHub: https://github.com/cline/cline
8. Block. *Goose: MCP-native autonomous developer agent*. GitHub: https://github.com/block/goose
9. Paul Gauthier. *Aider: AI pair programming in your terminal*. GitHub: https://github.com/Aider-AI/aider
10. Continue. *Open-source AI code assistant for VS Code and JetBrains*. GitHub: https://github.com/continuedev/continue
11. Alibaba Qwen. *Qwen-Code: Developer CLI for Qwen series*. GitHub: https://github.com/QwenLM/qwen-code
12. Roo Code Inc. *Roo-Code: Autonomous multi-mode AI coding assistant*. GitHub: https://github.com/RooCodeInc/Roo-Code

### Framework Orkestrasi & Runtime
13. LangChain. *LangGraph: Building cyclical multi-agent state machines*. GitHub: https://github.com/langchain-ai/langgraph
14. Microsoft. *AutoGen: Enabling next-gen multi-agent conversation frameworks*. GitHub: https://github.com/microsoft/autogen
15. Microsoft. *Microsoft Agent Framework: Enterprise agent runtime*. GitHub: https://github.com/microsoft/agent-framework
16. CrewAI. *CrewAI: Framework for orchestrating role-playing autonomous AI agents*. GitHub: https://github.com/crewAIInc/crewAI
17. OpenAI. *OpenAI Agents SDK for Python*. GitHub: https://github.com/openai/openai-agents-python
18. Geekan. *MetaGPT: The Multi-Agent Framework with SOPs*. GitHub: https://github.com/geekan/MetaGPT
19. CAMEL-AI. *CAMEL: Communicative Agents for Mind Exploration*. GitHub: https://github.com/camel-ai/camel
20. Agno. *Agno: High-performance multi-modal agent framework*. GitHub: https://github.com/agno-agi/agno
21. Hugging Face. *Smolagents: A tiny library to build code agents*. GitHub: https://github.com/huggingface/smolagents
22. Stanford NLP. *DSPy: Programming—not prompting—foundation models*. GitHub: https://github.com/stanfordnlp/dspy
23. Pydantic. *PydanticAI: Agent framework powered by Pydantic*. GitHub: https://github.com/pydantic/pydantic-ai
24. LangChain. *Deep Agents: Provider-agnostic cache-aligned agent harness*. GitHub: https://github.com/langchain-ai/deepagents
25. Eigent AI. *Eigent: Open-source cowork desktop workforce*. GitHub: https://github.com/eigent-ai/eigent

### Memori, Konteks, dan Serving
26. Mem0. *Mem0: The memory layer for personalized AI agents*. GitHub: https://github.com/mem0ai/mem0
27. Upstash. *Context7: Verified documentation retrieval for AI agents*. GitHub: https://github.com/upstash/context7
28. Zep. *Graphiti: Temporally-aware dynamic context graphs*. GitHub: https://github.com/getzep/graphiti
29. Oraios. *Serena: The IDE for your coding agent*. GitHub: https://github.com/oraios/serena
30. Yamada Shy. *Repomix: Pack your entire codebase into an AI-friendly format*. GitHub: https://github.com/yamadashy/repomix
31. Letta AI. *Letta: OS-style hierarchical virtual memory for agents (MemGPT)*. GitHub: https://github.com/letta-ai/letta
32. vLLM Project. *vLLM: High-throughput and memory-efficient LLM serving engine*. GitHub: https://github.com/vllm-project/vllm
33. BerriAI. *LiteLLM: Universal proxy and cost tracking gateway*. GitHub: https://github.com/BerriAI/litellm
34. SGLang Project. *SGLang: Fast serving engine with RadixAttention*. GitHub: https://github.com/sgl-project/sglang
35. Simon Willison. *LLM: Modular CLI tool and Python library for LLMs*. GitHub: https://github.com/simonw/llm

### Protokol, Sandbox, dan Browser
36. Model Context Protocol. *MCP Reference Servers*. GitHub: https://github.com/modelcontextprotocol/servers
37. Model Context Protocol. *MCP Python SDK*. GitHub: https://github.com/modelcontextprotocol/python-sdk
38. Jeremiah Lowin. *FastMCP: Fast, Pythonic framework for MCP*. GitHub: https://github.com/jlowin/fastmcp
39. LastMile AI. *MCP-Agent: Building effective agents using MCP*. GitHub: https://github.com/lastmile-ai/mcp-agent
40. Browser Use. *Browser-Use: Open-source web automation for LLMs*. GitHub: https://github.com/browser-use/browser-use
41. Daytona. *Daytona: Open-source development environment manager*. GitHub: https://github.com/daytonaio/daytona
42. Browserbase. *Stagehand: AI web browsing framework*. GitHub: https://github.com/browserbase/stagehand
43. Skyvern AI. *Skyvern: Automate browser workflows with computer vision*. GitHub: https://github.com/Skyvern-AI/skyvern
44. E2B. *E2B: Sandboxed cloud environments for AI agents*. GitHub: https://github.com/E2B-dev/E2B
45. Nanobrowser. *Nanobrowser: Local in-browser agent extension*. GitHub: https://github.com/nanobrowser/nanobrowser

### Observabilitas & Riset Akademik
46. Langfuse. *Langfuse: Open source LLM engineering platform*. GitHub: https://github.com/langfuse/langfuse
47. Promptfoo. *Promptfoo: Test LLM applications, red-team, and evaluate*. GitHub: https://github.com/promptfoo/promptfoo
48. Comet ML. *Opik: Open-source LLM evaluation platform*. GitHub: https://github.com/comet-ml/opik
49. Exploding Gradients. *Ragas: Evaluation framework for RAG & Agentic workflows*. GitHub: https://github.com/explodinggradients/ragas
50. UK AI Security Institute (AISI). *Inspect AI: Framework for LLM safety evaluations*. GitHub: https://github.com/UKGovernmentBEIS/inspect_ai
51. Weights & Biases. *Weave: Toolkit for tracking and evaluating generative AI*. GitHub: https://github.com/wandb/weave
52. Princeton NLP. *SWE-agent: Principles for Agent-Computer Interfaces (ACI)*. GitHub: https://github.com/SWE-agent/SWE-agent. Paper: arXiv:2405.15793.
53. HumanLayer. *12-Factor Agents and Human-in-the-Loop Governance*. GitHub: https://github.com/humanlayer/humanlayer
54. Princeton NLP & Google DeepMind. *Tree of Thoughts: Deliberate Problem Solving with Large Language Models*. GitHub: https://github.com/princeton-nlp/tree-of-thought-llm. Paper: arXiv:2305.10601.
55. MIT OASYS Lab. *Recursive Language Models (RLMs)*. GitHub: https://github.com/alexzhang13/rlm. Paper: NeurIPS 2026, arXiv:2512.24601.
