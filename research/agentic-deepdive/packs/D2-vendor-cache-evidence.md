# Suplemen Paket D — Bukti dari vendor harness: Claude Code, dan gugatan akademik terhadap prefix matching

> Ditambahkan 7 November 2026 setelah verifikasi sumber. Melengkapi `D-cache-problem-harness.md`.

---

## 1. Claude Code: "Prompt caching is everything" (30 April 2026)

Sumber: https://claude.com/blog/lessons-from-building-claude-code-prompt-caching-is-everything — penulis Thariq Shihipar, Claude Code team. `[READ]`

**Ini adalah dokumen paling berharga di seluruh korpus** untuk topik cache problem, karena satu-satunya vendor harness frontier yang mempublikasikan prinsip desain cache-nya secara eksplisit, lengkap dengan fitur produk yang **didesain ulang** karena kendala cache.

### 1.1 Kalimat pembuka yang menetapkan bobot topik

> "At Claude Code, we build our entire harness around prompt caching. A high prompt cache hit rate decreases costs and helps us create more generous rate limits for our subscription plans, so we **we run alerts on our prompt cache hit rate and declare SEVs if they're too low**." `[READ]`

Ini mengonversi "cache problem" dari optimasi menjadi **SLO operasional**. Bandingkan dengan Letort yang mengusulkan hal yang sama dari sisi analis (lihat D §7.3) — di sini vendor sudah melakukannya.

### 1.2 Urutan prompt yang mereka pakai (Fig A)

Empat lapis, dari paling statis ke paling dinamis:

1. **Static system prompt + Tools** → cache global
2. **CLAUDE.md** → cache per-proyek
3. **Session context** (env, MCP, output style) → cache per-sesi
4. **Conversation messages** → tumbuh tiap turn

Tujuan: memaksimalkan berapa banyak sesi berbagi cache hit. `[READ]`

Ini adalah **resep konkret** yang bisa disalin. Perhatikan bahwa ia menempatkan *session context* — yang di banyak harness lain ditaruh di system prompt — pada lapis ketiga, dan menaruh memori proyek (CLAUDE.md) di lapis kedua, supaya sesi berbeda dalam proyek yang sama tetap berbagi prefix.

### 1.3 Cara mereka merusaknya (pengakuan sendiri)

> "But this approach can be surprisingly fragile. We've broken this ordering before for a variety of reasons, including: putting an in-depth timestamp in the static system prompt, shuffling tool order definitions non-deterministically, and updating parameters of tools (e.g., what agents the Agent tool can call)." `[READ]`

Tiga penyebab, semuanya sudah tercantum di taksonomi D §4.1 (baris 1, 4, dan varian baris 6). Nilai tambahnya: **vendor frontier pun pernah melakukannya**, dan mereka menyebutnya sebagai kelas bug yang berulang, bukan insiden sekali.

### 1.4 Prinsip "Use messages for updates"

Ketika informasi di prompt menjadi basi (waktu berubah, user mengubah file), solusinya **bukan** memperbarui prompt, tapi menyuntikkan lewat pesan:

> "In Claude Code, we add a `<system-reminder>` tag in the next user message or tool result with the updated information for the model, which helps preserve the cache." `[READ]`

Ini adalah pola umum yang bisa dipakai harness mana pun: **perubahan state → tool result / user message, bukan edit system prompt.** Konsekuensi desain: harness harus punya kanal "injeksi kontekstual di suffix", dan itu harus menjadi default, bukan pengecualian.

### 1.5 "Don't change models mid-session" — aritmetika yang berlawanan intuisi

> "if you're 100k tokens into a conversation with Opus and want to ask a question that is fairly easy to answer, it would actually be **more expensive to switch to Haiku than to have Opus answer**, because we would need to rebuild the prompt cache for Haiku." `[READ]`

Solusi mereka: **subagent**. Deploy subagent yang meminta model mahal menyiapkan "hand-off" message, lalu model lain melanjutkan. Contoh konkret: Explore agents Claude Code memakai Haiku, dijalankan sebagai subagent dari parent Opus. `[READ]`

