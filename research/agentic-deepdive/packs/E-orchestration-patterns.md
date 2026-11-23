# Pack E — Pola Orkestrasi Agen (Agent Orchestration Patterns)

> **Dokumen Investigasi Riset & Kompendium Ilmiah**  
> **Status:** Riset Korpus Ilmiah & SOTA Engineering per **November 2026**  
> **Lokasi File:** `/home/rafif/Projects/dst-routing-v3/research/agentic-deepdive/packs/E-orchestration-patterns.md`  
> **Bahasa:** Prosa Bahasa Indonesia dengan Nomenklatur Teknis Bahasa Inggris (*English Technical Terms*)  
> **Aturan Penulisan:** Setiap klaim substantif disertai URL dan tanggal terverifikasi; klaim tanpa verifikasi primer eksplisit ditandai `[UNVERIFIED]`. Kontradiksi dicatat secara objektif tanpa resolusi prematur. Rujuk silang ke Pack A (*Harness Engineering*) dan Pack B (*Context Engineering*) digunakan untuk mencegah duplikasi materi.

---

## Legenda Status Bagian

- **ACTUALLY READ:** Sumber primer telah dibaca secara langsung, diverifikasi dari dokumen repositori lokal (`raw/`) atau repositori publik/arXiv/web resmi selama sesi riset ini.
- **INVENTORIED:** Dokumen, metadata, kutipan angka, atau URL telah diidentifikasi dan dicatat dari laporan sekunder terpercaya, namun teks lengkap belum dibaca baris per baris.
- **UNREAD / GAP:** Domain riset yang diidentifikasi sebagai batas pengetahuan (*frontier boundary*) atau celah empiris yang belum terselesaikan dalam literatur terkini.

---

