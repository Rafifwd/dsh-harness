# A1 — Evaluasi Forensik `tennis-book` & Jawaban Strategis Berbasis Riset untuk DSH v4

> **Tanggal:** 8 November 2026
> **Basis Bukti:** 31 dokumen korpus `new/` (9.653 baris), Knowledge Graph v2 (`graphify-out/graph.json` — 67 node, 96 edge), audit 1.308 sesi DSH mesin ini, serta **forensik penuh 18 berkas sesi proyek `tennis-book`** (`~/.dsh/sessions/--home-rafif-Projects-tennis-book--`) dan konfigurasi live (`~/.dsh/`, `~/.agents/skills/`, `~/Projects/dsh-routingV2/`).
> **Pasangan Eksekusi:** Untuk rencana implementasi teknis langkah demi langkah (khusus dieksekusi oleh `hive/deepseek-ai/deepseek-v4.1-flash-1017`), baca **[`X3-MASTERPLAN-dsh-v4-deepseek1017.md`](X3-MASTERPLAN-dsh-v4-deepseek1017.md)**.

---

## 0. Matriks Ringkasan Eksekutif & Verdict Rekomendasi

Tabel ini merangkum jawaban tegas atas keenam pertanyaan dan kekhawatiran utama Anda sebelum masuk ke bedah bukti satu per satu:

| # | Pertanyaan / Ide Anda | Temuan Riset & Data Mesin Ini | Apakah Disarankan? (Verdict) | Solusi Arsitektur di DSH v4 |
|---|---|---|---|---|
| **1** | **"Apakah skill & flow sekarang malah bikin kerja DSH jelek? Evaluasi sesi `tennis-book`!"** | `[READ]` **TERBUKTI 100% BENAR.** Ada **4 konfigurasi yang saling bertabrakan** (*Context Clash* `M1` menurunkan akurasi -39%), `deepseek-1017` gagal 5× memanggil Sonnet/Argon karena jebakan ID/allowlist lalu menyerah ke `glm-5.3-flash`, ngoding monolit 1.125 step di 1 sesi (799k token), mengabaikan 102 aset REA, membuat monogram palsu `"TB"` + warna AI slop + klaim copy bohong, dan user harus mengetik `"lanjut"` 12×. | ✅ **Kekhawatiran Anda 100% tervalidasi data** — sistem orkestrasi & skill saat ini memang merusak kualitas output. | Bersihkan kontradiksi 4 lapis config, buka kunci `allowedModels`, pecah eksekusi per *vertical slice* di konteks segar (<80k token), dan pasang gate pra-eksekusi + gate visual/copy lintas-keluarga. |
| **2** | **"Benarkah riset menyarankan model Frontier sebagai Orchestrator? Bagaimana jika Main Model tetap `deepseek-1017` dengan 34 resource yang ada?"** | `[READ]` `R1`: **Benar untuk fungsi *judgment*** (MinionS hemat 5,7× @ 97,9%; COPE: *larger planner improves smaller executor*; Writer r=0,99). **TAPI** antitesis *Foreman Problem* (`R1:237`) membuktikan jika Frontier dipakai untuk loop koordinasi rutin, 55% kuota habis di orkestrasi (kuota Opus Anda "sedikit", Sonnet 5.5 "medium"). | ✅ **MODIFIKASI CERDAS ("Conductor Cepat + Delegated Frontier Brain")** — **Tetap pakai `deepseek-1017` sebagai Main Model**, tapi pisahkan *loop conductor* dari *judgment authority*. | `deepseek-1017` memegang kendali sesi & koding cepat, tetapi **wajib mendelegasikan** (a) *Spec & UI Architecture* ke `ag/gemini-4-argon-high` ("medium-banyak") atau `ag/claude-sonnet-4-6` ("banyak"!), (b) *SVG/Vision/Search* ke `ag/gemini-3.8-flash-high` ("sangat banyak"), dan (c) *Product/UI/Copy Gate* ke **`ag/claude-sonnet-4-6`** ("banyak"!). |
| **3** | **"Gabungkan skill Matt Pocock + Superpowers + UI/UX Pro Max + Better-UI jadi 1 protokol wajib/disarankan tanpa tabrakan & tanpa kerja dua kali"** | `[READ]` 21 `SKILL.md` saat ini sudah **241 KB (~60.280 token)**; 5 skill Matt Pocock (`codebase-design`, `domain-modeling`, `tdd`, `diagnosing-bugs`, `git-workflow`) **sudah terpasang**, dan `better-ui` + `ui-ux-pro-max` tumpang tindih dengan path rusak `.opencode/skills/...`. Prinsip Hollman (`V1`): *Hook (0 token) > Subagent > Skill > AGENTS.md*. | ⚠️ **JANGAN instal mentah semua file skill; SANGAT DISARANKAN melakukan *Distilasi & Penyatuan*** ke 1 Protokol Induk + Domain Playbook ramping. | Ambil poin emas tanpa duplikasi: Matt Pocock (`/grill-me` + *Vertical Slices* + *Seam TDD*) + Superpowers (*Hard Pre-Code Gate* + *Fresh Slice Subagent* + *Verification Iron Law*) + lebur `better-ui` & `ui-ux-pro-max` jadi satu alur `ui-craft` bebas path rusak. |
| **4** | **"Otomatis jalankan `/grill-me` & tanya kesiapan sebelum eksekusi (tema UI, referensi, 3D vs 2D, generate aset SVG via Gemini, dll.)"** | `[READ]` Di `tennis-book` (`8b60269c`, 10.513 event), agen hanya memanggil `ask_user_question` **1 kali** (izin `pnpm install`) dan **0 kali** untuk desain/aset/klaim — akar langsung lahirnya AI slop, salah pakai logo, dan over-engineering grid 1.148px. | ✅ **SANGAT DISARANKAN — dengan batas *1-Round Bounded Readiness Gate* (maks 4–5 pertanyaan klik)** agar tidak cerewet pada tugas kecil. | Hook native `agent/pre-step` mendeteksi intent *Build/UI/Redesign*: agen wajib *scan* repo 15 detik lalu memanggil `ask_user_question` (Tema, Referensi/Kepadatan, Brand Asset & 2D SVG via `ag/gemini-3.8-flash-high` vs 3D, Fakta Klaim Bisnis) **sebelum** `write`/`edit` pertama ke `src/`. |
| **5** | **"Panduan protokol prompting efektif: kapan pakai `/goal` vs mode lain?"** | `[READ]` `O2` & `P1`: `update_goal` gagal **88,1%** (190× berulang di 1 sesi = 44,8% biaya hangus); `create_goal` gagal **41,9%**. `S2` & `R2`: Loop (`/goal` / `ralph`) **DILARANG** dipakai saat objektif masih samar atau belum punya *oracle deterministik* (memicu *Cognitive Surrender*). | ⚠️ **JANGAN pakai `/goal` di awal ide mentah!** Gunakan `/ship` atau sesi interaktif untuk mengunci spec dulu; pakai `/goal` **hanya setelah** spec & test oracle siap. | Sediakan 3 pintu jelas: (1) Prompt biasa (otomatis di-route), (2) `/ship <ide>` untuk alur produk end-to-end terpandu, (3) `/goal <objektif>` khusus fase *autonomous grinding* di atas spec yang sudah dikunci + sudah ada perintah tes. |
| **6** | **"Prompt dikit langsung diterjemahkan agen jadi prompt/spesifikasi lengkap sesuai protokol"** | `[READ]` `D5` & `D7`: DSH punya seam `agent/pre-step` (injeksi *user-role suffix* — **0% cache break** pada system prompt `S1`) dan `commands.register`. | ✅ **SANGAT DISARANKAN (*Auto Prompt-to-Spec Compiler*)** — cara terbaik menutup gap kualitas terhadap Claude Code Pro. | Saat user mengetik 1 kalimat pendek, `protocol-router.mjs` menyuntikkan kontrak ekspansi di suffix: agen melakukan scan repo → 1× *Readiness Grill* → menyusun `docs/spec/ACTIVE-SPEC.md` lengkap → minta 1× persetujuan → eksekusi per *slice* sampai tuntas tanpa perlu diketik `"lanjut"`. |