**Implikasi langsung untuk orkestrasi multi-model/cascade** (lihat paket G): model routing hemat biaya (RouteLLM, FrugalGPT, cascade) **bentrok langsung dengan prompt caching**. Routing yang memindahkan sesi panjang ke model lebih murah bisa lebih mahal daripada tetap di model mahal, karena cache harus dibangun ulang. Ini adalah temuan yang jarang dibahas di literatur routing.

### 1.6 "Never add or remove tools mid-session" — dan desain ulang Plan Mode

> "Changing the tool set in the middle of a conversation is one of the most common ways people break prompt caching... because tools are part of the cached prefix, adding or removing a tool invalidates the cache for the entire conversation." `[READ]`

Cara intuitif membangun Plan Mode: saat user masuk plan mode, tukar tool set menjadi hanya read-only. **Itu akan memutus cache.** Yang mereka lakukan:

> "we keep *all* tools in the request at all times and use `EnterPlanMode` and `ExitPlanMode` as tools themselves... The tool definitions never change." `[READ]`

Bonus yang mereka sebutkan: karena `EnterPlanMode` adalah tool yang bisa dipanggil model sendiri, agen bisa masuk plan mode secara otonom tanpa cache break. `[READ]`

**Ini konfirmasi independen atas doktrin Manus "Mask, Don't Remove"** — dua perusahaan berbeda, dua tahun berbeda, kesimpulan sama, mekanisme berbeda (Manus: logit masking; Anthropic: state transition as tool + `defer_loading`).

### 1.7 Tool search sebagai "defer", bukan "remove"

> "Our solution: `defer_loading`. Instead of removing tools, we send lightweight stubs (just the tool name, with `defer_loading: true`) that the model can 'discover' via tool search when needed. The full tool schemas are only loaded when the model selects them. This keeps the cached prefix stable because the same stubs are always present in the same order." `[READ]`

**Ini menyelesaikan kontradiksi K3 di paket D** (§9, "Dynamic tool loading: hemat konteks vs bunuh cache"): jawabannya bukan memilih salah satu, tapi **memuat stub secara tetap dan men-defer isi schema ke suffix**. Dengan kata lain: tool search kompatibel dengan cache **jika** daftar stub deterministik dan stub selalu ada.

> Status: ini adalah **jawaban yang saya temukan di sumber primer**, bukan sintesis bebas. Kontradiksi K3 di paket D kini bisa ditandai "RESOLVED-BY-VENDOR (Anthropic)" dengan mekanisme `defer_loading`.

### 1.8 Compaction: cost trap dan "cache-safe forking"

Ini bagian paling penting secara teknis. `[READ]`

**Jebakan biaya:** Cara paling sederhana meng-compact adalah panggilan API terpisah dengan system prompt sendiri ("summarize this") dan tanpa tool. Tapi prompt caching hanya berlaku bila prefix cocok byte-per-byte **dari awal**. Percakapan utama ter-cache di bawah system prompt dan tool set tertentu; panggilan summarisasi memakai system prompt berbeda dan tanpa tool → prefix divergen **pada token pertama** → tidak ada cache yang berlaku. Akibatnya: **membayar tarif input uncached penuh untuk seluruh percakapan yang dikirim**, dan semakin panjang percakapan (yakni semakin butuh compaction), semakin mahal panggilan itu. `[READ]`

**Solusinya (cache-safe forking):** gunakan system prompt, user context, system context, dan definisi tool yang **persis sama** dengan percakapan induk; tambahkan pesan percakapan induk di depan; lalu **append prompt compaction sebagai pesan user baru di akhir**. `[READ]`

Lalu di Fig B: percakapan di-fork, summarisasi memakai prefix yang sama → cache hit **seharga sepersepuluh**, menambahkan "Summarize this conversation", mengembalikan ringkasan ~20K token; sesudahnya: system+tools, `compact_boundary`, ringkasan, file dan konteks yang dipasang ulang, lalu ruang untuk percakapan baru. `[READ]`

