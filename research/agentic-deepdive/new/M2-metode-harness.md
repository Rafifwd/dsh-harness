# M2 — Metode Harness: 9 Keputusan Desain

> Modul 2 dari rencana v2. Ditulis 8 November 2026.
> Tujuan: memetakan keputusan yang **mahal kalau salah**, bukan mendaftar semua fitur.

---

## Cara membaca

Setiap keputusan punya format: **pilihan apa, bukti yang mendukung, bukti yang menentang, dan cara mengujinya.** Yang menentang wajib ada — kalau tidak ketemu, ditulis "tidak ditemukan".

---

## K1 — Loop dan terminasi

### Pilihan
- **A**: satu turn = satu panggilan model
- **B**: satu turn = N langkah (model → tool → model), berakhir saat "tidak ada yang terutang"
- **C**: loop dengan detektor eksplisit (pengulangan aksi, batas langkah)

### Bukti mendukung B
DeepSeek Harness mendefinisikan secara eksplisit: **step** = satu request model + tool yang dipanggilnya; **turn** = nol atau lebih step, "opens before its first input is claimed and closes once nothing is owed". `[READ]` (`raw/dsh/docs/architecture.md`)

OpenAI Codex mendeskripsikan hal sama: loop berlanjut sampai assistant mengirim pesan tanpa tool call. `[READ]`

### Bukti menentang detektor loop (C)
Codex **sengaja tidak memasang** loop detector bawaan, mengembalikan semua error tool sebagai string status. Sementara Cline/Qwen/OpenHands memasang detektor agresif. Tidak ada perbandingan terkontrol. `[VIA-PAKET-A]`

### Yang terukur
MAST: **step repetition 15,7%** dan **unaware of stopping conditions 12,4%** dari semua kegagalan multi-agen — dua mode teratas. `[READ]`

### Cara menguji
Hitung distribusi jumlah step per task. Kalau ada ekor panjang (p99 >> median), loop tidak punya terminasi yang baik.

### Rekomendasi
B dengan **budget eksplisit** (langkah + waktu + biaya) dan terminasi berbasis "tidak ada yang terutang". Detektor loop opsional, bukan pengganti budget.

---

## K2 — Skema tool

### Pilihan
- **A**: semua tool selalu terdaftar dengan skema lengkap
- **B**: tool dimuat on-demand (tool search / RAG atas tool)
- **C**: stub tetap + skema di-defer

### Bukti mendukung A
Manus: *"unless absolutely necessary, avoid dynamically adding or removing tools mid-iteration"* — definisi tool hidup di awal konteks, perubahan meng-invalidasi seluruh cache. `[READ]`

### Bukti mendukung C
Claude Code: *"we keep all tools in the request at all times... Instead of removing tools, we send lightweight stubs (just the tool name, with `defer_loading: true`)... This keeps the cached prefix stable because the same stubs are always present in the same order."* `[READ]`

### Bukti mendukung B
Anthropic code-execution-with-MCP: klaim penghematan **150.000 → 2.000 token (98,7%)**. `[READ]`

### Kontradiksi yang tidak terselesaikan
A dan B bertentangan langsung. C adalah jalan tengah **yang dipakai produksi** tapi tidak diformalkan di paper mana pun.

### Yang terukur
BFCL v3: **setiap** model lebih buruk dengan lebih dari satu tool. GeoEngine: Llama 3.1 8b gagal dengan 46 tool, berhasil dengan 19. `[READ]`

Perubahan tool list terjadi pada **0,5% turn** tapi menyumbang **19% dari semua re-read token**. `[READ]`

### Cara menguji
Ukur akurasi pemilihan tool pada 5 / 20 / 50 tool. Kalau turun tajam sebelum 20, itu batas Anda.

### Rekomendasi
C: stub tetap, urutan deterministik, skema di-defer.

---

## K3 — Pipeline eksekusi tool

### Pilihan
- **A**: satu tool per langkah, serial
- **B**: banyak tool paralel per langkah
- **C**: code-as-action (model menulis kode yang memanggil banyak tool)

### Bukti mendukung B
Anthropic multi-agent: paralelisasi tool *"cut research time by up to 90%"*. `[READ]`

### Bukti mendukung C
Anthropic: code execution memotong token 98,7% dan memungkinkan filter data sebelum masuk konteks. `[READ]`
smolagents (30k bintang): CodeAgent — aksi sebagai blok Python. `[VIA-PAKET-I]`

