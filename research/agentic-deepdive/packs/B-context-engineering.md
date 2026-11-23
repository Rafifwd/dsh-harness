# Pack B — Context Engineering for Agents

**Status:** riset korpus, keadaan pengetahuan per **7 November 2026**.
**Sudut pandang:** disiplin yang berdampingan dengan *prompt caching* — bukan mekanika caching itu sendiri (itu pack lain), melainkan **desain dan kurasi isi jendela konteks**.
**Aturan penulisan:** setiap klaim substantif diberi URL + tanggal bila terlihat. Angka yang tidak bisa saya verifikasi ditandai `[UNVERIFIED]`. Kontradiksi **dicatat, tidak diselesaikan**.

## Legenda penanda bagian

- **ACTUALLY READ** — halaman diambil dan isinya dibaca langsung di sesi ini (raw tersimpan di `research/agentic-deepdive/raw/b/`).
- **INVENTORIED** — URL/judul/angka diketahui dari hasil pencarian atau kutipan sumber lain, isi halaman **belum** dibaca penuh.
- **UNREAD / GAP** — belum tersentuh.

---

## 0. Ringkasan eksekutif (yang paling sering dikutip orang)

1. Context engineering didefinisikan Anthropic sebagai *"set of strategies for curating and maintaining the optimal set of tokens (information) during LLM inference"* — **progresi dari prompt engineering**, bukan sinonimnya ([Anthropic, 29 Sep 2025](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)). **ACTUALLY READ**
2. Karpathy: *"the delicate art and science of filling the context window with just the right information for the next step"* — dikutip lewat [Simon Willison, 27 Jun 2025](https://simonwillison.net/2025/Jun/27/context-engineering/) dan [LangChain](https://blog.langchain.com/context-engineering-for-agents/). **ACTUALLY READ** (kutipan sekunder; tweet aslinya tidak dibuka → `[UNVERIFIED]` untuk teks verbatim penuh).
3. Taksonomi kerja yang dipakai luas: **write / select / compress / isolate** (LangChain). **ACTUALLY READ**
4. Bukti empiris paling keras: **context rot** — performa turun **non-uniform** terhadap panjang input, bahkan saat kompleksitas tugas ditahan konstan (Chroma, 18 model). **ACTUALLY READ**
5. Di produksi, **compaction** adalah lever pertama, tetapi ia **secara desain menghancurkan prefix cache** pada lapisan percakapan (Claude Code docs & blog). Ini titik gesekan inti dengan prompt caching.
6. **Multi-agent** menang untuk breadth-first research (+90.2% internal eval) tapi **15× token** vs chat; Cognition menolak arsitektur ini dengan argumen *"actions carry implicit decisions"*.

---

## 1. Definisi kanonik

### 1.1 Anthropic — "Effective context engineering for AI agents"

**ACTUALLY READ** · https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents · published **2025-09-29** (dipindahkan ke `/research/...`).

Poin-poin yang saya baca langsung:

- Definisi: *"**Context engineering** refers to the set of strategies for curating and maintaining the optimal set of tokens (information) during LLM inference, including all the other information that may land there outside of the prompts."*
- Hubungan dengan prompt engineering: *"we view context engineering as the natural progression of prompt engineering."* Prompt engineering = menulis/mengorganisasi instruksi; context engineering = mengelola **seluruh state** (system instructions, tools, MCP, external data, message history).
- Prinsip pemandu: *"good context engineering means finding the **smallest possible set of high-signal tokens** that maximize the likelihood of some desired outcome."*
- Alasan arsitektural: attention **n²** pairwise untuk n token; *"attention budget"*; *position encoding interpolation* memperpanjang konteks dengan *"some degradation in token position understanding"*.
- Metafora penting: *"a performance gradient rather than a hard cliff"* — bukan tebing, tapi landai menurun.
- Anatomi: **system prompt** pada *"right altitude"* (Goldilocks antara hardcoded brittle logic dan vague high-level guidance); **tools** minimal & non-overlapping (*"One of the most common failure modes we see is bloated tool sets"*); **examples** — kurasi contoh kanonik, jangan menjejalkan edge case.
- Retrieval: pergeseran dari *embedding-based pre-inference time retrieval* ke **"just in time"** — agen menyimpan **identifier ringan** (path file, query tersimpan, link) dan memuat data saat runtime via tool. Ini yang dilakukan Claude Code.
- **Progressive disclosure**: *"allows agents to incrementally discover relevant context through exploration... file sizes suggest complexity; naming conventions hint at purpose; timestamps can be a proxy for relevance."*
- Trade-off diakui: *"runtime exploration is slower than retrieving pre-computed data"* + risiko agen menyia-nyiakan konteks karena salah pakai tool.
- Hibrida: **CLAUDE.md di-drop naif di depan**, sementara glob/grep melakukan retrieval just-in-time — *"effectively bypassing the issues of stale indexing and complex syntax trees."*
- Tiga teknik long-horizon: **compaction**, **structured note-taking**, **sub-agent architectures**.
  - Compaction di Claude Code: model merangkum, mempertahankan *"architectural decisions, unresolved bugs, and implementation details"*, membuang output tool redundan, lalu lanjut dengan **lima file terakhir yang diakses**.
  - Peringatan: *"overly aggressive compaction can result in the loss of subtle but critical context whose importance only becomes apparent later."*
  - Resep tuning: **maximize recall dulu**, baru iterasi precision.
  - **Tool result clearing** disebut *"one of the safest lightest touch forms of compaction"*.
  - Sub-agen: *"Each subagent might explore extensively, using tens of thousands of tokens or more, but returns only a condensed, distilled summary... often 1,000–2,000 tokens."*
- Pemetaan pilihan: compaction → alur percakapan panjang; note-taking → milestone jelas; multi-agent → eksplorasi paralel.

### 1.2 Karpathy — framing OS/RAM

**ACTUALLY READ via sekunder.** Kutipan penuh ada di [Simon Willison, 27 Jun 2025](https://simonwillison.net/2025/Jun/27/context-engineering/):

> *"+1 for 'context engineering' over 'prompt engineering'. People associate prompts with short task descriptions... When in every industrial-strength LLM app, context engineering is the delicate art and science of filling the context window with just the right information for the next step. Science because doing this right involves task descriptions and explanations, few shot examples, RAG, related (possibly multimodal) data, tools, state and history, compacting [...] Doing this well is highly non-trivial. And art because of the guiding intuition around LLM psychology of people spirits."*

LangChain menambahkan analogi yang jadi standar: *"LLMs are like a new kind of operating system... The LLM is like the CPU and its context window is like the RAM."* ([LangChain](https://blog.langchain.com/context-engineering-for-agents/)) **ACTUALLY READ**

Willison sendiri: *"I like it. I think this one may have sticking power."* Ia mencatat bahwa Tobi Lutke (Shopify) mempopulerkan lebih dulu — *"the art of providing all the context for the task to be plausibly solvable by the LLM."* Alasan Willison: *"It turns out that inferred definitions are the ones that stick."*

### 1.3 LangChain — taksonomi write / select / compress / isolate

**ACTUALLY READ** · https://blog.langchain.com/context-engineering-for-agents/

Definisi: *"Context engineering is the art and science of filling the context window with just the right information at each step of an agent's trajectory."*

Tiga tipe konteks: **Instructions** (prompts, memories, few-shot, tool descriptions), **Knowledge** (facts, memories), **Tools** (feedback dari tool call).

Empat bucket:

| Bucket | Isi | Contoh dari sumber |
|---|---|---|
| **Write** | simpan konteks di luar window | scratchpad, memories (Reflexion, Generative Agents), CLAUDE.md, rules Cursor/Windsurf |
| **Select** | tarik masuk ke window | baca scratchpad, seleksi memori (episodic/procedural/semantic), RAG tool description, knowledge RAG |
| **Compress** | pertahankan token yang perlu saja | summarization (recursive, hierarchical), trimming/pruning (Provence), auto-compact Claude Code |
| **Isolate** | pecah konteks | multi-agent, sandbox (CodeAgent HuggingFace), state object |

Kutipan kunci yang saya baca verbatim:
- Cognition: *"'Context engineering' … is effectively the #1 job of engineers building AI agents."*
- Anthropic: *"Agents often engage in conversations spanning hundreds of turns, requiring careful context management strategies."*
- Windsurf/Varun: *"Indexing code ≠ context retrieval … embedding search becomes unreliable as a retrieval heuristic as the size of the codebase grows."*
- Simon Willison soal memori yang salah pilih: ChatGPT mengambil lokasinya dari memory dan menyuntikkannya ke gambar yang diminta — pengguna merasa context window *"no longer belongs to them"*.
- Klaim: RAG pada tool description meningkatkan akurasi pemilihan tool **3×** (mengutip arXiv 2505.03275). → saya **tidak** membaca paper itu. `[UNVERIFIED]`

### 1.4 Manus — "Context Engineering for AI Agents: Lessons from Building Manus"

**ACTUALLY READ** · https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus · **2025/7/18**, Yichao 'Peak' Ji.

Empat kali rebuild framework; prosesnya disebut *"Stochastic Graduate Descent"*. Enam pelajaran:

1. **Design Around the KV-Cache.** *"the KV-cache hit rate is the single most important metric for a production-stage AI agent."* Rasio input:output ≈ **100:1**. Harga Claude Sonnet saat itu: cached **$0.30/MTok** vs uncached **$3/MTok** → **10×**. Tiga praktik: (a) prefix stabil — *"even a single-token difference can invalidate the cache"*; timestamp presisi detik di awal system prompt = pembunuh cache; (b) konteks **append-only**, serialisasi deterministik (key ordering JSON tidak dijamin stabil); (c) tandai cache breakpoint eksplisit.
2. **Mask, Don't Remove.** Jangan tambah/hapus tool mid-iteration: definisi tool hidup di depan konteks → invalidasi KV-cache; dan aksi lama yang merujuk tool yang sudah hilang membuat model bingung (*schema violations or hallucinated actions*). Solusi: **context-aware state machine** + masking logits; dukung lewat response prefill (mode Auto/Required/Specified, format Hermes). Nama tool diberi prefix konsisten (`browser_`, `shell_`).
3. **Use the File System as Context.** Tiga pain point: observasi besar (web/PDF), degradasi performa di panjang tertentu, dan biaya prefill. *"any irreversible compression carries risk"* → **kompresi harus restorable**: buang isi halaman web asal URL disimpan; buang isi dokumen asal path tersedia. *"we treat the file system as the ultimate context in Manus: unlimited in size, persistent by nature, and directly operable by the agent itself."*
4. **Manipulate Attention Through Recitation.** Manus menulis & meng-update `todo.md`; rata-rata **~50 tool call** per task. *"By constantly rewriting the todo list, Manus is reciting its objectives into the end of the context."*
5. **Keep the Wrong Stuff In.** *"Erasing failure removes evidence. And without evidence, the model can't adapt."* Error recovery disebut *"one of the clearest indicators of true agentic behavior"*.
6. **Don't Get Few-Shotted.** Contoh: review 20 resume → agen jatuh ke ritme berulang. Perbaikan: variasi terstruktur kecil (template serialisasi berbeda, parafrase, noise urutan/format).

Catatan: Manus **tidak** memakai vector memory sebagai tulang punggung; ia memakai filesystem + todo recitation + KV-cache discipline.

### 1.5 Chroma — "Context Rot"

**ACTUALLY READ** · https://research.trychroma.com/context-rot · (redirect ke trychroma.com/research/context-rot)

- Evaluasi **18 LLM** (Anthropic: Opus 4, Sonnet 4, Sonnet 3.7, Sonnet 3.5, Haiku 3.5; OpenAI: o3, GPT-4.1/4.1-mini/4.1-nano, GPT-4o, GPT-4 Turbo, GPT-3.5 Turbo; Google: Gemini 2.5 Pro/Flash, 2.0 Flash; Alibaba: Qwen3-235B-A22B, Qwen3-32B, Qwen3-8B).
- Desain: **kompleksitas tugas ditahan konstan, hanya panjang input divariasikan** — supaya penurunan bisa diatribusikan ke panjang, bukan kesulitan.
- 4 eksperimen: needle-question similarity, **impact of distractors**, needle-haystack similarity, **haystack structure**. Plus **LongMemEval** (306 prompt, rata-rata **~113k token**) dan tugas *Repeated Words*.
- Cakupan: 8 panjang input × 11 posisi needle per kombinasi; total **194.480 LLM call**; judge GPT-4.1 dengan alignment >0.99 ke manusia.
- Temuan: *"Across all experiments, model performance consistently degrades with increasing input length."*
- *"Lower similarity needle-question pairs increases the rate of performance degradation."*
- *"Even a single distractor reduces performance relative to the baseline (needle only), and adding four distractors compounds this degradation further."*
- **Temuan kontraintuitif**: *"Across all 18 models and needle-haystack configurations, we observe a consistent pattern that models perform better on shuffled haystacks than on logically structured ones."* → struktur naratif yang koheren justru **lebih** membingungkan. Ini penting dan sering diabaikan.
- LongMemEval: model mampu pada input terfokus, lalu *"consistent performance degradation with the full inputs"* — menambah konteks irelevan = menambah satu langkah retrieval ekstra.
- Repeated Words: Sonnet 3.5 mengalahkan model Claude yang lebih baru sampai batas output 8192; Opus 4 punya laju degradasi paling lambat tapi satu-satunya yang menolak tugas (**2.89%** attempt). GPT-3.5 Turbo dikecualikan karena `content_filter` pada **60.29%** tugas. Qwen3-8B: non-attempt **4.21%**.
- Penolakan task-wide: **69 dari 194.480** call (0.035%).
- Kesimpulan penulis: *"we would expect performance degradation to be even more severe under those conditions"* untuk tugas nyata yang butuh sintesis/multi-step.

### 1.6 Letta / MemGPT — virtual context management

**ACTUALLY READ (abstrak)** · MemGPT: https://arxiv.org/abs/2310.08560 · **ACTUALLY READ (docs, sebagian)** · https://docs.letta.com/concepts/memgpt

- Abstrak: *"we propose **virtual context management**, a technique drawing inspiration from hierarchical memory systems in traditional operating systems that provide the appearance of large memory resources through data movement between fast and slow memory."* Memakai **interrupts** untuk mengelola control flow antara sistem dan user.
- Dua domain evaluasi: document analysis (dokumen jauh melebihi window) dan multi-session chat (agen yang *"remember, reflect, and evolve dynamically"*).
- Docs Letta menyebut **memory blocks** dan **archival memory** sebagai dua tier; ada juga perbandingan *"MemFS / git-tracked memory"* di tabel fitur (memory blocks only vs yes). Bagian tabel lanjutan **GAP** — saya tidak membaca seluruh halaman.

### 1.7 Simon Willison — adopsi istilah

**ACTUALLY READ** · https://simonwillison.net/2025/Jun/27/context-engineering/ · **27 Jun 2025**

Argumen inti: istilah menang bukan karena presisi, tapi karena *inferred definition*-nya kebetulan lebih dekat ke makna yang dimaksud. Ia juga mengakui pernah membela "prompt engineering" ([Feb 2023](https://simonwillison.net/2023/Feb/21/in-defense-of-prompt-engineering/)) tapi kalah persepsi: *"a laughably pretentious term for typing things into a chatbot."*

Di thread HN ([44427757](https://news.ycombinator.com/item?id=44427757), 915 poin, 518 komentar) Willison menambahkan pembelaan penting terhadap kritik "manusia bisa mencari konteks sendiri": *"These days, so can LLM systems. The tool calling pattern got really good in the last six months... let LLMs search for information they need to add to their context."*

### 1.8 HumanLayer — 12-Factor Agents, Factor 3: "Own your context window"

**ACTUALLY READ** · https://github.com/humanlayer/12-factor-agents/blob/main/content/factor-03-own-your-context-window.md

- Tesis: *"You don't necessarily need to use standard message-based formats for conveying context to an LLM."*
- Formulasi: *"At any given point, your input to an LLM in an agent is 'here's what's happened so far, what's the next step'."*
- Boleh membangun format konteks sendiri; contoh menaruh seluruh context window dalam **satu user message** dengan tag XML (`<slack_message>`, dst.).
- Manfaat yang diklaim: information density, error handling (*"Consider hiding errors and failed calls from context window once they are resolved"* — **berlawanan langsung dengan Manus**), safety/filtering, flexibility, token efficiency.
- *"the context window is your primary interface with the LLM."*

### 1.9 Drew Breunig — "How Long Contexts Fail" (4 mode kegagalan)

**ACTUALLY READ** · https://www.dbreunig.com/2025/06/22/how-contexts-fail-and-how-to-fix-them.html · **2025-06-22**

| Mode | Definisi | Bukti yang ia bawa |
|---|---|---|
| **Context Poisoning** | halusinasi/error masuk konteks lalu dirujuk berulang | Gemini 2.5 technical report: agen Pokémon dirasuki goal "tea" yang tak mungkin, berjam-jam mengejar |
| **Context Distraction** | konteks begitu panjang sehingga model over-fokus ke konteks, mengabaikan pengetahuan latihan | Gemini 2.5: *"as the context grew significantly beyond 100k tokens, the agent showed a tendency toward favoring repeating actions from its vast history rather than synthesizing novel plans"* |
| **Context Confusion** | isi superfluous memengaruhi jawaban | Berkeley Function-Calling Leaderboard: **semua** model lebih buruk begitu diberi >1 tool; Llama 3.1 8b quantized gagal dengan 46 tool (GeoEngine) tapi berhasil dengan 19 |
| **Context Clash** | bagian konteks saling bertentangan | Microsoft/Salesforce (arXiv 2505.06120): prompt di-*shard* ke banyak turn → **drop rata-rata 39%**; o3 dari **98.1 → 64.1** |

- Ambang distraksi: studi Databricks (di kutipannya) menemukan correctness mulai jatuh sekitar **32k** untuk Llama 3.1 405b dan lebih awal untuk model kecil. (Saya **tidak berhasil** membuka halaman Databricks aslinya — lihat §3.5.)
- Diagnosis: *"These failures hit agents hardest because agents operate in exactly the scenarios where contexts balloon."*
- Lanjutan: "How to Fix Your Context" (26 Jun 2025) — **ACTUALLY READ** https://www.dbreunig.com/2025/06/26/how-to-fix-your-context.html (diambil; taksonomi 6 taktiknya saya baca lewat versi 2026 di §1.10).

### 1.10 Breunig 2026 — "The State of Context Engineering" (pembaruan penting)

**ACTUALLY READ** · https://www.dbreunig.com/2026/10/24/the-state-of-context-engineering.html · **2026-10-24**, transkrip talk di AGNTCon.

- Buku: *The Context Engineering Handbook* (O'Reilly). Jawabannya soal "kenapa tidak usang": *"Giving clear instructions about what to do and what not to do, and ensuring those instructions are consistent and not noisy, will forever be a challenge with AI."*
- **Enam taktik** (taksonomi yang ia pertahankan sejak 2025): *context augmentation*, *tool loadout*, *context quarantine*, *context pruning*, *context offloading*, *context summarization*.
- **Pergeseran istilah**: 2023 *prompt engineering* → 2025 *context engineering* → **2026 *harness engineering***. *"the job is the same. We're moving more and more of the work of assembling context from probabilistic model calls to deterministic code."*
- Bukti baru untuk distraction: **"Do as I Say, Not as I Do"** (Camassa & Shiller, arXiv 2605.20382). Instruksi "terjemahkan ke Rusia" + contoh historis berbahasa Prancis → semua model akhirnya ikut contoh; Gemma 3 12B jatuh <50% setelah beberapa turn; Opus 4.6 bertahan jauh lebih lama tapi tetap runtuh.
- **Dua mode kegagalan baru untuk agen persisten** (2026):
  - **"fighting the weights"** — model tidak melakukan yang diminta karena dilatih untuk melakukan hal lain. Contoh: instruksi paralel di system prompt Claude Code diulang **7×, 4×, 2×, 3×** karena bias training ke perilaku serial.
  - **"context inertia"** (disebut tapi tidak dijelaskan mendalam di transkrip — slide-nya di-grey-out). `[UNVERIFIED]` detailnya.
- Angka long-horizon METR yang ia kutip: GPT-5 **3.4 jam**, Gemini 3.1 **6.4 jam**, Opus 4.6 **~12 jam** (dengan harness). `[UNVERIFIED]` — angka METR tidak saya buka langsung.
- Narasi besar: *"Before, the pitch was: make the context so large that we can fit everything in it. Now the pitch is: teach the model to drive the harness and manage its own context."*

---

## 2. Teknik konkret (sumber + mekanisme + biaya/manfaat)

### 2.1 Compaction / summarization

**Mekanisme.** Ambil riwayat mendekati limit → minta model merangkum → mulai window baru dengan ringkasan itu.

**Sumber & angka:**
- Anthropic: Claude Code mempertahankan *"architectural decisions, unresolved bugs, and implementation details"* + **5 file terakhir** ([link](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)). **ACTUALLY READ**
- LangChain: Claude Code menjalankan auto-compact *"after you exceed 95% of the context window"* ([link](https://blog.langchain.com/context-engineering-for-agents/)). **ACTUALLY READ** — catatan: angka 95% ini dari LangChain, bukan dari docs Anthropic; docs Anthropic menyebut ambang *configurable* (`/autocompact 500k`), jadi 95% mungkin default historis, bukan konstanta. **KONTRADIKSI minor, dicatat.**
- Anthropic Platform: compaction SDK, `context_token_threshold` default **100.000** token ([docs context-editing](https://docs.claude.com/en/docs/build-with-claude/context-editing)). **ACTUALLY READ**
- OpenAI: **server-side compaction** via `context_management: [{type:"compaction", compact_threshold: 200_000}]`; item compaction **opaque**, *"not intended to be human-interpretable"*; ZDR-friendly bila `store=false` ([guide](https://learn.chatgpt.com/api/docs/guides/compaction)). **ACTUALLY READ**

**Biaya/manfaat:** hemat token & jaga continuity; tetapi **lossy** dan **invalidasi cache** (lihat §4, §7).

### 2.2 Tool-result clearing

- Anthropic menyebutnya *"one of the safest lightest touch forms of compaction"*, dirilis sebagai fitur platform ([context management, 29 Sep 2025](https://www.anthropic.com/news/context-management)). **ACTUALLY READ**
- Parameter nyata: `clear_tool_uses_20250919`, `trigger` default **100.000 input token**, `keep` default **3 tool uses**, `clear_at_least` (minimum token dibersihkan agar layak membobol cache), `clear_tool_inputs` default **false** ([docs](https://docs.claude.com/en/docs/build-with-claude/context-editing)). **ACTUALLY READ**
- Varian: `clear_thinking_20251015` untuk thinking block; `keep` = `{type:"thinking_turns", value:N}` atau `"all"`. Pada Claude 5.1+, **server-side** tidak pernah menginvalidasi thinking block; **client-side edit** pada turn lama menginvalidasi thinking block di **semua** turn assistant sesudahnya. **ACTUALLY READ**
- Angka dampak (Anthropic internal eval): context editing saja **+29%**; memory tool + context editing **+39%**; pada eval web search 100-turn, context editing memangkas konsumsi token **84%** ([link](https://www.anthropic.com/news/context-management)). **ACTUALLY READ** — ini eval internal vendor, bukan peer-reviewed.

### 2.3 Structured note-taking / memory files

- Anthropic: `NOTES.md`, to-do list Claude Code, dan Claude Plays Pokémon yang memelihara *"precise tallies across thousands of game steps"* — contoh verbatim: *"for the last 1,234 steps I've been training my Pokémon in Route 1, Pikachu has gained 8 levels toward the target of 10."* Setelah reset konteks, agen membaca catatannya sendiri. **ACTUALLY READ**
- Anthropic memory tool (beta, Sonnet 4.5): *"Claude can create, read, update, and delete files in a dedicated memory directory stored in your infrastructure that persists across conversations"*; **client-side**, developer yang mengelola backend. **ACTUALLY READ**
- **CLAUDE.md / AGENTS.md** — lihat §5.1.
- LangChain menempatkan ini di bucket **Write** (scratchpad) vs memori lintas sesi.

### 2.4 Sub-agent context isolation

- Anthropic: subagent menjelajah puluhan ribu token, mengembalikan ringkasan **1.000–2.000 token**. **ACTUALLY READ**
- Angka sistem riset multi-agent: **+90.2%** vs single-agent Opus 4 pada internal research eval; token usage sendiri menjelaskan **80%** varians performa di BrowseComp, tiga faktor bersama menjelaskan **95%**; agen biasa **~4×** token chat, multi-agent **~15×**; paralelisasi memangkas waktu riset *"up to 90%"* ([multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)). **ACTUALLY READ**
- Pola tambahan dari dokumen yang sama: **artefak ke filesystem** untuk mengurangi *"game of telephone"* — subagent menulis ke sistem eksternal dan mengembalikan **referensi ringan**, bukan menyalin output besar lewat lead agent.
- Batasan yang diakui: subagent dieksekusi **sinkron**; lead tidak bisa men-steer subagent; sistem bisa terblokir menunggu satu subagent.

### 2.5 Retrieval just-in-time vs pre-indexed RAG

- Anthropic: JIT memakai *"lightweight identifiers (file paths, stored queries, web links)"*; contoh Claude Code menulis query bertarget + `head`/`tail`, **tanpa pernah memuat objek data penuh**. Kelemahan: lebih lambat, butuh tool & heuristik yang tepat. **ACTUALLY READ**
- Metafora kognisi manusia: *"we generally don't memorize entire corpuses of information, but rather introduce external organization and indexing systems like file systems, inboxes, and bookmarks."* **ACTUALLY READ**
- Windsurf (via LangChain): embedding search *"becomes unreliable as a retrieval heuristic as the size of the codebase grows"* → butuh grep/file search + knowledge graph + re-ranking. **ACTUALLY READ (kutipan sekunder)**
- Kontra-posisi: Hamel/Clavié, *"Stop Saying RAG Is Dead"* — [link](https://hamel.dev/notes/llm/rag/not_dead.html). **ACTUALLY READ**: *"LLMs are frozen at training time. Million-token context windows don't change the economics of stuffing everything into every query."* Dan: *"naive single-vector search is dead, not RAG itself."*

### 2.6 Progressive disclosure (Agent Skills)

**ACTUALLY READ** · https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills

- Struktur: direktori berisi `SKILL.md` dengan frontmatter YAML wajib (`name`, `description`).
- **Tiga level**: (1) metadata `name`+`description` pre-loaded ke system prompt untuk semua skill; (2) body `SKILL.md` dibaca hanya bila relevan; (3) file tambahan (`reference.md`, `forms.md`) yang dirujuk dan dibaca sesuai kebutuhan.
- Klaim skala: *"the amount of context that can be bundled into a skill is effectively unbounded."*
- Contoh PDF skill: skrip Python pre-written dieksekusi **tanpa** memuat skrip atau PDF ke konteks; *"because code is deterministic, this workflow is consistent and repeatable."*
- Saran penempatan: *"put the most important instructions near the top of `SKILL.md`"* (dari docs Claude Code, karena truncation mempertahankan bagian awal) — [context-window docs](https://code.claude.com/docs/en/context-window). **ACTUALLY READ**

### 2.7 Memory files: CLAUDE.md, AGENTS.md, MEMORY.md

**ACTUALLY READ** · https://code.claude.com/docs/en/memory

- Dua sistem: **CLAUDE.md** (ditulis manusia, instruksi) dan **auto memory** (ditulis Claude, learning). Keduanya dimuat **setiap sesi**.
- Auto memory dimuat *"first 200 lines or 25KB"*.
- *"Claude treats them as context, not enforced configuration. To block an action regardless of what Claude decides, use a PreToolUse hook instead."* ← poin penting: memori bukan kontrol.
- Hirarki load order: managed policy (`/etc/claude-code/CLAUDE.md` dll.) → user (`~/.claude/CLAUDE.md`) → project → nested.
- Rekomendasi ukuran: *"Aim to keep CLAUDE.md under 200 lines"* ([costs docs](https://code.claude.com/docs/en/costs)). **ACTUALLY READ**
- `AGENTS.md` diterima sebagai pengganti CLAUDE.md. Saya menginventaris `https://agents.md/` tetapi **isi utamanya tidak saya baca** → **INVENTORIED**.

### 2.8 Todo recitation

Manus (lihat §1.4 poin 4): menulis ulang `todo.md` supaya rencana global masuk ke *recent attention span*, menghindari *lost-in-the-middle*. Mekanisme: **manipulasi attention lewat posisi**, bukan lewat instruksi tambahan. Biaya: token berulang tiap update; manfaat: goal alignment pada loop ~50 tool call. **ACTUALLY READ**

### 2.9 Append-only context & determinisme serialisasi

Manus: *"Make your context append-only. Avoid modifying previous actions or observations. Ensure your serialization is deterministic. Many programming languages and libraries don't guarantee stable key ordering when serializing JSON objects, which can silently break the cache."* **ACTUALLY READ**

Konsekuensi desain yang jarang dibahas: **append-only bukan sekadar preferensi gaya** — ia adalah prasyarat agar prefix cache bisa dipakai, dan karena itu bertabrakan langsung dengan pruning/compaction yang bersifat edit-in-place.

### 2.10 "Don't get rid of the filesystem"

Manus, verbatim: *"we treat the file system as the ultimate context in Manus: unlimited in size, persistent by nature, and directly operable by the agent itself. The model learns to write to and read from files on demand—using the file system not just as storage, but as structured, externalized memory."* Dan spekulasi SSM: *"if they could master file-based memory—externalizing long-term state instead of holding it in context—then their speed and efficiency might unlock a new class of agents."* **ACTUALLY READ**

### 2.11 Keep errors in context

- **Pro** (Manus): *"leave the wrong turns in the context"*; error recovery = indikator agentic sejati; benchmark publik kurang mengukur ini.
- **Kontra** (HumanLayer, Factor 3): *"Consider hiding errors and failed calls from context window once they are resolved."*
- Ini **kontradiksi eksplisit** — lihat §8.1.

### 2.12 Avoid few-shot ruts

Manus: konteks yang sangat seragam membuat agen *"brittle"*; obatnya variasi terstruktur (template, parafrase, noise urutan). Ini bertabrakan dengan keharusan **determinisme** untuk cache → **ketegangan nyata** antara §2.9 dan §2.12: variasi membantu kualitas, tetapi variasi pada prefix membunuh cache. Manus menyelesaikannya dengan variasi pada **action/observation yang di-append** (suffix), bukan pada prefix. **Interpretasi saya, bukan kutipan.**

### 2.13 Context editing (fitur API Anthropic)

Lihat §2.2. Ringkas: strategi server-side yang diterapkan **sebelum** prompt mencapai Claude; dapat dikombinasikan dengan memory tool — saat mendekati ambang, Claude menerima peringatan otomatis untuk menyimpan ke file memori **sebelum** konteks dibersihkan. **ACTUALLY READ**

### 2.14 Interaksi dengan prompt caching

Lihat §7. Inti: *"Tool result clearing: Invalidates cached prompt prefixes when content is cleared. To account for this, clear enough tokens to make the cache invalidation worthwhile. Use the `clear_at_least` parameter"* ([docs](https://docs.claude.com/en/docs/build-with-claude/context-editing)). **ACTUALLY READ** ← ini konfirmasi vendor bahwa context editing **memang** membobol cache, dan mereka menyarankan *thresholding* agar kerusakannya ekonomis.

---

## 3. Context rot / degradasi long-context: bukti empiris

### 3.1 Chroma "Context Rot" (2025)

**ACTUALLY READ.** Lihat §1.5 untuk desain & temuan. Angka yang bisa saya pertanggungjawabkan dari halaman itu: 18 model, 194.480 call, 8 panjang × 11 posisi, LongMemEval 306 prompt @ ~113k token, refusal 69/194.480 (0.035%), Opus 4 refusal 2.89% pada Repeated Words, GPT-3.5 Turbo `content_filter` 60.29%, Qwen3-8B non-attempt 4.21%, NoLiMa 72.4% pair butuh pengetahuan eksternal. **Arah kurva**: monoton turun; **bentuk**: non-uniform dan model-spesifik; **temuan aneh**: shuffled haystack > structured haystack.

### 3.2 "Lost in the Middle" (Liu et al., TACL 2023)

**ACTUALLY READ (abstrak + HTML paper untuk angka).** https://arxiv.org/abs/2307.03172

- Kurva **U-shaped**: performa terbaik saat info relevan di **awal** (primacy bias) atau **akhir** (recency bias), terburuk di **tengah**.
- Angka verbatim: *"GPT-3.5-Turbo's multi-document QA performance can drop by more than 20%—in the worst case, performance in 20- and 30-document settings is lower than performance without any input documents (i.e., closed-book performance; 56.1%)."*
- Dua task: multi-document QA dan key-value retrieval.

### 3.3 RULER (COLM 2024)

**ACTUALLY READ (abstrak).** https://arxiv.org/abs/2404.06654

- RULER memperluas NIAH: variasi tipe & jumlah needle, plus kategori baru **multi-hop tracing** dan **aggregation**.
- **17 model long-context, 13 task.** *"Despite achieving nearly perfect accuracy in the vanilla NIAH test, almost all models exhibit large performance drops as the context length increases."*
- **Angka kunci**: *"While these models all claim context sizes of 32K tokens or greater, only half of them can maintain satisfactory performance at the length of 32K."*

### 3.4 NoLiMa (ICML 2025)

**ACTUALLY READ (abstrak).** https://arxiv.org/abs/2502.05167

- NIAH diperluas dengan needle set yang **overlap leksikal minimal** → butuh inferensi asosiasi laten.
- **13 LLM** berklaim ≥128K. Pada **32K**, **11 model** turun di bawah **50%** dari baseline pendeknya.
- **GPT-4o**: dari **99.3%** → **69.7%**.
- *"Even models enhanced with reasoning capabilities or CoT prompting struggle."*

### 3.5 Databricks — long-context RAG study

**GAGAL DIBUKA.** https://www.databricks.com/blog/long-context-rag-performance-llms (2024-08-13). Tiga upaya fetch mengembalikan tracker probe / 404 / halaman kosong; Wayback memberi snapshot `20261027004929` tetapi hasil render tetap kosong. **INVENTORIED, bukan read.** Angka yang beredar (via Breunig, §1.9): correctness mulai jatuh **~32k untuk Llama 3.1 405b**, lebih awal untuk model kecil; mode kegagalan umum: model mengembalikan **ringkasan** konteks sambil mengabaikan instruksi di prompt. **`[UNVERIFIED]` — angka ini saya kutip dari Breunig, bukan dari Databricks.**

### 3.6 LongBench (ACL 2024)

**ACTUALLY READ (abstrak).** https://arxiv.org/abs/2308.14508

- Benchmark bilingual multi-task pertama: **21 dataset, 6 kategori**, rata-rata **6.711 kata** (Inggris) / **13.386 karakter** (China).
- Evaluasi 8 LLM. Temuan: GPT-3.5-Turbo-16k mengalahkan open-source tetapi *"still struggles on longer contexts"*; scaled position embedding + fine-tuning pada sequence panjang memberi perbaikan substansial; **context compression (retrieval) membantu model lemah, tetapi tetap tertinggal dari model dengan long-context understanding kuat**.

### 3.7 AbsenceBench & MRCR (disebut, tidak dibaca)

Chroma menyebut **AbsenceBench** (mengenali **ketiadaan** snippet) dan **MRCR** (multi-round co-reference resolution: mengambil instance ke-i dari user ask serupa di percakapan multi-turn) sebagai task yang juga terdegradasi terhadap panjang. **INVENTORIED** — paper aslinya tidak saya buka. **GAP.**

### 3.8 Gemini 2.5 technical report — ambang distraksi agen

**INVENTORIED (dikutip dua sumber yang saya baca).** Dikutip verbatim oleh Breunig dari [laporan teknis](https://storage.googleapis.com/deepmind-media/gemini/gemini_v2_5_report.pdf):

> *"While Gemini 2.5 Pro supports 1M+ token context, making effective use of it for agents presents a new research frontier. In this agentic setup, it was observed that as the context grew significantly beyond 100k tokens, the agent showed a tendency toward favoring repeating actions from its vast history rather than synthesizing novel plans."*

dan

> *"An especially egregious form of this issue can take place with 'context poisoning' – where many parts of the context (goals, summary) are 'poisoned' with misinformation about the game state..."*

Saya **tidak** membuka PDF-nya → **`[UNVERIFIED]` langsung**, tapi kutipannya konsisten di dua tempat (Breunig 2025 dan 2026).

### 3.9 "Context window ≠ effective context"

Sintesis dari bukti di atas, bukan satu sumber tunggal:
- Klaim window (32K/128K/1M) ≠ performa pada panjang itu (RULER: hanya separuh yang layak di 32K).
- NIAH near-perfect menyesatkan (RULER, NoLiMa, Chroma).
- Arah degradasi: **landai, non-uniform, model-spesifik** (Anthropic: *"a performance gradient rather than a hard cliff"*), dengan **U-shape posisional** (Lost in the Middle) dan **ambang praktis** yang jauh di bawah window (Gemini: ~100k; Breunig pribadi: 200–300k).

### 3.10 Paper 2026 yang relevan (INVENTORIED, abstrak dibaca)

- **"Cache Engineering for Agents"** (arXiv [2610.28577](http://arxiv.org/abs/2610.28577v1), 2026-10-20). **ACTUALLY READ (abstrak).** Tesis: memodifikasi prefix trajectory menginvalidasi cache & memicu re-prefill mahal, dan akurasi bisa jatuh bila terlalu sedikit konteks dipertahankan. Usul: operasi **`drop`** (keluarkan cache dari attention) dan **`repos`** (geser position encoding key yang dipertahankan) **tanpa mengubah trajectory**. Angka: kebijakan *tool-response rolling-drop* **+1.7 poin** dan **−27.7% biaya** vs threshold-triggered summarization; throughput output hingga **1.2×**; P95 latency **1.5×** lebih cepat; recursive self-improvement kebijakan cache **−7.1%** biaya lagi. Catatan penting: *"identical token sequences can yield different cache states under different cache operation sequences, making prefix matching insufficient for correct cache reuse."* ← **ini serangan langsung terhadap asumsi prefix-matching murni.**
- **"Decoupling Memory from Context"** (arXiv [2610.02687](http://arxiv.org/abs/2610.02687v2), 2026-10-02). **ACTUALLY READ (abstrak).** GraphMemory: subgraph retrieval; *"Under bounded retrieval, the amount of retrieved memory remains constant as the number of processed examples grows"*; **81–85% lebih sedikit token** untuk konstruksi memori vs baseline.
- **"Constraint-Driven Context Engineering"** (arXiv [2609.27354](http://arxiv.org/abs/2609.27354v1), 2026-09-23). **ACTUALLY READ (abstrak).** Konteks sebagai pembawa **constraint** (regulatory/institutional/normative), bukan hanya pengetahuan; memakai DDD.
- **"Reproducibility in the Age of Agentic AI"** (arXiv [2609.11728](http://arxiv.org/abs/2609.11728v1), 2026-09-10). **ACTUALLY READ (abstrak).** *"Reproducible research practices are context engineering for AI coding agents."*

---

## 4. Compaction di produksi

### 4.1 Claude Code

**ACTUALLY READ** · https://code.claude.com/docs/en/context-window · https://code.claude.com/docs/en/prompt-caching · https://code.claude.com/docs/en/costs · https://claude.com/blog/lessons-from-building-claude-code-prompt-caching-is-everything (2026-04-30, Thariq Shihipar)

**Apa yang selamat dari compaction** (tabel resmi, verbatim):

| Mekanisme | Setelah compaction |
|---|---|
| System prompt & output style | tetap berlaku |
| CLAUDE.md project-root & unscoped rules | **re-injected dari disk** |
| Auto memory | re-injected dari disk |
| Deskripsi skill | dibangun ulang & re-injected (butuh v2.1.304+) |
| Git status snapshot | dibaca ulang yang segar |
| Plan dari plan mode | re-injected dari disk |
| Rules dengan `paths:` frontmatter | reload **on demand** |
| CLAUDE.md bersarang di subdir | reload **on demand** |
| File yang dibaca/diedit | **dibaca ulang maksimal 5, paling baru dimodifikasi dulu** |
| Body skill yang dipanggil | re-injected, **cap 5.000 token/skill dan 25.000 token total**, yang terlama dibuang |
| Background command & subagent | tetap berjalan; Claude diingatkan mana yang masih jalan |
| Konteks dari hook sebelumnya | **dirangkum bersama sisanya** ← hilang |
| SessionStart hook yang match `compact` | dijalankan, output ditambahkan |

- Detail: file >5.000 token kembali sebagai **path reference** (`Referenced file`), bukan isi.
- Path-scoped rules & nested CLAUDE.md **dirangkum hilang**; kalau harus persisten → hapus `paths:` atau pindah ke CLAUDE.md root.
- Skill di-truncate mempertahankan **awal** file → taruh instruksi penting di atas.
- Summmarization request **mewarisi setting extended thinking** sesi (sejak v2.1.198).
- `/compact <instructions>`, `/rewind` + "Summarize from here/up to here", `/autocompact 500k`, `/clear`, *idle compaction* (`idleCompaction`, v2.1.290+).

**Interaksi cache (dari docs, verbatim):**
- *"Compaction replaces your message history with a summary. By design, this invalidates the conversation layer: the next request has a new, shorter history that doesn't share a prefix with the old one."*
- Yang bisa tetap cached: **system prompt layer** dan **project context layer** (bila CLAUDE.md & memory tidak berubah sejak sesi mulai).
- *"While the cache is warm, that request reads your prefix from the cache. A mid-session `/compact` then costs a fraction of what the context size suggests."*
- Setelah jeda > cache lifetime: *"there is no cache left to read, so the summarization request reprocesses that history as uncached input. This is why `/compact` costs the most when you resume an old session."*
- Saran operasional: jalankan `/compact` di **natural break antar task**, bukan menunggu auto-compaction di tengah task; kalau ingin membuang jalur, pakai `/rewind` (memotong ke prefix yang **sudah** cached) daripada compaction (membangun prefix baru).
- Biaya: *"`/compact` reads the conversation it summarizes, so compacting a large context is itself a large request"* ([costs](https://code.claude.com/docs/en/costs)).

**Cache-safe forking** (blog 2026-04-30, ini bagian paling penting untuk pack caching): cara naif — panggil API terpisah dengan system prompt "summarize this" tanpa tool — membuat prefix **diverge di token pertama**, jadi **tidak ada** cache yang berlaku dan Anda membayar tarif uncached penuh untuk seluruh percakapan. Solusi Claude Code: pakai **system prompt, user context, system context, dan tool definitions yang identik** dengan percakapan induk, prepend pesan induk, lalu **append prompt compaction sebagai user message baru**. Konsekuensi: perlu menyimpan *"compaction buffer"* agar ada ruang untuk prompt compact + token output ringkasan.

**Pelajaran lain dari blog yang sama:**
- Urutan prompt: static first, dynamic last — static system prompt & tools (global) → CLAUDE.md (per project) → session context (per session) → messages.
- Cara mereka **pernah merusak** urutan ini: timestamp mendalam di system prompt statis, **mengacak urutan definisi tool secara non-deterministik**, mengubah parameter tool (mis. agent mana yang bisa dipanggil Agent tool).
- *"Use messages for updates"* — informasi yang jadi usang dikirim lewat `<system-reminder>` di user message/tool result berikutnya, bukan dengan mengedit system prompt.
- *"DON'T CHANGE MODELS MID-SESSION"* — 100k token dengan Opus, bertanya hal mudah ke Haiku justru **lebih mahal** karena cache Haiku harus dibangun ulang. Pindah model lewat **subagent** dengan "hand-off message".
- *"NEVER ADD OR REMOVE TOOLS MID-SESSION"* — karena tool ada di prefix. Solusi: **Plan Mode sebagai tool** (`EnterPlanMode`/`ExitPlanMode`), bukan swap toolset; **`defer_loading: true`** + tool search untuk MCP, bukan remove.
- *"Monitor your cache hit rate like you monitor uptime. We alert on cache breaks and treat them as incidents."*
- *"Fork operations need to share the parent's prefix."*

### 4.2 OpenAI Codex / Responses API

**ACTUALLY READ** · https://learn.chatgpt.com/api/docs/guides/compaction

- **Server-side compaction**: set `context_management` dengan `compact_threshold` (contoh: 200.000) pada `POST /responses`; server menjalankan pass saat token melintasi ambang; stream menyertakan **encrypted compaction item**.
- Item compaction **opaque**: *"not intended to be human-interpretable."* ← konsekuensi besar: Anda tidak bisa mengaudit atau mengedit apa yang dipertahankan.
- ZDR-friendly bila `store=false`.
- Tip latency: setelah menambahkan output items, boleh **membuang item sebelum compaction item terakhir**; jangan prune manual bila memakai `previous_response_id`.
- Saya **tidak** menemukan dokumentasi resmi Codex CLI tentang auto-compact lokal. `docs/developers.openai.com/codex/context` → 404. **GAP.**

### 4.3 OpenCode / Cursor

**GAP.** `https://opencode.ai/docs/context-management/` → 404 (v2 docs). `https://cursor.com/docs/agent/context` → 404. Saya hanya punya bukti tidak langsung:
- Komentar HN: *"Codex has been great at auto managing its context"* vs *"I only struggle with this with Claude Code"* ([hn 50235780](https://news.ycombinator.com/item?id=50235780)).
- HN: *"I use dynamic context compaction in open code plugin. Then modified it further to include eviction. Since I run everything local, speed benefits from keeping context low ~128k... It seems to break around 6M."* (sama, anonim) → **`[UNVERIFIED]`**, anekdot.
- Tool pihak ketiga sebagai bukti nyeri: `compactly` (compact antar task), `lcc` (**compact tanpa merangkum**), `catnap` (*"Stop Claude Code from compacting mid-task"*), semuanya Show HN Okt 2026. **INVENTORIED** — repo tidak dibuka.

### 4.4 Apa yang rusak

**(a) Cache invalidation.** Sudah terdokumentasi vendor (§4.1, §2.14). Ini biaya langsung: prefix dibangun ulang.

**(b) Kehilangan constraint.** Anthropic mengakui *"overly aggressive compaction can result in the loss of subtle but critical context."* Dokumentasi multi-window Anthropic lebih tegas: *"This happens even with compaction, which doesn't always pass perfectly clear instructions to the next agent"* ([harness post](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)). **ACTUALLY READ** — dan kegagalan konkretnya: agen *"running out of context in the middle of its implementation, leaving the next session to start with a feature half-implemented and undocumented"*, lalu sesi berikutnya *"spend substantial time trying to get the basic app working again."*
Solusi mereka: **initializer agent** + **coding agent**, plus artefak `claude-progress.txt` + git history.

**(c) Komplain komunitas.**
- Issue GitHub `anthropics/claude-code#18866` "Auto-compact not triggering on Claude.ai despite being marked as fixed" — 189 poin, **176 komentar** di HN ([hn 46736091](https://news.ycombinator.com/item?id=46736091)). Komentar yang saya baca mayoritas **bukan** soal compaction, melainkan meluber ke kualitas kode Claude Code secara umum (contoh: *"I feel like Claude Code is starting to fall over from being entirely written by LLMs"*). Jadi: sinyal kepercayaan, bukan diagnosis teknik.
- Anekdot langsung soal compaction di [hn 50235780](https://news.ycombinator.com/item?id=50235780): *"I've taken to just manually making it write a handoff file and clearing context completely. I'm pretty much manually compacting instead of my harness doing it."*
- Saran dari thread yang sama: *"I use a harness extension that auto-compacts my context just before the cache expires."* ← trik menarik: jadwalkan compaction **sebelum** TTL habis supaya biaya summarization tetap kena cache.

**(d) Argumen "compaction is lossy".**
- Manus: *"any irreversible compression carries risk"*; *"you can't reliably predict which observation might become critical ten steps later."*
- Cognition: summarization handoff *"is hard to get right"*, mereka **fine-tune model kecil** untuk itu.
- Anthropic: recall dulu, precision kemudian.
- OpenAI: item compaction **opaque** — lossy by design dan tidak dapat diaudit.

### 4.5 Handoff documents

- Anthropic: `claude-progress.txt` + git history sebagai jembatan antar sesi (§4.4b).
- Praktik komunitas: menulis file handoff manual lalu `/clear` (HN di atas).
- `/handoff` skill lokal di mesin ini (AGENTS.md global) memakai pola yang sama — relevan untuk pack ini sebagai bukti praktik nyata, bukan sumber riset.

---

## 5. Arsitektur memori

### 5.1 Filesystem-as-memory

**Sumber:** Manus (§2.10), Anthropic memory tool (file-based, client-side, §2.3), CLAUDE.md/auto memory (§2.7), skills sebagai filesystem bertingkat (§2.6).
**Klaim inti:** kapasitas tak terbatas, persisten, **dapat dioperasikan agen sendiri**, dan — penting — **restorable** (simpan URL/path, bukan isi).
**Biaya:** butuh tool filesystem, butuh disiplin penamaan, dan tidak ada jaminan relevansi (tidak ada retrieval semantik).
**Risiko:** staleness. Berkas memori yang tidak pernah diperbarui menjadi kebenaran palsu yang dimuat setiap sesi.

### 5.2 Vector DB memory

- **mem0** (arXiv [2504.19413](https://arxiv.org/abs/2504.19413)). **ACTUALLY READ (abstrak).** Ekstraksi + konsolidasi + retrieval; varian graph memory. Klaim pada LOCOMO: *"26% relative improvements in the LLM-as-a-Judge metric over OpenAI"*; graph memory **~2%** lebih tinggi dari base; **91% lower p95 latency** dan **>90% penghematan token** vs full-context.
- **Zep/Graphiti** (arXiv [2501.13956](https://arxiv.org/abs/2501.13956)). **ACTUALLY READ (abstrak).** *"temporally-aware knowledge graph engine"*; pada **DMR** mengalahkan MemGPT **94.8% vs 93.4%**; pada **LongMemEval** perbaikan akurasi hingga **18.5%** dengan latency **−90%**.
  - Catatan: blog `blog.getzep.com/zep-beats-memgpt...` sekarang **404** (pindah ke getzep.com). Klaim hidup di paper, bukan blog.
- **Kontradiksi langsung dengan Chroma**: Chroma memakai **LongMemEval yang sama** dan menemukan degradasi kontekstual; Zep memakai LongMemEval dan mengklaim kemenangan. Perbedaan metodologi (subset, prompt cleaning, baseline) tidak saya rekonsiliasi. **Catat sebagai konflik.**

### 5.3 Episodic vs semantic vs procedural

LangChain (via [LangGraph memory concepts](https://langchain-ai.github.io/langgraph/concepts/memory/)): **episodic** = contoh perilaku (few-shot), **procedural** = instruksi/cara, **semantic** = fakta. LangChain memetakan: episodic → few-shot examples; procedural → rules files (CLAUDE.md, Cursor rules); semantic → koleksi fakta + embeddings/knowledge graph. **ACTUALLY READ (via LangChain).**

### 5.4 Memory tools (Anthropic)

Sudah di §2.3. Detail tambahan: memory tool + context editing dikombinasikan → peringatan otomatis sebelum clearing; Claude dapat *"look up previously cleared information from memory files when needed."* **ACTUALLY READ**

### 5.5 Memory poisoning

- Breunig: context poisoning (§1.9) — masuknya halusinasi ke konteks dan rujukan berulang. Dalam sistem memori, ini **persisten**: poisoning bertahan lintas sesi.
- Diskusi HN yang paling substantif justru **menggugat labelnya**: `zby` berargumen *"it is hard to establish how causal it is for the downstream"* dan *"cleaning the context would not fix it—because it would be poisoned on next round"*, sementara `WarmWash` membalas bahwa halusinasi bersifat outlier (mis. 1 dari 10) sehingga flush konteks memang memperbaikinya. **Kontradiksi terbuka soal definisi & remedi.** ([hn 50235780](https://news.ycombinator.com/item?id=50235780))
- Ekosistem alat: **OWASP Agent Memory Guard** (Show HN Mei 2026), pembahasan "Agentic Memory Poisoning" (Jan 2026). **INVENTORIED** — tidak dibaca.

### 5.6 Memory staleness

- HN: *"Old facts in memory don't get deleted, they get contradicted, and the model happily picks whichever one is closer in the prompt."*
- Breunig 2026: *"As we focus more on memory, we also need to think about strategic forgetting. Over time, overly precise memories become conflicted and messy, and nobody has yet figured out how to handle this. I think that's the context problem of tomorrow."* ← **masalah terbuka yang diakui oleh orang yang menulis buku tentang topik ini.**
- Komentar HN yang menyetujui: *"This passage explains why humans have imperfect memory... LLMs don't need perfect memory; that's covered by the computer itself."*

### 5.7 Cross-session memory

- Claude app memory (Sep 2025, rollout Pro/Max Okt 2025): *"project-scoped memory (each project has its own separate memory)"*, incognito chat, kontrol lihat/edit. **ACTUALLY READ** ([anthropic.com/news/memory](https://www.anthropic.com/news/memory)).
- Claude Code: auto memory per-repo, *"shared across worktrees"*, dimuat setiap sesi (200 baris / 25KB pertama). **ACTUALLY READ**
- Subagent dapat punya auto memory sendiri (docs Claude Code menyebut *"Subagents can also maintain their own auto memory"*). **ACTUALLY READ** (satu baris; detail tidak dibaca → partial GAP)

### 5.8 Skills vs memory vs RAG — pembedaan

Sintesis dari sumber yang saya baca (label ini **interpretasi saya**, bukan kutipan tunggal):

| | Apa yang disimpan | Kapan masuk konteks | Ditulis oleh | Risiko utama |
|---|---|---|---|---|
| **Skills** | prosedur/keahlian + file pendukung | on-demand via metadata → body → file | manusia (atau agen saat iterasi) | trigger salah; truncation saat compaction |
| **Memory files** | instruksi & learning proyek | **setiap sesi** (CLAUDE.md, auto memory) | manusia + agen | staleness, poisoning, konflik |
| **RAG / index** | korpus dokumen | saat query/retrieval | pipeline ingest | index basi; recall buruk pada korpus besar (Windsurf) |
| **Filesystem (JIT)** | apa pun yang bisa dibaca tool | saat agen memutuskan | agen sendiri | butuh heuristik navigasi; lambat |

---

## 6. Sub-agent context isolation

### 6.1 Mengapa orchestrator-worker menghemat konteks

- Anthropic: tiap subagent punya window bersih; hanya ringkasan **1.000–2.000 token** yang kembali ([link](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)). **ACTUALLY READ**
- Anthropic multi-agent: *"Subagents facilitate compression by operating in parallel with their own context windows... before condensing the most important tokens for the lead research agent."* Juga *"separation of concerns—distinct tools, prompts, and exploration trajectories—which reduces path dependency."* **ACTUALLY READ**
- Breunig menyebutnya **context quarantine**: *"you start something with a blank history but let it work in the same environment."* **ACTUALLY READ**
- LangChain: bucket **isolate**, termasuk sandbox (CodeAgent) dan state object — isolasi tak harus berarti agen lain; bisa berarti **variabel di environment** yang tidak pernah masuk LLM.

### 6.2 Angka token (Anthropic)

**ACTUALLY READ** · https://www.anthropic.com/engineering/multi-agent-research-system
- **+90.2%** vs single-agent Opus 4 (internal research eval).
- Token usage menjelaskan **80%** varians performa BrowseComp; tiga faktor (token, jumlah tool call, pilihan model) menjelaskan **95%**.
- Agen biasa **~4×** token chat; **multi-agent ~15×**.
- Paralelisasi: lead menjalankan **3–5 subagent** paralel; subagent memakai **3+ tool** paralel; memangkas waktu hingga **90%**.
- Panduan skala: fact-finding sederhana **1 agen, 3–10 tool call**; perbandingan langsung **2–4 subagent, 10–15 call masing-masing**; riset kompleks **>10 subagent**.
- Peringatan: *"most coding tasks involve fewer truly parallelizable tasks than research, and LLM agents are not yet great at coordinating and delegating to other agents in real time."*

### 6.3 Apa yang hilang (handoff compression)

- **Cognition** (§6.4): subagent tidak melihat keputusan implisit → hasil tidak konsisten.
- Anthropic mengakui **synchronous bottleneck**: lead tidak bisa men-steer subagent; satu subagent lambat memblokir semua.
- Mitigasi Anthropic: **artefak ke filesystem** + referensi ringan, bukan copy output besar.
- Anthropic docs multi-window: compaction *"doesn't always pass perfectly clear instructions to the next agent"* — masalah yang sama muncul di boundary agen.

### 6.4 Bantahan Cognition — "Don't Build Multi-Agents"

**ACTUALLY READ** · https://cognition.ai/blog/dont-build-multi-agents · **2025-06-12**

Dua prinsip:
1. **Share context, and share full agent traces, not just individual messages.**
2. **Actions carry implicit decisions, and conflicting decisions carry bad results.**

Contoh Flappy Bird: Subtask 1 (background) dan Subtask 2 (bird) dikerjakan subagent berbeda → gaya visual tidak konsisten, karena *"Subagent 1 and subagent 2 cannot see what the other was doing."* Bahkan menyalin task asli ke tiap subagent tidak cukup: *"in a real production system, the conversation is most likely multi-turn, the agent probably had to make some tool calls to decide how to break down the task, and any number of details could have consequences on the interpretation of the task."*

- Definisi mereka: *"'Context engineering' is the next level of this. It is about doing this automatically in a dynamic system. It takes more nuance and is effectively the #1 job of engineers building AI agents."*
- Resep mereka: **single-threaded linear agent**; untuk task sangat panjang, tambahkan **model kompresor terpisah** — *"This is hard to get right. It takes investment into figuring out what ends up being the key information... Depending on the domain, you might even consider fine-tuning a smaller model (this is in fact something we've done at Cognition)."*
- Pengamatan tentang Claude Code (Juni 2025): *"it never does work in parallel with the subtask agent, and the subtask agent is usually only tasked with answering a question, not writing any code."* Alasan: subagent *"lacks context from the main agent that would otherwise be needed to do anything beyond answering a well-defined question."*
- Sejarah: **edit apply models** gagal karena *"the small model would misinterpret the instructions of the large model"* — analogi langsung untuk handoff subagent.
- Ramalan: *"in 2025, running multiple agents in collaboration only results in fragile systems... I personally think it will come for free as we make our single-threaded agents even better at communicating with humans."*

### 6.5 Perdamaian yang mungkin (catatan saya)

Kedua kubu tidak benar-benar bertentangan pada domain yang sama: Anthropic mengoptimasi **breadth-first research** (paralelisasi sejati, subtask independen), Cognition mengoptimasi **coding long-horizon** (dependensi tinggi, keputusan implisit menumpuk). Anthropic sendiri menulis *"most coding tasks involve fewer truly parallelizable tasks than research"* — yaitu, **mereka setuju** dengan premis Cognition untuk domain coding. Kontradiksinya jadi soal **generalisasi**, bukan fakta.

---

## 7. "Apa yang masuk ke window": prefix statis vs suffix dinamis

**Bagian ini adalah jembatan ke pack caching.** Mekanika caching (TTL, breakpoint, harga per token, `/responses` vs `messages`) sengaja tidak didalami di sini — fokusnya **ketegangan desain**.

### 7.1 Prinsip yang berlaku

- **Static first, dynamic last.** Claude Code: *"The best way to do this is static content first, dynamic content last"* — static system prompt & tools (global) → CLAUDE.md (project) → session context → messages ([blog](https://claude.com/blog/lessons-from-building-claude-code-prompt-caching-is-everything), 2026-04-30). **ACTUALLY READ**
- **Deterministic ordering.** Manus: *"Ensure your serialization is deterministic"*; Claude Code menyebut *"shuffling tool order definitions non-deterministically"* sebagai cara mereka pernah merusak cache.
- **Timestamps.** Manus: timestamp presisi detik di awal system prompt = *"a common mistake"*. Claude Code menyebut *"putting an in-depth timestamp in the static system prompt"* sebagai salah satu dari tiga cara mereka memecahkan urutan.
- **Tool list stability.** Manus: *"unless absolutely necessary, avoid dynamically adding or removing tools mid-iteration"*. Claude Code: *"NEVER ADD OR REMOVE TOOLS MID-SESSION"*; solusi `defer_loading` + tool search + Plan Mode sebagai tool.
- **Cache breakpoint eksplisit** bila provider tidak mendukung incremental prefix caching otomatis; minimal breakpoint harus mencakup akhir system prompt (Manus).

### 7.2 Ketegangan inti: freshness vs prefix stability

| Kebutuhan | Menuntut | Bertabrakan dengan |
|---|---|---|
| Informasi **segar** (waktu, isi file berubah, status git) | edit prefix / re-render | prefix stability |
| **Prefix stabil** (cache hit) | jangan sentuh apa pun sebelum pesan terakhir | freshness |
| **Konteks kecil** (hindari rot) | pruning / clearing / compaction | append-only & prefix stability |
| **Kesalahan terlihat** (Manus) | jangan hapus | context editing / clearing |

**Resolusi yang dipakai industri (bukan satu teori):**
1. **Pindahkan update ke suffix.** Claude Code mengirim `<system-reminder>` di user message/tool result berikutnya, bukan mengedit system prompt — *"Consider if you can pass in this information via messages in the agent's next turn instead."*
2. **Jadikan state sebagai tool, bukan perubahan skema.** Plan Mode via `EnterPlanMode`/`ExitPlanMode`; tool tersedia on-demand via `defer_loading: true`, **bukan** dihapus.
3. **Fork dengan prefix yang sama.** Compaction & sub-work memakai system prompt/tools/history identik supaya cache induk terpakai (*"cache-safe forking"*, §4.1). Ini yang mengubah compaction dari "pasti mahal" menjadi "murah bila cache hangat".
4. **Thresholdkan perusakan.** `clear_at_least` (Anthropic) memastikan pembersihan hanya dilakukan bila token yang dibebaskan cukup untuk membenarkan cache write ulang.
5. **Rewind, bukan compact**, bila tujuannya membuang jalur: rewind memotong ke prefix yang **sudah** ada di cache.

### 7.3 Batas dari prinsip ini

Argumen 2026 "Cache Engineering for Agents" ([arXiv 2610.28577](http://arxiv.org/abs/2610.28577v1)) menunjukkan asumsi prefix-matching **tidak cukup**: dua urutan token identik dapat menghasilkan cache state berbeda bila riwayat operasi cache berbeda. Artinya, seluruh arsitektur "prefix = kunci cache" yang mendasari §7.1 sedang digugat di level serving. **Ini temuan paling penting untuk pack caching** — saya tandai untuk diteruskan.

---

## 8. Kontradiksi & sengketa terbuka

### 8.1 Keep errors in context (Manus) vs hide resolved errors (HumanLayer)

- Manus: *"leave the wrong turns in the context"*; menghapus kegagalan *"removes evidence"*. **ACTUALLY READ**
- HumanLayer Factor 3: *"Consider hiding errors and failed calls from context window once they are resolved."* **ACTUALLY READ**
- Tidak ada sumber yang menjembatani. Mungkin perbedaan domain (coding agent vs workflow agent), tapi keduanya tidak menyatakan itu. **DICATAT, TIDAK DISELESAIKAN.**

### 8.2 Compaction vs cache preservation

- Compaction **harus** mengedit prefix percakapan → invalidasi cache (diakui Anthropic).
- Tetapi Claude Code juga menjadikan cache hit rate sebagai **SEV-level metric** (*"we alert on cache breaks and treat them as incidents"*) dan merancang Plan Mode, `defer_loading`, cache-safe forking justru untuk menghindari invalidasi.
- Resolusi parsial: bedakan **layer**. Conversation layer invalidated; system prompt + project context layer tetap cached. Jadi "compaction membunuh cache" benar untuk sebagian, salah untuk keseluruhan. **Tetap merupakan trade-off aktif, bukan masalah selesai.**
- Suara praktisi yang menolak framing ini: *"if we have turns [A,B,C,D,E] and we decide that turn C is useless context, then we lose our cache for the [D,E] segment"* ([hn 50235780](https://news.ycombinator.com/item?id=50235780)) — benar secara mekanika, dan itu sebabnya orang memilih **rewind** atau **cache-expiry-timed compaction** alih-alih pruning di tengah.

### 8.3 RAG vs long context vs agentic grep

- **"RAG is dead"** (semangat 2024–2025, dikritik Breunig sebagai *"the height of the 'RAG is dead' moment"*).
- **"Stop Saying RAG Is Dead"** (Hamel & Clavié, 2025): *"LLMs are frozen at training time. Million-token context windows don't change the economics of stuffing everything into every query."* **ACTUALLY READ**
- **Agentic grep menang untuk kode**: Anthropic — glob/grep *"effectively bypassing the issues of stale indexing and complex syntax trees"*; Windsurf — embedding search *"becomes unreliable... as the size of the codebase grows."*
- **Tetapi** Chroma & NoLiMa menunjukkan "taruh semua di konteks" juga gagal.
- Yang **tidak** disepakati: apakah retrieval yang baik (reranking, hybrid, graph) menyelesaikan masalah, atau apakah masalahnya memang **panjang konteks itu sendiri** dan karenanya retrieval apa pun hanya menunda. Hamel/Clavié condong ke yang pertama; Chroma condong ke yang kedua.

### 8.4 Filesystem memory vs vector memory

- **Filesystem**: kapasitas tak terbatas, agen-operable, restorable (Manus, Anthropic memory tool, CLAUDE.md). Tidak ada retrieval semantik.
- **Vector/graph**: mem0, Zep/Graphiti — retrieval terukur, klaim latency/token besar (**91% lower p95**, **>90% token saving**, **18.5% akurasi**).
- **Kubu ketiga** yang muncul 2026: *memori sebagai SQLite/file tunggal, tanpa vector DB* — Show HN `remembrane`, `agent-vfs`, `AgentKV`, dan (dikutip HN) Google PM yang *"ditching vector databases"*. **INVENTORIED** — tidak diverifikasi.
- Breunig 2026 condong ke filesystem + **strategic forgetting**, dan menyatakan masalah forgetting **belum terpecahkan** oleh siapa pun.

### 8.5 Hand-written summaries vs model-generated

- Model-generated dominan (compaction Claude Code, OpenAI server-side, mem0/Graphiti).
- Cognition **fine-tune model kecil** untuk kompresi → model-generated tapi terspesialisasi.
- OpenAI membuatnya **opaque** → tidak bisa diedit manusia.
- Praktik manusia: `/compact <instructions>` (memberi fokus), *"Compact instructions"* di CLAUDE.md, dan file handoff yang **ditulis tangan** (praktik HN).
- HN menunjukkan skeptisisme terhadap kompresi otomatis: *"Show HN: Lcc – compact Claude Code sessions without summarizing them"* — yaitu, ada pasar untuk **tidak** merangkum.

### 8.6 "Context engineering = prompt engineering rebrand"

- **Pro-rebrand**: Karpathy, Willison (*"I think this one may have sticking power"*), Anthropic (*"natural progression"*), Cognition (*"the next level of this"*).
- **Skeptis**: komentar HN *"Doesn't seem to say anything much anyway that any 'prompt engineer'... doesn't already know"*; *"Context engineering is just software engineering for LLMs"* ([Inngest, Agu 2025](https://www.inngest.com/blog/context-engineering-is-software-engineering-for-llms), 7 poin di HN); *"why this term coining? The phenomena and strategies aren't specific to LLMs but are well known from other areas of computer science (and psychology)"* ([hn 50235780](https://news.ycombinator.com/item?id=50235780)).
- **Eskalasi 2026**: Breunig sendiri menambah istilah ketiga — **harness engineering** — yang memperkuat tesis bahwa penamaan ini memang bergeser cepat dan mungkin akan bergeser lagi.
- **Bertahan**: Anthropic menulis *"the challenge isn't just crafting the perfect prompt—it's thoughtfully curating what information enters the model's limited attention budget at each step."* Substansi berbeda (state vs kalimat), labelnya diperdebatkan.

### 8.7 Skeptisisme metodologis terhadap bukti "context rot"

- Klaim Chroma & NoLiMa kuat, tetapi tugasnya sintetis; Chroma sendiri mengakui *"this evaluation is not exhaustive of real-world use cases."*
- Counter-anekdot di HN: *"I don't really notice that large of a change until around 700-800k context and even then it isn't as bad as it used to be. I suspect that... long horizon RLVR tasks have helped with this quite a bit."* → model 2026 mungkin lebih tahan; bukti Chroma berasal dari generasi model 2025.
- Breunig (2026) tetap memakai ambang pribadi **200–300k**, tetapi audiensnya (setengah ruangan) melaporkan mengisi sampai 1M.

---

## 9. Ledger acceptance

| Gate | Status | Bukti |
|---|---|---|
| **Research** (sumber terkumpul) | **COMPLETE (dengan gap)** | 47 file raw di `raw/b/`; ~30 sumber benar-benar dibaca (lihat §10) |
| **Canonical definitions** | **COMPLETE** | Anthropic, Karpathy (sekunder), LangChain, Manus, Chroma, MemGPT/Letta, Willison, HumanLayer, Breunig 2025+2026 |
| **Techniques with cost/benefit** | **COMPLETE** | §2, 14 teknik, masing-masing dengan sumber |
| **Context rot empirical numbers** | **LIMITED** | Chroma, Lost-in-the-Middle, RULER, NoLiMa, LongBench **READ**; Databricks **GAGAL DIBUKA** (angka via Breunig = `[UNVERIFIED]`); AbsenceBench/MRCR/Gemini report **INVENTORIED** |
| **Production compaction** | **LIMITED** | Claude Code + OpenAI **READ**; OpenCode & Cursor docs **404 → GAP**; komunitas: HN threads dibaca |
| **Memory architectures** | **COMPLETE (dengan catatan)** | Filesystem, mem0, Zep/Graphiti, Anthropic memory tool, CLAUDE.md — semua **READ**; Letta docs **PARTIAL** |
| **Sub-agent isolation** | **COMPLETE** | Anthropic 15×/+90.2%/1–2k token & Cognition **READ** penuh |
| **Prefix stability ↔ caching** | **COMPLETE** | Claude Code caching doc + blog, Manus, Anthropic context editing, arXiv 2610.28577 |
| **Contradictions** | **COMPLETE** | 7 sengketa terdokumentasi di §8 |
| **Independent review** | **NOT APPLICABLE** | Ini pack riset, bukan perubahan kode |
| **Behaviour verification** | **NOT APPLICABLE** | Tidak ada kode yang diubah |
| **UI verification** | **NOT APPLICABLE** | — |

**Kesimpulan gate:** **PARTIAL** — dua area (Databricks §3.5, OpenCode/Cursor §4.3) gagal diverifikasi dan ditandai eksplisit. Sisanya lengkap dengan bukti yang bisa dijalankan ulang (raw files tersimpan).

---

## 10. Daftar sumber (INVENTORIED / ACTUALLY READ / UNREAD)

### ACTUALLY READ (isi dibaca di sesi ini)

1. https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents — 2025-09-29
2. https://blog.langchain.com/context-engineering-for-agents/
3. https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus — 2025-07-18
4. https://research.trychroma.com/context-rot
5. https://www.dbreunig.com/2025/06/22/how-contexts-fail-and-how-to-fix-them.html — 2025-06-22
6. https://www.dbreunig.com/2025/06/26/how-to-fix-your-context.html — 2025-06-26
7. https://www.dbreunig.com/2026/10/24/the-state-of-context-engineering.html — 2026-10-24
8. https://simonwillison.net/2025/Jun/27/context-engineering/ — 2025-06-27
9. https://github.com/humanlayer/12-factor-agents/blob/main/content/factor-03-own-your-context-window.md
10. https://arxiv.org/abs/2310.08560 — MemGPT
11. https://arxiv.org/abs/2307.03172 — Lost in the Middle (abstrak + HTML)
12. https://arxiv.org/abs/2404.06654 — RULER
13. https://arxiv.org/abs/2502.05167 — NoLiMa
14. https://arxiv.org/abs/2308.14508 — LongBench
15. https://arxiv.org/abs/2505.06120 — Context Clash / multi-turn (abstrak)
16. https://arxiv.org/abs/2504.19413 — mem0 (abstrak)
17. https://arxiv.org/abs/2501.13956 — Zep (abstrak)
18. https://www.anthropic.com/engineering/multi-agent-research-system
19. https://cognition.ai/blog/dont-build-multi-agents — 2025-06-12
20. https://www.anthropic.com/news/context-management — 2025-09-29
21. https://docs.claude.com/en/docs/build-with-claude/context-editing
22. https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills
23. https://code.claude.com/docs/en/context-window
24. https://code.claude.com/docs/en/prompt-caching
25. https://code.claude.com/docs/en/costs
26. https://code.claude.com/docs/en/memory
27. https://claude.com/blog/lessons-from-building-claude-code-prompt-caching-is-everything — 2026-04-30
28. https://learn.chatgpt.com/api/docs/guides/compaction
29. https://www.anthropic.com/news/memory — 2025-09-11
30. https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
31. https://hamel.dev/notes/llm/rag/not_dead.html
32. https://docs.letta.com/concepts/memgpt (partial)
33. HN: [44427757](https://news.ycombinator.com/item?id=44427757) (915 pts), [46736091](https://news.ycombinator.com/item?id=46736091) (189 pts, 176 c), [50235780](https://news.ycombinator.com/item?id=50235780) (275 pts) — komentar diekstrak
34. arXiv [2610.28577](http://arxiv.org/abs/2610.28577v1), [2610.02687](http://arxiv.org/abs/2610.02687v2), [2609.27354](http://arxiv.org/abs/2609.27354v1), [2609.11728](http://arxiv.org/abs/2609.11728v1) — abstrak

### INVENTORIED (judul/URL/angka diketahui, isi belum dibaca)

- https://www.databricks.com/blog/long-context-rag-performance-llms — **fetch gagal 3×** → `[UNVERIFIED]`
- https://storage.googleapis.com/deepmind-media/gemini/gemini_v2_5_report.pdf — kutipan via Breunig
- AbsenceBench, MRCR, Latent List, Graphwalks — disebut Chroma
- https://agents.md/
- https://opencode.ai/docs/context-management/ — **404**
- https://cursor.com/docs/agent/context — **404**
- https://blog.getzep.com/zep-beats-memgpt-claiming-the-top-spot-in-ai-memory/ — **404** (pindah domain)
- OWASP Agent Memory Guard; "Agentic Memory Poisoning" (Jan 2026)
- Show HN: compactly, lcc, catnap, remembrane, agent-vfs, AgentKV
- https://www.inngest.com/blog/context-engineering-is-software-engineering-for-llms
- https://www.llamaindex.ai/blog/rag-is-dead-long-live-agentic-retrieval
- arXiv 2505.03275 (tool RAG 3×) — dikutip LangChain, tidak dibuka
- arXiv 2605.20382 "Do as I Say, Not as I Do" — dikutip Breunig 2026
- https://arxiv.org/abs/2609.37725 (suffix cache) — disebut komentator HN, **tidak diverifikasi keberadaannya**

### UNREAD / GAP

- Dokumentasi resmi OpenCode v2 dan Cursor tentang compaction (keduanya 404 saat diakses).
- Detail lengkap Letta memory blocks / archival memory / sleep-time compute.
- Mekanisme internal Codex CLI auto-compact (dokumentasi publik tidak ditemukan).
- Semua paper yang hanya saya baca abstraknya: angka di dalam tabel tidak diverifikasi.
- Studi Databricks (angka 32k) — **tidak terverifikasi langsung**.

---

## 11. Catatan untuk pack lain (bridge)

1. **Cache-safe forking** (§4.1) adalah pola paling transferable: setiap operasi "side computation" (compaction, summarization, skill execution) harus memakai **system prompt, tools, dan history identik** dengan induk, lalu menambah instruksi sebagai pesan terakhir. Kalau tidak, prefix divergen di token pertama dan Anda membayar uncached penuh.
2. **`clear_at_least`** adalah parameter yang secara eksplisit meng-*encode* trade-off cache-vs-konteks. Pack caching sebaiknya memperlakukannya sebagai contoh kanonik "cache economics sebagai API surface".
3. **Klaim arXiv 2610.28577** bahwa *prefix matching insufficient for correct cache reuse* berpotensi mengubah asumsi dasar pack caching. Perlu verifikasi independen.
4. **Angka 95% auto-compact** (LangChain) vs ambang configurable (docs Anthropic) perlu diklarifikasi sebelum dikutip sebagai fakta.

---

*Ditulis 7 November 2026. Semua raw fetch tersimpan di `research/agentic-deepdive/raw/b/` (47 file) dan dapat direproduksi ulang dengan `curl -s "https://r.jina.ai/<URL>"`.*