---

## 1. Evaluasi Forensik Sesi `tennis-book`: Mengapa Hasil Kerja DSH Sekarang Jauh dari Standar "Ship-Ready"?

Kekhawatiran Anda bahwa *"skill sekarang dan flow sekarang malah membuat harness bekerja jelek"* **bukan perasaan subjektif — itu fakta terukur di log sesi `tennis-book`**.

`[READ]` Saya membedah seluruh 18 berkas sesi `.jsonl.zstd` di `~/.dsh/sessions/--home-rafif-Projects-tennis-book--` (4 sesi induk utama + 6 sesi subagent + 8 sesi pendek/kosong), 111 baris log `~/.dsh/routing-guard-ledger.jsonl`, serta artefak proyek di `~/Projects/tennis-book/` (`HANDOFF.md`, `ADR-0006`, `docs/plan/copy-audit.md`, `docs/plan/grid-simplification.md`).

### 1.1 Anatomi Kuantitatif Sesi `tennis-book`

| Sesi ID | Peran | Model yang Jalan | Step | Total Event | Konteks Puncak | Cache Read Token | Skills yang Dimuat | Masalah Utama yang Terjadi |
|---|---|---|---|---|---|---|---|---|
| `eb0e03cd` | Induk #1 (REA situs acuan) | `deepseek-v4.1-flash-1017` | 127 | 1.301 | 119.065 | 9,33 jt | **Tidak ada (`[]`)** | Subagent reviewer `19b75a6f` dihentikan sebelum selesai (`seq 1256`). |
| `8b60269c` | **Induk #2 (Build F0–F6 penuh)** | `deepseek-v4.1-flash-1017` | **1.125** | **10.513** | **799.788** | **479,98 jt** | Hanya `quality-orchestration` (`seq 1340`) & `handoff` (`seq 10362`) | **0 skill UI/Git/Security dimuat!** 13× compaction, 72× LLM retry, 45× `job_kill`, port nyangkut, user ketik `"lanjut"`/`"continue"` **7 kali**, lahir UI *AI slop*, monogram palsu `"TB"`, emoji UI, klaim palsu, tanpa `git init`. |
| `6d2291ae` | Induk #3 (Komplain UI #1) | `deepseek-v4.1-flash-1017` | 19 | 258 | 83.292 | 0,93 jt | `ui-ux-pro-max` (`seq 26`) | Gagal baca `/tmp/tblogo/logo-on-green.png` (menulis ke luar workspace `/tmp`), sesi diulang di `ff8f54a7`. |
| `ff8f54a7` | **Induk #4 (Redesign UI + Audit)** | `deepseek-v4.1-flash-1017` | **615** | **6.289** | **449.451** | **155,65 jt** | `ui-ux-pro-max` (`seq 26`), `better-ui` (`seq 392`), `security-audit` (`seq 5474`) | **Tabrakan 2 skill UI sekaligus**; **5× gagal berturut-turut** panggil Sonnet/Argon/Gemini (`seq 3279–3347`); 94× retry; user ketik `"lanjut"`/`"continue"` **5 kali**; lahir grid 1.148px & teks lebay yang dikomplain user di `seq 6052` & `6168`. |
| `19b7..`, `2e47..`, `65ca..`, `abd4..`, `8c76..`, `c255..` | **Seluruh 6 Subagent Anak** | **100% `hive/zai-org/glm-5.3-flash`** | 7–40 | 113–465 | 38k–83k | 0,01–1,13 jt | Hanya `c2555af7` memuat `better-ui` | **0 panggilan ke Claude Sonnet, 0 ke Gemini 4 Argon, 0 ke Gemini 3.8 Flash!** Bahkan review UI (`c2555af7`) dilakukan statis oleh GLM tanpa membuka browser! |

### 1.2 Tujuh Akar Penyebab Mengapa Flow & Skill Saat Ini Merusak Kualitas DSH

1. **Tabrakan Empat Lapis Konfigurasi (*Context Clash* `M1:107-123` → Akurasi Anjlok -39%)**
   `[READ]` Saat ini di mesin Anda ada **empat sumber instruksi orkestrasi yang saling membantah**:
   - `~/.dsh/AGENTS.md` masih menyuruh agen memakai rute lama `ocp/deepseek-v4.1-flash`, `ocp/glm-5.3-flash`, `ocp/muse-spark-1.3`.
   - `~/.agents/skills/quality-orchestration/SKILL.md` (yang di-load di `8b60269c` `seq 1340`!) ditulis untuk **OpenCode**, bukan DSH: ia menyuruh memakai `@consultant`, `@vision`, `@backup`, `@sonnet`, `opencode/*-free`, tool `task`, dan model `ag/gemini-4-argon-high` (yang bahkan tidak ada di `allowedModels` DSH!).
   - `~/Projects/dsh-routingV2/index.js` (`order: 120` di system prompt) melarang `ocp/*`, mewajibkan `oc/*`, mengunci `ag/claude-*` sebagai *opt-in manual saja* (`SPECIALISTS`: *"never automatic, never in a profile flow"*), dan menetapkan `reviewer_backup: zd/claude-sonnet-5-5` (yang juga lupa didaftarkan di `allowedModels`!).
   - `~/.dsh/profiles/dsh-tui/cordis.patch.yml` (`llm-pi-ai` baris 96–141) mengiklankan `reasoningEfforts: low/medium/high` pada `ag/gemini-*` dan `ag/claude-*`, padahal 9Router menolaknya (`thinkingEffortSupported: false`) dan `effortContractGuard` di plugin langsung **memblokir keras** panggilan tersebut (penyebab 112 kegagalan `subagent` di `O2` §3.5!).