### Bukti menentang C
Code execution butuh sandbox. Tanpa sandbox, ini adalah eksekusi kode arbitrer. Dan hasil kode bisa gagal dengan cara yang tidak informatif untuk model.

### Bukti mendukung "error sebagai sinyal"
Manus: *"one of the most effective ways to improve agent behavior is deceptively simple: leave the wrong turns in the context."* `[READ]`

### Yang terukur
Codex 0.163: tool read-only independen berjalan paralel — *"adds tokens to the suffix without editing sent ones"*, yaitu bentuk yang benar untuk cache. `[VIA-LETORT]`

### Cara menguji
Ukur: (a) waktu per task dengan serial vs paralel, (b) akurasi saat tool gagal — apakah model pulih atau mengulang.

### Rekomendasi
B untuk tool baca, serial untuk tool tulis. Error **jangan** dibersihkan dari konteks.

---

## K4 — Pembentukan hasil tool

### Pilihan
- **A**: kembalikan penuh
- **B**: truncate dengan penanda
- **C**: ringkas dengan model
- **D**: simpan ke file, kembalikan referensi + offset

### Bukti mendukung D
Anthropic: agen memakai `head`/`tail` dan menyimpan hasil, *"without ever loading the full data objects into context"*. `[READ]`

Manus: *"Our compression strategies are always designed to be restorable... a web page can be dropped from the context as long as the URL is preserved."* `[READ]`

### Bukti menentang B
Truncation diam-diam berbahaya: model tidak tahu ada yang hilang. Harness yang memotong tanpa penanda menghasilkan "verification theater" — model memverifikasi sesuatu yang tidak lengkap.

### Bukti menentang D (sebagian)
Laporan praktisi: collapsing file history ke satu versi memotong cache hit ke **~50%**, sementara grep+offset mempertahankannya. `[VIA-LETORT]`

Neuralwatt mengukur satu kasus: omp mengganti file lama dengan `[Superseded by a newer read of this file]`, *"that one edit landed 62% of the way into the prompt, forcing a re-read of 5.846 of 15.520 tokens"* — **37,7% prompt dibaca ulang karena satu edit**. `[READ]`

### Cara menguji
Kirim file 10.000 baris. Cek: apakah model bisa menjawab pertanyaan tentang baris 9.000? Berapa token yang dipakai?

### Rekomendasi
D dengan **append-only**: jangan pernah mengganti hasil lama, tambahkan yang baru.

---

## K5 — Susunan prompt

### Pilihan
- **A**: satu blok statis
- **B**: seksi berurut dengan prioritas numerik
- **C**: seksi + injeksi runtime di akhir

### Bukti mendukung C
Tiga sumber independen, satu pola:

**Claude Code**: *"In Claude Code, we add a `<system-reminder>` tag in the next user message or tool result with the updated information for the model, which helps preserve the cache."* `[READ]`

**DeepSeek Harness**: *"Volatile facts such as working directory, sandbox and approval policy, and subagent depth are **not** in this prompt. They go into a separate user-role 'Current runtime context' snapshot."* `[READ]`

**Neuralwatt**: *"Keep the prompt prefix byte-stable... keep timestamps out of the system prompt."* `[READ]`

### Mekanisme DSH yang lebih halus
Metadata system prompt DSH menyatakan: *"dsh-system-prompt sorts registered sections by their SECTION_ORDERS position and joins non-empty ones with blank lines."* Urutan: identitas (-1000) → persona (0) → plan policy (500) → 11 seksi tool (1000–2800) → persona suffix (10200). `[READ]`

Dan runtime context punya penanda supersede: *"Current runtime context. This snapshot **supersedes** earlier runtime-context snapshots."* `[READ]`

### Bukti menentang C
Setiap injeksi runtime menambah token ke **suffix** yang tumbuh. Pada trajektori panjang, itu mempercepat pertumbuhan `g` (lihat M1 §6).

### Cara menguji
First-changed-byte diff pada 50 turn (M4 langkah 4).

### Rekomendasi
C, dengan **urutan numerik eksplisit** dan injeksi runtime di akhir.

---

## K6 — State: di mana riwayat hidup

### Pilihan
- **A**: riwayat = daftar pesan di memori
- **B**: riwayat = log peristiwa yang diproyeksikan
- **C**: riwayat = file yang bisa dibaca agen

