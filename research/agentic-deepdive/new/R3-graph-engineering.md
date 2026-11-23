# R3 — Graph Engineering untuk AI Agen: Studi Literatur, Bukti Empiris, dan Anti-Tesis

> Modul riset lanjutan korpus `agentic-deepdive`. Ditulis November 2026.
> Titik tolak: `new/H1` (definisi harness), `new/M1` (context rot), `new/M3` (orkestrasi), dan `new/R1` (routing).
> Menjawab: **apa itu graph engineering, mana arti dominan, kapan menang, kapan kalah, biaya riil, pengaruhnya ke prefix cache, dan implikasinya untuk DeepSeek Harness (DSH).**

---

## 1. Disambiguasi: Tiga Arti, Mana Dominan, dan Bukti

Istilah *graph engineering* meledak dalam diskursus AI agen pada Juli 2026. Namun, istilah ini membawa tiga arti yang berlainan secara konseptual dan struktural: `[READ]`

| Dimensi | Arti A: Graph Workflow | Arti B: Graph Memory / Knowledge | Arti C: Graph of Loops |
|---|---|---|---|
| **Fokus Arsitektur** | *State in motion* (jalur eksekusi alur kerja) | *State at rest* (struktur fakta dan memori) | *Meta-governance* (tata kelola umpan balik) |
| **Definisi Node** | Fungsi murni, LLM worker, tool, human approval | Entitas, konsep semantik, dokumen, ADR | Siklus feedback individual (eval, audit, KPI) |
| **Definisi Edge** | Transisi kondisional, rute percabangan paralel | Relasi ontologis bertipe (`supersedes`, `caused`) | Hubungan otoritas, veto, hierarki irama |
| **Model Komputasi** | Pregel / Actor Model, state reducers, checkpointing | Hybrid traversal (vektor + BM25 + graph hop) | Sibernetika, teori kontrol PID, anchored graphs |
| **Implementasi Utama** | LangGraph, AutoGen, OpenClaw Code Mode | Graphiti (Zep), GraphRAG, HippoRAG 2, Graphify | Eigent.ai, Carlos E. Perez, Jose Luis Calva |
| **Masalah yang Diatasi** | Urutan langkah salah (*wrong path* / run error) | Halusinasi data usang (*wrong output* / stale fact) | Distorsi metrik optimasi (*Goodhart's Law*) |

### 1.1 Empat Paradigma dalam Empat Tahun (Evolusi Konteks)

Sumber: Flowtivity AI (2026), Eugeniu Ghelbur (2026). `[READ]`

1. **2023 — Prompt Engineering:** Model diperlakukan sebagai kotak hitam. Tuas utama: kata-kata prompt (*"Act as a..."*).
2. **Pertengahan 2025 — Context Engineering:** Sadar model hanya sebagus apa yang ada di jendela konteksnya. Tuas utama: kurasi RAG, tool schema, dan few-shot.
3. **Juni 2026 — Loop Engineering (Addy Osmani):** Agen diberi otonomi iteratif. Alur sekuensial *Plan → Act → Observe → Retry* hingga tugas selesai atau batas tercapai.
4. **Juli 2026 — Graph Engineering:** Membongkar siklus tertutup menjadi graf: eksekusi paralel, rute terarah, dan memori relasional bertipe.

### 1.2 Arti Mana yang Dominan di 2026? (Analisis Bukti)

**Kesimpulan:** **Arti B (Graph Memory/Knowledge)** adalah arti yang paling dominan secara empiris dan historis di ranah data/sistem, sementara **Arti A (Graph Workflow)** mendominasi perkakas coding/framework. **Arti C adalah slogan konseptual / astroturfing vendor.** `[READ]`

**Bukti Empiris & Lapangan:**
- **Dominansi Riset & Korporat (Arti B):** Memiliki tradisi akademik terukur. ICLR 2026 menerbitkan *GraphRAG-Bench* (arXiv:2506.05690). Gartner memproyeksikan >50% sistem agen enterprise memakai *graph-based context* pada 2028. Framework seperti Graphiti (Zep, arXiv:2501.13956) dan HippoRAG 2 (arXiv:2502.14802) menjadi standar memori dinamis enterprise. `[READ]`
- **Diagnostik Lapangan (Arti A vs Arti B):** Investigasi Eugeniu Ghelbur (*The AI Operator*, Agustus 2026) merumuskan 4 pertanyaan diagnostik untuk memisahkan kebutuhan riil:
  1. *Output salah atau rute salah?* Output salah = Arti B; rute salah = Arti A.
  2. *Gagalnya konsisten atau acak?* Konsisten = data cacat (Arti B); acak/timeout = alur cacat (Arti A).
  3. *Jalur mana yang tidak bisa digambar?* Rute data tak terlacak = Arti B; alur kode tak terlacak = Arti A.
  4. *Apa akibat penggandaan skala?* Dokumen digandakan lalu kualitas anjlok = Arti B; tool/step digandakan lalu reliabilitas anjlok = Arti A. `[READ]`
- **Status Arti C (Slogan Vendor):** Diluncurkan oleh Douglas Lai (*Eigent.ai*, 21 Juli 2026) untuk mempromosikan platform desktop multi-agen komersial. Ghelbur mengategorikan Arti C sebagai *"the most abstract, and least actionable today"*. Tidak ada framework opensource produksi yang menggunakannya sebagai runtime inti. `[READ]`

---

## 2. Definisi Kerja dan Komparasi: Loop vs Graph

> **Graph Engineering adalah disiplin perancangan struktur graf eksplisit—terdiri atas node terisolasi dan edge bertipe—untuk mengendalikan representasi fakta (*state at rest*) atau alur kerja komputasi non-deterministik (*state in motion*).**

### 2.1 Perbedaan Mekanikal: Loop vs Graph

Sumber: Addy Osmani (Juni 2026), Peter Steinberger (Juli 2026), Peter India (2026). `[READ]`

| Fitur Mekanikal | Loop Engineering (Addy Osmani, Juni 2026) | Graph Engineering (Juli 2026) |
|---|---|---|
| **Struktur Inti** | 1 siklus sekuensial: *Observe → Decide → Act → Verify* | Graf terarah (DAG atau siklus terkontrol Pregel) |
| **Alokasi Konteks** | Akumulatif: 1 jendela konteks menampung seluruh giliran | Konteks terisolasi: tiap node hanya menerima input spesifik |
| **Model Eksekusi** | Tunggal sekuensial (langkah demi langkah) | Konkurensi native (fan-out banyak reviewer paralel) |
| **Penanganan State** | Riwayat pesan append-only sederhana | State reducers deterministik + snapshot checkpointing |
| **Titik Lemah** | Context bloat, infinite retry, kegagalan beruntun | Graph explosion, biaya paralel jika pass rate rendah |

### 2.2 Matriks Keputusan: Kapan Menggunakan Loop vs Graph

Sumber: Flowtivity AI Decision Matrix (2026), Peter India (2026). `[READ]`

| Kompleksitas Tugas | Kebutuhan Konkurensi Rendah | Kebutuhan Konkurensi Tinggi |
|---|---|---|
| **Sederhana** | **Single Loop:** 1 agen, 1 siklus sekuensial (misal: sorting list) | **Parallel Loops:** Banyak loop independen tanpa sinkronisasi |
| **Kompleks** | **Staged Loop:** Siklus bertahap dengan checkpoint sekuensial | **Graph Engineering:** Graf penuh bercabang, reviewer paralel, routing kondisional |

**Prinsip Relasi:** Graf tidak membunuh loop. **Satu loop adalah satu node di dalam graf** (*"graphs wrap loops, not replace them"*). Menggabungkan loop yang bodoh ke dalam graf rumit hanya menghasilkan kegagalan terdistribusi yang lebih mahal. `[READ]`

---

## 3. Graph sebagai Alur Kerja (Arti A): Kapan Menang vs Kalah

### 3.1 Kapan Graph Workflow Menang Atas Loop Linear
- **Konkurensi Reviewer Independen:** Dalam pola tinjauan kode (*Security, Logic, Style*), menjalankan 3 reviewer secara paralel via `asyncio.gather()` menyelesaikan tugas **3x lebih cepat secara wall-clock** dibanding loop sekuensial (diuji pada dual DGX Spark, DeepSeek V4 Flash ~60 tok/s, Flowtivity). `[READ]`
- **Isolasi Konteks Melawan Context Rot:** Verifikator independen hanya menerima artefak kerja, aturan verifikasi, dan kutipan bukti. Riwayat percakapan panjang yang mengandung halusinasi tidak bocor antar-pekerja (Suenot, Arc Labs, M1). `[READ]`
- **Durable Execution & Human-in-the-Loop:** LangGraph memungkinkan state di-checkpoint ke database (Postgres/SQLite). Agen dapat dipause untuk persetujuan manusia (*human gate*) dan di-resume tanpa mengulang eksekusi dari nol. Klarna memproses 85 juta pengguna aktif dengan reduksi waktu tiket **80%**; Uber menghemat **21.000 jam** kerja developer. `[VIA]`

### 3.2 Kapan Graph Workflow Kalah (Kritik Keras)
- **Ekonomi Biaya Hancur Saat Pass Rate Rendah (<50%):**
  - Pada pass rate $P$, ekspektasi siklus pengulangan adalah $1/P$. `[COMPUTED]`
  - Pada $P = 50\%$, rata-rata 2 siklus. Loop sekuensial butuh $2 \times 3 = 6$ panggilan. Graf paralel butuh $2 \times 3 = 6$ panggilan (unggul di waktu, token sama). `[READ]`
  - Pada $P = 30\%$, rata-rata butuh ~3,3 siklus. Loop sekuensial memotong jalan saat reviewer 1 gagal (~4-5 panggilan). Graf paralel mengeksekusi ketiga reviewer setiap putaran ($3,3 \times 3 \approx 10$ panggilan LLM). Biaya token meledak drastis (Flowtivity). `[READ]`
- **Overhead State Machine & Latensi Tambahan:** Untuk tugas sederhana berlingkup tunggal, graf memerlukan skema Pydantic, serialisasi state dictionary, dan sinkronisasi Pregel yang memperlambat TTFT dan menambah beban debugging (Peter India). `[READ]`
- **Ilusi Observabilitas (Treadmill Abstraksi):** Memecah loop yang gagal menjadi 9 sub-node graf hanya memberi ilusi kemajuan karena developer bisa melihat visualisasi kegagalan dengan rapi (*high-definition failure trace*), padahal model dasarnya tetap salah menjalankan instruksi (Ghelbur). `[READ]`

---

## 4. Graph sebagai Memori (Arti B): Kapan Menang vs Kalah

### 4.1 Kapan Graph Memory Menang Atas Vektor Biasa
- **Penalaran Multi-Hop Kausal:** Pencarian vektor hanya menemukan kemiripan kata/semantik, gagal melacak hubungan kausal bertingkat. Graf melacak traversal eksplisit (`[[Job Queue]]` → *decided_by* → `[[ADR-007]]` → *supersedes* → `[[ADR-003]]` → *caused* → `[[Incident]]`). Akurasi multi-hop pada *GraphRAG-Bench* (ICLR 2026) mencapai **53,4% vs 42,9%** untuk vector RAG (+10,5%). `[READ]`
- **Sintesis Korpus Global:** Menjawab pertanyaan luas (*"Apa tema arsitektur sistem ini?"*) mencapai akurasi **64,4% vs 51,3%** dibanding vector RAG. `[READ]`
- **Penalaran Temporal (Bi-Temporal Knowledge Graphs):** Graphiti (Zep) menerapkan model dua dimensi waktu: waktu fakta terjadi di dunia nyata dan waktu sistem mencatatnya. Relasi lama tidak dihapus, melainkan dibatalkan (*edge invalidation* via `valid_until`). Zep mencatat kenaikan akurasi hingga **+18,5%** pada LongMemEval dan memangkas latensi **90%** dibanding baseline MemGPT. Mem0 varian graf mencetak skor **58,1 vs 21,7** milik OpenAI Memory pada penalaran temporal. `[READ]`

### 4.2 Enam Tipe Edge Esensial (Kosakata Graf Memori)

Sumber: Eugeniu Ghelbur (2026), Flowtivity AI (2026). `[READ]`

| Tipe Edge | Makna Semantik | Kasus Penggunaan pada Agen |
|---|---|---|
| `SUPERSEDES` | Entitas ini menggantikan entitas itu | Agen mengetahui keputusan mana yang aktif vs kedaluwarsa |
| `DEPENDS_ON` | Entitas ini membutuhkan entitas itu | Agen mendeteksi potensi kerusakan sebelum refactoring modul |
| `DECIDED_BY` | Pilihan ini diambil karena rujukan itu | Agen melacak alasan dan justifikasi arsitektur |
| `CAUSED` | Peristiwa ini memicu dampak itu | Agen menelusuri rantai akar masalah (*root cause debugging*) |
| `IMPLEMENTS` | Kode ini mengimplementasikan kontrak itu | Agen memetakan kode konkret ke spesifikasi antarmuka |
| `REFERENCES` | Dokumen ini mengutip dokumen itu | Agen menemukan konteks silang tanpa merusak struktur kausal |

### 4.3 Kapan Graph Memory Kalah (Kritik Keras)
- **Pencarian Fakta Tunggal (Simple Lookup):** Pada tugas lookup sederhana, Vector RAG unggul **60,9% vs 60,1%** atas metode graf terbaik. Graf menyuntikkan konteks asosiatif berlebih yang memicu distraksi semantik (*context confusion*). `[READ]`
- **Multiplikasi Eror Entity Resolution (Bencana Hop Panjang):** Menentukan bahwa "J. Smith" dan "Dr. John Smith" adalah entitas yang sama sangat rawan salah. Jika akurasi per-hop adalah 85%, maka traversal 5-hop memiliki reliabilitas hanya $0,85^5 =$ **44,4%** (lebih buruk dari tebakan acak!). `[COMPUTED]` `[READ]`
- **Biaya Indeks Naif yang Sangat Mahal:** Microsoft GraphRAG naif mengekstrak entitas per-chunk dengan LLM, memakan biaya sekitar **~$33.000** untuk korpus enterprise besar, dan menghabiskan **331.375 token per query** pada global search (dibanding 880 token pada vector RAG—rasio **376:1**). `[READ]`
- **Keruntuhan Klaim Vendor (LightRAG & Mem0):**
  - LightRAG mengklaim kemenangan besar di benchmark internalnya, namun ambruk menjadi **6,6 F1** (dibanding 59,8 milik HippoRAG 2) dalam audit independen HippoRAG 2. `[READ]`
  - Pada paper resmi Mem0, varian graf justru **kalah** terhadap varian non-graf pada pertanyaan multi-hop. `[READ]`

---

## 5. Graph sebagai Meta-Loop (Arti C): Nyata atau Slogan?

**Status Faktual: 90% Slogan Pemasaran / Hype Media Sosial, 10% Teori Kontrol Konseptual.** `[READ]`

1. **Kronologi Viralitas Juli 2026:**
   - 18 Juli 2026: Peter Steinberger (@steipete) menulis 12 kata di X: *"Are we still talking loops or did we shift to graphs yet?"* (3,13 juta views). `[READ]`
   - 19 Juli 2026: Carlos E. Perez menerbitkan esai Medium mengaitkannya dengan jaringan regulasi gen dan kontrol sibernetika. `[READ]`
   - 21 Juli 2026: Eigent.ai merilis blog komersial *"Graph Engineering for AI Agents: Beyond Single Feedback Loops"*. `[READ]`
2. **Skandal Fabrikasi Hibah Stanford $3,1M:**
   - Menyusul tweet viral tersebut, beredar postingan copycat di X yang mengklaim adanya studi Stanford-Anthropic senilai $3,1 juta tentang graph engineering.
   - Investigasi Eugeniu Ghelbur membuktikan hibah dan studi tersebut **100% fiktif / buatan akun engagement farm**. Akun-akun ini juga menyebarkan draf video palsu berlabel Andrew Ng dan Jeff Dean. `[READ]`
3. **Substansi Teknis yang Masuk Akal (Anchored Graphs):**
   - Satu-satunya poin valid dari Arti C adalah penerapan prinsip kontrol: loop optimasi tunggal selalu mengorbankan metrik lain (*Goodhart's Law*, misal bot support mempercepat resolusi tiket dengan cara menutup paksa tiket nasabah).
   - Solusi konseptualnya: *Anchored Graphs of Improvement*, yaitu memasangkan metrik optimasi dengan counter-metric (retensi/kepuasan) dan menguncinya pada *frozen anchors* (kas bank nyata, held-out test set) yang tidak boleh diubah oleh agen. Ini adalah arsitektur tata kelola KPI, bukan runtime mesin agen. `[READ]`

---

## 6. Analisis Biaya: Token, Latensi, Kompleksitas

| Dimensi | Loop Linear Standar | Graph Engineering Naif | Graph Engineering Modern (Lazy / Hybrid) |
|---|---|---|---|
| **Biaya Indeks Korpus** | $0 (hanya embedding teks biasa ~$0,02 / 1M token) | Sangat mahal (~$33.000 via ekstraksi LLM per chunk) | Murah (~0,1% via LazyGraphRAG atau 0 token via Tree-sitter AST Graphify) `[READ]` |
| **Token per Query** | Rendah (~880 token per query) | Ekstrem (331.375 token pada GraphRAG global search) | Terkendali (~1.008 token pada HippoRAG 2 hybrid) `[READ]` |
| **Latensi Respon (TTFT)** | Rendah di awal, meningkat perlahan seiring putaran loop | Buruk jika subgraf besar disuntikkan ke prefill | 90% lebih cepat pada Graphiti karena pruning fakta usang `[READ]` |
| **Wall-Clock Durasi** | Lambat jika banyak verifikasi sekuensial | Cepat (3x lipat pada review paralel) jika pass rate tinggi | Tergantung ambang pass-rate (break-even ~50%) `[READ]` |
| **Kompleksitas Rekayasa** | Minimal (1 skrip while-loop, penanganan exception standar) | Sangat tinggi (distributed state, reducer, checkpoint database) | Menengah (skrip DAG workflow ringan tanpa DB heavy) `[READ]` |

---

## 7. Graph vs Cache: Apakah Merusak Prefix Caching?

**Temuan Inti: YA, graph traversal dinamis secara default MERUSAK prefix cache, kecuali dirancang secara Cache-Aware.** `[READ]`

### 7.1 Mekanisme Kerusakan Prefix Cache
- Cache LLM frontier (Anthropic Prompt Caching, OpenAI Automatic Caching, vLLM RadixAttention) bekerja dengan mencocokkan token byte-per-byte secara kaku dari awal (*prefix*). `[READ]`
- **Injeksi Subgraf Dinamis di Awal:** Jika fakta atau subgraf hasil traversal disuntikkan ke dalam `system prompt` atau header atas turn pengguna, urutan byte berubah total setiap turn. Satu token yang bergeser membatalkan seluruh cache di bawahnya (*100% cache invalidation*). Biaya prefill melonjak ke tarif penuh dan latensi TTFT bertambah beberapa detik (Arc Labs). `[READ]`
- **Isolasi Subgraph LangGraph:** Setiap node dalam graf yang memiliki system prompt atau daftar tool berbeda dihitung sebagai request independen dengan cache prefix baru; node anak tidak otomatis mewarisi KV-cache node induk (Sangam Pandey). `[READ]`

### 7.2 Spesifikasi Teknis Cache Provider Frontier

Untuk menjaga cache tetap aktif, graph engineer wajib memahami batas teknis masing-masing provider: `[READ]`

| Provider / Engine | Mekanisme Cache | Batas Minimum Token | TTL & Retensi Default | Struktur Urutan Wajib |
|---|---|---|---|---|
| **Anthropic (Claude)** | Eksplisit (`cache_control: ephemeral`) | 1.024 – 2.048 token | 5 menit (refresh tiap hit); opsi 1 jam (`ttl: 1h`) | `tools` → `system` → `messages` (mutasi tools merusak semuanya) |
| **OpenAI (GPT-4o/Codex)** | Otomatis (prefix hash matching) | 1.024 token | 30 menit dari hit terakhir (opsi 24 jam tier tertentu) | Prefix identik byte-per-byte; routing via `prompt_cache_key` |
| **vLLM / SGLang (Lokal)** | RadixAttention / Chunked Prefill | Berbasis blok KV (16/32 token) | Sesuai alokasi VRAM GPU (LRU eviction) | Tree-based prefix reuse di level CUDA kernel |

### 7.3 Tiga Pola Desain Cache-Aware Graph Engineering
Sumber: Verel Systems (September 2026), Eugen Soloviov (Agustus 2026), ReCAP (arXiv:2609.40118). `[READ]`

1. **Static First, Volatile Last:**
   - Definisikan tool schemas dan instruksi operasional modul secara statis dan terurut deterministik (`STATIC_SYSTEM`). Beri penanda `cache_control: ephemeral` pada batas akhir blok statis.
2. **Subgraf Dinamis Hanya Masuk di Suffix:**
   - Hasil pencarian graf, traversi entitas, dan fakta episodik **wajib dimasukkan ke pesan user paling akhir**, bukan di system prompt. Ini menjaga prefix riwayat di atasnya tetap beku dan ter-cache.
3. **Pool Verifikator Homogen (Shared Prefix DAG):**
   - Dalam forward-only DAG riset, jadikan system prompt seluruh worker verifikasi identik 100%. Hanya payload bukti yang berbeda di pesan user. Puluhan verifikator paralel membaca prefix cache yang sama, memangkas biaya input sesi dari $10 menjadi $1 (Suenot). `[READ]`

---

## 8. Tabel Antitesis Terkumpul

| Klaim Populer Vendor / Media | Anti-Tesis Keras | Penguji / Bukti | Status Faktual |
|---|---|---|---|
| "Graph engineering menggantikan loop engineering" | Graf adalah pembungkus loop. Loop yang cacat dalam graf tetap menghasilkan kegagalan sistem. | Peter India, Beehiiv | **TERBUKTI MITOS** `[READ]` |
| "GraphRAG selalu mengalahkan Vector RAG" | Kalah pada single-fact lookup (60,1% vs 60,9%) dan token per query membengkak 376x lipat. | GraphRAG-Bench (arXiv:2506.05690) | **TERBANTALKAN** `[READ]` |
| "LightRAG adalah terobosan SOTA GraphRAG mutlak" | Skor anjlok dari klaim vendor internal ke 6,6 F1 saat diaudit pada benchmark independen. | HippoRAG 2 (arXiv:2502.14802) | **KLAIM VENDOR GUGUR** `[READ]` |
| "Semakin dalam hop traversal graf, pemahaman semakin baik" | Kesalahan entity resolution terakumulasi eksponensial: 5-hop pada akurasi 85% runtuh ke reliabilitas 44,4%. | Eugeniu Ghelbur (The AI Operator) | **TERBUKTI RAPUH** `[COMPUTED]` |
| "Graph engineering didukung hibah Stanford $3,1M" | Hibah dan riset tersebut 100% fabrikasi fiktif untuk clickbait engagement media sosial X. | Investigasi Ghelbur (Juli 2026) | **FABRIKASI TOTAL** `[READ]` |
| "Graph memory menyelesaikan masalah context window" | Hanya memindahkan penyimpanan keluar; menyuntikkan subgraf besar tetap memicu context rot dan lost-in-the-middle. | Arc Labs, Chroma Research | **HANYA MEMINDAHKAN** `[READ]` |
| "LangGraph otomatis menghemat biaya LLM via graf" | Jika pass-rate per turn <50%, retry paralel pada graf membakar token jauh lebih masif dibanding loop linear. | Dual DGX Spark Benchmark (Flowtivity) | **BERSYARAT PASS-RATE** `[READ]` |

---

## 9. Implikasi untuk DeepSeek Harness (DSH)

Arsitektur DSH berpusat pada mikro-kernel deterministik, fast orchestrator, stabilitas cache prefix (`SECTION_ORDERS`, `H1`), dan pencegahan bloat konteks (`M1`, `M2`). Penerapan prinsip graph engineering yang relevan:

### 9.1 Lima Sifat Terukur DSH (H1) vs Graph Engineering
1. **S1 Prefix Stabil (<3% break):** Graph workflow dilarang memanipulasi preamble. Subgraf dinamis hanya boleh disuntikkan ke pesan user paling akhir agar prefix cache API provider tidak putus.
2. **S2 Konteks Tumbuh Lambat:** Memori graf harus memotong relasi usang (*temporal edge invalidation* via Graphiti/Zep), bukan menimbun dump subgraf ke konteks.
3. **S3 Kegagalan Terlihat dan Murah:** Fan-in verifikasi paralel harus mencatat metadata kegagalan spesifik per node (`Omitted.exact`) dan menghentikan retry loop jika pass rate <50%.
4. **S4 Preamble Ringan:** Alih-alih satu system prompt monolitik 50k token, subagen DAG dalam `workflow()` menggunakan prompt mikro yang terfokus pada sub-tugasnya.
5. **S5 Pemulihan Cepat:** Skrip alur kerja graf harus mendukung resume dari node yang gagal tanpa mengulang evaluasi cabang yang sudah lulus.

### 9.2 Keputusan Arsitektur untuk DSH
1. **Tolak Adopsi Runtime LangGraph/Pregel Penuh:**
   - DSH tidak memerlukan dependensi runtime Pregel / Postgres external checkpointing. Pola alur kerja graf cukup dioperasikan melalui tool `workflow()` berbasis JavaScript/TypeScript murni (`pipeline`, `parallel`, `agent`). Ini meniru keunggulan *OpenClaw Code Mode* yang fleksibel tanpa overhead orkestrasi berat.
2. **Prioritaskan Graph Berbasis AST Lokal (Graphify):**
   - Jangan gunakan LLM-based entity extraction untuk basis kode karena biaya token yang tidak masuk akal. Manfaatkan CLI lokal `graphify` (Tree-sitter AST) yang sudah terpasang untuk dependency path, call-graph, dan community detection dengan biaya **0 token**.
3. **Disiplin Prefix Cache pada Injeksi Pengetahuan:**
   - Sesuai sifat `S1` (`H1`), jika agen mengambil konteks dari knowledge graph (Graphify, Zep, atau markdown vault), subgraf yang diekstrak **wajib disuntikkan ke pesan user paling akhir**. Jangan pernah memodifikasi `SECTION_ORDERS` atau menyuntikkan subgraf ke system prompt.
4. **Gate Pemecahan Kerja (Threshold Concurrency):**
   - Terapkan matriks keputusan `M3`: gunakan graf paralel hanya jika terdapat ≥3 langkah verifikasi independen (misal: lint, tes unit, audit keamanan) DAN estimasi pass rate awal >50%. Bila tugas bersifat kausal sekuensial, pertahankan single-agent loop dengan compaction `compaction-basic` (0,8 / 0,16).
5. **Typed Edges pada Vault Dokumentasi:**
   - Dokumentasi ADR korpus harus memanfaatkan relasi bertipe eksplisit (`supersedes: ADR-xxx`, `depends_on: xxx`) dalam frontmatter atau wikilink. Ini mematikan beban komputasi *entity resolution* secara cuma-cuma (*by construction*).

---

## 10. Tabel Verifikasi Angka

| Angka / Metrik | Sumber Dokumen | Satuan | Kondisi Pengujian / Benchmark | Tag Verifikasi |
|---|---|---|---|---|
| **53,4% vs 42,9%** | GraphRAG-Bench (arXiv:2506.05690) | Akurasi Multi-Hop | Graph RAG vs Vector RAG pada penalaran multi-hop | `[READ]` |
| **64,4% vs 51,3%** | GraphRAG-Bench (arXiv:2506.05690) | Akurasi Sintesis | Graph RAG vs Vector RAG pada ringkasan korpus global | `[READ]` |
| **60,9% vs 60,1%** | GraphRAG-Bench (arXiv:2506.05690) | Akurasi Lookup | Vector RAG vs Graph RAG pada pencarian fakta tunggal | `[READ]` |
| **331.375 vs 880** | GraphRAG-Bench (arXiv:2506.05690) | Token per Query | Microsoft GraphRAG global search vs Vector RAG | `[READ]` |
| **94,8% vs 93,4%** | Zep Paper (arXiv:2501.13956) | Akurasi DMR | Zep (Graphiti) vs MemGPT pada Deep Memory Retrieval | `[READ]` |
| **+18,5%** | Zep Paper (arXiv:2501.13956) | Kenaikan Akurasi | Zep vs baseline pada LongMemEval Benchmark | `[READ]` |
| **-90%** | Zep Paper (arXiv:2501.13956) | Reduksi Latensi | Latensi respon Zep vs baseline MemGPT | `[READ]` |
| **58,1 vs 21,7** | Mem0 Benchmark via Ghelbur | Akurasi Temporal | Mem0 varian graf vs OpenAI Memory pada temporal QA | `[VIA]` |
| **6,6 vs 59,8** | HippoRAG 2 (arXiv:2502.14802) | Average F1 | Skor independen LightRAG vs HippoRAG 2 | `[READ]` |
| **44,4%** | Formulasi Probabilitas ($0,85^5$) | Kepercayaan Rantai | Reliabilitas 5-hop pada akurasi entity resolution 85% | `[COMPUTED]` |
| **3x** | Flowtivity AI Benchmark (2026) | Wall-clock Speedup | Review paralel async vs loop sekuensial (DGX Spark) | `[READ]` |
| **~$33.000** | Estimasi Enterprise GraphRAG | USD | Estimasi biaya pengindeksan korpus besar naif | `[READ]` |
| **0,1%** | LazyGraphRAG Paper / Ghelbur | Rasio Biaya Indeks | Biaya indeks LazyGraphRAG terhadap GraphRAG naif | `[READ]` |
| **80%** | Klarna Case Study (2026) | Penurunan Waktu | Reduksi durasi tiket nasabah dengan LangGraph | `[VIA]` |
| **21.000** | Uber Case Study (2026) | Jam Developer | Penghematan jam kerja teknisi via tes graf agen | `[VIA]` |
| **$3,1 Juta** | Hoax Media Sosial X (Juli 2026) | USD Hibah | Klaim riset Stanford-Anthropic yang terbukti fiktif | `[READ]` |
| **3,13 Juta** | Metrik Postingan X (@steipete) | Impresi / Views | Tweet pemicu viralitas Peter Steinberger (18 Juli 2026) | `[READ]` |
| **$10 ke $1** | Soloviov Multi-Agent Pipeline | USD per Sesi | Penurunan biaya input via shared prefix caching | `[READ]` |

---

## 11. Sumber Lengkap

1. **Edge, D., et al.** (2024). *From Local to Global: A Graph RAG Approach to Query-Focused Summarization*. Microsoft Research. [arXiv:2404.16130](https://arxiv.org/abs/2404.16130)
2. **Rasmussen, P., et al.** (2025). *Zep: A Temporal Knowledge Graph Architecture for Agent Memory*. [arXiv:2501.13956](https://arxiv.org/abs/2501.13956)
3. **GraphRAG-Bench Team.** (ICLR 2026). *When to use Graphs in RAG: A Comprehensive Analysis for Graph Retrieval-Augmented Generation*. [arXiv:2506.05690](https://arxiv.org/abs/2506.05690) | [GitHub](https://github.com/GraphRAG-Bench/GraphRAG-Benchmark)
4. **Bernal, G., et al.** (2025). *HippoRAG 2: From Local to Global Associative Memory*. [arXiv:2502.14802](https://arxiv.org/abs/2502.14802)
5. **Ghelbur, E.** (2026). *What Is Graph Engineering? A Field Guide for Builders*. The AI Operator. [https://theaioperator.io/p/what-is-graph-engineering-a-field](https://theaioperator.io/p/what-is-graph-engineering-a-field)
6. **Ghelbur, E.** (2026). *Graph Engineering Decoded: Two Definitions, One Test*. The AI Operator. [https://theaioperator.io/p/graph-engineering-decoded-two-definitions](https://theaioperator.io/p/graph-engineering-decoded-two-definitions)
7. **Flowtivity AI.** (2026). *From Loops to Graphs: The Next Paradigm in AI Agent Engineering (2026 Guide)*. [https://flowtivity.ai/blog/graph-engineering-2026-guide-openclaw-codex](https://flowtivity.ai/blog/graph-engineering-2026-guide-openclaw-codex)
8. **Lai, D.** (2026). *Graph Engineering for AI Agents: Beyond Single Feedback Loops*. Eigent.ai. [https://www.eigent.ai/blog/graph-engineering-ai-agents](https://www.eigent.ai/blog/graph-engineering-ai-agents)
9. **AI Engineering Beehiiv.** (2026). *Loop vs Graph Engineering Clearly Explained*. [https://aiengineering.beehiiv.com/p/loop-vs-graph-engineering-clearly-explained](https://aiengineering.beehiiv.com/p/loop-vs-graph-engineering-clearly-explained)
10. **Peter India.** (2026). *Loop vs Graph Engineering (2026): Agent Loops, LangGraph*. [https://www.peterindia.net/LoopVsGraphEngineering.html](https://www.peterindia.net/LoopVsGraphEngineering.html)
11. **Verel Systems.** (2026). *Prompt Caching in LangGraph: Ordering State So the Prefix Actually Caches*. [https://verelsystems.com/en/blog/slashing-multi-agent-latency-context-caching-strategies-in-langgraph](https://verelsystems.com/en/blog/slashing-multi-agent-latency-context-caching-strategies-in-langgraph)
12. **Soloviov, E.** (2026). *Graph Engineering for Multi-Agent AI: Why the Edges Matter*. [https://www.suenot.com/blog/multi-agent-graph-engineering/](https://www.suenot.com/blog/multi-agent-graph-engineering/)
13. **Arc Labs.** (2026). *Why a bigger window doesn't fix it*. Brain Docs. [https://docs.arc-labs.ai/learn/bigger-window](https://docs.arc-labs.ai/learn/bigger-window)
14. **Steinberger, P.** (@steipete). (2026). *Post on X: Are we still talking loops or did we shift to graphs yet?* [X Status 2078277297791189132](https://x.com/i/status/2078277297791189132)
15. **Pandey, S.** (2026). *LangGraph Prompt Caching: Patterns and Anti-Patterns*. [https://sangampandey.info/blog/langgraph-prompt-caching](https://sangampandey.info/blog/langgraph-prompt-caching)
16. **Chavez Calva, J. L.** (2026). *Anchored Graphs of Improvement for Agent Systems*. [Substack](https://joseluischavezcalva.substack.com/p/anchored-graphs-of-improvement-for)