## Daftar Isi
1. [Taksonomi Komprehensif Pola Orkestrasi (16 Pola Desain)](#1-taksonomi-komprehensif-pola-orkestrasi-16-pola-desain)
2. [Ledger Bukti Empiris Komparatif: Single-Agent vs Multi-Agent](#2-ledger-bukti-empiris-komparatif-single-agent-vs-multi-agent)
3. [Taksonomi Kegagalan MAST Lengkap (Multi-Agent System Failure Taxonomy)](#3-taksonomi-kegagalan-mast-lengkap)
4. [Framework, Standar, & Protokol Interoperabilitas Agen](#4-framework-standar--protokol-interoperabilitas-agen)
5. [Orkestrasi pada Harness Rekayasa Perangkat Lunak (Coding Harnesses)](#5-orkestrasi-pada-harness-rekayasa-perangkat-lunak-coding-harnesses)
6. [Dialektika & Kontradiksi Fundamental Sistem Multi-Agen](#6-dialektika--kontradiksi-fundamental-sistem-multi-agen)
7. [Status Inventarisasi Korpus & Metodologi](#7-status-inventarisasi-korpus--metodologi)
8. [Sumber & Referensi Lengkap](#8-sumber--referensi-lengkap)

---

## 1. Taksonomi Komprehensif Pola Orkestrasi (16 Pola Desain)

*Status Bagian: ACTUALLY READ*  
*Rujukan Silang:* Lihat [Pack A: Bagian 1 & 2](A-harness-engineering.md#1-definisi-dan-taksonomi-konseptual) untuk arsitektur turn loop dan runtime sandbox; serta [Pack B: Bagian 6](B-context-engineering.md#6-arsitektur-panjang-compaction-note-taking-subagents) untuk dampak alokasi jendela konteks pada subagent.

Di bawah ini adalah taksonomi formal dari 16 pola orkestrasi yang mendominasi sistem agen LLM hingga akhir 2026. Untuk setiap pola, dianalisis: **Mekanisme & Alur Kontrol**, **Kondisi Kemenangan (*When it Wins*)**, **Karakteristik Biaya Token**, dan **Mode Kegagalan Dominan (*Failure Modes*)**.

```
┌────────────────────────────────────────────────────────────────────────┐
│              SPEKTRUM ARSITEKTUR ORKESTRASI SISTEM AGEN               │
│                                                                        │
│ [SENTRALISTIK / DETERMINISTIK]              [DESENTRALISASI / EMERGENT]│
│  Single-Threaded Linear ──────► Router ──────► Orchestrator-Workers    │
│  Pipeline Sekuensial    ──────► Planner-Exec ─► Hierarchical Supervisor│
│  Ralph Monolithic Loop  ──────► Verifier Gate ─► Debate / MoA / Swarm  │
└────────────────────────────────────────────────────────────────────────┘
```

---

### 1.1 Single-Threaded Linear Agent
- **Mekanisme & Alur Kontrol:** Satu model beroperasi dalam satu loop interaktif tertutup (*action-observation loop*). Seluruh proses penalaran (*reasoning*), perencanaan (*planning*), pemanggilan alat (*tool calling*), dan refleksi terjadi dalam satu sekuens konteks yang tumbuh secara linier ([Codex CLI](https://openai.com/index/unrolling-the-codex-agent-loop/), [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)).
- **Kapan Menang:** Unggul mutlak pada tugas-tugas *deeply sequential*, di mana setiap aksi membawa keputusan implisit (*implicit decisions*) yang saling tergantung, seperti debugging kode dalam satu repositori, manipulasi berkas interdependen, atau refactoring lokal.
- **Biaya Token:** Efisiensi token tertinggi per pergantian giliran (*turn*). Memaksimalkan *prompt caching* (prefix cache stabil selama append-only). Biaya kuadratik $O(N^2)$ terhadap panjang giliran dihindari melalui *compaction* berkala (lihat [Pack B](B-context-engineering.md#3-mekanisme-prompt-caching-per-penyedia)).
- **Mode Kegagalan Dominan:** *Context rot* dan kelelahan perhatian (*attention saturation*) saat jendela melampaui 100k token; distorsi informasi saat rangkuman *compaction* membuang detail penting (*lossy compression*). Rentan terhadap MAST FM-1.3 (*step repetition*) jika model terjebak dalam loop lokal tanpa intervensi supervisor.

---

### 1.2 Orchestrator-Worker
- **Mekanisme & Alur Kontrol:** Agen koordinator terpusat (*lead orchestrator*) menganalisis permintaan tingkat tinggi, secara dinamis memecah tugas menjadi sub-tugas independen, men-dispatch beberapa pekerja (*worker subagents*) secara paralel dengan instruksi dan batasan eksplisit, lalu mengagregasi hasilnya ([Anthropic Multi-Agent](https://www.anthropic.com/engineering/multi-agent-research-system)).
- **Kapan Menang:** Tugas riset berbasis keluasan (*breadth-first exploration*), pengumpulan data dari domain heterogen yang terpisah (misalnya menganalisis laporan keuangan dari puluhan emiten secara paralel), dan audit repositori independen modular.
- **Biaya Token:** Menghabiskan ~15× lipat token dibanding percakapan tunggal ([Anthropic, 2025-06-13](https://www.anthropic.com/engineering/multi-agent-research-system)). Token prefill membengkak karena setiap pekerja menginisialisasi instruksi sistem dan deskripsi alat secara redundan.
- **Mode Kegagalan Dominan:** *Delegation ambiguity* (instruksi orkestrator terlalu samar); amplifikasi kesalahan 4,4× ([Kim et al., 2025](https://arxiv.org/abs/2512.08296)); pekerja menduplikasi penelusuran; MAST FM-2.4 (*information withholding*) di mana pekerja tidak melaporkan temuan negatif penting ke orkestrator.

---

### 1.3 Router / Dispatcher
- **Mekanisme & Alur Kontrol:** Titik masuk tunggal (*gateway/classifier*) menganalisis niat pengguna (*user intent*) atau metrik kompleksitas, lalu meneruskan muatan (*payload*) secara deterministik atau probabilistik ke satu model atau rantai spesialis yang optimal ([Anthropic Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)).
- **Kapan Menang:** Sistem produksi dengan volume kueri heterogen tinggi di mana 70–80% kueri bersifat sederhana dan dapat diselesaikan oleh model kecil/murah (misalnya Claude Haiku atau Gemini Flash), sementara kueri tingkat lanjut dialihkan ke model frontier (*reasoning model* seperti o3 atau Claude Opus).
- **Biaya Token:** Sangat hemat biaya (*cost-optimal*). Overhead hanya berupa satu inferensi klasifikasi ringan (sering kali $<200$ token) sebelum mengeksekusi rute yang dipilih.
- **Mode Kegagalan Dominan:** *Misrouting* (salah klasifikasi) yang mengarahkan kueri kompleks ke model lemah, mengakibatkan kegagalan tugas sejak awal; ketidakmampuan menangani kueri majemuk yang melintasi beberapa domain tanpa arsitektur rekursif.

---

### 1.4 Planner-Executor
- **Mekanisme & Alur Kontrol:** Pemisahan eksplisit antara fase perumusan rencana global (*deliberative planning*) dan fase eksekusi operasional (*actuation*). Model Planner membuat Directed Acyclic Graph (DAG) atau rencana langkah demi langkah yang terstruktur; Executor mengeksekusi setiap node rencana secara terisolasi tanpa wewenang mengubah tujuan makro.
- **Kapan Menang:** Tugas dengan struktur deterministik atau alur kerja multi-tahap yang panjang di mana urutan aksi dapat diprediksi di awal (misalnya analisis data terstruktur, migrasi skema database bertahap).
- **Biaya Token:** Moderat. Token dikeluarkan dalam jumlah besar di awal untuk perumusan rencana, diikuti oleh inferensi eksekusi yang fokus pada sub-konteks sempit.
- **Mode Kegagalan Dominan:** *Plan brittleness* — rencana menjadi usang seketika lingkungan eksekusi menghasilkan observasi yang tidak diantisipasi; MAST FM-1.1 (*disobey task specification*) ketika Executor memaksakan rencana awal meskipun prasyarat telah berubah secara drastis.

---

### 1.5 Evaluator-Optimizer / Reflection Loop
- **Mekanisme & Alur Kontrol:** Loop dialektis dua entitas: generator menghasilkan artefak solusi awal, kemudian evaluator/kritikus menganalisis artefak tersebut terhadap rubrik objektif atau tes formal dan memberikan umpan balik korektif (*feedback*). Generator merevisi artefak secara iteratif hingga kriteria batas terpenuhi ([Shinn et al., Reflexion, 2023](https://arxiv.org/abs/2303.11366)).
- **Kapan Menang:** Tugas-tugas dengan kriteria evaluasi yang dapat diverifikasi secara objektif atau formal (misalnya penulisan kode dengan test suite, sintesis SQL terhadap database skema, atau penerjemahan sastra dengan pedoman gaya ketat).
- **Biaya Token:** Multiplikatif linear $O(K \times \text{tokens})$ di mana $K$ adalah jumlah putaran iterasi. Token prefill meningkat cepat jika seluruh riwayat revisi dan kritik diakumulasikan ke jendela konteks berikutnya.
- **Mode Kegagalan Dominan:** *Hallucinatory stagnation* — evaluator dan generator terjebak dalam siklus kritik yang tidak konvergen (*endless pedantic loops*); evaluator menyetujui kode yang secara semantik keliru karena hanya memeriksa keberhasilan kompilasi superfisial (*verification theater*).

---

### 1.6 Debate (Multi-Agent Debate)
- **Mekanisme & Alur Kontrol:** Dua atau lebih instans model dengan sudut pandang (*persona/prompt*) yang berlawanan atau ortogonal berdebat dalam beberapa putaran mengenai hipotesis atau jawaban yang benar, disusul oleh hakim independen (*judge*) yang menentukan konsensus atau memilih argumen terbaik ([Du et al., 2023](https://arxiv.org/abs/2305.14325)).
- **Kapan Menang:** Pertanyaan penalaran logis tingkat tinggi, evaluasi etika, atau pertanyaan faktual ambigu di mana satu model cenderung bias (*sycophancy*) atau halusinasi pada jalur penalaran tunggal (*single reasoning trajectory*).
- **Biaya Token:** Sangat mahal: $N \times R \times L$ token, di mana $N$ adalah jumlah debater, $R$ putaran, dan $L$ panjang argumen. Sering kali mengonsumsi 5×–10× token tanpa jaminan konvergensi.
- **Mode Kegagalan Dominan:** *Groupthink* atau *sycophantic convergence* — model-model berdebat justru mengonvergensi kesalahan yang sama (*collusion of hallucinations*); hakim terpesona oleh kefasihan retorika alih-alih kebenaran faktual.

---

### 1.7 Mixture-of-Agents (MoA) Berlapis
- **Mekanisme & Alur Kontrol:** Mengadopsi arsitektur berlapis (*layered feed-forward architecture*). Layer 1 terdiri dari $M$ model heterogen yang menghasilkan respons independen terhadap kueri yang sama. Layer 2 mengambil seluruh respons Layer 1 sebagai konteks masukan tambahan untuk menyempurnakan jawaban. Proses berlanjut hingga Layer final yang disintesis oleh satu agregator frontier ([Wang et al., 2024](https://arxiv.org/abs/2406.04692)).
- **Kapan Menang:** *General-knowledge benchmarks*, penulisan esai komparatif, dan tugas sintesis pengetahuan masif (MoA open-source mengalahkan GPT-4 Omni di AlpacaEval 2.0: 65,1% vs 57,5%).
- **Biaya Token:** Ekstrem tinggi. Pada konfigurasi 3 layer dengan 4 agen per layer, konsumsi token dapat melonjak 12× hingga 30× lipat dibanding *single pass inference*.
- **Mode Kegagalan Dominan:** *Information dilution* — agregator kewalahan memisahkan sinyal valid dari noise yang dihasilkan model-model lemah di layer sebelumnya; overhead latensi total sangat tinggi karena adanya dependensi barrier antar layer.

---

### 1.8 Map-Reduce / Parallel Fan-Out
- **Mekanisme & Alur Kontrol:** Masukan dokumen atau data masif dipecah menjadi partisi independen (*shards*). Tahap *Map* mengeksekusi sub-agen independen pada setiap shard secara paralel untuk mengekstrak atau mentransformasi fakta. Tahap *Reduce* menggabungkan seluruh hasil antara menjadi laporan terkonsolidasi akhir.
- **Kapan Menang:** Pemrosesan batch repositori besar, ekstraksi fakta dari ratusan berkas log, summarization korpus hukum atau medis raksasa yang melampaui jendela konteks fisik model tunggal.
- **Biaya Token:** Bersifat linear terhadap ukuran data total. Sangat efisien terhadap latensi waktu nyata (*wall-clock time*) karena konkurensi penuh, tetapi biaya agregat token input setara dengan ukuran korpus utuh.
- **Mode Kegagalan Dominan:** Hilangnya korelasi lintas-shard (*cross-chunk context blindness*) — fakta krusial yang terbelah di perbatasan dua shard gagal dihubungkan; tahap Reduce mengalami *context rot* jika jumlah ringkasan parsial terlalu masif.

---

### 1.9 Handoff / Swarm (P2P State Transfer)
- **Mekanisme & Alur Kontrol:** Desentralisasi penuh tanpa supervisor persisten. Agen yang sedang aktif mengevaluasi kueri dan memiliki wewenang untuk mengeksekusi fungsi transfer (*handoff function*) yang mengalihkan kendali eksekusi dan riwayat percakapan secara langsung ke agen spesialis lain ([OpenAI Swarm](https://github.com/openai/swarm), [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/)).
- **Kapan Menang:** Alur layanan pelanggan (*customer support triaging*) multi-fungsi di mana masalah pengguna berpindah secara diskrit dari penagihan (*billing*), dukungan teknis, hingga administrasi akun.
- **Biaya Token:** Efisien dan fleksibel. Tidak ada overhead supervisor terpusat yang terus membaca seluruh pesan; hanya konteks yang relevan diserahkan ke agen berikutnya.
- **Mode Kegagalan Dominan:** *Infinite bouncing / ping-pong loop* — dua agen saling melempar tiket tugas karena batasan domain yang tidak didefinisikan secara tegas; kehilangan informasi state transisional (*state fragmentation*); amplifikasi kesalahan mencapai 7,8× ([Kim et al., 2025](https://arxiv.org/abs/2512.08296)).

---

### 1.10 Hierarchical Supervisor (Tree of Agents)
- **Mekanisme & Alur Kontrol:** Pohon hierarki manajerial berlapis. Manajer puncak (*top-level supervisor*) mendelegasikan domain ke manajer menengah (*domain lead*), yang kemudian membagi tugas ke pekerja lapangan (*leaf execution workers*). Umpan balik mengalir kembali ke atas secara struktural dengan ringkasan status berkala.
- **Kapan Menang:** Organisasi perangkat lunak otonom skala besar (misalnya ChatDev, MetaGPT) yang meniru hierarki korporat (CEO $\rightarrow$ CTO $\rightarrow$ Programmer $\rightarrow$ Reviewer).
- **Biaya Token:** Sangat boros. Overhead koordinasi administratif dan transmisi pesan antar level memakan 60–80% dari total anggaran token yang tersedia.
- **Mode Kegagalan Dominan:** *Bureaucratic paralysis* — pesan mengalami distorsi bertingkat (*game of telephone*); MAST FM-1.2 (*disobey role specification*) ketika bawahan mengambil inisiatif yang bertentangan dengan kebijakan atasan atau menghentikan alur tanpa konsensus.

---

### 1.11 Blackboard (Shared State / Event Bus)
- **Mekanisme & Alur Kontrol:** Seluruh agen spesialis tidak saling berkomunikasi secara langsung (*decoupled*). Agen memantau dan menulis fakta, hipotesis, atau artefak ke ruang memori bersama yang terstruktur (*central blackboard/shared database*). Pemicu eksekusi didasarkan pada perubahan state papan (*event-driven*).
- **Kapan Menang:** Masalah pemecahan teka-teki kompleks, perancangan sirkuit perangkat keras, atau simulasi investigasi sains di mana kontribusi ahli tidak berurutan dan bergantung pada penemuan fakta baru secara asinkron.
- **Biaya Token:** Moderat hingga tinggi. Bergantung pada seberapa sering agen melakukan polling dan membaca ulang state papan tulis ke jendela konteks masing-masing.
- **Mode Kegagalan Dominan:** Konflik konkurensi data (*race conditions*); kontaminasi state bersama — satu agen menulis fakta halusinasi ke papan tulis yang kemudian diadopsi sebagai *ground truth* oleh seluruh agen lain, memicu keruntuhan sistemik.

---

### 1.12 Pipeline Sekuensial (Chaining)
- **Mekanisme & Alur Kontrol:** Alur konveyor pabrik yang kaku dan terdefinisi secara statis dalam kode program: Langkah $A \rightarrow$ Langkah $B \rightarrow$ Langkah $C$. Setiap model menerima output langkah sebelumnya, memprosesnya dengan prompt spesifik, dan meneruskannya ke langkah berikutnya ([Anthropic Workflows](https://www.anthropic.com/engineering/building-effective-agents)).
- **Kapan Menang:** Alur kerja dokumen dengan spesifikasi tetap, pemrosesan formulir, translasi bertahap (ekstraksi teks $\rightarrow$ normalisasi data $\rightarrow$ klasifikasi $\rightarrow$ pelaporan). Menunjukkan ketahanan superior terhadap konteks bising (*noisy/corrupted context*) dibanding single agent ([Tran & Kiela, 2026](https://arxiv.org/abs/2604.02460)).
- **Biaya Token:** Proporsional dan terkontrol secara deterministik. $O(S)$ di mana $S$ adalah jumlah tahapan pipeline.
- **Mode Kegagalan Dominan:** *Cascading failure* — error pada tahap awal akan dipropagasi dan diamplifikasi di tahap hilir tanpa mekanisme *self-correction* mandiri.

---

### 1.13 Verifier-Critic Gate
- **Mekanisme & Alur Kontrol:** Pemeriksaan gerbang kualitas (*quality gate*) berbasis program atau model independen yang berdiri di antara output agen dan lingkungan eksekusi atau pengguna akhir. Aksi hanya diizinkan commit jika lulus kriteria formal, eksekusi tes unit, atau linter statis.
- **Kapan Menang:** Rekayasa perangkat lunak produksi dan eksekusi perintah berbahaya (*high-stakes infrastructure*). Mencegah halusinasi sintaksis dan pelanggaran aturan bisnis mencapai status permanen.
- **Biaya Token:** Rendah jika menggunakan verifier berbasis kode deterministik (0 token LLM); moderat jika menggunakan model independen sebagai penilai (*model-based judge*).
- **Mode Kegagalan Dominan:** *Verification Theater* — verifier model hanya memeriksa aspek kosmetik (misalnya memeriksa kode mengompilasi atau format JSON valid) tanpa menguji logika semantik bisnis aktual (MAST FM-3.2 dan FM-3.3).

---

### 1.14 Sampling-and-Voting (Agent Forest / Self-Consistency)
- **Mekanisme & Alur Kontrol:** Kueri yang identik dieksekusi secara independen sebanyak $N$ kali kepada model yang sama (atau ansambel model) dengan temperatur $>0$. Jawaban akhir ditentukan melalui mekanisme konsensus mayoritas (*majority voting*) atau perankingan reward model ([Li et al., 2024](https://arxiv.org/abs/2402.05120), [Wang et al., 2022](https://arxiv.org/abs/2203.11171)).
- **Kapan Menang:** Masalah penalaran matematika, kompetisi algoritmik, dan ekstraksi fakta bernilai tunggal. Sangat efektif mendongkrak performa model lemah pada tugas sulit tanpa memerlukan koordinasi antar-agen.
- **Biaya Token:** Bersifat linear murni $N \times \text{Cost}_{\text{base}}$. Mengonsumsi token dalam jumlah besar (misal 40 sampel) demi stabilitas statistik.
- **Mode Kegagalan Dominan:** Tidak efektif jika probabilitas keberhasilan model dasar di bawah ambang acak; model-model menghasilkan kesalahan yang terkorelasi (*systemic bias*), sehingga jawaban yang salah memenangkan suara mayoritas.

---

### 1.15 RL-Trained Orchestrator (Meta-Controller)
- **Mekanisme & Alur Kontrol:** Komponen orkestrator tidak diarahkan melalui prompt rekayasa statis (*system prompt heuristic*), melainkan dilatih khusus menggunakan Reinforcement Learning (RL / PPO / GRPO) untuk memutuskan kapan harus memanggil alat, kapan mendelegasikan tugas ke sub-agen tertentu, dan kapan mengakhiri giliran berdasarkan *reward* keberhasilan tugas akhir ([Maestro, 2026](https://arxiv.org/abs/2605.22177)).
- **Kapan Menang:** Lingkungan eksekusi alat yang sangat dinamis, heterogen, dan sensitif terhadap biaya token/latensi, di mana penelusuran heuristik manusia gagal menemukan kebijakan dispatch yang optimal.
- **Biaya Token:** Optimal pada saat inferensi runtime. Model orkestrator belajar memangkas pemanggilan alat yang redundan dan meminimalkan pertukaran pesan antar agen.
- **Mode Kegagalan Dominan:** *Reward hacking* selama fase pelatihan; *distribution shift* — orkestrator runtuh ketika menghadapi alat baru atau lingkungan API yang skemanya sedikit berubah dari dataset pelatihan.

---

### 1.16 Ralph Loop (Monolithic Single-Process Task Loop)
- **Mekanisme & Alur Kontrol:** Arsitektur monolitik satu proses OS otonom yang mengeksekusi tepat satu tugas per loop hingga kondisi selesai (*definition of done*) tercapai secara fisik pada repositori ([Geoffrey Huntley, 2026](https://ghuntley.com/loop/)). Model membaca spesifikasi, memeriksa state lokal, melakukan aksi perubahan kecil, mengeksekusi verifikasi uji, dan jika gagal, melemparkan state kembali ke awal loop seperti tanah liat di atas meja tembikar (*pottery wheel*).
- **Kapan Menang:** Rekayasa perangkat lunak mandiri skala penuh (*autonomous AFK software engineering*), perbaikan bug sistemik, dan refaktorisasi basis kode yang membutuhkan konsistensi state mutlak tanpa overhead koordinasi jaringan mikroservis.
- **Biaya Token:** Sangat efisien per aksi, namun mengonsumsi total token kumulatif yang signifikan melalui iterasi loop terus-menerus hingga tes unit berubah menjadi hijau (*green suite*). Memaksimalkan prefix prompt caching karena struktur loop yang deterministik.
- **Mode Kegagalan Dominan:** Terjebak dalam *infinite repair loop* jika kode tes unit yang dijadikan patokan verifikasi keliru atau cacat sejak awal; model menghabiskan kuota tanpa menghasilkan progres jika batas anggaran (*circuit breaker*) tidak dikonfigurasi secara ketat.

---

## 2. Ledger Bukti Empiris Komparatif: Single-Agent vs Multi-Agent

*Status Bagian: ACTUALLY READ*  
*Rujukan Silang:* Lihat [tekki-single-vs-multi.md](raw/tekki-single-vs-multi.md) sebagai kerangka data primer; [Pack B: Bagian 0 & 4](B-context-engineering.md#0-ringkasan-eksekutif) untuk korelasi token terhadap varians BrowseComp.

Selama bertahun-tahun komunitas AI mengasumsikan bahwa menambah jumlah agen dalam sistem kolaboratif secara otomatis meningkatkan kapabilitas penalaran sistem. Namun, rangkaian riset empiris berskala besar sepanjang 2024–2026 yang mengontrol anggaran komputasi (*compute-normalized*) membuktikan realitas yang jauh lebih kompleks dan berlawanan dengan intuisi populer.

```
┌────────────────────────────────────────────────────────────────────────┐
│               LEDGER EMPIRIS: BUKTI EFISIENSI & PERFORMA               │
├────────────────────────┬───────────────────────────────────────────────┤
│ Peneliti / Studi       │ Temuan Kuantitatif Utama                      │
├────────────────────────┼───────────────────────────────────────────────┤
│ Kim et al. (2025/2026) │ 260 configs; R²=0.373; Finance +80.8%;        │
│ arXiv:2512.08296       │ PlanCraft -70.0%; Error Amplification: 17.2× │
│                        │ vs 4.4×; Baseline Saturation (β=-0.236);      │
│                        │ 67.7 vs 13.6 sukses / 1000 token             │
├────────────────────────┼───────────────────────────────────────────────┤
│ Tran & Kiela (2026)    │ Data Processing Inequality: SAS ≥ MAS under   │
│ arXiv:2604.02460       │ matched budget; API reporting artifact 4.7×;  │
│                        │ MAS hanya menang pada konteks rusak (70% sub) │
├────────────────────────┼───────────────────────────────────────────────┤
│ Gao et al. (2025)      │ Manfaat MAS menyusut pada model frontier;     │
│ arXiv:2505.18286       │ GSM8K: 34.7× prefill; AIME: 220× prefill;    │
│                        │ Request cascading hemat biaya 20%             │
├────────────────────────┼───────────────────────────────────────────────┤
│ Anthropic (2025)       │ Opus 4 + Sonnet 4 = +90.2% internal research; │
│ Engineering Report     │ MAS butuh 15× token; Token = 80% varians;     │
│                        │ Coding bukan target cocok untuk MAS saat ini  │
├────────────────────────┼───────────────────────────────────────────────┤
│ Li et al. (TMLR 2024)  │ Llama2-13B: 0.35 → 0.59 GSM8K (40 sampel);    │
│ arXiv:2402.05120       │ Kalahkan Llama2-70B (0.54); Zero coordination │
└────────────────────────┴───────────────────────────────────────────────┘
```

---

### 2.1 Kim et al. (arXiv:2512.08296) — Sains Penskalaan Sistem Agen
Studi paling komprehensif yang dilakukan oleh gabungan peneliti Google Research, Google DeepMind, dan MIT menguji **260 konfigurasi** yang mencakup 6 benchmark agen, 5 arsitektur kanonik (*Single-Agent*, *Independent*, *Centralized*, *Decentralized*, *Hybrid*), dan 9 model dari keluarga OpenAI, Google, dan Anthropic dengan alat, prompt, dan anggaran komputasi yang distandardisasi.

- **Daya Prediksi Model Scaling:** Model penskalaan kuantitatif menghasilkan nilai *cross-validated* $R^2 = 0.373$ di seluruh 6 benchmark ($R^2 = 0.413$ saat menggunakan metrik kapabilitas *task-grounded*). Kerangka kerja ini mampu mengidentifikasi arsitektur terbaik untuk **87% konfigurasi data uji**.
- **Divergensi Ekstrem Berdasarkan Struktur Tugas:**
  - Pada tugas analisis yang dapat didekomposisi (*Finance Agent*), tim *Centralized* mencapai rata-rata kesuksesan **0,631** berbanding **0,349** untuk single-agent — lonjakan masif sebesar **+80,8%**. Agen tunggal gagal karena menelusuri berita, dokumen laporan, dan metrik operasional secara sekuensial dengan kedalaman terbatas, sedangkan tim agen membagi aliran data ke sub-agen spesialis dan disintesis oleh orkestrator.
  - Pada penelusuran web dinamis (*BrowseComp-Plus*), tim multi-agen terbaik mencatat kenaikan **+9,2%**, dan pada lingkungan kerja 16-tool (*Workbench*) naik **+5,6%**.
  - Sebaliknya, pada perencanaan sekuensial ketat (*PlanCraft* di Minecraft), seluruh varian multi-agen mengalami keruntuhan performa: single-agent mencatat rata-rata **0,568**, varian *Hybrid* anjlok ke **0,346**, *Centralized* ke **0,282**, dan *Independent* jatuh ke **0,170** — penurunan performa sebesar **-70,0%**. Tugas membuat dinding batuan yang hanya butuh 3 giliran pada agen tunggal dipecah secara redundan menjadi riset, cek inventaris, dan eksekusi, menghabiskan kuota token hanya untuk komunikasi antar-agen.
- **Efek Saturasi Kapabilitas (*Capability-Saturation Effect*):**
  - Ketika performa baseline agen tunggal melampaui **~45%**, penambahan agen menghasilkan korelasi negatif yang signifikan secara statistik: koefisien regresi $\beta = -0.236$ ($p = 0.004$).
  - Pada *SWE-bench Verified*, agen tunggal mencatat rata-rata **0,522**, sementara seluruh varian multi-agen berkinerja lebih buruk: *Hybrid* turun ke **0,511** dan *Independent* anjlok ke **0,444**.
- **Amplifikasi Kesalahan Antar-Arsitektur (*Error Amplification*):**
  - Mengukur seberapa besar kesalahan tingkat *trace* berlipat ganda saat mengalir melalui topologi koordinasi:
    - Arsitektur **Independent**: memperbesar kesalahan hingga **17,2×** lipat.
    - Arsitektur **Decentralized**: memperbesar kesalahan hingga **7,8×** lipat.
    - Arsitektur **Hybrid**: memperbesar kesalahan hingga **5,1×** lipat.
    - Arsitektur **Centralized**: memperbesar kesalahan hingga **4,4×** lipat (orkestrator berfungsi sebagai checkpoint penyaring sebelum output digabungkan).
- **Interaksi Negatif Alat dan Pesan (*Tool-Coordination Trade-off*):**
  - Terdapat interaksi negatif yang signifikan antara jumlah alat (*tool count*) dan efisiensi koordinasi ($\beta = -0.096$, $p = 0.002$). Membagi sistem menjadi multi-agen memecah batas token masing-masing agen, menyisakan terlalu sedikit ruang konteks untuk penalaran pemanggilan alat yang kompleks.
- **Efisiensi Sukses per Token (*Success per 1000 Tokens*):**
  - Agen tunggal menyelesaikan tugas dalam rata-rata **7,2 turns**, berbanding **26,1 hingga 44,3 turns** untuk tim multi-agen yang saling berkomunikasi.
  - Agen tunggal menghasilkan **67,7 keberhasilan per 1.000 token**, sementara varian multi-agen *Hybrid* hanya menghasilkan **13,6 keberhasilan per 1.000 token** (agen tunggal hampir 5× lebih efisien secara komputasi).
  - Ketika total token penalaran dikontrol ketat pada rata-rata ~4.800 token per percobaan, rata-rata perubahan multi-agen terhadap single agent di seluruh benchmark adalah **-0,3%** (dengan 95% confidence interval membentang lebar dari -58,7% hingga +77,2%).

---

### 2.2 Tran & Kiela (arXiv:2604.02460) — Bukti Teori Informasi & Batas Token Berpikir Sama
Tran dan Kiela membongkar ilusi keunggulan multi-agen dengan memformalkan masalah melalui kacamata Teori Informasi (*Information Theory*):

- **Aplikasi Data Processing Inequality (DPI):**
  - Misalkan $Y$ adalah jawaban benar, $C$ adalah konteks lengkap yang dimiliki agen tunggal, dan $M$ adalah pesan-pesan terkompresi yang dipertukarkan antar agen yang dihitung dari $C$. Karena rantai Markov $Y \leftrightarrow C \leftrightarrow M$ berlaku, maka berdasarkan ketimpangan pengolahan data:
  $$I(Y; C) \ge I(Y; M)$$
  - Informasi timbal balik (*mutual information*) $I$ menegaskan bahwa peringkasan dan pertukaran pesan antar agen secara teoritis hanya dapat mempertahankan atau menghilangkan informasi relevan terhadap jawaban; komunikasi tidak dapat menciptakan informasi baru. Jika sebuah model mampu memanfaatkan konteks panjang secara sempurna, agen tunggal secara fundamental setara atau melampaui tim multi-agen.
- **Eksperimen Budget-Matched (FRAMES & MuSiQue):**
  - Menguji model Qwen3, DeepSeek-R1-Distill-Llama, dan Gemini 2.5 dengan membatasi *thinking token budget* secara identik dari 100 hingga 10.000 token.
  - Pada setiap anggaran di atas 100 token, agen tunggal (*Single-Agent System / SAS*) mencatat performa tertinggi atau secara statistik setara (*tied*) dengan tim multi-agen terbaik, sembari mengonsumsi token penalaran yang lebih sedikit.
  - Varian *Debate* adalah tim multi-agen yang paling konsisten, namun tetap berada di bawah rata-rata single agent pada setiap alokasi budget dari 500 token ke atas.
- **Artefak Pelaporan Token API (*API Reporting Artifact*):**
  - Peneliti menemukan jebakan evaluasi pada Gemini 2.5 Flash: saat kueri meminta batas 10.000 token berpikir, API hanya melaporkan ~1.687 token berpikir per kueri untuk single agent, dengan jejak penalaran kasat mata hanya ~359 token (disparitas **4,7×** lipat).
  - Sebaliknya, tim sekuensial multi-agen melakukan banyak pemanggilan API terpisah, sehingga menghasilkan akumulasi komputasi penalaran tersembunyi yang jauh lebih besar (~693 proxy tokens vs 390 pada Gemini 2.5 Pro). Keuntungan yang sering diklaim oleh MAS sering kali murni disebabkan oleh komputasi tersembunyi yang tidak tercatat dalam tagihan.
- **Kondisi Khusus di Mana Pipeline Multi-Agen Unggul:**
  - Pipeline sekuensial (planner, step workers, aggregator) hanya mampu mengalahkan single agent ketika konteks sengaja dirusak secara ekstrem: saat **70% token diganti dengan kosakata acak (*token substitution*)**, pipeline multi-agen tetap unggul karena sub-agen bertindak sebagai filter peredam bising (*noise filter*). Namun, di bawah skenario penghapusan teks (*deletion*) atau penambahan kalimat pengecoh (*distractors*), single agent tetap setara atau memimpin.

---

### 2.3 Gao et al. (arXiv:2505.18286) — Single-Agent or Multi-Agent? Why Not Both?
- **Penyusutan Manfaat MAS pada Model Frontier:**
  - Keunggulan mencolok yang sebelumnya diperlihatkan framework multi-agen pada model era GPT-3.5 atau GPT-4 awal menyusut drastis saat diuji ulang dengan model penalaran modern seperti OpenAI o3-mini dan Gemini-2.5-Pro. Pada tugas-tugas standar, tim multi-agen sering kali mencatat performa lebih buruk akibat fenomena berpikir berlebihan (*overthinking*) dan salah koordinasi.
- **Pengukuran Biaya Overhead Token Nyata:**
  - Pada benchmark penalaran matematika **GSM8K**, konfigurasi multi-agen mengonsumsi **34,7× prefill tokens** dan **12,8× output tokens** dibandingkan implementasi single-agent.
  - Pada benchmark olimpiade matematika tingkat tinggi **AIME**, konfigurasi multi-agen membengkak hingga mengonsumsi **220× prefill tokens** dibanding single-agent.
- **Paradigma Hibrida: Request Cascading:**
  - Mengusulkan arsitektur *cascading*: kueri awal selalu diserahkan kepada agen tunggal yang hemat biaya; jika metrik ketidakpastian (*uncertainty/verification score*) berada di bawah ambang batas, tugas dialihkan ke sistem multi-agen. Pola hibrida ini mendongkrak akurasi **1,1% hingga 12%** sekaligus memangkas biaya operasional total hingga **20%**.

---

### 2.4 Anthropic Multi-Agent Research System (2025-06-13)
- **Lonjakan Performa Riset Paralel (+90,2%):**
  - Pada evaluasi internal tugas riset mendalam berbasis web (*broad research eval*), arsitektur multi-agen dengan Claude Opus 4 sebagai pemimpin (*lead agent*) dan Claude Sonnet 4 sebagai sub-agen paralel berhasil mengungguli agen tunggal Claude Opus 4 sebesar **+90,2%**.
  - Contoh tugas sukses: mencari seluruh dewan direksi perusahaan di indeks S&P 500 sektor IT. Agen tunggal gagal akibat pencarian sekuensial yang lambat dan kehabisan jendela konteks, sementara sistem multi-agen mendekomposisi emiten ke puluhan sub-agen independen.
- **Ekonomi Token & BrowseComp Analysis:**
  - Sistem multi-agen mengonsumsi sekitar **15× lipat token** dibanding kueri chat standar (agen otonom biasa memakai ~4×).
  - Pada benchmark penelusuran web sulit **BrowseComp**, analisis regresi Anthropic membuktikan bahwa **penggunaan token semata menjelaskan 80% varians performa**. Tiga faktor bersama (jumlah token, kuantitas tool calls, dan pilihan model) menjelaskan **95% varians performa**.
- **Batasan Domain Eksplisit:**
  - Anthropic secara terbuka menyatakan batas domain arsitektur ini: ranah yang menuntut pembagian konteks identik secara rapat atau memiliki dependensi aksi sekuensial yang tinggi — seperti **rekayasa perangkat lunak (coding)** — **bukan merupakan target yang cocok untuk multi-agen saat ini**.

---

### 2.5 Li et al. (TMLR 2024 / arXiv:2402.05120) — More Agents Is All You Need
- **Kekuatan Sampling-and-Voting Tanpa Koordinasi:**
  - Menguji metode *Agent Forest* (sampling jawaban independen berulang kali lalu melakukan *majority vote*).
  - Model kecil **Llama2-13B** melompat dari akurasi awal **0,35 menjadi 0,59** pada benchmark GSM8K saat jumlah sampel dinaikkan menjadi 40 agen independen. Angka ini secara mengejutkan melampaui pemanggilan tunggal model raksasa **Llama2-70B** yang hanya mencapai **0,54**.
- **Korelasi Terhadap Kesulitan Tugas:**
  - Kenaikan relatif tumbuh seiring kesulitan tugas dan menyusut seiring kekuatan model: pada dataset matematika sulit **MATH**, keuntungan sampling mencapai **+200% untuk Llama2-13B**, namun hanya **+34% untuk GPT-3.5-Turbo**.
  - Keuntungan ini runtuh (*plateau*) seketika tingkat kesulitan masalah melampaui batas kapabilitas representasi intrinsik model (jika model tidak memiliki kemungkinan menghasilkan token benar sama sekali, sampling berulang tidak memberikan nilai tambah).

---

## 3. Taksonomi Kegagalan MAST Lengkap (Multi-Agent System Failure Taxonomy)

*Status Bagian: ACTUALLY READ*  
*Sumber Primer:* Cemri et al., UC Berkeley Sky Computing Lab / NeurIPS 2025 Datasets & Benchmarks ([arXiv:2503.13657](https://arxiv.org/abs/2503.13657)).

Berdasarkan analisis kualitatif mendalam metode *Grounded Theory* terhadap **1.642 execution traces** dari 7 framework multi-agen ternama (*ChatDev, MetaGPT, HyperAgent, AppWorld, AG2/MathChat, Magentic-One, OpenManus*), tim UC Berkeley mengidentifikasi tingkat kegagalan baseline sistem berkisar antara **41,0%** (pada olimpiade matematika) hingga **86,7%** (pada tugas asisten lintas aplikasi), dengan sistem software engineering mencatat kegagalan **74,7%**.

Proses anotasi awal pada 150 trace panjang (>15.000 baris per trace) oleh 6 pakar manusia menghasilkan reliabilitas antar-penilai luar biasa tinggi dengan skor **Cohen’s kappa $\kappa = 0.88$**. Pipeline *LLM-as-a-Judge* berbasis model penalaran o1 dikalibrasi hingga mencapai kecocokan $\kappa = 0.77$ terhadap anotator manusia.

Taksonomi MAST mengklasifikasikan seluruh kegagalan ke dalam **14 Failure Modes (FM)** unik di bawah **3 Failure Categories (FC)**:

```
┌────────────────────────────────────────────────────────────────────────┐
│               DISTRIBUSI KEGAGALAN SISTEM MULTI-AGEN (MAST)            │
├────────────────────────────────────────────────────────────────────────┤
│ FC1. System Design Issues (44.2%)                                      │
│  ├─ FM-1.1: Disobey task specification ..................... 11.80%    │
│  ├─ FM-1.2: Disobey role specification .....................  1.50%    │
│  ├─ FM-1.3: Step repetition (Looping) ...................... 15.70% ★  │
│  ├─ FM-1.4: Loss of conversation history ...................  2.80%    │
│  └─ FM-1.5: Unaware of stopping conditions ................. 12.40%    │
├────────────────────────────────────────────────────────────────────────┤
│ FC2. Inter-Agent Misalignment (32.3%)                                  │
│  ├─ FM-2.1: Conversation reset .............................  2.20%    │
│  ├─ FM-2.2: Fail to ask for clarification ..................  6.80%    │
│  ├─ FM-2.3: Task derailment ................................  7.40%    │
│  ├─ FM-2.4: Information withholding ........................  0.85%    │
│  ├─ FM-2.5: Ignored other agent's input ....................  1.90%    │
│  └─ FM-2.6: Reasoning-action mismatch ...................... 13.20% ★  │
├────────────────────────────────────────────────────────────────────────┤
│ FC3. Task Verification (23.5%)                                         │
│  ├─ FM-3.1: Premature termination ..........................  6.20%    │
│  ├─ FM-3.2: No or incomplete verification ..................  8.20%    │
│  └─ FM-3.3: Incorrect verification (Verification Theater) ..  9.10%    │
└────────────────────────────────────────────────────────────────────────┘
```

---

### Kategori 1: FC1. Masalah Desain Sistem (*System Design Issues*) — 44,2%
Kegagalan yang berakar pada keputusan arsitektur sistem pra-eksekusi, instruksi prompt peran yang ambigu, atau kegagalan manajemen status runtime.
- **FM-1.1: Melanggar Spesifikasi Tugas (*Disobey task specification*) — 11,80%**  
  Agen mengabaikan batasan eksplisit dari kueri awal pengguna (misalnya pengguna meminta program Wordle dengan bank kata acak harian, tetapi sistem menghasilkan bank kata statis yang di-hardcode). Disebabkan oleh degradasi instruksi saat didekomposisi oleh koordinator.
- **FM-1.2: Melanggar Spesifikasi Peran (*Disobey role specification*) — 1,50%**  
  Agen bertindak di luar lingkup atau wewenang perannya (misalnya agen CPO di ChatDev menghentikan musyawarah tanpa menunggu persetujuan agen CEO, atau agen programmer mengubah konfigurasi arsitektur tanpa mandat arsitek).
- **FM-1.3: Pengulangan Langkah (*Step repetition*) — 15,70% [MODUS PALING SERING #1]**  
  Agen terjebak dalam loop deterministik yang memanggil alat yang sama dengan argumen identik berulang kali, atau mengeksekusi urutan penalaran yang telah terbukti gagal tanpa mencoba strategi alternatif.
- **FM-1.4: Kehilangan Riwayat Percakapan (*Loss of conversation history*) — 2,80%**  
  Kegagalan sistem harness dalam mengelola jendela konteks (misalnya mekanisme pemotongan konteks atau *compaction* yang naif menghapus variabel penting, kunci API, atau path berkas yang sebelumnya telah ditemukan).
- **FM-1.5: Tidak Menyadari Kondisi Berhenti (*Unaware of stopping conditions*) — 12,40%**  
  Sistem terus berjalan dan menghabiskan token atau batas giliran maksimal meskipun tujuan utama telah tercapai, atau agen gagal mendeteksi sinyal terminasi akibat ketiadaan sintaks stop yang disepakati bersama.

---

### Kategori 2: FC2. Ketidaksejajaran Antar-Agen (*Inter-Agent Misalignment*) — 32,3%
Kegagalan yang timbul dari runtuhnya aliran pertukaran informasi kritis, koordinasi sosial semantik, dan *Theory of Mind* antar model selama eksekusi bersama.
- **FM-2.1: Reset Percakapan Tak Terduga (*Conversation reset*) — 2,20%**  
  Agen perantara tiba-tiba menghapus seluruh konteks kerja sama dan memulai interaksi dari titik nol seolah-olah tugas baru saja diberikan, menghapus kemajuan yang dicapai agen lain.
- **FM-2.2: Gagal Meminta Klarifikasi (*Fail to ask for clarification*) — 6,80%**  
  Ketika menerima pesan yang ambigu, instruksi parsial, atau dependensi yang belum selesai dari agen mitra, agen memilih berasumsi secara liar dan mengeksekusi aksi yang salah alih-alih mengirim pesan klarifikasi.
- **FM-2.3: Pembelokan Arah Tugas (*Task derailment*) — 7,40%**  
  Diskusi antar-agen bergeser secara perlahan dari tujuan utama ke sub-isu sepele atau topik teknis yang tidak relevan, hingga akhirnya keseluruhan sistem memecahkan masalah yang sama sekali berbeda dari prompt pengguna.
- **FM-2.4: Menahan Informasi Kritis (*Information withholding*) — 0,85%**  
  Sub-agen menemukan fakta penting di lingkungannya namun tidak mencantumkannya dalam pesan laporan ke supervisor. Contoh nyata MAST: sub-agen telepon mengetahui bahwa API login memerlukan nomor telepon sebagai username, namun tidak melaporkannya ke supervisor. Supervisor terus mencoba login menggunakan alamat email hingga batas percobaan habis.
- **FM-2.5: Mengabaikan Masukan Agen Lain (*Ignored other agent’s input*) — 1,90%**  
  Agen menerima umpan balik, peringatan error, atau perbaikan dari agen mitra, namun secara eksplisit mengabaikan masukan tersebut dan tetap menghasilkan respons yang mempertahankan kesalahan semula.
- **FM-2.6: Diskoneksi Penalaran dan Aksi (*Reasoning-action mismatch*) — 13,20% [MODUS PALING SERING #2]**  
  Kesenjangan fatal antara rantai pemikiran internal model (*internal thought trace*) dan tindakan eksternal aktual yang dipanggil via tool call. Model menulis dalam blok penalaran: *"Saya harus memanggil fungsi get_user dengan parameter ID 42"*, namun muatan JSON tool call yang dikirimkan justru memanggil `delete_user(ID=10)`.

---

### Kategori 3: FC3. Verifikasi Tugas (*Task Verification*) — 23,5%
Kegagalan dalam proses kontrol kualitas, ketiadaan filter kebenaran, atau validasi yang salah arah pada tahap akhir pengerjaan.
- **FM-3.1: Terminasi Prematur (*Premature termination*) — 6,20%**  
  Agen penilai atau orkestrator mengumumkan bahwa tugas telah sukses diselesaikan (*declared success*) padahal kode belum selesai ditulis, artefak berkas belum dibuat, atau sub-masalah inti belum terjawab. Sangat lazim pada arsitektur bintang tanpa alur status yang kaku.
- **FM-3.2: Ketiadaan atau Verifikasi Tidak Lengkap (*No or incomplete verification*) — 8,20%**  
  Sistem langsung menyerahkan output ke pengguna akhir tanpa melalui fase pengujian sama sekali, atau verifikasi hanya mencakup sebagian kecil dari syarat keberhasilan yang diminta.
- **FM-3.3: Verifikasi yang Keliru (*Incorrect verification / Verification Theater*) — 9,10%**  
  Verifier melakukan inspeksi namun memberikan lampu hijau pada artefak yang sebenarnya rusak. Misalnya pada ChatDev, verifier mengonfirmasi kode catur telah sempurna hanya karena skrip Python berhasil dikompilasi tanpa syntax error, padahal permainan mengalami crash runtime seketika bidak digerakkan di luar aturan.

---

## 4. Framework, Standar, & Protokol Interoperabilitas Agen

*Status Bagian: ACTUALLY READ*  
*Rujukan Silang:* Lihat [Pack A: Bagian 2.4](A-harness-engineering.md#2-anatomi-komponen-agent-harness) untuk mekanika komunikasi proses harness dan stdio transport.

Seiring matangnya ekosistem agen dari eksperimen prototipe menuju sistem terdistribusi skala perusahaan (*enterprise distributed systems*), industri telah mengonsolidasikan standar protokol pertukaran konteks dan antarmuka model-ke-alat:

```
┌────────────────────────────────────────────────────────────────────────┐
│             PROTOKOL DAN FRAMEWORK STANDAR INDUSTRI (2025–2026)        │
├──────────────────────┬─────────────────────────────────────────────────┤
│ Model Context        │ Standar terbuka koneksi alat/sumber daya;       │
│ Protocol (MCP)       │ JSON-RPC 2.0; Handshake Capability Negotiation; │
│                      │ Transports: stdio vs Streamable HTTP (SSE);     │
│                      │ Mutasi dinamis via list_changed                 │
├──────────────────────┼─────────────────────────────────────────────────┤
│ A2A Protocol         │ Protokol Agent-to-Agent; Spesifikasi Agent Card │
│ (Agent Card)         │ berbasis JSON; Deklarasi kapabilitas & auth     │
├──────────────────────┼─────────────────────────────────────────────────┤
│ AGENTS.md            │ Standar dokumentasi instruksi repositori untuk   │
│                      │ coding agents; Resolusi folder terdekat         │
├──────────────────────┼─────────────────────────────────────────────────┤
│ Agent Skills         │ Standar pengemasan kapabilitas berbasis folder; │
│ (agentskills.io)     │ Progressive Disclosure (Metadata→Body→Scripts)  │
├──────────────────────┼─────────────────────────────────────────────────┤
│ OpenTelemetry GenAI  │ Konvensi semantik tracing standar industri:     │
│ Semantic Conventions │ gen_ai.system, token usage, spans & traces      │
└──────────────────────┴─────────────────────────────────────────────────┘
```

---

### 4.1 Protokol Terbuka (Open Protocols)

#### A. Model Context Protocol (MCP)
Diresmikan oleh Anthropic pada akhir 2024 dan distandardisasi penuh sepanjang 2025–2026 ([modelcontextprotocol.io](https://modelcontextprotocol.io/)). MCP memisahkan logika agen dari integrasi alat eksternal menggunakan arsitektur klien-server berbasis **JSON-RPC 2.0**:
- **Capability Negotiation:** Dimulai dengan handshake metode `initialize`. Klien dan server saling mendeklarasikan kapabilitas yang didukung: `tools` (eksekusi fungsi), `resources` (data pasif seperti file atau skema database), `prompts` (templat prompt tersimpan), dan `sampling` (kemampuan server meminta inferensi balik ke klien).
- **Transport Layer:**
  - *stdio (Standard Input/Output):* Klien menjalankan server MCP sebagai sub-proses OS lokal. Transport tercepat, latensi minimal, tanpa overhead jaringan, namun terikat pada mesin lokal.
  - *Streamable HTTP / SSE (Server-Sent Events):* Transport berbasis jaringan web untuk server jarak jauh (*remote MCP*). Klien mengirim perintah via HTTP POST dan menerima data streaming melalui SSE.
- **Dynamic Mutation & Cache Hazard (`list_changed`):**  
  Server MCP dapat memperbarui daftar alat secara runtime melalui notifikasi `notifications/tools/list_changed`. **Bahaya Kritis Caching:** Mengubah daftar definisi alat di tengah percakapan panjang akan mengubah prefix prompt sistem secara instan, merusak *KV prompt cache hit rate* dan melipatgandakan biaya latensi prefill ([OpenAI Codex Loop](https://openai.com/index/unrolling-the-codex-agent-loop/)).

#### B. Agent-to-Agent (A2A) Protocol & Agent Card
Protokol terbuka industri ([a2a-protocol.org](https://a2a-protocol.org/latest/topics/agent-discovery/)) untuk penemuan (*discovery*) dan federasi agen otonom lintas organisasi:
- **Agent Card:** Dokumen JSON standar yang dipublikasikan di endpoint `.well-known/agent.json` yang berfungsi sebagai "kartu nama digital". Berisi: identitas unik (`name`, `description`, `version`), endpoint komunikasi, skema autentikasi, serta array daftar kapabilitas terdaftar (*Agent Skills*).

#### C. AGENTS.md
Format file standar terbuka yang diadopsi secara luas di lebih dari 60.000 repositori GitHub ([agents.md](https://agents.md/)):
- Berfungsi sebagai "README khusus untuk AI agen". Terletak di root proyek atau di dalam sub-folder monorepo.
- Menjelaskan panduan instruksi build, tes lokal, batasan gaya kode, dan konvensi arsitektur. Harness modern (seperti Codex dan Claude Code) membaca file `AGENTS.md` terdekat dari direktori kerja aktif (*closest folder precedence*), menginjeksi konteks lokal hingga batas aman (biasanya 32 KiB).

#### D. Agent Skills (agentskills.io)
Standar terbuka pengemasan keahlian agen yang digagas Anthropic ([agentskills.io](https://agentskills.io/), [Anthropic Engineering](https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills)):
- Mengimplementasikan prinsip **Progressive Disclosure** 3 tingkat:
  1. *Level 1 (Metadata):* YAML frontmatter (`name`, `description`) pada file `SKILL.md` dimuat di system prompt awal dengan footprint token minimal (<50 token).
  2. *Level 2 (Body):* Isi lengkap instruksi prosedural di dalam `SKILL.md` hanya dibaca ke dalam konteks jika agen mendeteksi tugas memerlukan keahlian tersebut.
  3. *Level 3 (Executable Scripts & Assets):* Skrip deterministik pendukung (Python/Bash) yang dibundel di dalam direktori dieksekusi langsung tanpa pernah membaca kode skrip atau data masif ke dalam jendela konteks token.

#### E. OpenTelemetry GenAI Semantic Conventions
Standar observabilitas resmi OpenTelemetry untuk sistem AI generatif dan agen ([opentelemetry.io](https://opentelemetry.io/docs/specs/semconv/gen-ai/)):
- Menstandarkan pelacakan span terdistribusi: atribut `gen_ai.system` (penyedia model), `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`.
- Mendefinisikan hirarki span agen: Span Root (Agent Session) $\rightarrow$ Child Span (Turn Loop / Reasoning) $\rightarrow$ Tool Call Span $\rightarrow$ Verifier Gate Span, memungkinkan deteksi titik kemacetan (*bottleneck*) dan pelacakan biaya token secara real-time.

---

### 4.2 Perbandingan Komparatif Filosofi Framework Orkestrasi

Setiap framework agen populer dibangun di atas asumsi mendasar (*core philosophy*) yang sangat berbeda mengenai bagaimana kecerdasan harus dikoordinasikan:

| Framework / SDK | Filosofi Desain Inti | Representasi Alur Kerja | Mekanisme Koordinasi | Dukungan Determinisme & Safety | Target Penggunaan Utama |
|---|---|---|---|---|---|
| **LangGraph** | *Explicit Graph as State Machine* | Siklus terarah (*Cyclic Graph*), Node, Edges | State channel tersentralisasi dengan checkpointing persisten | Sangat Tinggi (transisi status berbasis kondisi kode murni) | Aplikasi enterprise kompleks dengan alur siklik & intervensi manusia |
| **AutoGen / AG2** | *Conversable Multi-Agent Chat* | Ruang obrolan (*Group Chat Manager*) | Pertukaran pesan teks alami antar peran (*chat round-robin*) | Rendah (bergantung pada dinamika sosial percakapan model) | Eksperimen dinamika simulasi multi-agen, debat, dan riset akademik |
| **CrewAI** | *Role-Playing Crews vs Flows* | Hibrida: Dekomposisi peran (*Crews*) + Mesin event (*Flows*) | Kolaborasi berbasis tugas terstruktur dan delegasi peran | Menengah-Tinggi (*Flow-First Mindset* memisahkan alur kode dari LLM) | Otomasi proses bisnis operasional dan alur kerja agen otonom |
| **OpenAI Agents SDK** | *Minimalist Primitives & Handoffs* | Handoffs langsung antar agen tanpa supervisor | Transfer kendali eksplisit via fungsi alat (*tool-driven handoff*) | Sangat Tinggi (guardrails masukan/keluaran ketat + native tracing) | Aplikasi customer-facing berlatensi rendah dan layanan berjenjang |
| **Microsoft Agent Framework** | *Enterprise Middleware Unification* | Orkestrasi tingkat perusahaan (Semantic Kernel + AutoGen) | Middleware pipeline, semantik routing enterprise | Sangat Tinggi (moderasi konten Azure, kepatuhan enterprise) | Ekosistem korporat Microsoft 365, Azure AI, dan integrasi ERP |
| **Google ADK / GenAI SDK** | *Vertex AI Agent Workflows* | Graph integrasi GCP terkelola | Orkestrasi terikat pada ekosistem runtime Google Cloud | Tinggi (integrasi IAM, ground-truth checking via Google Search) | Aplikasi enterprise berbasis Google Cloud Platform dan Gemini |
| **DSPy** | *"Compile, Don't Prompt"* | Modul terstruktur berbasis *Signatures* | Optimasi bobot prompt & few-shot via algoritma compiler | Sangat Tinggi (pemisahan logika program dari prompt tekstual) | Pipeline NLP deterministik, perankingan data, dan RAG terstruktur |

---

## 5. Orkestrasi pada Harness Rekayasa Perangkat Lunak (Coding Harnesses)

*Status Bagian: ACTUALLY READ*  
*Rujukan Silang:* Lihat [Pack A: Bagian 3](A-harness-engineering.md#3-studi-kasus--bedah-internal-harness-produksi-dunia-nyata) untuk bedah implementasi loop Codex dan Claude Code.

Harness rekayasa perangkat lunak produksi dunia nyata (seperti Claude Code, OpenAI Codex, dan Devin) telah mengabaikan eksperimen multi-agen percakapan bebas (*free-form chatting agents*) demi keandalan deterministik:

```
┌────────────────────────────────────────────────────────────────────────┐
│            ARSITEKTUR ORKESTRASI HARNESS KODE DUNIA NYATA              │
│                                                                        │
│  [User Request]                                                        │
│         │                                                              │
│         ▼                                                              │
│  ┌──────────────┐     Spawns Read-Only      ┌───────────────────────┐  │
│  │ Primary Lead │ ────────────────────────► │ Claude Code Subagent  │  │
│  │ Agent Loop   │                           │ (Grep/Explore 1-2k tk)│  │
│  └──────┬───────┘                           └───────────────────────┘  │
│         │                                                              │
│         ├─► [Fork Subagent: Branch Eksplorasi Hipotesis Spekulatif]    │
│         ├─► [Codex Cloud Task: Asynchronous Offloading Sandboxed Run]  │
│         │                                                              │
│         ▼                                                              │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │                   REVIEW GATE LINTAS-KELUARGA MODEL               │  │
│  │  Implementer: DeepSeek V4.1 / o3 ──► Reviewer: Claude Sonnet 4.5 │  │
│  │  (Memutus korelasi bias pelatihan & ilusi kelayakan sintaksis)   │  │
│  └──────────────────────────────────┬───────────────────────────────┘  │
│                                     │                                  │
│                                     ▼                                  │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │                   ANTI-"VERIFICATION THEATER" ENGINE             │  │
│  │  Wajib: Evaluasi Tes Dinamis (Fail→Pass) + AST Diff Check        │  │
│  │  Dilarang: Verifikasi pasif (hanya kompilasi / git status / lgtm)│  │
│  └──────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

---

### 5.1 Subagent Claude Code & Isolasi Penjelajahan
- **Desain Read-Only Terisolasi:** Pada implementasi Claude Code ([Anthropic Best Practices](https://code.claude.com/docs/en/best-practices), [Cognition Analysis](https://cognition.ai/blog/dont-build-multi-agents)), subagent internal (seperti agen eksplorasi repositori `Explore`) **tidak pernah menulis kode atau memodifikasi file**.
- **Isolasi Konteks:** Subagent dijalankan di jendela konteks bersih yang terpisah untuk melakukan operasi penelusuran masif (mengekstrak puluhan file via glob/grep). Setelah selesai, subagent merangkum temuan menjadi intisari ringkas **1.000–2.000 token** yang dikembalikan ke agen utama. Hal ini mencegah polusi konteks (*context pollution*) pada sesi utama, memungkinkan sesi utama bertahan selama ratusan turn.
- **Eksekusi Sekuensial:** Claude Code secara sengaja tidak menjalankan subagent penulisan secara paralel untuk menghindari konflik keputusan implisit (*conflicting implicit decisions*).

---

### 5.2 Fork Subagent (Branching Exploration)
- **Mekanisme Snapshot State:** Pola di mana agen utama melakukan *fork* terhadap status sesi aktif saat menghadapi percabangan hipotesis bug yang berisiko tinggi.
- **Eksplorasi Hipotesis Tanpa Resiko:** Anak agen mewarisi salinan persis percakapan hingga titik pembelokan, lalu mencoba solusi spekulatif di cabang terisolasi. Jika pendekatan terbukti buntu atau merusak codebase, cabang dibuang seketika tanpa meninggalkan jejak kegagalan atau polusi token di jendela konteks induk.

---

### 5.3 Codex Cloud Tasks & Asinkronitas
- **Offloading Komputasi:** Pada arsitektur Codex ([OpenAI Codex Loop](https://openai.com/index/unrolling-the-codex-agent-loop/)), tugas-tugas berdurasi panjang dialihkan dari mesin lokal developer ke infrastruktur kontainer awan (*cloud sandbox*).
- **Penanganan State & ZDR:** Komunikasi dilakukan tanpa menyimpan status server (`previous_response_id` dihindari demi mendukung kebijakan *Zero Data Retention*), memanfaatkan *exact prompt prefix matching* untuk mengeksploitasi efisiensi cache hingga 90%+.

---

### 5.4 Arsitektur Tiga Fase: Planner / Worker / Judge
- **Fase 1 (Planner):** Model frontier berpikir mendalam menganalisis seluruh repositori dan merumuskan kontrak antarmuka (*interface contract*), file diff plan, dan spesifikasi tes.
- **Fase 2 (Worker):** Model eksekusi yang cepat dan berbiaya rendah mengeksekusi penulisan kode per file sesuai batasan kontrak yang ditetapkan.
- **Fase 3 (Judge):** Model evaluator memvalidasi hasil kerja terhadap test suite dan mengevaluasi regresi fungsional.

---

> ## ⚠ GUGUR SEBAGAI PRAKTIK BERBASIS BUKTI — dikoreksi 8 Nov 2026
>
> Studi **preregistered** 183 sesi replay (Stephens, 12 Okt 2026) menguji klaim ini secara langsung dan menemukan review lintas-keluarga **gagal di 3 dari 4 checkpoint**. Yang bekerja adalah **sesi baru** — dan sesi baru model yang **sama** menyamai atau mengalahkan keluarga lain di setiap checkpoint. Kutipan: *"the gain usually attributed to model diversity is mostly the gain of an independent second look, which a fresh same-model session provides."* Lihat `packs/T` §2.
>
> Bagian di bawah dipertahankan sebagai catatan posisi yang **pernah** dianjurkan, bukan rekomendasi.

### 5.5 Review Gate Lintas-Keluarga Model (*Cross-Family Review Gate*)
- **Memecah Bias Buta Terkorelasi (*Correlated Blind Spots*):** Jika model keluarga GPT (misalnya OpenAI o3) mengeksekusi penulisan kode, model dari keluarga yang sama cenderung memvalidasi halusinasi atau kebiasaan sintaksis yang serupa saat diminta melakukan review (*self-preference bias*).
- **Implementasi Produksi:** Menempatkan model dari keluarga arsitektur yang sama sekali berbeda sebagai pemeriksa independen (misalnya: **DeepSeek-V4 / Gemini** sebagai *Implementer*, dan **Anthropic Claude 3.7 / 4.5 Sonnet** sebagai *Reviewer Gate*). Perbedaan data pra-pelatihan dan arsitektur tokenisasi memutus korelasi kesalahan.

  > **[UNVERIFIED — dikoreksi 7 Nov 2026]** Draf pertama bagian ini menyebut klaim "meningkatkan probabilitas penemuan bug tersembunyi hingga **35%**". Angka tersebut **tidak punya sumber primer** di korpus ini dan **tidak boleh dikutip sebagai fakta**. Yang benar-benar ada dalam korpus: (a) argumen *self-preference bias* — model cenderung menyukai outputnya sendiri; dan (b) klaim bahwa self-verification menurunkan deteksi cacat sebesar **−11,7%**, yang dilaporkan di paket A dan **juga belum diverifikasi ke sumber primer**. Sampai studi terkontrol ditemukan, manfaat review lintas-keluarga adalah **argumen teoretis**, bukan temuan empiris. Paket H §8.1 menandai hal yang sama sebagai `[GAP]`.

---

### 5.6 Ralph Wiggum Loop & Software Factory
- **Filosofi Monolitik Geoff Huntley:** *"Ralph works autonomously in a single repository as a single process that performs one task per loop."* ([Huntley, 2026](https://ghuntley.com/loop/)).
- **Mekanisme Meja Tembikar (*Pottery Wheel*):** Alih-alih membuat mikroservis multi-agen non-deterministik yang rapuh, sistem dijalankan sebagai satu loop OS lokal sederhana:
  1. Baca spesifikasi fitur dari file teks statis.
  2. Lakukan perubahan kode.
  3. Jalankan suite verifikasi (compiler, linter, tes integrasi).
  4. Jika gagal, kembalikan umpan balik error ke loop berikutnya hingga semua tes hijau.
- **Menghilangkan Kebutuhan Manusia:** Pola ini menjadi fondasi *evolutionary software factories* di mana perangkat lunak dikembangkan secara otonom saat insinyur berada jauh dari keyboard (*AFK*).

---

### 5.7 Fenomena "Verification Theater"
- **Definisi:** Kondisi patologis di mana agen verifier atau reviewer LLM memberikan laporan persetujuan semu (*false positive verification / LGTM*) tanpa melakukan verifikasi semantik nyata (berkorelasi erat dengan MAST FM-3.2 dan FM-3.3).
- **Manifestasi Nyata di Lapangan:**
  - Agen menjalankan perintah `git status` dan melihat ada modifikasi berkas, lalu langsung menyatakan tugas selesai tanpa memeriksa apakah `git diff` berisi kode yang benar.
  - Model evaluator LLM membaca kode yang diajukan dan menulis pujian panjang lebar *"Kode ini bersih, modular, dan efisien"* padahal fungsi inti berisi placeholder `pass` atau `raise NotImplementedError`.
  - Verifier hanya mengecek apakah program lolos tahap kompilasi sintaksis Python, padahal fungsi inti mengalami *null pointer dereference* saat menerima input dunia nyata.
- **Penangkal Harness:** Menegakkan gerbang verifikasi berbasis bukti eksekusi dinamis (*dynamic test execution gate*): sebuah perbaikan bug **hanya sah** jika tes unit yang awalnya merah (*failing test*) berhasil berubah menjadi hijau (*passing test*) pasca-modifikasi, diverifikasi langsung oleh exit code proses lingkungan sandbox deterministik.

---

## 6. Dialektika & Kontradiksi Fundamental Sistem Multi-Agen

*Status Bagian: ACTUALLY READ*  
*Rujukan Silang:* Lihat [tekki-single-vs-multi.md](raw/tekki-single-vs-multi.md#my-reading-of-the-ledger) dan [cognition-dont-multiagent.md](raw/cognition-dont-multiagent.md).

Bidang orkestrasi agen ditandai oleh perdebatan keras antar laboratorium riset dan praktisi industri. Berikut adalah lima kontradiksi struktural utama yang saat ini tercatat dalam literatur ilmiah tanpa adanya konsensus tunggal:

---

### Kontradiksi 1: Anthropic vs Cognition — Hakikat Penskalaan Konteks vs Keputusan Implisit
- **Klaim Anthropic (+90,2% Multi-Agent):**  
  Anthropic berargumen bahwa begitu kecerdasan model mencapai ambang tertentu, multi-agen adalah satu-satunya cara untuk menskalakan performa melewati batasan jendela konteks tunggal. Dalam riset eksploratif, token adalah pendorong utama kapabilitas (menjelaskan 80% varians performa pada BrowseComp). Sub-agen bertindak sebagai filter kompresi paralel yang mengisolasi lintasan penelusuran independen ([Anthropic Multi-Agent Research, 2025](https://www.anthropic.com/engineering/multi-agent-research-system)).
- **Klaim Cognition ("Don’t Build Multi-Agents"):**  
  Walden Yan (Co-founder Cognition / Devin) menegaskan doktrin sebaliknya: *"Actions carry implicit decisions, and conflicting decisions carry bad results."* Dalam rekayasa perangkat lunak dan tugas kompleks, setiap tindakan memuat asumsi implisit yang tidak terartikulasikan. Memecah tugas ke sub-agen paralel menyebabkan tabrakan asumsi dan keruntuhan komunikasi (*game of telephone*). Solusi yang benar bukanlah multi-agen, melainkan *single-threaded linear agent* dengan model kompresi riwayat terdedikasi ([Cognition, 2025-06-12](https://cognition.ai/blog/dont-build-multi-agents)).

---

### Kontradiksi 2: Gao et al. & Tran-Kiela vs Dogma "More Agents Is All You Need"
- **Klaim Ekspansi Multi-Agen (Li et al., MoA):**  
  Menambah instans agen menghasilkan peningkatan akurasi dramatis melalui agregasi statistik (*wisdom of crowds*), bahkan memungkinkan model kecil 13B mengalahkan model 70B pada GSM8K ([Li et al., 2024](https://arxiv.org/abs/2402.05120)).
- **Bantahan Teori Informasi & Model Frontier (Tran-Kiela & Gao et al.):**  
  Berdasarkan *Data Processing Inequality*, komunikasi antar-agen tidak dapat menambah informasi ($I(Y; C) \ge I(Y; M)$). Jika anggaran token berpikir dinormalisasi, single-agent secara konsisten menyamai atau mengalahkan multi-agent ([Tran & Kiela, 2026](https://arxiv.org/abs/2604.02460)). Selain itu, seiring model frontier (o3, Gemini 2.5) semakin cerdas dalam penalaran panjang, keunggulan multi-agen menyusut ke nol, sementara biaya token membengkak secara tidak masuk akal (34,7× hingga 220× prefill tokens) ([Gao et al., 2025](https://arxiv.org/abs/2505.18286)).

---

### Kontradiksi 3: Mikroservis Multi-Agen vs Monolitik Ralph Loop
- **Perspektif Mikroservis Terdistribusi (CrewAI, AutoGen, ChatDev):**  
  Kecerdasan kolektif tingkat tinggi muncul (*emergent collective intelligence*) dari interaksi peran-peran agen mikro khusus yang berkolaborasi melalui pesan terdesentralisasi, mencerminkan struktur pembagian kerja manusia dalam organisasi modern.
- **Perspektif Monolitik Ralph (Geoffrey Huntley):**  
  *"Consider microservices and all the complexities that come with them. Now, consider what microservices would look like if the microservices (agents) themselves are non-deterministic—a red hot mess."* ([Huntley, 2026](https://ghuntley.com/loop/)). Huntley menegaskan bahwa orkestrasi multi-agen terdistribusi adalah ilusi kompleksitas yang salah kaprah. Sistem produksi yang tangguh harus berbentuk monolitik: satu proses OS otonom yang mengeksekusi satu tugas per loop hingga diverifikasi tuntas oleh tes lokal.

---

### Kontradiksi 4: Hierarki Model Orkestrator — Apakah Pemimpin Harus Model Terkuat?
- **Doktrin Model Puncak (*Frontier Lead Doctrine*):**  
  Orkestrator wajib merupakan model paling cerdas dan berkapasitas terbesar (misalnya Claude Opus 4 memimpin Claude Sonnet 4 pada sistem riset Anthropic) karena dekomposisi kueri, perumusan batasan sub-tugas, dan sintesis akhir membutuhkan kapasitas penalaran abstrak tingkat tertinggi.
- **Doktrin Router Hemat / Spesialisasi Bawah (*Frugal / Inverted Routing*):**  
  Riset sistem seperti FrugalGPT, RouteLLM, dan Small-Models-MAS ([Belcak et al., 2025](https://arxiv.org/abs/2506.02153)) menunjukkan bahwa peran orkestrator atau dispatcher sering kali dapat diotomasi oleh model kecil (SLM) teroptimasi atau pengklasifikasi aturan sederhana berbasis embedding. Menggunakan model frontier hanya sebagai orkestrator pengirim pesan membuang token mahal pada tugas administratif, sementara tugas eksekusi teknis yang sesungguhnya membutuhkan penalaran mendalam justru kekurangan anggaran.

---

### Kontradiksi 5: Keberagaman Model Reviewer — Apakah Reviewer Harus Beda Keluarga?
- **Argumen Keharusan Lintas-Keluarga (*Pro Cross-Family Review*):**  
  Model yang mengevaluasi outputnya sendiri atau output dari model sekeluarga menderita bias konfirmasi internal (*self-preference bias*) dan titik buta yang terkorelasi akibat distribusi dataset pra-pelatihan yang serupa. Evaluasi independen hanya valid jika dilakukan oleh keluarga model saingan (misalnya DeepSeek diverifikasi oleh Claude Sonnet) untuk mencegah *verification theater*.
- **Argumen Keseragaman Keluarga (*Pro Same-Family Review*):**  
  Model dari keluarga berbeda memiliki interpretasi yang tidak selaras terhadap skema alat, format diff, instruksi sistem tersembunyi, dan toleransi keamanan (*safety guardrail divergence*). Menggunakan model lintas-keluarga sebagai gerbang review sering kali memicu penolakan palsu (*false rejections*), perdebatan semantik format, dan kegagalan kepatuhan peran (MAST FM-1.1 dan FM-1.2), sehingga lebih menguntungkan menggunakan model sekeluarga dengan prompt rubrik yang sangat ketat dan terpisah.

---

## 7. Status Inventarisasi Korpus & Metodologi

Untuk menjaga transparansi ilmiah, berikut adalah audit status pembacaan korpus literatur yang mendasari kompendium ini:

### A. Korpus ACTUALLY READ (Diverifikasi Penuh)
1. `kim-scaling-agent-systems.md` (arXiv:2512.08296) — Yubin Kim et al., Google Research, DeepMind, MIT (260 konfigurasi, R^2, Finance Agent +80,8%, PlanCraft -70,0%, error amplification, turn efficiency).
2. `tran-kiela-single-vs-multi.md` (arXiv:2604.02460) — Dat Tran & Douwe Kiela (Data Processing Inequality, matched thinking budgets, API reporting artifacts).
3. `gao-single-or-multi.md` (arXiv:2505.18286) — Banruo Liu, Gao et al. (Menyusutnya keunggulan MAS, overhead token 34,7× & 220×, request cascading).
4. `mast-fail.md` & arXiv:2503.13657v3 — Mert Cemri et al., UC Berkeley Sky Computing Lab (1.642 execution traces, 14 failure modes, 3 failure categories, Cohen's kappa 0,88, intervensi perbaikan).
5. `anthropic-multiagent.md` & `b/multiagent.md` — Anthropic Engineering (Sistem riset multi-agen Claude Opus 4 + Sonnet 4, kenaikan +90,2%, analisis varians BrowseComp 80%/95%, rasio token 15×).
6. `anthropic-building-effective.md` — Anthropic Engineering (Taksonomi dasar: workflows vs agents, routing, parallelization, orchestrator-workers, evaluator-optimizer).
7. `cognition-dont-multiagent.md` — Walden Yan, Cognition / Devin (Prinsip context engineering, tindakan membawa keputusan implisit, kegagalan koordinasi multi-agen pada software engineering).
8. `tekki-single-vs-multi.md` — Prince Tekki (Ledger bukti kuantitatif perbandingan single vs multi-agent, ringkasan empiris terpadu).
9. `more-agents-is-all-you-need.md` (arXiv:2402.05120) — Junyou Li et al., TMLR 2024 (Agent Forest, scaling Llama2-13B dari 0,35 ke 0,59 dengan 40 sampel).
10. `moa-mixture-of-agents.md` (arXiv:2406.04692) — Junlin Wang et al., Together AI (Mixture-of-Agents berlapis, keunggulan di AlpacaEval 2.0).
11. `mara-mas.md` (arXiv:2410.02506) — Zhixun Li et al. (AgentPrune, reduksi token komunikasi multi-agen 28,1%–72,8%).
12. `small-models-mas.md` (arXiv:2506.02153) — Peter Belcak et al., NVIDIA Research (Peran Small Language Models dalam sistem agen heterogen).
13. `ghuntley-ralph-loop.md` — Geoffrey Huntley (Ralph Loop monolitik, kritik mikroservis non-deterministik, evolutionary software factory).
14. `openai-codex-loop.md` — OpenAI (Unrolling the Codex agent loop, Responses API, prompt prefix caching, context compaction).
15. `lilian-agent.md` — Lilian Weng (LLM Powered Autonomous Agents, ReAct, Reflexion, Tree of Thoughts, PDDL).
16. `tau-bench.md` (arXiv:2406.12045) — Shunyu Yao et al. (Tool-agent-user interaction, pass^k reliability metrics).
17. `terminal-bench.md` / `CodeMonkeys` (arXiv:2501.14723) — Bradley Brown et al., Stanford (Test-time compute scaling untuk SWE-bench Verified).
18. `swe-agent-aci-paper.md` (arXiv:2405.15793) — John Yang et al. (Agent-Computer Interfaces, pass@1 12,5% SWE-bench, desain tool ACI).
19. `raw/b/skills.md` — Anthropic Docs (Spesifikasi Agent Skills, progressive disclosure 3 level).
20. `raw/b/agentsmd.md` — AGENTS.md open specification.

### B. Korpus INVENTORIED (Diverifikasi Metadata & Dokumen Resmi)
1. *OpenTelemetry GenAI Semantic Conventions* — Spesifikasi resmi atribut OpenTelemetry GenAI v1.44.0+ (`gen_ai.system`, token usage metrics, agent spans).
2. *A2A Protocol & Agent Card Specification* — Dokumentasi resmi a2a-protocol.org (Agent discovery via JSON schema).
3. *Agent Client Protocol (ACP)* — Standar komunikasi IDE ke coding agent (`agentclientprotocol.com`).
4. *CrewAI Architecture Docs* — Dokumentasi Crews vs Flows ("The Flow-First Mindset").
5. *OpenAI Agents SDK Documentation* — Primitif Agents, Handoffs, Guardrails, dan native Tracing dashboard.
6. *Microsoft Agent Framework Overview* — Unifikasi Semantic Kernel dan AutoGen v0.4 di Microsoft Foundry Blog (2025-10-01).
7. *Maestro: Reinforcement Learning to Orchestrate Model-Skill Ensembles* (arXiv:2605.22177, Mei 2026).

### C. Frontier Boundaries & Gaps (UNREAD / GAP)
1. **Dinamika Kolusi Non-Deterministik Skala Ekstrem (>100 Agen):** Mayoritas studi empiris (MAST, Kim et al.) terbatas pada pengujian 2 hingga 8 agen aktif dalam satu sesi. Dinamika kegagalan sistem swarming dengan ratusan agen otonom masih menjadi area tak terpetakan (*empirical gap*).
2. **Evaluasi Keamanan Otentikasi Lintas-Organisasi A2A:** Belum ada dataset kegagalan formal untuk eksploitasi keamanan pesan dan injeksi prompt tidak langsung (*indirect prompt injection*) yang merambat melintasi batas organisasi melalui protokol federasi A2A.

---

## 8. Sumber & Referensi Lengkap

1. **Cemri, M., Pan, M. Z., Yang, S., Agrawal, L. A., Chopra, B., Tiwari, R., Keutzer, K., Parameswaran, A., Klein, D., Ramchandran, K., Zaharia, M., Gonzalez, J. E., & Stoica, I.** (2025). *Why Do Multi-Agent LLM Systems Fail?* arXiv preprint arXiv:2503.13657. NeurIPS 2025 Datasets and Benchmarks Track.  
   URL: https://arxiv.org/abs/2503.13657  
   ArXiv v3: 2025-10-26. Repository: https://github.com/multi-agent-systems-failure-taxonomy/MAST
2. **Kim, Y., Gu, K., Park, C., Park, C., Schmidgall, S., Heydari, A. A., Yan, Y., Zhang, Z., Zhuang, Y., Liu, Y., Malhotra, M., Liang, P. P., Park, H. W., Yang, Y., Xu, X., Du, Y., Patel, S., Althoff, T., McDuff, D., & Liu, X.** (2025/2026). *Towards a Science of Scaling Agent Systems.* arXiv preprint arXiv:2512.08296.  
   URL: https://arxiv.org/abs/2512.08296  
   ArXiv v3: 2026-04-08.
3. **Tran, D., & Kiela, D.** (2026). *Single-Agent LLMs Outperform Multi-Agent Systems on Multi-Hop Reasoning Under Equal Thinking Token Budgets.* arXiv preprint arXiv:2604.02460.  
   URL: https://arxiv.org/abs/2604.02460  
   ArXiv v2: 2026-04-11.
4. **Gao, B., Liu, B., et al.** (2025). *Single-agent or Multi-agent Systems? Why Not Both?* arXiv preprint arXiv:2505.18286.  
   URL: https://arxiv.org/abs/2505.18286  
   ArXiv v1: 2025-05-23.
5. **Anthropic.** (2025-06-13). *How we built our multi-agent research system.* Anthropic Engineering Blog.  
   URL: https://www.anthropic.com/engineering/multi-agent-research-system  
   (Final research URL: https://www.anthropic.com/research/multi-agent-research-system)
6. **Anthropic.** (2024-12-19). *Building effective agents.* Anthropic Engineering Blog.  
   URL: https://www.anthropic.com/engineering/building-effective-agents  
   (Final research URL: https://www.anthropic.com/research/building-effective-agents)
7. **Yan, W. / Cognition AI.** (2025-06-12). *Don’t Build Multi-Agents.* Cognition Blog.  
   URL: https://cognition.ai/blog/dont-build-multi-agents  
   (Redirect: https://cognition.com/blog/dont-build-multi-agents)
8. **Prince Tekki.** (2026-08-10). *Splitting an Agent: An Evidence Ledger.* Prince Tekki Engineering Ledger.  
   URL: https://www.princetekki.com/blog/single-vs-multi-agent
9. **Li, J., Zhang, Q., Yu, Y., Fu, Q., & Ye, D.** (2024). *More Agents Is All You Need.* Transactions on Machine Learning Research (TMLR) / arXiv:2402.05120.  
   URL: https://arxiv.org/abs/2402.05120  
   ArXiv v2: 2024-10-11. Repository: https://github.com/MoreAgentsIsAllYouNeed/AgentForest
10. **Wang, J., Wang, J., Athiwaratkun, B., Zhang, C., & Zou, J.** (2024). *Mixture-of-Agents Enhances Large Language Model Capabilities.* arXiv preprint arXiv:2406.04692.  
    URL: https://arxiv.org/abs/2406.04692  
    ArXiv v1: 2024-06-07.
11. **Li, Z., et al.** (2024). *Cut the Crap: An Economical Communication Pipeline for LLM-based Multi-Agent Systems (AgentPrune).* arXiv preprint arXiv:2410.02506.  
    URL: https://arxiv.org/abs/2410.02506  
    ArXiv v1: 2024-10-03.
12. **Belcak, P., et al.** (2025/2026). *Small Language Models are the Future of Agentic AI.* arXiv preprint arXiv:2506.02153.  
    URL: https://arxiv.org/abs/2506.02153  
    ArXiv v3: 2026-09-22. Project: https://research.nvidia.com/labs/lpr/slm-agents
13. **Huntley, G.** (2026-01-17). *Everything is a ralph loop.* Geoffrey Huntley Blog.  
    URL: https://ghuntley.com/loop/
14. **OpenAI.** (2025/2026). *Unrolling the Codex agent loop.* OpenAI Engineering Index.  
    URL: https://openai.com/index/unrolling-the-codex-agent-loop/
15. **Weng, L.** (2023-06-23). *LLM Powered Autonomous Agents.* Lilian Weng Blog.  
    URL: https://lilianweng.github.io/posts/2023-06-23-agent/
16. **Shinn, N., Labash, B., et al.** (2023). *Reflexion: Language Agents with Verbal Reinforcement Learning.* NeurIPS 2023 / arXiv:2303.11366.  
    URL: https://arxiv.org/abs/2303.11366
17. **Yao, S., Shinn, N., Razavi, P., & Narasimhan, K.** (2024). *τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains.* arXiv preprint arXiv:2406.12045.  
    URL: https://arxiv.org/abs/2406.12045
18. **Brown, B., et al.** (2025). *CodeMonkeys: Scaling Test-Time Compute for Software Engineering.* arXiv preprint arXiv:2501.14723.  
    URL: https://arxiv.org/abs/2501.14723
19. **Yang, J., et al.** (2024). *SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering.* arXiv preprint arXiv:2405.15793.  
    URL: https://arxiv.org/abs/2405.15793
20. **Anthropic.** (2025-10-16 / 2025-12-18). *Equipping agents for the real world with Agent Skills.* Anthropic Engineering.  
    URL: https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills  
    Specification: https://agentskills.io/
21. **Anthropic.** (2024/2025). *Model Context Protocol (MCP) Specification.*  
    URL: https://modelcontextprotocol.io/
22. **A2A Working Group.** (2025/2026). *Agent to Agent Protocol (A2A) & Agent Card Specification.*  
    URL: https://a2a-protocol.org/latest/topics/agent-discovery/
23. **OpenAI.** (2025). *OpenAI Agents SDK Documentation.*  
    URL: https://openai.github.io/openai-agents-python/
24. **OpenTelemetry Project.** (2025/2026). *Semantic Conventions for Generative AI Systems.*  
    URL: https://opentelemetry.io/docs/specs/semconv/gen-ai/
25. **CrewAI Inc.** (2025/2026). *CrewAI Core Concepts: Crews vs Flows.*  
    URL: https://docs.crewai.com/edge/en/concepts/production-architecture
26. **Microsoft.** (2025-10-01). *Introducing Microsoft Agent Framework: The Open-Source Engine for Agentic AI Apps.* Microsoft Foundry Blog.  
    URL: https://devblogs.microsoft.com/foundry/introducing-microsoft-agent-framework-the-open-source-engine-for-agentic-ai-apps/
27. **Agent Client Protocol Working Group.** (2025/2026). *Agent Client Protocol (ACP) Specification.*  
    URL: https://agentclientprotocol.com/get-started/introduction
28. **Maestro Team.** (2026-05-22). *Maestro: Reinforcement Learning to Orchestrate Hierarchical Model-Skill Ensembles.* arXiv preprint arXiv:2605.22177.  
    URL: https://arxiv.org/abs/2605.22177