### Bukti mendukung B
DSH: *"The session log is the source of the context the model sees. `deriveMessages()` projects model history from it."* Dan aturannya: **"Model-visible means logged"** — setiap request model harus bisa direkonstruksi dari log. `[READ]`

Konsekuensi: fork, resume, transcript, telemetri semua diturunkan dari log yang sama. `[READ]`

### Bukti mendukung C
Manus: *"we treat the file system as the ultimate context... unlimited in size, persistent by nature, and directly operable by the agent itself."* `[READ]`

### Bukti menentang A
Riwayat di memori hilang saat proses mati, tidak bisa diaudit, dan tidak bisa direproduksi.

### Cara menguji
Matikan proses di tengah turn. Setelah restart, apakah riwayat identik? Apakah request berikutnya byte-identik?

### Rekomendasi
B sebagai sumber kebenaran, C sebagai lapisan kerja agen.

---

## K7 — Verifikasi

### Pilihan
- **A**: model memverifikasi pekerjaannya sendiri
- **B**: sesi baru model yang sama
- **C**: model keluarga berbeda
- **D**: oracle deterministik (tes, compiler, linter)

### Bukti mendukung D
OpenAI harness engineering: linter dan CI memvalidasi knowledge base; *"when something failed, the fix was almost never 'try harder'"*. `[READ]`

### Bukti mendukung B — dan menentang C
Studi preregistered 183 sesi replay: review lintas-keluarga **gagal di 3 dari 4 checkpoint**. Kesimpulan penulis: *"the gain usually attributed to model diversity is mostly the gain of an independent second look, **which a fresh same-model session provides**."* `[READ]`

Hasil per checkpoint:
- RQ1 (dalam Run): Codex 1/6, fresh Claude 1/6; arah sebaliknya 0/3
- RQ4 (Spec review keluarga lain): **22 vs 23** dari 30 fitur — kehilangan tangkapan
- RQ3 (second look setelah review): **berhasil** — Codex 16, fresh Claude 19, bar 6

### Bukti menentang A
Paket A mencatat self-verification menurunkan deteksi cacat **−11,7%** `[VIA-PAKET-A, belum diverifikasi]`

### Yang terukur — verification theater
Pada sistem yang sama: **1.152 temuan review ditolak** dari 199 PR; hanya **12** dieskalasi ke manusia. Dan **209 architecture re-view menilai rencananya sendiri "Strong" 98% dari waktu**. `[READ]`

**Lever utamanya bukan menemukan temuan, tapi menindaklanjutinya.**

### Cara menguji
Ambil 20 task dengan bug yang sudah diketahui. Jalankan 4 varian (A/B/C/D). Hitung berapa yang tertangkap.

### Rekomendasi
D dulu (paling murah, paling andal). B sebagai lapis kedua. **C tidak didukung bukti.** Dan yang paling penting: **pastikan temuan ditindaklanjuti**, bukan hanya dilaporkan.

---

## K8 — Izin dan sandbox

### Pilihan
- **A**: prompt per aksi
- **B**: sandbox dengan batas tetap
- **C**: klasifikasi otomatis + eskalasi

### Bukti
Anthropic: *"effective sandboxing requires **both** filesystem and network isolation. Without network isolation, a compromised agent could exfiltrate sensitive files like SSH keys; without filesystem isolation, a compromised agent could easily escape the sandbox."* `[READ]`

Angka dampak: sandbox *"safely reduces permission prompts by **84%**"*. `[READ]`

### Bukti menentang A
*"approval fatigue, where users might not pay close attention to what they're approving, and in turn making development less safe."* `[READ]`

Dan di jalur otonom, tidak ada manusia untuk menjawab → prompt menjadi penghalang, bukan kontrol.

### Prinsip yang muncul berulang: fail-closed
Changelog harness: *"a permission step that denies when it cannot get an answer"*. `[VIA-LETORT]`

### Cara menguji
Jalankan task yang butuh menulis di luar workspace. Apakah diblokir, atau lolos?

### Rekomendasi
B + fail-closed. Jangan pernah default-allow untuk aksi yang tidak bisa dibatalkan.

---

## K9 — Delegasi ke subagen

### Pilihan
- **A**: tidak ada delegasi (single-threaded)
- **B**: subagen untuk investigasi, tanpa menulis
- **C**: subagen penuh dengan tulis paralel

### Bukti menentang C
Cognition: *"Actions carry implicit decisions, and conflicting decisions carry bad results."* Contoh: dua subagen membangun aset dengan gaya visual berbeda karena tidak saling melihat. `[READ]`

