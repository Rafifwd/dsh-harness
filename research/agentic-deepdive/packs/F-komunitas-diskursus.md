# Diskursus Komunitas: X/Twitter, Reddit, Hacker News, V2EX, dan Blog Praktisi

> Korpus riset, 7 November 2026. Fokus: **suara praktisi dan perdebatan**, bukan materi pemasaran.
> Konvensi: `[READ]` = isi dibaca langsung; `[SNIPPET]` = hanya snippet hasil pencarian; `[GAP]` = tidak tercakup.

---

## Batasan metodologis (penting dibaca lebih dulu)

Korpus ini **tidak** berhasil memanen X/Twitter secara langsung. Alasan teknis, dicatat apa adanya:

- `twitter search` mengembalikan `Twitter API error (HTTP 404)` — sesi tidak terautentikasi untuk pencarian. `[VERIFIED-GAGAL 7 Nov 2026]`
- Reddit JSON/RSS mengembalikan **HTTP 429** berulang (rate-limited) dari IP ini. `[VERIFIED-GAGAL]`
- Akibatnya: konten X dan Reddit di bawah ini masuk lewat **kutipan sekunder** (blog, HN, artikel berita) atau **snippet mesin pencari** — dan ditandai sebagai `[SNIPPET]` atau `[VIA-SEKUNDER]`.

Artinya: **bobot evidensial bagian X/Reddit lebih rendah** daripada bagian HN dan blog praktisi, yang benar-benar dibaca penuh. Ini dicatat supaya pembaca tidak salah menilai kekuatan bukti.

---

## Daftar Isi