2. **Bukti Nyata Kegagalan Eskalasi Frontier di `tennis-book` (`ff8f54a7` `seq 3279–3351`)**
   `[READ]` Ketika `deepseek-1017` hendak me-review hasil redesign UI di `ff8f54a7`, ia sebenarnya mencoba memanggil model kuat, tetapi **terpental 5 kali berturut-turut**:
   - `seq 3284`: `nine-router/zai-org/glm-5.3-flash` → ditolak (kurang prefix `hive/`).
   - `seq 3302`: `nine-router/claude-sonnet-5-5` → ditolak (`not allowed`, kurang `provider` & prefix `ag/`).
   - `seq 3311`: `nine-router/gemini-4-argon` → ditolak (`not allowed`, kurang prefix `ag/`).
   - `seq 3329`: `gemini-3.8-flash` → ditolak (`provider and model must be supplied together`).
   - `seq 3347`: `nine-router/gemini-3.8-flash` → ditolak (kurang prefix `ag/`).
   - `seq 3351`: Akhirnya `deepseek-1017` **menyerah** dan kembali ke `hive/zai-org/glm-5.3-flash` — yang melakukan *static code review* tanpa menyalakan browser (`seq 3924`: *"No browser session was run"*)!
   Padahal di tabel resource Anda, **`ag/claude-sonnet-4-6` punya kuota "banyak"** dan sudah tertulis di `cordis.patch.yml:213`, namun **lupa dimasukkan ke `allowedModels` (`cordis.patch.yml:269-293`)** sehingga terkunci rapat dari seluruh subagent!

3. **Monolit Konteks 799.788 Token & Sindrom Ketik `"Lanjut"` 12 Kali (`M1` *Context Rot* + `MAST FM-3.1`)**
   Karena `delegation-only` mati secara default dan tidak ada aturan *Fresh Subagent per Vertical Slice*, `deepseek-1017` memborong F0 sampai F6 sendirian di satu sesi induk (`8b60269c`, 1.125 step). Begitu konteks melewati 150k–800k token dan mengalami 13× compaction:
   - Agen berkali-kali terkena `Error: cannot modify "...": file has not been read` karena lupa isi konteks pasca-compaction.
   - Menulis komentar CSS pemisah 6 jam di `court-grid.tsx` tetapi **lupa me-render elemen JSX-nya** (`HANDOFF.md:228-231` — contoh klasik *Verification Theater* `MAST FM-3.3`).
   - Berhenti prematur di tengah pekerjaan sehingga Anda harus mengetik `"lanjut"` / `"continue"` **12 kali** (`8b60269c` + `ff8f54a7`), dan meninggalkan server background zombie hingga port `4451` bentrok (`Address already in use` di `seq 10166`) saat Anda mau demo.

4. **Buta Skill di Fase Awal → Lahirnya "AI Slop", Monogram Palsu `"TB"`, & Klaim Bohong**
   Di seluruh sesi pembangunan F0–F6 (`8b60269c`), **tidak satu pun skill desain, copywriting, security, atau git dipanggil**. Akibatnya:
   - **Visual AI Slop (`ADR-0006:14-26`)**: Abu dingin `#efebeb`, semua elemen berbobot visual sama, kontras status memakai opasitas yang gagal WCAG AA (4.41:1), dan memakai emoji sistem (`🔒 ◔ ▣ ✕ 📷`).
   - **Aset Asli Diabaikan**: 102 file aset (11,2 MB) termasuk logo resmi Jatinangor yang sudah diunduh di sesi REA dicuekin; agen mengarang kotak teks generik `"TB"`.
   - **Halusinasi Klaim Produk (`docs/plan/copy-audit.md:28-88`)**: Agen mengarang H1 *"Lapangan tennis, tanpa menunggu balasan chat"*, mengklaim *"Ketersediaan diperbarui langsung"* (faktual bohong: tidak ada realtime/polling!), serta mengarang *"Ruang ganti, kantin, parkir luas, lampu lapangan menyala"* tanpa satu pun sumber di PRD!
   - **Tanpa Git & Lolos 4 Celah Keamanan**: Proyek dibangun sampai F6 tanpa `git init` (`HANDOFF.md:32`) dan menyisakan bypass rate-limit via `x-forwarded-for` serta Turnstile *fail-open* (`HANDOFF.md:251-278`).

5. **Tabrakan Dua Skill UI & Path Rusak Saat Redesign (`ff8f54a7`)**
   Ketika Anda meminta perbaikan UI dengan `ui-ux-pro-max`, agen me-load `ui-ux-pro-max` (**28 KB**) sekaligus `better-ui` (**5,5 KB + 27,6 KB indeks**). Kedua `SKILL.md` tersebut merujuk ke path relatif OpenCode yang tidak ada di proyek biasa (`.opencode/skills/ui-ux-pro-max/scripts/search.py` dan `skills/better-ui/REFERENCE-INDEX.md`), menyuruh alur yang tumpang tindih, dan **tanpa bertanya ke Anda lebih dulu** malah membuat tabel 24 baris setinggi **1.148 px** (15 baris bertuliskan `"Tutup"`), chip filter jam yang mengganggu, serta legenda 7 butir (`docs/plan/grid-simplification.md:13-20`), sementara halaman `/admin/*` tertinggal memakai warna lama!

---

## 2. Pertanyaan 1: Benarkah Harus Pakai Model Frontier sebagai Orchestrator? Dan Bagaimana Memaksimalkan 34 Model Kita Jika Main Model Tetap `deepseek-1017`?

### 2.1 Apa Kata Penelitian (`R1`, `M3`, `X2`)?

`[READ]` Hasil penelitian di `new/R1-orchestrating-mahal-vs-murah.md` sangat jelas dan memiliki **dua sisi yang tidak boleh dibaca setengah-setengah**:

1. **Sisi Teori Kualitas (BENAR — *Judgment* Wajib Kelas Frontier):**
   - **MinionS (arXiv:2502.15964, `R1:133-145`)**: Ketika model frontier memimpin dekomposisi tugas dan model murah mengeksekusi potongan kecil secara paralel, biaya turun **5,7×** dengan kualitas terjaga di **97,9%**. Sebaliknya, ketika model kecil disuruh mencerna konteks besar sendiri lalu bertanya ke frontier, kualitas anjlok ke **87%**.
   - **COPE (arXiv:2506.11578, `R1:147-156`)**: Membuktikan secara langsung bahwa **perencana (planner) yang lebih kuat meningkatkan hasil eksekutor yang lebih kecil**, sedangkan perencana kecil justru menurunkan kualitas eksekutor besar.
   - **Writer Agent Harness (arXiv:2607.06906, `R1:157-178`)**: Kualitas akhir berkorelasi **r = 0,99** dengan kapabilitas model. Harness yang bagus memangkas biaya 41%, tetapi **tidak bisa menyulap judgment desain/arsitektur model flash menjadi setara Claude Opus/Sonnet**.
   - **LLMRouterBench (ACL 2026, arXiv:2601.07206, `R1:42-49`)**: Router otomatis pra-panggilan gagal mengalahkan baseline sederhana; pola yang menang konsisten adalah **Orchestrator-Executor + Deterministic Gate**.

2. **Sisi Antitesis Biaya & Kuota (*The Foreman Problem*, `R1:237-255`):**
   - Pada studi kasus sesi 50 jam senilai $220, **orkestrator frontier menghabiskan $120 (55% total biaya) hanya untuk 13,4% turn koordinasi** (*"The foreman cost more than the crew"*).
   - Di setup Anda, kuota `ag/claude-opus-5-5*` adalah **sedikit** dan `ag/claude-sonnet-5-5*` adalah **medium**. Jika Anda menjadikan Sonnet 5.5 atau Opus 5.5 sebagai *main model* sesi interaktif yang menelan ratusan tool call `bash`/`read`/`edit`, kuota Anda akan ludes hanya untuk mengurus lalu lintas file!

### 2.2 Verdict & Arsitektur Terbaik untuk Constraint Anda (`Main Model = hive/deepseek-ai/deepseek-v4.1-flash-1017`)

> **VERDICT: SAYA MENDUKUNG PENUH `hive/deepseek-ai/deepseek-v4.1-flash-1017` TETAP MENJADI MAIN MODEL**, **DENGAN SYARAT** kita mengubah perannya dari *"Solo Everything-Builder"* menjadi **"Fast Session Conductor & Primary Builder"** yang **wajib meminjam Otak Frontier (`Architect` & `Product Gatekeeper`) pada 2 titik krusial!**

Mengapa ini berhasil secara ilmiah (memenuhi COPE & MinionS sekaligus menghindari *Foreman Tax*):
- `deepseek-v4.1-flash-1017` adalah satu-satunya model di mesin Anda yang mendukung `reasoning_effort` (`low`/`medium`/`high` terverifikasi), berkonteks 1M token, output 128k, kuota **banyak**, dan menikmati penghematan KV cache **94,5%** (`P1:45`). Ia **sangat bagus** dalam koding TypeScript/SQL/Next.js, menjalankan `bash`, dan menjaga state sesi — **selama spesifikasi arsitektur, token UI, dan review akhirnya dikunci oleh model Frontier!**
- Di DSH, subagent memiliki sesi & KV cache terisolasi (`F_subagent_cache_isolated`, `R1:320`, terbukti `P1` §2.1: cache break karena ganti model hanya 1 dari 71!). Artinya, `deepseek-1017` memanggil `ag/claude-sonnet-4-6` atau `ag/gemini-4-argon-high` sebagai subagent **TIDAK merusak cache sesi utama sama sekali!**

### 2.3 Peta Alokasi Optimal 34 Model Resource Anda (DSH v4 Roster)

Perhatikan temuan paling berharga dari tabel resource Anda: **`ag/claude-sonnet-4-6` (Ag Non-Pro) berkuota BANYAK**, **`ag/gemini-4-argon-high/medium` berkuota MEDIUM-BANYAK**, dan **`ag/gemini-3.8-flash*` berkuota SANGAT BANYAK**! Selama ini ketiganya hampir tidak terpakai (bahkan `claude-sonnet-4-6` dan varian `-high` belum masuk `allowedModels`!).

Berikut pembagian peran presisi untuk ke-34 model Anda:

| Tier & Peran | Model Utama (Primary) | Fallback 1 (Kuota/429) | Fallback 2 | Kapan Dipakai oleh Main Model (`deepseek-1017`) |
|---|---|---|---|---|
| **T0 — Main Session Conductor & Fast Coding** | `#1 hive/deepseek-ai/deepseek-v4.1-flash-1017` *(banyak, effort low/med/high)* | `#3 ag/gemini-3.8-flash-high` *(sangat banyak)* | `#27 oc/deepseek-v4.1-flash-free` *(unlimited)* | Model utama TUI Anda. Menerima prompt, menjalankan *Readiness Grill*, mengatur `todo_write`, koding langsung untuk slice kecil (<40 step), atau spawn **Fresh Slice Worker** (`#1`) untuk tiap slice F0..Fn agar konteks induk tidak pernah tembus >120k token. |
| **T1 — Bulk Reader, Web/REA Discovery, Multimodal Vision, & SVG Author** | `#4 ag/gemini-3.8-flash-high` / `#3 ag/gemini-3.8-flash` *(sangat banyak)* | `#7 ag/gemini-3.7-flash-high` *(sangat banyak)* | `#29 oc/mimo-v2.6-flash-free` *(unlimited)* | (1) Baca banyak file/dokumen & REA website, (2) **Generate custom SVG icons, ilustrasi vektor, & diagram bersih**, (3) **Visual Browser QA** (inspeksi screenshot Puppeteer desktop 1440px + mobile 390px). Varian `#5-#12` (`3.8/3.7/3.6-med/low`) disiapkan sebagai cadangan rotasi jika rate-limit. |
| **T2 — System & Spec Architect ("Otak Perencana" COPE)** | `#13 ag/gemini-4-argon-high` *(medium-banyak)* | `#24 ag/claude-sonnet-4-6` *(banyak!)* | `#14 ag/gemini-4-argon-medium` *(medium-banyak)* | **1× di awal proyek/fitur substansial** (setelah `/grill-me` terkunci): menyusun/memvalidasi Arsitektur Modul Dalam (*Deep Modules & Seams*), Kontrak DB/API, dan struktur *Vertical Slices* sebelum `deepseek-1017` menulis kode. |
| **T3 — Routine Logic, SQL, & Test Adversarial Reviewer** | `#28 oc/glm-5.3-flash-free` *(unlimited)* | `#2 hive/zai-org/glm-5.3-flash` *(banyak)* | `#4 ag/gemini-3.8-flash-high` *(sangat banyak)* | Review cepat lintas-keluarga di akhir setiap slice backend/DB/unit-test (mencari race condition, edge case, SQL bug — peran yang terbukti bagus di `tennis-book` `2e47ba04` & `8c763426`). |
| **T4 — Product, UI/UX Taste, Copywriting, & Code Gatekeeper (Kunci Setara Claude Code Pro!)** | **`#24 ag/claude-sonnet-4-6`** *(Ag Non-Pro — kuota **BANYAK**!)* | `#17 ag/claude-sonnet-5-5-high` / `#16 ag/claude-sonnet-5-5` *(medium)* | `#26 zd/claude-sonnet-5-5` *(medium-sedikit)* | **WAJIB 1× konsolidasi untuk setiap pekerjaan UI/UX, Frontend, Copywriting publik, & Pre-Ship Gate!** Keluarga Claude jauh lebih peka menangkap *AI slop*, hierarki tipografi/warna, *microcopy* lebay/halu, dan *subtle state bugs*. Karena `#24` kuotanya **banyak**, jadikan `#24` pekerja keras gate kualitas produk harian, dan hemat `#16-#19` (`sonnet-5-5*`) khusus eskalasi bug/security sulit! |
| **T5 — Final Supreme Authority (Jatah Ketat)** | `#21 ag/claude-opus-5-5-high` / `#20 ag/claude-opus-5-5` *(sedikit)* | `#25 ag/claude-opus-4-6-thinking` *(sedikit)* | `#17 ag/claude-sonnet-5-5-high` *(DEGRADED gate)* | **Maksimal 1 panggilan di akhir rilis besar** (sebelum deploy produksi), audit keamanan kritis (auth/payment/RLS), atau adjudikasi saat `claude-sonnet-4-6` dan `gemini-4-argon-high` berbeda pendapat. Dilarang keras untuk ping/test/baca rutin. |
| **T6 — Free Volume & Boilerplate Pool (`oc/*`)** | `#30 oc/muse-spark-1.3-contributor-free`, `#29 oc/mimo-v2.6-flash-free` *(unlimited)* | `#31 muse-spark-1.2`, `#32 nemotron-3.5-lightning-free`, `#33 union-alpha`, `#34 jev-1.13-free` | Fallback instan 1× ke `#1` atau `#3` jika HTTP 429 | Eksplorasi paralel murah, generasi fixture/seed data, skrip migrasi mekanis yang punya *oracle deterministik* (`pnpm test`). |

---

## 3. Pertanyaan 2: Protokol Terpadu Skills (Matt Pocock + Superpowers + UI/UX Pro Max + Better-UI) Tanpa Tabrakan & Tanpa Kerja Dua Kali

### 3.1 Temuan Riset: Mengapa Menumpuk Banyak Skill Mentah Justru Berbahaya?

Berdasarkan `M1` (*Context Window Problem*), `V1` (*Daisy Hollman — Anthropic*), dan audit `PKT-2` atas 21 skill di `~/.agents/skills/`:
1. **Beban Konteks Masif**: Total 21 `SKILL.md` Anda saat ini mencapai **241.118 byte (~60.280 token)**. Katalog ringkasnya saja disuntikkan **2.030 kali** ke `user/message` (`V1:63`), ditambah `~/.dsh/AGENTS.md` sebesar **14,4 KB**.
2. **5 Skill Matt Pocock Sebenarnya SUDAH Terpasang**: Audit `PKT-2` membuktikan bahwa `codebase-design`, `domain-modeling`, `tdd`, `diagnosing-bugs`, dan `git-workflow` di `~/.agents/skills/` Anda **adalah koleksi resmi `mattpocock/skills`**! Yang belum ada dari Matt Pocock hanyalah alur hulu: **`/grill-me`** (wawancara pohon keputusan), **`write-a-prd`**, dan **`prd-to-plan`** (*vertical slices / tracer bullets*).
3. **Overlap 70% antara Superpowers, Matt Pocock, Karpathy, & Quality-Orchestration**:
   - *Superpowers* (`brainstorming` → `writing-plans` → `subagent-driven-development` → `test-driven-development` → `verification-before-completion`) dan *Matt Pocock* (`/grill-me` → `write-a-prd` → `prd-to-plan` → `codebase-design` → `tdd`) menyuruh **hal yang sama dengan nama berbeda**.
   - Jika dipasang mentah berdampingan, agen mengalami *Design Ceremony Paralysis* (menulis 3 versi plan dan 2 versi kontrak seam sebelum menulis 1 baris kode).
   - Demikian pula `better-ui` dan `ui-ux-pro-max` memiliki deskripsi pemicu yang **identik** (`better-ui:3` vs `ui-ux-pro-max:3`), sehingga di sesi `tennis-book` `ff8f54a7` keduanya dimuat bersamaan (~33 KB instruksi + path rusak `.opencode/skills/...`).

### 3.2 Verdict & Matriks Distilasi: Ambil Inti Emasnya, Lebur Jadi Satu Protokol!

> **VERDICT: SANGAT DISARANKAN untuk menyatukannya menjadi SATU Protokol Induk (`ship-protocol`) + Domain Playbook Tunggal per Bidang (Tanpa Duplikat). DILARANG menginstal belasan skill mentah yang overlap.**

Berikut matriks pemilahan **Apa yang Diambil vs Apa yang Dibuang/Dilebur** agar **nol kerja dua kali**:

| Sumber Skill / Framework | Poin Emas yang WAJIB Diambil ke Protokol Kita | Bagian Overlap / Berbahaya yang DIBUANG |
|---|---|---|
| **Matt Pocock (`mattpocock/skills`)** | 1. **`/grill-me` Decision-Tree Interview**: Telusuri cabang asumsi satu putaran padat sampai *shared understanding* tercapai.<br>2. **Vertical Slices (*Tracer Bullets*)**: Pecah fitur secara vertikal menembus DB → API → UI → E2E Test (seperti F0..F6), bukan horizontal layer.<br>3. **Deep Modules & Seam-Only TDD** (`codebase-design` + `tdd`): Modul ber-interface sempit, tes hanya di *public seam*, dilarang mock internal. | Buang keharusan membuat dokumen PRD terpisah + Plan terpisah + Design-It-Twice terpisah untuk fitur menengah; satukan dalam **1 berkas `docs/spec/ACTIVE-SPEC.md`**. |
| **Superpowers (`obra/superpowers`)** | 1. **Hard Pre-Implementation Gate**: *Zero production code (`src/`/`app/`) sebelum Spec & Readiness Gate dikunci.*<br>2. **Fresh Subagent per Slice**: Tiap slice besar dikerjakan worker segar (`deepseek-1017`) agar konteks induk tidak membusuk seperti 800k token di `tennis-book`.<br>3. **Two-Stage Review**: Tahap 1 = Spec & Deterministic Oracle (`typecheck/test/e2e`); Tahap 2 = Cross-Family Quality/UI Review (`claude-sonnet-4-6` / `glm-5.3`).<br>4. **Iron Law Verification-Before-Completion**: Dilarang klaim "selesai/PASS" tanpa menjalankan command & browser check segar di step terakhir. | Buang ceremony git-worktree paksa untuk perubahan kecil, dan buang duplikasi TDD/debugging karena sudah diwakili `tdd` & `diagnosing-bugs` Matt Pocock. |
| **`ui-ux-pro-max` + `better-ui` + Pelajaran `ADR-0006`** | **LEBUR JADI SATU ENTRYPOINT UI (`ui-craft`):**<br>1. Perbaiki semua path CLI ke path absolut `/home/rafif/.agents/skills/ui-ux-pro-max/scripts/search.py` & `/home/rafif/.agents/skills/better-ui/REFERENCE-INDEX.md`.<br>2. Pilih 2 referensi nyata dari `REFERENCE-INDEX.md` + 1× jalankan `search.py --design-system --persist` → hasilkan `design-system/<slug>/MASTER.md`.<br>3. **Aturan Anti-Slop `ADR-0006`**: Wajib pasangan eksplisit `surface + ink` terukur kontras WCAG AA (bukan opasitas!), wajib tipografi berkarakter (display + UI), **wajib pakai aset merek asli di repo** (dilarang keras bikin monogram teks `"TB"` palsu!), **wajib ikon SVG konsisten** (dilarang keras emoji `🔒 ◔ ▣`!), dan samakan token halaman publik + admin! | Set `disable-model-invocation: true` pada `ui-ux-pro-max` mentah (28 KB!) agar model **hanya me-load `ui-craft` (<5 KB)** yang memanggil CLI Python `ui-ux-pro-max` sesuai kebutuhan (*Hollman principle*: hemat ~6.000 token per sesi!). |
| **`humanizer` + Pelajaran `copy-audit.md`** | **Aturan Jujur Copywriting Produk (*Grounded Copy Rule*)**:<br>1. Setiap klaim angka/fitur/fasilitas di UI **wajib punya sumber di PRD/kode/data** (dilarang mengarang *"diperbarui langsung"* atau *"kantin/parkir luas"* dari foto!).<br>2. Larang framing pesaing imajiner (*"tanpa menunggu balasan chat"*) dan larang kata-kata klise AI (*seamless, elevate, unleash*). | Jangan me-load `humanizer/SKILL.md` penuh (**32,3 KB!**) saat ngoding fitur; cukup suntikkan 6 baris *Grounded Copy Checklist* ke `ui-craft` dan panggil `humanizer` penuh hanya untuk artikel/dokumen panjang. |
| **`quality-orchestration` + `karpathy-guidelines`** | 1. *Simplicity First & Surgical Changes* (jangan bikin fitur/chip/legenda spekulatif yang tidak diminta!).<br>2. Kontrak Delegasi 6-Field (`M3`: Tujuan, Batasan, Input, Output, Bukti, Batas Berhenti).<br>3. *Acceptance Ledger* jujur di akhir. | **HAPUS TOTAL** semua istilah OpenCode (`@consultant`, `@backup`, `opencode/*`, `task` tool) yang meracuni konteks DSH! |

### 3.3 Tabel Auto-Mapping: User Minta `A` → Otomatis Pakai Skill & Reviewer Apa?

Dengan `protocol-router.mjs` di hook `agent/pre-step`, agen tidak lagi "menebak" skill. Begitu Anda mengirim prompt, router mengklasifikasikan tugas dan mengunci matriks berikut secara otomatis:

| Kategori Permintaan User | Contoh Prompt Anda | Skill Wajib (Auto-Selected) | Model Eksekutor & Pembantu | Gate Verifikasi Wajib |
|---|---|---|---|---|
| **1. Fullstack Product / New App** | *"Buatkan web booking tennis Jatinangor"* | `ship-protocol` + `ui-craft` + `codebase-design` + `tdd` + `git-workflow` | Readiness Grill → Architect (`gemini-4-argon-high`) → Slice Builder (`deepseek-1017`) + SVG (`gemini-3.8-flash-high`) | `git init` + `typecheck/lint/test/e2e` + Browser 390/1440px + **Logic Gate (`glm-5.3`)** + **UI/Copy Gate (`claude-sonnet-4-6`)** |
| **2. UI Build / Redesign / Landing Page** | *"Perbaiki tampilan halaman booking biar nggak AI slop"* | `ship-protocol` (UI mode) + `ui-craft` | Readiness Grill → SVG/Vision (`gemini-3.8-flash-high`) → UI Builder (`deepseek-1017`) | Kontras WCAG AA script + Puppeteer screenshot 360/390/768/1440px + **Visual & Copy Gate (`claude-sonnet-4-6`)** |
| **3. Backend / DB / API Feature** | *"Tambah fitur blokir jadwal & export CSV"* | `ship-protocol` + `codebase-design` + `tdd` (+ `domain-modeling` jika ubah skema/istilah) | Builder (`deepseek-1017`) | Boundary & negative tests + race test + **Adversarial Review (`oc/glm-5.3-flash-free` / `hive/glm-5.3`)** |
| **4. Bugfix / Error / Lambat** | *"Kenapa API 500 waktu `next start`?"* | `diagnosing-bugs` + `tdd` *(tanpa `/grill-me`!)* | Investigator & Fixer (`deepseek-1017`) | Reproduksi merah dulu → fix → tes regresi hijau |
| **5. RAG / Search / AI Pipeline** | *"Bikin pipeline pencarian dokumen SOP"* | `rag-architect` + `tdd` | Architect (`gemini-4-argon-high`) → Builder (`deepseek-1017`) | Eval set retrieval + grounding check |
| **6. Pre-Deploy / Security Audit** | *"Cek apakah sudah aman untuk deploy ke Vercel/Cloud Run"* | `security-audit` + `handoff` | Scanner paralel (`gemini-3.8-flash`) + Reviewer (`claude-sonnet-4-6` / `claude-sonnet-5-5-high`) | Checklist OWASP/Auth/RateLimit/Env + `docker build` / prod build nyata |