### Bukti mendukung B
Claude Code (per Juni 2025): subagen *"is usually only tasked with answering a question, not writing any code... the subagent lacks context from the main agent."* `[READ]`

Tapi per 2026, Claude Code punya fork subagent default-on — jadi posisinya berubah. `[VIA-LETORT]`

### Bukti kuantitatif
- Anthropic: multi-agent **+90,2%** vs single pada eval riset internal, **tapi 15x token** dan **tanpa menyamakan compute**. `[READ]`
- Kim et al. (260 konfigurasi): **+80,8%** pada Finance Agent, **−70,0%** pada PlanCraft. `[READ]`
- Tran & Kiela: dengan budget thinking **disamakan**, single-agent menyamai atau mengalahkan multi-agent. `[READ]`

### Yang terukur — amplifikasi error
Kim et al.: independent agents **17,2x**, decentralized 7,8x, hybrid 5,1x, centralized **4,4x**. `[VIA-TEKKI]`

### Cara menguji
Ambil task yang punya sub-bagian independen. Bandingkan: single vs 3 subagen, **dengan token budget sama**.

### Rekomendasi
B untuk investigasi. C hanya bila sub-bagian benar-benar independen **dan** ada oracle verifikasi.

---

## Ringkasan keputusan

| # | Keputusan | Rekomendasi | Kekuatan bukti |
|---|---|---|---|
| K1 | Loop & terminasi | turn multi-step + budget eksplisit | Kuat (MAST) |
| K2 | Skema tool | stub tetap + defer schema | Kuat (konvergensi 2 vendor) |
| K3 | Eksekusi tool | paralel untuk baca, serial untuk tulis | Sedang |
| K4 | Hasil tool | simpan + referensi, append-only | Kuat (Neuralwatt terukur) |
| K5 | Susunan prompt | seksi berurut + runtime di akhir | **Sangat kuat** (3 sumber independen) |
| K6 | State | log peristiwa sebagai sumber | Kuat (DSH) |
| K7 | Verifikasi | oracle deterministik dulu, sesi baru kedua | Kuat (183 sesi) |
| K8 | Izin | sandbox + fail-closed | Kuat |
| K9 | Delegasi | subagen investigasi saja | Sedang (ber Tentangan) |

---

## Anti-hipotesis terhadap modul ini

### Apakah "9 keputusan" ini lengkap?
**Bukan.** Ini yang muncul dari literatur yang kami baca. Ada kemungkinan keputusan penting yang tidak tercakup — misalnya penanganan gambar/multimodal, pemilihan model, atau caching semantik.

### Apakah rekomendasinya universal?
**Tidak.** K5 (susunan prompt) paling kuat karena tiga sumber independen. K3 dan K9 punya bukti ber Tentangan dan mungkin bergantung domain. K9 khususnya: bukti multi-agent sangat bergantung pada apakah task dapat diparalelkan.

### Apakah sumbernya cukup beragam?
**Tidak sepenuhnya.** K5 dan K6 banyak bersandar pada Anthropic dan DSH. K7 bersandar pada satu studi (Stephens) yang belum di-peer-review. Itu kelemahan nyata.

---

## Gap

1. **Tidak ada studi yang membandingkan K2 varian A/B/C secara terkontrol.** Konvergensi ke C adalah observasi industri, bukan eksperimen.
2. **K9 bukti ber Tentangan belum diselesaikan.** Yang ada: "tergantung task". Tidak ada prediktor yang bisa dipakai sebelum menjalankan.
3. **K7 bersandar satu studi.** Perlu replikasi independen.
4. **K3 code-as-action vs tool-call** tidak diuji pada task yang sama.

---

## Sumber

1. `raw/dsh/docs/architecture.md` — turn flow, session log, capability seams. `[READ]`
2. Claude Code — prompt caching is everything. `[READ]`
3. Manus — Context Engineering for AI Agents. `[READ]`
4. Anthropic — Effective context engineering, code execution with MCP, sandboxing. `[READ]`
5. Neuralwatt — Why harnesses matter. `[READ]`
6. Stephens — Fresh Eyes Beat a Second Family. `[READ]`
7. MAST — arXiv 2503.13657. `[READ]`
8. Kim et al. — arXiv 2512.08296. `[READ]`
9. Tran & Kiela — arXiv 2604.02460. `[READ]`
10. OpenAI — Harness engineering, Unrolling the Codex agent loop. `[READ]`
