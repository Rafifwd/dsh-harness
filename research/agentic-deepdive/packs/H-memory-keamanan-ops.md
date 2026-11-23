# Memori, Keamanan, Sandbox, dan Operasional Harness

> Korpus riset, 7 November 2026. Konvensi: `[READ]` = dibaca langsung; `[VIA-X]` = lewat sumber lain; `[GAP]`.

---

## Daftar Isi

1. [Memori: lima pendekatan yang bersaing](#1-memori)
2. [Memori vs cache: trade-off yang hampir selalu disembunyikan vendor](#2-memori-vs-cache)
3. [RAG vs agentic search](#3-rag-vs-agentic-search)
4. [Keamanan: lethal trifecta dan kelas serangannya](#4-keamanan)
5. [Sandbox: isolasi filesystem + network](#5-sandbox)
6. [Permission model dan approval fatigue](#6-permission)
7. [Operasional: observability, biaya, insiden](#7-operasional)
8. [Tata kelola: review lintas-keluarga dan gate kualitas](#8-tata-kelola)
9. [Kontradiksi](#9-kontradiksi)
10. [Sumber](#10-sumber)

---

## 1. Memori

### 1.1 Lima pendekatan

| Pendekatan | Contoh | Mekanisme | Kekuatan | Kelemahan |
|---|---|---|---|---|
| **File-based** | CLAUDE.md, AGENTS.md, MEMORY.md, NOTES.md, todo.md | markdown di repo, dibaca agen | sederhana, bisa di-diff, bisa di-review manusia | membusuk (staleness), tidak bisa query, konflik antar file |
| **Filesystem-as-context** | Manus | agen menulis/membaca file on-demand; kompresi selalu **restorable** | tak terbatas ukuran, persisten, agen yang operasikan | butuh agen yang paham navigasi; tidak ada semantik |
| **Vektor** | mem0, Zep/Graphiti | embedding + retrieval | retrieval semantik | lihat §2 (cache), staleness, biaya index |
| **Blok memori terstruktur** | Letta/MemGPT | blok core memory + archival | eksplisit, bisa diedit | butuh disiplin desain |
| **Memori native model** | Anthropic memory tool; Context LM (arXiv 2609.37725) | model mengelola konteks sendiri | menghilangkan lapisan harness | baru, belum terbukti luas |

### 1.2 Prinsip Manus: kompresi harus restorable

> "Our compression strategies are always designed to be restorable. For instance, the content of a web page can be dropped from the context as long as the URL is preserved, and a document's contents can be omitted if its path remains available in the sandbox. This allows Manus to shrink context length without permanently losing information." — Manus `[READ]`

Dan argumen mengapa kompresi agresif berbahaya:

> "an agent, by nature, must predict the next action based on all prior state—and you can't reliably predict which observation might become critical ten steps later. From a logical standpoint, any irreversible compression carries risk." `[READ]`

**Ini kriteria desain yang bisa diuji**: setiap strategi kompresi harus menjawab "bagaimana informasi ini dipulihkan?" Kalau jawabannya tidak ada, itu kompresi ireversibel.

### 1.3 Recitation sebagai mekanisme atensi

Manus menulis `todo.md` dan memperbaruinya langkah demi langkah. Alasannya bukan kosmetik:

> "By constantly rewriting the todo list, Manus is reciting its objectives into the end of the context. This pushes the global plan into the model's recent attention span, avoiding 'lost-in-the-middle' issues and reducing goal misalignment." `[READ]`

Basis empiris: "Lost in the Middle" (arXiv 2307.03172) — model lebih baik pada informasi di awal dan akhir konteks daripada di tengah.

**Kaitan cache**: recitation menambah token ke **suffix** (murah, cache-friendly), bukan mengedit prefix. Ini salah satu contoh langka teknik yang sekaligus mengatasi lost-in-the-middle **dan** kompatibel dengan cache.

### 1.4 Memori yang membusuk

Masalah yang diakui komunitas tapi belum terpecahkan. Breunig (2026): soal *forgetting*, "nobody has yet figured out how to handle this". `[VIA-PAKET-B]`

Bentuk konkret masalahnya:
- File memori berisi aturan yang sudah tidak benar (repo berubah).
- Memori bertentangan dengan memori lain (context clash).
- Memori bertentangan dengan instruksi sistem saat ini.
- Memori dari sesi lain yang konteksnya berbeda.

Mitigasi yang ditemukan:
- OpenAI "harness engineering": AGENTS.md **~100 baris sebagai daftar isi**, bukan ensiklopedia; knowledge base di `docs/` dengan linter dan CI yang memvalidasi kesegaran, cross-link, dan struktur; **"doc-gardening agent"** yang memindai dokumentasi basi dan membuka PR perbaikan. `[READ]`
- Ini adalah pola yang bisa disalin: **memori harus punya pemelihara otomatis, bukan hanya penulis.**

### 1.5 Mnemonic: apa yang sebenarnya disimpan

Untuk harness coding, pembagian yang tampak paling berguna (sintesis dari beberapa sumber, bukan kutipan):

- **Procedural** → skills / AGENTS.md / hooks (bagaimana melakukan)
- **Semantic** → docs / arsitektur / glossary (apa itu)
- **Episodic** → session log / handoff.md / commit history (apa yang terjadi)
- **Working** → context window itu sendiri

Kesalahan umum: mencampur keempatnya dalam satu file, sehingga episodik yang cepat basi mencemari prosedural yang stabil.

---

## 2. Memori vs cache

Ini adalah **konflik yang paling sedikit dibahas secara jujur** di seluruh korpus.

Penulis Neuralwatt di HN: `[READ]`

> "when we debug low cache rates with users probably culprit #1 is usually some memory system. Many of those memory systems are trading a stable prefix for the ability to augment the current turn's request with some new memory data. For some this may be the right trade-off, but the impact is slower response times due to the extra prefill compute. So when a memory system promises better LLM performance the other trade-offs aren't necessarily well understood (at the expense of caching)."

Dan dari sisi vendor memori, klaim yang dipublikasikan adalah penghematan token — misalnya mem0 mengklaim >90% penghematan token dan penurunan latensi p95 besar. `[VIA-PAKET-B]`

**Kedua klaim bisa benar sekaligus dan tetap merugikan pengguna**, karena:
- Memori menghemat token **konteks** (tidak perlu memasukkan riwayat panjang).
- Tapi bila memori disuntikkan di kepala prompt, itu **mengedit prefix** → membayar prefill penuh.
- Pada sesi panjang, kerugian prefill bisa melebihi penghematan token.

Sumber yang secara eksplisit membahas ini: **hanya** komentar HN di atas dan Claude Code blog (yang memilih `<system-reminder>` di pesan, bukan edit sistem). `[READ]`

**Aturan yang bisa diturunkan** (sintesis, bukan kutipan): memori harus masuk lewat **suffix** (tool result, user message, `system-reminder`), bukan lewat penyusunan ulang system prompt. Bila vendor memori tidak bisa melakukan itu, biaya cache-nya harus diukur, bukan diasumsikan.

---

## 3. RAG vs agentic search

### 3.1 Tiga posisi

1. **Long context menggantikan RAG**: konteks 1M+ token membuat retrieval pra-inferensi tidak perlu. `[GAP — belum ada sumber primer yang membela posisi ini secara eksplisit di korpus]`
2. **Agentic search (grep/file) mengalahkan RAG**: Anthropic "Effective context engineering" — pendekatan "just in time" mempertahankan **identifier ringan** (path file, query tersimpan, link) dan memuat data saat runtime. `[READ]`
   > "Claude Code uses this approach... The model can write targeted queries, store results, and leverage Bash commands like head and tail to analyze large volumes of data without ever loading the full data objects into context." `[READ]`
3. **Keduanya, hybrid**: Claude Code — CLAUDE.md dimasukkan naif di awal, sementara glob/grep membiarkan navigasi just-in-time, "effectively bypassing the issues of stale indexing and complex syntax trees." `[READ]`

### 3.2 Bukti empiris

arXiv 2605.15184 "Is grep all you need?": pada 116 pertanyaan LongMemEval, **grep umumnya lebih akurat daripada vector retrieval**, diuji lintas harness (Chronos kustom, Claude Code, Codex, Gemini CLI) dan lintas gaya penyajian hasil (inline vs file-based). Tapi: *"overall scores still depend strongly on which harness and tool-calling style is used, even when the underlying conversation data are the same."* `[READ]`

### 3.3 Progressive disclosure sebagai mekanisme ketiga

Anthropic Agent Skills: tiga level disclosure — (1) metadata name+description di system prompt saat startup, (2) body `SKILL.md` saat relevan, (3) file tambahan saat dibutuhkan. `[READ]`

> "Agents with a filesystem and code execution tools don't need to read the entirety of a skill into their context window when working on a particular task. This means that the amount of context that can be bundled into a skill is effectively unbounded." `[READ]`

Ini adalah **jawaban struktural** terhadap masalah "konteks terbatas vs pengetahuan tak terbatas": jangan pilih apa yang dimasukkan, buat agen mampu mengambil apa pun.

### 3.4 Code execution sebagai jawaban atas tool overload

Anthropic "Code execution with MCP": dua masalah — (1) definisi tool membanjiri konteks, (2) hasil tool antara memakan token. Solusi: sajikan MCP sebagai **API kode**, agen menulis kode untuk berinteraksi.

Klaim konkret: **150.000 token → 2.000 token, penghematan 98,7%**. `[READ]`

Cloudflare menyebut pola serupa "Code Mode". `[READ]` (disebut Anthropic)

---

## 4. Keamanan

### 4.1 Lethal trifecta (Simon Willison, 16 Jun 2025)

Sumber: https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/ `[READ]`

Tiga kemampuan yang bila digabung memungkinkan penyerang mencuri data:

1. **Akses ke data privat Anda** — sering justru tujuan utama tool itu ada.
2. **Paparan terhadap konten tak tepercaya** — mekanisme apa pun yang membuat teks/gambar yang dikendalikan penyerang tersedia bagi LLM.
3. **Kemampuan berkomunikasi keluar** — cara mengirim data ke penyerang (HTTP request, load image, link yang diklik user).

> "If your agent combines these three features, an attacker can easily trick it into accessing your private data and sending it to that attacker." `[READ]`

### 4.2 Mengapa ini tidak bisa diselesaikan dengan prompt

> "LLMs are unable to *reliably distinguish* the importance of instructions based on where they came from. Everything eventually gets glued together into a sequence of tokens and fed to the model." `[READ]`

Dan tentang produk guardrail:

> "Plenty of vendors will sell you 'guardrail' products that claim to be able to detect and prevent these attacks. I am *deeply suspicious* of these: If you look closely they'll almost always carry confident claims that they capture '95% of attacks' or similar... but in web application security 95% is very much a failing grade." `[READ]`

Kesimpulan operasional:

> "The only way to stay safe there is to **avoid that lethal trifecta** combination entirely." `[READ]`

### 4.3 Daftar insiden nyata

Willison mencatat exploit terhadap: Microsoft 365 Copilot (EchoLeak), GitHub MCP server resmi, GitLab Duo Chatbot, ChatGPT (Apr 2023), ChatGPT Plugins, Google Bard, Writer.com, Amazon Q, Google NotebookLM, GitHub Copilot Chat, Google AI Studio, Microsoft Copilot, Slack, Mistral Le Chat, xAI Grok, Claude iOS app, ChatGPT Operator. `[READ]`

**Implikasi untuk harness**: setiap tool MCP yang ditambahkan adalah permukaan serangan potensial. Menambah tool tanpa batas (yang didorong oleh ekosistem MCP) memperbesar permukaan itu tanpa memperbesar kapabilitas yang sebanding.

### 4.4 Pola pertahanan

Paper: "Design Patterns for Securing LLM Agents against Prompt Injections" (arXiv 2506.08837). Enam pola. Ringkasan inti masalah yang mereka rumuskan:

> "once an LLM agent has ingested untrusted input, it must be constrained so that it is impossible for that input to trigger any consequential actions." `[VIA-Willison]`

Pendekatan lain: **CaMeL** (Google DeepMind) — memisahkan alur kontrol dari data, dengan interpreter yang menegakkan kebijakan. `[VIA-Willison]`

Willison mencatat bahwa **keduanya tidak membantu end user yang mencampur tool sendiri**. `[READ]`

### 4.5 Vektor eksfiltrasi yang sering terlewat

Dari pembacaan: HTTP request ke API, memuat gambar (markdown image dengan URL berisi data), menyediakan link untuk diklik user, menulis ke file yang nanti di-commit/push, DNS query (disebut di catatan Codex 0.163: proxy memeriksa permission **sebelum** DNS lookup). `[READ]`

---

## 5. Sandbox

### 5.1 Posisi Anthropic: dua batas, keduanya wajib

Sumber: https://www.anthropic.com/engineering/claude-code-sandboxing (20 Okt 2025) `[READ]`

> "It is worth noting that effective sandboxing requires *both* filesystem and network isolation. Without network isolation, a compromised agent could exfiltrate sensitive files like SSH keys; without filesystem isolation, a compromised agent could easily escape the sandbox and gain network access." `[READ]`

**Ini adalah pernyataan paling jelas tentang mengapa dua-duanya diperlukan** — masing-masing sendirian tidak cukup karena saling menutup celah.

### 5.2 Implementasi

- Filesystem isolation: akses baca/tulis ke working directory, blokir modifikasi di luar.
- Network isolation: hanya lewat unix domain socket ke proxy di luar sandbox; proxy menegakkan aturan domain dan menangani konfirmasi user untuk domain baru.
- Dibangun di atas **Linux bubblewrap** dan **macOS seatbelt** — primitif OS-level, sehingga mencakup bukan hanya Claude Code langsung tapi juga skrip/subprocess yang di-spawn.
- Runtime di-*open source*: https://github.com/anthropic-experimental/sandbox-runtime `[READ]`

### 5.3 Angka dampak

> "In our internal usage, we've found that sandboxing safely reduces permission prompts by **84%**." `[READ]`

Ini angka penting: sandbox bukan hanya keamanan, tapi **produktivitas** — mengurangi friksi approval tanpa mengurangi keamanan.

### 5.4 Kredensial tidak boleh ada di dalam sandbox

Claude Code on the web: *"We've designed this sandbox to ensure that sensitive credentials (such as git credentials or signing keys) are never inside the sandbox with Claude Code."* Proxy git menangani autentikasi dengan kredensial berscope sempit; proxy memverifikasi kredensial dan isi interaksi (mis. hanya push ke branch yang dikonfigurasi), lalu memasang token yang benar. `[READ]`

**Ini pola yang bisa disalin**: jangan beri agen kredensial; beri agen akses ke **broker** yang memegang kredensial dan menegakkan batas.

### 5.5 Pendekatan lain yang tercatat

- Firecracker microVM: "Nucleus – enforced permission envelopes for AI agents" (HN 46855770) `[INVENTORIED]`
- Middleware keamanan open source: "Latch" (HN 46915813) `[INVENTORIED]`
- Codex: bubblewrap untuk isolasi filesystem + seccomp untuk penyaringan syscall di Linux `[VIA-Letort]`
- Git worktree per task + observability stack ephemeral per worktree (OpenAI harness engineering) `[READ]`

### 5.6 Sandbox untuk tujuan lain: reproduksibilitas

OpenAI "harness engineering": aplikasi dibuat **bootable per git worktree**, sehingga Codex bisa menjalankan satu instance per perubahan; Chrome DevTools Protocol dihubungkan ke runtime agen dengan skills untuk DOM snapshot, screenshot, navigasi; log/metrik/trace diekspos lewat stack observability lokal yang **ephemeral per worktree** dan dihapus setelah task selesai. `[READ]`

> "With this context available, prompts like 'ensure service startup completes in under 800ms' or 'no span in these four critical user journeys exceeds two seconds' become tractable." `[READ]`

**Ini bukan sandbox keamanan, tapi sandbox kemampuan**: memberi agen indra (UI, log, metrik) sehingga ia bisa memverifikasi sendiri.

---

## 6. Permission

### 6.1 Approval fatigue

Dari Anthropic sandboxing:

> "Constantly clicking 'approve' slows down development cycles and can lead to 'approval fatigue', where users might not pay close attention to what they're approving, and in turn making development less safe." `[READ]`

Ini masalah yang **berlawanan arah** dengan keamanan: makin banyak prompt, makin tidak diperhatikan.

### 6.2 Tiga model yang ditemukan

1. **Read-only default + prompt per aksi** (Claude Code default). Aman, lambat.
2. **Sandbox + batas tetap** (Claude Code `/sandbox`). Cepat, aman dalam batas, notifikasi bila keluar batas.
3. **Klasifikasi otomatis + eskalasi** (Codex, Claude Code auto-mode). Cepat, tapi butuh audit trail dan fail-closed.

### 6.3 Fail-closed sebagai prinsip

Dicatat dari changelog Claude Code (via Letort): *"plugin hooks refused rather than allowed when the hook cannot be handed its action"* dan *"a permission step that denies when it cannot get an answer"*. `[VIA-Letort]`

**Prinsip**: bila sistem tidak bisa menentukan apakah suatu aksi diizinkan, jawabannya **tidak**. Ini penting untuk agen yang berjalan tanpa pengawasan.

Konteks yang membuat ini relevan: agen tidak punya manusia untuk menjawab prompt saat berjalan otonom. Sistem yang menunggu jawaban akan menggantung, dan sistem yang default-allow akan bocor.

### 6.4 Atribusi keputusan

Beberapa harness menambahkan atribut pada event keputusan tool: Claude Code menambahkan `classifier_verdict`, `permission_mode`, `classifier_category` pada event OTel `tool_decision`. `[VIA-Letort]`

Tujuannya: memisahkan blokir dari classifier otomatis vs blokir dari aturan permission — supaya bisa diukur "friction ratio" (bagian tool call yang diblokir harness tapi akan diizinkan manusia). `[VIA-Letort]`

---

## 7. Operasional

### 7.1 Observability

Yang perlu direkam per tool call:
- waktu, durasi, model, provider
- token input/output/cache read/cache write
- keputusan permission + alasannya
- hasil (sukses/gagal/kode error)
- trace context yang mengalir ke MCP calls

Standar: **OTel GenAI semantic conventions**. Goose 1.55.0 mempropagasikan W3C trace context dari ACP prompt ke MCP tool call — *"which is what makes the per-turn cache diff attributable to a component."* `[VIA-Letort]`

### 7.2 Insiden yang berulang

| Insiden | Penyebab | Mitigasi |
|---|---|---|
| Loop tak berhenti | tidak ada loop detector, atau detector terlalu longgar | budget langkah + timeout dinding |
| Biaya meledak | cache miss tanpa alarm | alert pada uncached share; hard spend limit per grup |
| Approval prompt menggantung | tidak ada manusia | fail-closed + timeout permission |
| Tulis di luar workspace | path policy longgar | sandbox filesystem |
| Subagent keluar kebijakan | subagent tidak mewarisi policy | bind subagent ke hooks/mode/approval parent (Goose 1.55.0) |
| RCE lewat MCP OAuth | redirect yang bisa dikendalikan | pin versi harness; audit MCP server |
| Build dari commit salah | rilis otomatis tanpa verifikasi | pin versi, stable channel |

Tabel ini disusun dari beberapa sumber; baris "RCE lewat MCP OAuth" dan "build dari commit salah" dari catatan rilis Letort (Hermes v0.22.1 dibangun dari commit salah, diperbaiki 2 hari kemudian; OpenCode MCP OAuth RCE diperbaiki di 1.18.33 dan OpenCode berhenti melakukan auto-update diam-diam). `[VIA-Letort]`

### 7.3 Verifikasi produktivitas: angka dan kritiknya

| Klaim | Angka | Kritik |
|---|---|---|
| OpenAI internal | ~1 juta LOC, ~1.500 PR dalam 5 bulan, 3→7 engineer, 3,5 PR/engineer/hari, ~1/10 waktu | Satu tim, satu produk, tidak ada pembanding; "no manually-written code" adalah batasan yang dipilih sendiri |
| EXANTE Codey | 250 task, 75% berhasil, 7% beban kerja tim | Satu firma, 6 bulan; 75% = completion bukan defect escape |
| Cockroach Labs | 1.238 PR agen, 7 revert (~0,57%) | Tidak ada pembanding revert rate PR manusia |
| SolarWinds | "5x engineering output" | **Tanpa metodologi** (disebut Letort) |

Sumber: `[READ]` OpenAI; `[VIA-Letort]` sisanya.

**Pelajaran metodologis**: tidak satu pun dari angka ini punya **pembanding** (baseline manusia pada task yang sama). Yang bisa dikutip sebagai bukti adalah angka dengan denominator jelas, bukan klaim pengali.

---

## 8. Tata kelola

### 8.1 Review lintas-keluarga model

Argumen yang ditemukan: model yang memverifikasi pekerjaannya sendiri menderita **oracle bias**. Paket A mencatat angka deteksi cacat **−11,7%** untuk self-verification. `[VIA-PAKET-A]`

Konsekuensi desain: **generator dan verifier harus dipisahkan**.

> **[GAP TERTUTUP 8 Nov 2026]** Studi preregistered Stephens (183 sesi replay) menemukan: pemisahan **generator/verifier** berguna, tapi **beda keluarga model tidak menambah manfaat** di atas **sesi baru model yang sama**. Review lintas-keluarga gagal di 3 dari 4 checkpoint; yang berhasil hanya "second look setelah review fitur" — dan itu berhasil untuk **kedua** keluarga. Lihat `packs/T` §2.
>
> **Revisi rekomendasi**: pisahkan **sesi**, bukan **keluarga model**. Sesi baru lebih murah, lebih murah secara cache (prefix sama → hit), dan menurut bukti ini sama efektifnya.
>
> Temuan tambahan yang lebih penting: **1.152 temuan review ditolak** dari 199 PR, hanya 12 dieskalasi ke manusia. Levernya bukan *menemukan* temuan, tapi *menindaklanjutinya*.

### 8.2 Gate kualitas yang bisa ditegakkan mesin

Dari praktik yang terdokumentasi:
- Linter dan CI yang memvalidasi knowledge base (OpenAI). `[READ]`
- Criteria-based verification: setiap paket kerja punya acceptance dan check yang bisa dijalankan. `[READ]`
- **Negative & boundary test** untuk perubahan logika. (Praktik umum; `[GAP]` sumber formal)
- UI verification dengan browser/aksesibilitas nyata, bukan HTTP 200. (Praktik umum; `[GAP]` sumber formal)

### 8.3 Audit trail

Yang dibutuhkan untuk bisa menjawab "kenapa agen melakukan ini":
- trace lengkap dengan tool call + hasil
- keputusan permission + alasan
- diff yang dihasilkan
- sumber konteks (file mana yang dibaca)
- biaya per langkah

Codex menambahkan telemetri untuk "Guardian V2" (approval reviewer), tapi Letort mencatat **angka agreement-nya belum dipublikasikan**. `[VIA-Letort]`

---

## 9. Kontradiksi

### H1. Sandbox: mengurangi atau menambah otonomi?

- **Sisi A**: sandbox mengurangi risiko → lebih sedikit prompt → **lebih** otonom. Anthropic: −84% prompt. `[READ]`
- **Sisi B**: pembatasan sistem (mis. Bitter Lesson) berpendapat kemampuan model akan membuat pembatas tak perlu. `[VIA-PAKET-A]`
- Keduanya bisa benar pada horizon waktu berbeda. `[GAP]`

### H2. Memori: lebih banyak konteks persisten = lebih baik?

- **Sisi A**: memori persisten adalah inti agen berguna (Anthropic structured note-taking, memory tool). `[READ]`
- **Sisi B**: memori adalah penyebab #1 cache miss (Neuralwatt). `[READ]`
- **Sisi C**: memori membusuk dan tidak ada yang tahu cara melupakan (Breunig). `[VIA-PAKET-B]`

### H3. Guardrail: solusi atau teater?

- **Sisi A**: vendor menjual guardrail dengan klaim 95%. 
- **Sisi B**: Willison: *"in web application security 95% is very much a failing grade"*. `[READ]`
- **Sisi C**: pola desain (arXiv 2506.08837) dan CaMeL menawarkan pendekatan struktural, bukan deteksi. `[VIA]`

### H4. Permission prompt: keamanan atau ilusi?

- **Sisi A**: prompt per aksi = kontrol manusia.
- **Sisi B**: approval fatigue membuat manusia tidak memperhatikan. `[READ]`
- **Sisi C**: di jalur otonom, tidak ada manusia untuk menjawab → prompt menjadi **penghalang**, bukan kontrol. Fail-closed adalah satu-satunya jawaban yang konsisten.

### H5. Produktivitas: pengali atau pengganti?

- **Sisi A**: 3,5 PR/engineer/hari, 1/10 waktu, 5x output. 
- **Sisi B**: tidak ada satu pun angka ini dengan pembanding. `[VIA-Letort, kritik]`
- **Sisi C**: HN 49051361 — delegasi kadang lebih mahal dari kerja manual. `[READ]`

---

## 10. Sumber

**Dibaca penuh**
1. Simon Willison — The lethal trifecta for AI agents. 16 Jun 2025. https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/ `[READ]`
2. Anthropic — Beyond permission prompts: making Claude Code more secure and autonomous. 20 Okt 2025. https://www.anthropic.com/engineering/claude-code-sandboxing `[READ]`
3. Anthropic — Effective context engineering for AI agents. 29 Sep 2025. https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents `[READ]`
4. Anthropic — Equipping agents for the real world with Agent Skills. 16 Okt 2025. https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills `[READ]`
5. Anthropic — Code execution with MCP. https://www.anthropic.com/engineering/code-execution-with-mcp `[READ]`
6. Manus — Context Engineering for AI Agents. 18 Jul 2025. https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus `[READ]`
7. OpenAI — Harness engineering. 11 Feb 2026. https://openai.com/index/harness-engineering/ `[READ]`
8. arXiv 2505.06120 — LLMs Get Lost In Multi-Turn Conversation. https://arxiv.org/abs/2505.06120 `[READ]`
9. arXiv 2605.15184 — Is grep all you need? https://arxiv.org/abs/2605.15184 `[READ]`
10. arXiv 2609.37725 — Context Language Models. https://arxiv.org/abs/2609.37725 `[READ]`
11. Anthropic sandbox-runtime (open source). https://github.com/anthropic-experimental/sandbox-runtime `[READ]` (URL)

**Sekunder**
12. Letort — AI Stack Weekly W42 (trace context, fail-closed, insiden rilis). https://www.brianletort.ai/industry/agents/2026-W42 `[VIA]`
13. arXiv 2506.08837 — Design Patterns for Securing LLM Agents against Prompt Injections `[VIA-Willison]`
14. CaMeL (Google DeepMind) `[VIA-Willison]`

**GAP**
- Studi langsung yang mengukur efektivitas review lintas-keluarga model.
- Angka agreement "Guardian V2" (Codex approval reviewer).
- Detail memori Letta/MemGPT dan mem0 yang terverifikasi ke sumber primer.
- Data poisoning memori jangka panjang (belum ada benchmark publik yang ditemukan).