Ini **menjawab kontradiksi K4 di paket D** (threshold token vs timer TTL) sebagian: yang lebih penting dari *kapan* compact adalah *bagaimana* compact dipanggil. Fork cache-safe membuat compaction hampir gratis dari sisi prefix; timer (idle compaction 54 menit) mengatasi masalah TTL kedaluwarsa.

### 1.9 Lima pelajaran yang mereka rumuskan sendiri

1. Prompt caching adalah prefix match. Perubahan apa pun di prefix meng-invalidasi semua sesudahnya. **Rancang seluruh sistem di sekitar kendala ini.**
2. Gunakan pesan, bukan perubahan system prompt.
3. Jangan mengubah tool atau model di tengah percakapan. Gunakan tool untuk transisi state; defer tool loading alih-alih menghapus.
4. **Pantau cache hit rate seperti memantau uptime.** Alert pada cache break dan perlakukan sebagai insiden. Beberapa poin persen cache miss rate bisa dramatis memengaruhi biaya dan latensi.
5. Operasi fork harus berbagi prefix induk.

Sumber: https://claude.com/blog/lessons-from-building-claude-code-prompt-caching-is-everything `[READ]`

---

## 2. Gugatan akademik: "Cache Engineering for Agents" (arXiv 2610.28577, 20 Okt 2026)

Sumber: https://arxiv.org/abs/2610.28577 — Tianyu Fu et al., THU-NICS. Kode: https://github.com/thu-nics/AKV `[READ]` (abstrak)

### 2.1 Klaim yang menggugat asumsi dasar

> "We formalize these cache operations and identify **history dependence** as a serving challenge: **identical token sequences can yield different cache states under different cache operation sequences, making prefix matching insufficient for correct cache reuse**." `[READ]`

Ini penting dan harus dicatat sebagai **pengecualian terhadap seluruh doktrin prefix-matching** yang dibangun di paket C dan D:

- Seluruh doktrin "prefix byte-stabil = cache hit" mengasumsikan bahwa **token sequence menentukan cache state secara unik**.
- Paper ini menyatakan bahwa bila harness melakukan **operasi cache** (drop, repos), dua trajectory dengan token identik bisa punya cache state berbeda.
- Konsekuensinya: prefix matching saja **tidak cukup untuk reuse yang benar**; server harus mengelola stateful cache reuse, eviction, dan restoration secara internal.

### 2.2 Mekanisme yang diusulkan

Alih-alih memangkas atau meringkas riwayat (yang menghancurkan prefix), agen diberi operasi langsung pada KV cache aktif:

- **`drop`** — mengecualikan cache terpilih dari attention mendatang, **tanpa** memodifikasi trajectory dan **tanpa** re-prefill konteks yang dipertahankan.
- **`repos`** — menyesuaikan position encoding key yang dipertahankan.

Ini adalah jalan ketiga yang tidak ada di taksonomi D: bukan "compaction" (tulis ulang riwayat) dan bukan "biarkan semua" (context rot), melainkan **mengedit cache, bukan teks**.

### 2.3 Angka

Dibandingkan summarization yang dipicu threshold (yakni praktik standar hari ini):

| Metrik | Hasil |
|---|---|
| Skor benchmark rata-rata | **+1,7 poin** |
| Biaya rata-rata | **−27,7%** |
| Output throughput (dengan AKV engine) | hingga **1,2x** |
| P95 latency | **1,5x speedup** |
| Kebijakan cache hasil recursive self-improvement | **−7,1%** biaya vs desain ahli |

Kebijakan yang paling berhasil dalam eksperimen mereka: **tool-response rolling-drop**. `[READ]`

### 2.4 Sikap yang benar terhadap klaim ini

Catat sebagai **klaim satu paper, belum direplikasi** `[VERIFY-PENDING]`. Tapi relevansinya tinggi karena:

1. Ia menawarkan mekanisme yang secara eksplisit menyelesaikan trade-off di D §6.1 (compaction memutus cache vs tidak compact = context rot).
2. Ia menyiratkan bahwa API provider saat ini (yang hanya punya prefix matching) **tidak bisa mengekspresikan** operasi yang dibutuhkan harness jangka panjang.
3. Ia konsisten dengan arah Claude Code compaction (mempertahankan prefix) — hanya lebih radikal: mempertahankan prefix sambil membuang isi cache.

---

## 3. Revisi status kontradiksi di paket D

| Kode | Kontradiksi | Status setelah bukti baru |
|---|---|---|
| **K3** | Dynamic tool loading: hemat konteks vs bunuh cache | **Sebagian terjawab vendor.** Anthropic: `defer_loading` + stub tetap dalam urutan tetap → tool search kompatibel cache. Manus: masking. Dua mekanisme, satu prinsip: **jangan ubah daftar, ubah yang terlihat.** |
| **K4** | Compaction: threshold token vs timer TTL | **Sebagian terjawab.** Lebih penting *bagaimana* compact dipanggil (fork cache-safe, prefix identik) daripada *kapan*. Timer (idle 54 menit) mengatasi TTL; threshold mengatasi window. Keduanya dipakai bersama oleh Claude Code. |
| **K1** | Cache masalah provider vs harness | **Menguat ke sisi harness.** Claude Code: "we build our entire harness around prompt caching" + SEV saat hit rate turun. |
| **K5** | Apakah cache-stability membatasi kemampuan produk | **Bukti baru: ya, tapi bisa didesain ulang.** Plan Mode diubah desainnya (state transition as tool) supaya cache tetap utuh — dan hasilnya justru *lebih baik* karena model bisa masuk plan mode otonom. |
| **K6** | Caching sebagian lebih berbahaya | **Tidak berubah.** Tidak ada sumber baru yang membahas ini. |
| **K2** | Apakah hit rate metrik layak | **Menguat ke "ya".** Claude Code menjadikannya SLO dengan alert SEV. Tapi kritik HN (pakai cost model + benchmark task) belum dibantah secara langsung. |

---

## 4. Temuan tambahan: "Context Language Models" (arXiv 2609.37725)

Dikonfirmasi eksis. Judul aslinya "Context Language Models", bukan "suffix cache". `[READ]` (abstrak)

Relevan karena menggeser pengelolaan konteks **dari harness ke model**:

- Memperlakukan context sebagai **file** yang boleh diubah model tanpa batasan → model belajar apa yang penting dipertahankan.
- Zero-shot dengan model yang ada: **+11,4% akurasi dengan −21,5% FLOPs** pada BrowseComp-Plus; **+5% skor dengan −59% FLOPs** pada EdgeBench 12 jam; **+65% perbaikan** pada task agent-swarm multi-repo 24 jam dengan compute sama.
- Co-design **Suffix Cache Reuse** untuk serving CLM: **−35% compute server-side** relatif terhadap SGLang standar pada performa setara.

**Implikasi untuk tesis "harness vs model":** bila model bisa mengelola konteksnya sendiri, sebagian pekerjaan context engineering pindah ke dalam model — dan cache menjadi soal *suffix* (pertumbuhan di ujung), bukan *prefix* (yang tak tersentuh). Ini adalah data point untuk kubu "model akan menelan harness" yang tercatat di paket A §7.2.

---

## 5. Sumber suplemen

1. Thariq Shihipar (Claude Code) — "Lessons from building Claude Code: Prompt caching is everything". 30 Apr 2026. https://claude.com/blog/lessons-from-building-claude-code-prompt-caching-is-everything `[READ]`
2. Tianyu Fu et al. — "Cache Engineering for Agents". arXiv 2610.28577, 20 Okt 2026. https://arxiv.org/abs/2610.28577 · kode https://github.com/thu-nics/AKV `[READ]` (abstrak)
3. Rulin Shao et al. — "Context Language Models". arXiv 2609.37725. https://arxiv.org/abs/2609.37725 `[READ]` (abstrak)