---

## 4. Pertanyaan 3: Otomatisasi `/grill-me` & Pre-Execution Readiness Gate (Tema UI, Referensi, 3D vs 2D, Generate Aset SVG via Gemini)

### 4.1 Apakah Disarankan?

> **VERDICT: SANGAT DISARANKAN — bahkan ini adalah pembeda #1 antara agen yang menghasilkan "produk matang sekali jadi" vs agen yang menghasilkan "AI slop lalu bongkar ulang 600 step".**

Namun berdasarkan riset `karpathy-guidelines` (*"Ask once; trivial turn skips ceremony"*) dan `H1` (*S2 konteks tumbuh lambat*), wawancara pra-eksekusi **wajib dibatasi (Bounded 1-Round Readiness Gate)**:
- **JANGAN** tanya satu-satu sampai 10 bolak-balik chat! Gunakan tool native DSH **`ask_user_question`** yang mendukung **multi-pertanyaan dengan opsi klik `(Recommended)` dalam 1 layar sekaligus**!
- **JANGAN** tanya hal yang jawabannya sudah ada di dalam repo! Agen wajib melakukan **15-detik Repo & Asset Scan** lebih dulu (`ls assets/`, baca `PRD`, `HANDOFF.md`, `package.json`).

### 4.2 Apa Saja yang Wajib Ditanyakan Agen Sebelum Mengeksekusi Proyek/UI Baru?

Ketika `protocol-router.mjs` mendeteksi tugas **New Product / New UI / Redesign** dan menemukan parameter visual/aset belum dikunci, `deepseek-1017` **diblokir dari menulis ke `src/`** sebelum menjalankan **Readiness Gate (maks 4–5 kartu pertanyaan di `ask_user_question`)**:

1. **Arah Tema, Mood, & Kepadatan Layout (`Theme & Density`)**:
   - Agen menyodorkan 2–3 pilihan konkret yang cocok dengan domain produk (misal untuk resort tennis: *(A) Warm Resort Editorial — Ivory/Sand + Serif Display + Forest Green (Recommended)*, *(B) Crisp Athletic Minimalist*, *(C) Dark Club Luxury*), plus tanya kepadatan komponen: **Ringkas Mobile-First** (sembunyikan baris tutup otomatis) vs **Lengkap Semua Jam**.
2. **Referensi Desain & Pemanfaatan Aset Merek (`References & Brand Assets`)**:
   - Apakah ada URL kompetitor/inspirasi (jika ada → subagent `ag/gemini-3.8-flash` langsung melakukan REA cepat) atau folder `assets/` lokal yang wajib dipakai untuk logo/foto (sehingga **haram** membuat monogram palsu)?
3. **Strategi Visual: 2D Custom SVG (via Gemini) vs 3D (`Asset Generation Strategy`)**:
   - *Opsi 1 (Recommended untuk Web Transaksional Cepat)*: **Rich 2D Custom SVG Pack** — subagent `ag/gemini-3.8-flash-high` men-generate set ikon vektor konsisten, badge, pola latar halus, atau ilustrasi lapangan/diagram SVG ringan (0 dependensi berat, anti-emoji!).
   - *Opsi 2*: **Interactive 3D / WebGL** (Three.js / React Three Fiber / Spline — misal preview lapangan 3D interaktif) — hanya dipasang jika Anda memilih ini karena memerlukan konfirmasi instalasi paket 3D & anggaran performa mobile.
   - *Opsi 3*: **Minimal Clean UI** (hanya ikon fungsional standar + fotografi asli).
4. **Sumber Fakta Copywriting & Data Awal (`Copy & Data Truth`)**:
   - Konfirmasi apakah teks hanya boleh memakai fakta dari PRD/CSV yang ada, serta apakah kredensial/nomor WA/rekening memakai placeholder berlabel jelas dulu.

Begitu Anda mengklik jawaban (cukup 10 detik!), agen menyimpan keputusan itu ke `docs/spec/ACTIVE-SPEC.md` (dan `design-system/<slug>/MASTER.md`) — sehingga seluruh subagent worker & reviewer (`claude-sonnet-4-6`) memegang satu kontrak kebenaran yang sama!

---

## 5. Pertanyaan 4: Panduan Protokol Prompting (`/goal` vs Plan Mode vs `/ship`) & Mekanisme "Prompt Dikit → Otomatis Jadi Prompt Lengkap Sesuai Protokol"

### 5.1 Evaluasi Jujur Riset atas `/goal` vs Mode Lain (`D11`, `D13`, `S2`, `O2`, `R2`)

Banyak pengguna mengira memakai `/goal <ide singkat>` sejak awal akan membuat agen bekerja lebih pintar. **Data riset di mesin Anda membuktikan sebaliknya:**
- `[READ]` Di `O2` §3.1 & `P1` §4: `update_goal` gagal **88,1% (406 dari 461 panggilan)** dan pernah mengulang error yang sama **190 kali berturut-turut** (membakar 44,8% biaya sesi). `create_goal` gagal **41,9%** karena dipanggil dari tempat yang salah.
- `[READ]` Di `S2` §4 & `R2` §3.1: Loop otonom (`/goal` maupun `ralph`) **HANYA bekerja jika (1) objektif sudah 100% spesifik & tidak berubah (*immutable*), dan (2) ada *Oracle Deterministik* (`pnpm typecheck && pnpm test && pnpm e2e`)**. Jika Anda mengetik `/goal bikinin web booking tennis yang bagus`, agen akan melaju 20 ronde tanpa bertanya, menumpuk asumsi *AI slop* (*Cognitive Surrender*, `R2` §7), dan baru berhenti setelah semuanya telanjur salah arah!

### 5.2 Kapan Harus Pakai Apa? (Aturan Prompting Paling Efektif di DSH)