1. [Garis waktu istilah: prompt → context → harness engineering](#1-garis-waktu-istilah)
2. [Karpathy & Lütke: asal istilah "context engineering"](#2-karpathy--lütke)
3. [Hacker News: cache, harness, dan context (dibaca penuh)](#3-hacker-news)
4. [HN: thread orkestrasi subagent](#4-hn-subagent)
5. [Blog praktisi yang berpengaruh](#5-blog-praktisi)
6. [Reddit & X: yang bisa diselamatkan](#6-reddit--x)
7. [V2EX dan perspektif berbahasa Mandarin](#7-v2ex)
8. [Keluhan operasional nyata](#8-keluhan-operasional)
9. [Kontradiksi terbuka di komunitas](#9-kontradiksi)
10. [Sumber](#10-sumber)

---

## 1. Garis waktu istilah

Pembingkaian paling rapi datang dari Drew Breunig, talk AGNTCon (Okt 2026), "Context Fails & Fixes":

| Tahun | Istilah | Definisi yang ia berikan |
|---|---|---|
| 2023 | **Prompt Engineering** | memilih kata dan contoh yang tepat untuk memunculkan output yang diinginkan dari **satu** panggilan model |
| 2025 | **Context Engineering** | mengisi window konteks secara dinamis dengan informasi yang tepat |
| 2026 | **Harness Engineering** | merancang scaffold, orkestrasi, dan tooling yang memunculkan output yang diinginkan dari **aplikasi agentic** |

Sumber: https://www.dbreunig.com/2026/10/24/the-state-of-context-engineering.html `[READ]`

Kalimat kuncinya: *"Then, as we moved more of these tools out of the context and into code, we started calling it harness engineering."* `[READ]`

**Ini penting untuk penamaan topik**: "harness engineering" bukan istilah pemasaran baru — ia adalah penanda pergeseran ketika sebagian besar teknik context engineering pindah dari dalam prompt ke dalam kode.

### 1.1 Tesis Breunig: pekerjaannya adalah tahu kapan deterministik, kapan probabilistik

Judul talk-nya: *"The Job is Knowing When to Be Deterministic & When to Be Probabilistic"*. `[READ]`

Enam taktik yang ia rumuskan (Fig 15): `[READ]`
1. **Context Augmentation**
2. **Tool Loadout**
3. **Context Quarantine**
4. **Context Pruning**
5. **Context Summarization** (= compaction)
6. **Context Offloading**

Dan klaimnya: *"Put it all together and it's about 16 lines of changes. Four fixes, one loop."* `[READ]` — maksudnya, pola-pola ini secara individual sederhana; yang sulit adalah memilih kapan memakainya.

### 1.2 Empat mode kegagalan konteks (2025, diperbarui 2026)

Dari "How Long Contexts Fail" (22 Jun 2025), https://www.dbreunig.com/2025/06/22/how-contexts-fail-and-how-to-fix-them.html `[READ]`:

1. **Context Poisoning** — halusinasi/error masuk ke konteks dan dirujuk berulang. Contoh: agen Gemini 2.5 yang bermain Pokémon, dari laporan teknis Gemini 2.5 — *"many parts of the context (goals, summary) are 'poisoned' with misinformation about the game state, which can often take a very long time to undo. As a result, the model can become fixated on achieving impossible or irrelevant goals."* `[READ]`
2. **Context Distraction** — konteks tumbuh begitu panjang sehingga model terlalu fokus pada konteks dan mengabaikan yang dipelajari saat training. Kutipan laporan Gemini 2.5: *"as the context grew significantly beyond 100k tokens, the agent showed a tendency toward favoring repeating actions from its vast history rather than synthesizing novel plans."* `[READ]`
   - Untuk model lebih kecil, langit-langitnya jauh lebih rendah. Studi Databricks (dikutip Breunig): kebenaran mulai turun sekitar **32k** untuk Llama 3.1 405b, dan lebih awal untuk model lebih kecil. `[VIA-SEKUNDER — sumber Databricks gagal di-fetch, lihat paket B]`
3. **Context Confusion** — konten superflu masuk dan memengaruhi jawaban. Bukti: Berkeley Function-Calling Leaderboard v3 menunjukkan **setiap** model tampil lebih buruk bila diberi lebih dari satu tool; dan semua model kadang memanggil tool yang tidak relevan meski tidak ada fungsi relevan yang disediakan. `[READ]`
   - Contoh konkret: paper GeoEngine (46 tool) — Llama 3.1 8b terkuantisasi gagal dengan 46 tool meski masih di dalam window 16k, tapi berhasil dengan 19 tool. `[READ]`
4. **Context Clash** — bagian konteks saling bertentangan. Paper Microsoft + Salesforce (arXiv 2505.06120) memecah prompt benchmark menjadi beberapa pesan bertahap: **penurunan rata-rata 39%**; skor o3 jatuh dari **98,1 → 64,1**. Kutipan: *"when LLMs take a wrong turn in a conversation, they get lost and do not recover."* `[READ]`

---

## 2. Karpathy & Lütke

Dikutip oleh Simon Willison di https://simonwillison.net/2025/jun/27/context-engineering/ (27 Jun 2025) `[READ]` — jadi ini **kutipan sekunder dari tweet**, bukan tweet yang dibaca langsung `[VIA-SEKUNDER]`:

**Tobi Lütke (CEO Shopify)**, tweet 1935533422589399127:
> "I really like the term 'context engineering' over prompt engineering. It describes the core skill better: the art of providing all the context for the task to be plausibly solvable by the LLM."

**Andrej Karpathy**, tweet 1937902205765607626:
> "+1 for 'context engineering' over 'prompt engineering'. People associate prompts with short task descriptions you'd give an LLM in your day-to-day use. When in every industrial-strength LLM app, context engineering is the delicate art and science of filling the context window with just the right information for the next step. Science because doing this right involves task descriptions and explanations, few shot examples, RAG, related (possibly multimodal) data, tools, state and history, compacting [...] Doing this well is highly non-trivial. And art because of the guiding intuition around LLM psychology of people spirits."

Komentar Willison yang paling berguna: *"It turns out that inferred definitions are the ones that stick."* Ia berargumen istilah "prompt engineering" gagal bukan karena kurang tepat, tapi karena orang menyimpulkan definisi yang meremehkan. `[READ]`

Catatan: Anthropic juga mengutip tweet Karpathy yang sama di "Effective context engineering for AI agents" — jadi ada konvergensi rujukan antara Anthropic dan Willison pada satu tweet. `[READ]`

---

## 3. Hacker News

Thread HN adalah **sumber komunitas terbaik** di korpus ini karena dapat dibaca penuh lewat Algolia API.

### 3.1 "The State of Context Engineering" — 275 poin, 25 Okt 2026

https://news.ycombinator.com/item?id=50235780 `[READ]`

Komentar paling berguna, dengan nama pengguna anonim:

- Tentang diagnosis: *">This is the advice I keep giving now. Someone says, 'My coding agent's doing something weird. Claude's been nerfed.' And I ask, 'How big is your context?'"* — tapi ada bantahan penting: *"if there's too little information, it also ends up working in strange ways. Most AGENT code anti-patterns work well at a medium amount of context, but when there's too much or too little information, they don't behave properly."* `[READ]`

- **Penjelasan cache paling ringkas yang saya temukan di seluruh korpus**: *"It's because the cache comes from the prefix. `f(f(f(A,B),C),D)` is quite different from `f(f(A,B),D)`."* `[READ]` — ini rumusan satu baris yang lebih jelas dari banyak dokumentasi vendor.

- Tentang prunning konteks pra-compaction: *"if we have turns [A, B, C, D, E] and we decide that turn C is useless context, then we lose our cache for the [D, E] segment."* `[READ]`

- Tentang model keputusan untuk pruning: *"I also think decision models for pruning context isn't worthwhile. You're paying to load it into context (of your decision model), in order to save on loading the same data into context (of your generation model). The only way the economics make sense is if you need a much smarter model for the compaction... That sounds like a niche but it really doesn't exist. Cheap models are good enough, and smart models are cheap enough."* `[READ]`

- Tentang strategi yang dipakai: *"Personally, I use a harness extension that auto-compacts my context just before the cache expires. Combined with the default compact-when-full, this ends up being pretty much [ideal]."* `[READ]` — ini konfirmasi independen dari praktisi bahwa pola "idle compaction sebelum TTL" (yang dipakai Claude Code) sudah menjadi praktik komunitas sebelum menjadi fitur resmi.

- Tentang provider-hosted compaction: *"I exclusively use provider native hosted compaction, which if you believe the providers, is the way to go."* — dibantah: *"It's the 'way to go' for them in particular because they hide their reasoning traces, and the compaction has to account for them to be effective, so they have to do it internally, one-size-fits-all. It's not a problem with open models."* `[READ]`

- Pengalaman lokal: *"I use dynamic context compaction in open code plugin... Since I run everything local, speed benefits from keeping context low ~128k. This gets me through a single agent on multiple tasks through the same repo. It seems to break around 6M."* `[READ]`

### 3.2 "The new rules of context engineering for Claude 5 generation models" — 463 poin, 25 Jul 2026

https://news.ycombinator.com/item?id=49051361 (artikel: claude.com/blog) `[READ]`

Kritik yang berulang di komentar, semuanya soal **disiplin vs gaya**:

- *"I've always thought that extensive throat-clearing and prefixing the Treaties of Westphalia-length instructions into the context window was unnecessarily baroque when you can just talk to the agent."* `[READ]`
- *"I was surprised by how abstract the article was."* `[READ]` — kritik bahwa panduan vendor cenderung abstrak dan tidak operasional.

**Kontra-narasi paling berharga**: kisah konkret ketika mendelegasikan justru merugikan.

> *"I asked the LLM to rename a variable. It took it some minutes or so. With IDE by hand it would have been seconds."* `[READ]`

> *"The other day I asked it to update a handful of files using a new pattern I built... Well, it spun up multiple agents, each taking a different approach (one writing a Perl script, the other just doing fancy regex, etc) and 30 minutes later had the result... if it's something minor, I'll ask Claude about it, and get the gist of what I need to do, and just do it myself."* `[READ]`

Bantahan yang tajam: *"I'm hard pressed to believe it didn't also take 10 minutes of your time checking in and head shaking and reviewing and testing."* `[READ]`

Dan poin desain yang belum terpecahkan: *"The annoying issue sometimes is that while it is faster to do it yourself, the context of the LLM is not updated. So now you have to mention that and mentioning it is a bit fuzzier sometimes than the LLM simply doing the rename itself, so the context stays up to date."* `[READ]`

→ Usulan yang muncul di thread: *"This feels like a good place for tighter integration between editors and agents. The editor could notify the agent of user authored changes."* `[READ]`

**Ini adalah keluhan desain harness yang belum terjawab**: bagaimana membuat agen sadar perubahan manual manusia tanpa merusak cache dan tanpa harus menceritakannya lewat prompt.

### 3.3 "Is grep all you need? How agent harnesses reshape agentic search" — 164 poin, 9 Jun 2026

https://news.ycombinator.com/item?id=48460863 (paper: arXiv 2605.15184) `[READ]`

- Kritik metodologis: *"I wish they also had compared against something like MeiliSearch or Algolia."* — dan tanggapan bahwa Typesense/Meilisearch layak dibandingkan. `[READ]`
- Pertanyaan praktis yang sangat relevan dengan cache: *"I have a hook that rewrites grep to rg but lately I wonder if this is actually wasteful as the model is so biased to grep, is there a way to shim/alias?"* — jawaban: *"Many harnesses are doing this already, 'Grep' is the tool name, ripgrep is the implementation."* `[READ]`
- Perspektif alternatif: pengalaman dengan Palantir "Ontology" graph framework untuk agen legal — argumen bahwa **data terstruktur** mengalahkan pencarian teks biasa. `[READ]`

### 3.4 Diskusi cache: tiga thread, satu tema

Thread yang dibaca penuh di paket D (silang-rujuk):

- **$38k AWS Bedrock bill** — https://news.ycombinator.com/item?id=47933355 `[READ]`
- **Komentar tentang harness mengubah konteks sebelumnya** — https://news.ycombinator.com/item?id=48257820 `[READ]`
- **"The thing that surprises me is that any of the popular harnesses break cache this way"** — https://news.ycombinator.com/item?id=50125430 `[READ]`

Kutipan dari thread terakhir yang layak diulang di sini karena bernuansa:

> *"It's easy to break the cache and there's a number of very valid usecases (mostly context management such as compaction or tool shaking). Not to mention that it can be **very strategic to break context**. E.g., after chasing a bug for a while it does make sense to summarise all the approaches that did not work so that you have more context available for newer approaches. Getting 99% cache hit rates while providing a good user experience is the hard part!"* `[READ]`

Dan bantahan dari komentator lain: *"I've never seen a case where mucking with the prefix to a long context pays off."* `[READ]`

### 3.5 Thread HN bernilai tinggi yang belum dibaca penuh `[INVENTORIED]`

Dicatat sebagai indeks untuk riset lanjutan:

| Poin | Tanggal | Judul | URL |
|---|---|---|---|
| 682 | 2026-07-31 | qm – Multiplayer agent harness for work | item 49126604 |
| 473 | 2026-03-17 | Get Shit Done: meta-prompting, context engineering, spec-driven dev | item 47417804 |
| 312 | 2026-08-22 | Munder Difflin – Agent harness to run an office of your clones | item 49398152 |
| 306 | 2025-12-16 | Prompt caching for cheaper LLM tokens | item 46290620 |
| 288 | 2025-09-09 | How to use Claude Code subagents to parallelize development | item 45181577 |
| 182 | 2026-05-02 | The agent harness belongs outside the sandbox | item 47990675 |
| 177 | 2025-10-23 | Context engineering is sleeping on the humble hyperlink | item 45682164 |
| 173 | 2024-08-18 | Prompt Caching (Anthropic launch) | item 41284639 |
| 107 | 2026-05-29 | Show HN: Zot – yet another coding agent harness | item 48319524 |
| 92 | 2026-04-30 | Show HN: Pu.sh – full coding-agent harness in 400 lines of shell | item 47968112 |
| 81 | 2026-10-19 | Harness2 by Google Research – Recursive Agent Harnessing | item 50151059 |
| 75 | 2026-06-23 | Show HN: peerd – agent harness entirely in browser | item 48646165 |
| 8 | 2026-04-28 | $38k AWS Bedrock bill (sudah dibaca) | item 47933355 |
| 5 | 2026-07-23 | Prompt Caching in Agents | item 49021665 |
| 5 | 2025-11-27 | Tested OpenAI's prompt caching across models – undocumented behavior | item 46070749 |
| 4 | 2026-05-11 | Prompt caching but for RL – 7.5x speedup | item 48100530 |
| 3 | 2026-02-02 | Show HN: Nucleus – enforced permission envelopes (Firecracker) | item 46855770 |
| 2 | 2026-07-06 | Bounding the Blast Radius: survey of prompt-injection defenses | item 48802392 |

---

## 4. HN: thread orkestrasi subagent

- **"How to use Claude Code subagents to parallelize development"** — 288 poin, 9 Sep 2025, item 45181577 `[INVENTORIED]`
- **"Ask HN: What's your experience been with Claude Code subagents?"** — 11 poin, 31 Jul 2025, item 44742081 `[INVENTORIED]`
- **"Show HN: Rayline routes Claude Code subagents to on-device and cheaper models"** — 11 poin, 8 Jun 2026, item 48448372 `[INVENTORIED]`

Thread terakhir menarik karena menyentuh langsung titik gesek antara **model routing** dan **prompt caching**: merutekan subagent ke model lebih murah berarti cache parent tidak berlaku untuk anak (lihat paket D2 §1.5). `[INVENTORIED]`

- **"Show HN: Agent-pd – A zero-token audit log to catch rogue Claude Code subagents"** — 6 poin, 9 Jun 2026, item 48466954 `[INVENTORIED]` — indikasi bahwa masalah "subagent berbuat di luar kendali" sudah cukup nyata untuk memunculkan produk.

---

## 5. Blog praktisi

### 5.1 Drew Breunig
Paling produktif dan paling sistematis di topik ini. Dua artikel yang dibaca: "How Long Contexts Fail" (2025) dan "The State of Context Engineering" (2026). Lihat §1.2 di atas. Ia juga menulis lanjutan "How to Fix Your Context" (26 Jun 2025). `[READ]`

### 5.2 Simon Willison
Perannya lebih sebagai **penerjemah istilah** dan kurator. Kontribusi spesifik: argumen "inferred definitions are the ones that stick", dan definisi agen yang kemudian diadopsi Anthropic: *agent = LLMs autonomously using tools in a loop* (Simon Willison, 18 Sep 2025). `[READ]`

### 5.3 Geoffrey Huntley — "everything is a ralph loop" (17 Jan 2026)

https://ghuntley.com/loop/ `[READ]`

Argumen paling keras menentang multi-agent di korpus ini:

> *"While I was in SFO, everyone seemed to be trying to crack on multi-agent, agent-to-agent communication and multiplexing. At this stage, it's not needed. Consider microservices and all the complexities that come with them. Now, consider what microservices would look like if the microservices (agents) themselves are non-deterministic—a red hot mess."*

> *"What's the opposite of microservices? A monolithic application. A single operating system process that scales vertically. Ralph is monolithic. Ralph works autonomously in a single repository as a single process that **performs one task per loop**."*

Kontribusi metodologisnya: *"It's important to watch the loop as that is where your personal development and learning will come from. When you see a failure domain — put on your engineering hat and resolve the problem so it never happens again."* `[READ]`

Catatan penting: klaim-klaim besarnya (*"software development is dead - I killed it"*, *"I now won't hire you unless..."*) adalah gaya retoris, bukan klaim empiris. Dipisahkan secara eksplisit di sini.

### 5.4 Amp / Thorsten Ball — "How to build an agent"

https://ampcode.com/notes/how-to-build-an-agent `[READ]` (36 KB, di raw/)

Tesis: agen itu **sederhana** — loop, token, tool, dan yang paling penting umpan balik diagnostik dari compiler. Ini adalah argumen "demistifikasi": kebanyakan kompleksitas harness bukan esensial.

### 5.5 HumanLayer
Dirujuk paket B soal "Factor 3" dan pandangan "hide resolved errors" yang berlawanan dengan Manus. `[VIA-PAKET-B]`

### 5.6 Lilian Weng — "LLM Powered Autonomous Agents" (23 Jun 2023)

https://lilianweng.github.io/posts/2023-06-23-agent/ `[READ]` (48 KB, di raw/)

Tulisan kanonik yang menetapkan pembagian **planning / memory / tool use** — kerangka yang masih dipakai sampai sekarang, dan yang oleh generasi berikutnya diperluas menjadi context engineering. Nilai historisnya: ini titik ketika "agent" berhenti menjadi konsep RL dan menjadi arsitektur sistem.

---

## 6. Reddit & X

### 6.1 Yang berhasil didapat

- **r/AI_Agents**: thread "builders share when multi-agent systems genuinely win vs. when single agent with better context would suffice". Ringkasan sekunder: *"Top responses identify genuine wins in parallel tool execution and independent verification tasks, while multip[le]..."* `[SNIPPET]` — sumber: https://aiweekly.co/node/2459 (3 Jun 2026). **Tidak berhasil membuka thread aslinya** `[GAP]`.
- **r/LocalLLaMA**: disebut Letort bahwa thread-thread di sana "converge on short tool allowlists, hard context caps and compaction for local harnesses". `[VIA-SEKUNDER]`
- **HN 50125430** menyebut pengalaman praktisi: *"collapsing a file's history to a single latest copy (a sensible-looking context optimisation) cut cache hits to about 50%, while grep-plus-offset reads, which match how the models were trained to browse code, preserved caching."* `[VIA-SEKUNDER, via Letort]`

### 6.2 Yang gagal didapat

> **[DIKOREKSI 7 Nov 2026 — lihat `packs/J-x-twitter-sumber.md`]** Bagian ini awalnya menyatakan X gagal total. Itu **tidak benar**. Diagnosis ulang menemukan bahwa kredensial Twitter **valid**; yang gagal adalah `twitter-cli search` (endpoint GraphQL X, 404). Jalur **`opencli twitter`** berhasil penuh: search, timeline akun resmi, dan pembacaan thread. Sumber X yang berhasil dipanen — termasuk penemuan besar **Harness Leaderboard** (28.849 trial, selisih 24 poin) — ada di **paket J**.

- Pencarian X via **twitter-cli**: gagal (HTTP 404 di endpoint search). `[VERIFIED-GAGAL — jalur ini saja]`
- Pencarian X via **opencli twitter**: **BERHASIL**. Lihat paket J. `[BERHASIL]`
- Thread Reddit `search`/`hot`/`subreddit`: **403 WAF**. `[VERIFIED-GAGAL]`
- Thread Reddit `popular`: berhasil, tapi tidak relevan untuk topik ini. `[READ]`
- Akun resmi @deepseek_ai dan @DeepSeekHarness: **berhasil diambil** lewat `opencli twitter tweets`. Lihat paket J §3. `[BERHASIL]`

**Rekomendasi untuk riset lanjutan**: gunakan `opencli twitter search` (bukan `twitter-cli search`) untuk X. Untuk Reddit, masih perlu sesi browser yang di-refresh manual — `search` tetap diblokir meski `whoami` valid.

---

## 7. V2EX

V2EX API publik berfungsi (`https://www.v2ex.com/api/topics/hot.json`), tapi **hot topics saat pengambilan tidak mengandung topik AI/agen sama sekali** — semuanya topik umum (buku, karier, gitar, 双11, BOSS直聘). `[READ]`

Artinya: V2EX **tidak** menghasilkan materi untuk korpus ini pada jendela waktu pengambilan. `[GAP]`

Untuk riset lanjutan, gunakan pencarian node spesifik (mis. node `programmer`, `ai`, `openai`) alih-alih endpoint hot.

---

## 8. Keluhan operasional nyata

Dikumpulkan dari thread HN yang dibaca penuh dan blog:

| Keluhan | Bukti | Sumber |
|---|---|---|
| **Agen macet loop** | Codex sengaja tidak memasang loop detector; harness lain memasang agresif | paket A |
| **Biaya meledak tanpa terasa** | $37.901 tagihan Bedrock; *"a coding agent can run while you sleep"* | HN 47933355 `[READ]` |
| **Delegasi ke agen kadang lebih mahal dari kerja manual** | rename variabel butuh beberapa menit vs detik di IDE | HN 49051361 `[READ]` |
| **Multi-agent mengerjakan hal yang tidak diminta** | "spun up multiple agents, each taking a different approach (one writing a Perl script, the other just doing fancy regex)" | HN 49051361 `[READ]` |
| **Review yang tidak independen / verification theater** | model memverifikasi kodenya sendiri; oracle bias | paket A, paket H |
| **Agen tidak tahu perubahan manual manusia** | *"the context of the LLM is not updated"* | HN 49051361 `[READ]` |
| **Vendor nerf / regresi kualitas** | *"Claude's been nerfed"* → jawabannya sering: konteks kebesaran | HN 50235780 `[READ]` |
| **Harness populer merusak cache** | *"The thing that surprises me is that any of the popular harnesses break cache this way. Is it just an artifact of too much LLM code and not enough tests?"* | HN 50125430 `[READ]` |
| **Subagent berbuat di luar kendali** | munculnya produk audit log khusus subagent | HN 48466954 `[INVENTORIED]` |
| **Compaction menghilangkan constraint** | diakui Anthropic; lihat paket B | paket B |

---

## 9. Kontradiksi di komunitas

### C1. Apakah harness besar itu tanda kematangan atau tanda belum matang?

- **Sisi A** (HN 50125430): *"Is it just an artifact of too much LLM code and not enough tests?"* — harness yang rumit karena ditulis cepat, bukan karena masalahnya rumit. `[READ]`
- **Sisi B** (Claude Code blog): harness dirancang di sekitar kendala cache sejak hari pertama; kompleksitasnya adalah konsekuensi dari kendala nyata. `[READ]`

### C2. Delegasi: menghemat waktu atau memindahkan beban?

- **Sisi A**: agen paralel menghemat waktu wall-clock.
- **Sisi B** (HN 49051361): *"I'm hard pressed to believe it didn't also take 10 minutes of your time checking in and head shaking and reviewing and testing."* `[READ]`

### C3. Cache hit rate sebagai target

Lihat paket D §9 K2. Di komunitas, posisi dominan adalah **skeptis terhadap hit rate sebagai metrik**, berbeda dengan Manus dan Claude Code yang menjadikannya metrik utama. `[READ]`

### C4. Apakah "harness engineering" nyata atau hanya nama baru

- Breunig: ini pergeseran nyata — dari mengisi konteks menjadi merancang scaffold+orkestrasi+tooling di kode. `[READ]`
- Kritik implisit di HN 49051361: *"I was surprised by how abstract the article was"* — panduan tingkat ini sering tidak operasional. `[READ]`

---

## 10. Sumber

**Dibaca penuh**
1. Drew Breunig — How Long Contexts Fail. 22 Jun 2025. https://www.dbreunig.com/2025/06/22/how-contexts-fail-and-how-to-fix-them.html `[READ]`
2. Drew Breunig — The State of Context Engineering (AGNTCon talk). 24 Okt 2026. https://www.dbreunig.com/2026/10/24/the-state-of-context-engineering.html `[READ]`
3. Simon Willison — Context engineering. 27 Jun 2025. https://simonwillison.net/2025/jun/27/context-engineering/ `[READ]`
4. Geoffrey Huntley — everything is a ralph loop. 17 Jan 2026. https://ghuntley.com/loop/ `[READ]`
5. Thorsten Ball (Amp) — How to build an agent. https://ampcode.com/notes/how-to-build-an-agent `[READ]`
6. Lilian Weng — LLM Powered Autonomous Agents. 23 Jun 2023. https://lilianweng.github.io/posts/2023-06-23-agent/ `[READ]`
7. Thariq Shihipar (Claude Code) — Prompt caching is everything. 30 Apr 2026. https://claude.com/blog/lessons-from-building-claude-code-prompt-caching-is-everything `[READ]`

**Hacker News (dibaca penuh)**
8. The State of Context Engineering — 275 pts. https://news.ycombinator.com/item?id=50235780 `[READ]`
9. The new rules of context engineering for Claude 5 — 463 pts. https://news.ycombinator.com/item?id=49051361 `[READ]`
10. Is grep all you need? — 164 pts. https://news.ycombinator.com/item?id=48460863 `[READ]`
11. $38k AWS Bedrock bill. https://news.ycombinator.com/item?id=47933355 `[READ]`
12. Komentar harness mengubah konteks. https://news.ycombinator.com/item?id=48257820 `[READ]`
13. "popular harnesses break cache". https://news.ycombinator.com/item?id=50125430 `[READ]`

**Snippet / sekunder (bobot lebih rendah)**
14. AI Weekly — ringkasan thread r/AI_Agents. https://aiweekly.co/node/2459 `[SNIPPET]`
15. The Decoder — Lütke & Karpathy soal context engineering. https://the-decoder.com/shopify-ceo-and-ex-openai-researcher-agree-that-context-engineering-beats-prompt-engineering/ `[SNIPPET]`

**Gagal diakses**
- X/Twitter search (HTTP 404, auth) · Reddit JSON/RSS (429) · V2EX hot (tidak relevan) · akun resmi lab di X `[GAP]`