| Situasi Anda | Apa yang Anda Ketik (Cukup Singkat!) | Apa yang Terjadi di Balik Layar (Protokol DSH v4) |
|---|---|---|
| **1. Bikin Produk / Fitur / UI Baru dari Ide Singkat** *(90% pemakaian Anda)* | Cukup ketik biasa **ATAU** ketik:<br>`/ship bikinin sistem booking tennis buat jatinangorgolf.com, elegan & profesional` | **Auto Prompt-to-Spec Compiler menyala!**<br>1. Scan repo/URL<br>2. Ajukan 1× *Readiness & `/grill-me` Gate* (4–5 klik)<br>3. Susun `docs/spec/ACTIVE-SPEC.md` + panggil Architect (`gemini-4-argon-high` / `claude-sonnet-4-6`)<br>4. Eksekusi slice demi slice (worker `deepseek-1017` + SVG `gemini-3.8-flash-high`)<br>5. Jalankan tes + Browser QA + Gate `claude-sonnet-4-6` sampai tuntas! |
| **2. Ide Masih Mentah Banget, Mau Diskusi/Di-Grill Dulu Tanpa Ubah Kode** | `/grill aku mau bikin aplikasi X tapi bingung alur bayar & desainnya` *(atau nyalakan Plan Mode `Shift+Tab`)* | Agen masuk mode eksplorasi & wawancara pohon keputusan (`/grill-me` + opsi arsitektur) dan menghasilkan `docs/spec/ACTIVE-SPEC.md` tanpa menyentuh `src/` sedikit pun. |
| **3. Spesifikasi & Tes SUDAH Dikunci, Mau Ditinggal Jalan Otomatis Beronde-ronde** | `/goal Selesaikan slice S2 sampai S5 sesuai docs/spec/ACTIVE-SPEC.md hingga pnpm typecheck, pnpm test, dan pnpm e2e:booking lulus 100%` | **Inilah tempat `/goal` (dan nantinya `ralph`) bersinar!** Karena `ACTIVE-SPEC.md` sudah terkunci dan oracle `pnpm test && pnpm e2e` sudah deterministik + sudah dijaga `repeat-guard.mjs` (`P0`), loop otonom bisa menggiling beronde-ronde dengan aman tanpa *AI slop*! |
| **4. Fix Bug / Pertanyaan Cepat / Tweaking Kecil** | Ketik langsung kalimat pendek:<br>`benerin bug state tanggal nyangkut waktu ganti hari di CourtGrid` | Router mengenali `BUGFIX` → melewati `/grill-me` (0 basa-basi!), langsung pakai `diagnosing-bugs` + `tdd` (tes merah → fix surgical → tes hijau). |

### 5.3 Bagaimana Cara Kerja "Prompt Dikit → Langsung Jadi Prompt Lengkap Sesuai Protokol"?

Anda **tidak perlu lagi menulis prompt panjang berparagraf-paragraf**. Di Masterplan `X3`, kita membangun modul **`protocol-router.mjs`** di dalam plugin DSH Anda yang memanfaatkan event resmi `ctx.on('agent/pre-step')`:

```
Prompt Pendek Anda (1 kalimat, mis. 12 kata)
        │
        ▼
[Hook Native DSH: agent/pre-step] (0 ms, 0 token saat idle, 0% cache break S1!)
  ├─ Deteksi Intent (FULLSTACK / UI / BACKEND / BUGFIX / QA)
  ├─ Cek State Workspace (ada git? ada assets/? ada ACTIVE-SPEC.md? ada MASTER.md?)
  └─ Suntikkan "Compiled Protocol Envelope" di user-role suffix:
       1. Daftar eksak skill yang wajib dipakai (tanpa overlap)
       2. Kewajiban Stage 0: Repo Scan + 1-Round Readiness /grill-me (jika belum ada spec)
       3. Template Ekspansi ke `docs/spec/ACTIVE-SPEC.md` (Tujuan, UI/Aset, Anti-Halu Copy, Slices, Oracle)
       4. Rute Subagent Eksak (dengan prefix `nine-router` + `ag/`/`hive/`/`oc/` yang dijamin lolos allowlist!)
       5. Kewajiban Gate Akhir: Oracle Deterministik + Browser Check + `ag/claude-sonnet-4-6` Gatekeeper
        │
        ▼
[Stop Guard Native: agent/turn-stopping]
  └─ Mencegah `deepseek-1017` berhenti di tengah jalan ("lanjut" syndrome) selama masih ada slice/todo aktif & membersihkan background server zombie otomatis!
```

Dengan arsitektur ini:
1. **Anda cukup mengetik 1–2 kalimat** seperti biasa di Claude Code Pro.
2. **System prompt utama tetap beku 100%** (`S1 Prefix stabil` → penghematan KV cache **94,5%** tetap terjaga utuh!).
3. **`deepseek-v4.1-flash-1017` dipaksa bekerja disiplin di atas rel**: bertanya dulu hal krusial di depan (1× klik), meminjam kecerdasan desain & review `ag/claude-sonnet-4-6` + `ag/gemini-4-argon-high`, men-generate SVG bersih lewat `ag/gemini-3.8-flash-high`, memecah konteks agar tidak membusuk di 800k token, dan tidak berhenti sebelum semua gerbang hijau!

---

## 6. Rujukan Bukti Silang ke Korpus Riset

- **Definisi & 5 Sifat Terukur Harness (`S1`–`S5`)**: `new/H1-definisi-harness-bagus.md`, `new/SINTESIS.md`
- **Context Rot, Distraction, & Context Clash (-39%)**: `new/M1-context-window-problem.md`
- **Ekonomi Orkestrasi Frontier vs Worker (MinionS, COPE, Writer, Foreman Problem)**: `new/R1-orchestrating-mahal-vs-murah.md`, `new/M3-metode-orkestrasi.md`, `new/X2-orkestrasi-cakupan.md`
- **Hierarki Abstraksi Hollman (Hook > Subagent > Skill > AGENTS.md) & Dreaming Mukta**: `new/V1-adaptasi-video-llm-usage.md`
- **Arsitektur Internal DSH (Cordis, PromptAssembly, ToolGuard, Hooks, Loops)**: `new/D1` s/d `new/D13`, kode terverifikasi `dsh-hooks-claude-code` & `dsh-skill`
- **Data Audit & Rapor Kegagalan Tool di Mesin Ini**: `new/P1-pengukuran-nyata.md`, `new/P0-RENCANA-guard-anti-pengulangan.md`, `new/O1-audit-optimasi.md`, `new/O2-nilai-tool.md`
- **Urutan Fase Pendahulu**: `new/X1-urutan-eksekusi.md` (diperluas dan disatukan secara utuh ke dalam **`new/X3-MASTERPLAN-dsh-v4-deepseek1017.md`**)
