# Paket J — Sumber X/Twitter (Berhasil Diakses via OpenCLI)

> Ditulis 7 November 2026. **Melengkapi dan sebagian MENGGANTIKAN** bagian §6 paket F, yang sebelumnya menyatakan X "GAGAL diakses".
> Konvensi: `[X-READ]` = tweet dibaca langsung dari API X via `opencli twitter`; `[X-SNIPPET]` = hanya fields ringkas.

---

## 0. Catatan metodologis: mengapa dua jalur berbeda

Percobaan pertama memakai **twitter-cli** (`twitter search`), yang gagal:

```
WARNING twitter_cli.client: Failed to init ClientTransaction: 'NoneType' object has no attribute 'group'
error: Twitter API error (HTTP 404)
```

Penyebabnya bukan kredensial — kredensial **ada dan valid** (dicek: `twitter status` → `authenticated: true`). Penyebabnya adalah **`search` di twitter-cli memang tidak stabil** karena X memindahkan endpoint GraphQL. Ini sudah tercatat di dokumentasi Agent Reach sendiri:

> "搜索推文（Twitter 频繁改 GraphQL 端点，可能 404）" — https://github.com/Panniantong/agent-reach `references/social.md` `[READ]`

Jalur yang **berhasil** adalah **OpenCLI** (`opencli twitter`), yang menjalankan browser dengan sesi login aktif dan membaca tab search sungguhan. Ini mengonfirmasi aturan di skill: **untuk platform login-backed, pilih backend sesuai `active_backend`, jangan default ke CLI pertama.**

| Perintah | twitter-cli | opencli |
|---|---|---|
| `search` | ❌ HTTP 404 | ✅ **berhasil** |
| `user-posts` / `tweets` | ✅ berhasil | ✅ berhasil |
| `status` / `whoami` | ✅ | ✅ |
| Reddit `search` | (tidak ada) | ❌ LOGIN_WALL (403) |
| Reddit `popular` | (tidak ada) | ✅ berhasil |
| Reddit `whoami` | (tidak ada) | ✅ berhasil (u/Next-Significance705) |

**Status Reddit**: login valid, `popular` jalan, tapi `search`, `hot`, `subreddit` semuanya kena **WAF 403** (`LOGIN_WALL`). Ini pembatasan sisi Reddit untuk endpoint komunitas dari IP ini, bukan masalah konfigurasi. `[VERIFIED-GAGAL]`

---

## 1. TEMUAN TERBESAR: Harness Leaderboard

Ini adalah **satu-satunya pengukuran publik yang mengisolasi harness sebagai satu-satunya variabel, dengan confidence interval dan tiga percobaan per task.** Untuk topik kompendium ini, ini adalah bukti terkuat yang ada — lebih kuat dari klaim Synopticon di paket A yang belum terverifikasi.

### 1.1 Angka inti

Sumber: Joël Niklaus, tweet 5 Nov 2026 — https://x.com/joelniklaus/status/2118373808692437403 `[X-READ]`
Blog: https://huggingface.co/spaces/joelniklaus/harness-leaderboard (file `docs/blog/post.md`) `[READ]`
Leaderboard: https://huggingface.co/spaces/joelniklaus/harness-leaderboard `[READ]` (data JSON)
Trajektori: https://huggingface.co/buckets/joelniklaus/harness-leaderboard `[READ]` (URL)

| Metrik | Nilai |
|---|---|
| Total trial di papan | **28.849** |
| Biaya inference | **$4.746** (GLM-5.3-Flash $2.168 · DeepSeek-V4.1-Flash $1.297 · Flint $1.281) |
| Waktu agen bekerja | **15.596 jam** |
| Stage penuh (termasuk re-run/gagal/cap) | 31.645 trial dalam 28 run; $3.907 inference + ≤791 jam-H200 ($3.956) |
| Harness | **9**, versi terpin |
| Model | GLM-5.3-Flash, DeepSeek-V4.1-Flash, Flint |
| Benchmark | Terminal-Bench 2.1 (87 task) + DeepSWE v1.1 (111 task) |
| Percobaan per task | 3 |
| Trial per model per effort | 5.346 (198 task × 9 harness × 3) |

### 1.2 Hasil: selisih 24 poin

Dikutip langsung dari blog post `[READ]`:

> "averaged over three open models, that choice moves the score by **24 points**: from **27.3% for OpenClaw** to **51.4% for mini-swe-agent**, a bash-only agent, with Kimi Code, Hermes Agent, Pi and Claude Code statistically tied."

**Perhatikan yang menang**: `mini-swe-agent` — agen **bash-only** dari Princeton/Stanford. Bukan harness dengan fitur terbanyak. Ini adalah kritik paling langsung terhadap asumsi "harness yang lebih canggih lebih baik".

### 1.3 Yang paling penting untuk tesis kompendium

Dua angka ini adalah jawaban langsung atas pertanyaan "apakah efek harness itu nyata atau cuma noise":

> "**Swapping the harness changes the outcome of 29,1% of tasks, against 23,4% for a rerun.**" `[READ]`

Artinya: mengganti harness mengubah hasil **lebih banyak** daripada menjalankan ulang task yang sama. Harness effect **lebih besar dari variance run-to-run**. Ini mengonfirmasi tesis "harness adalah variabel performa kelas satu" dengan metodologi yang benar.

Pendukung dari sumber lain yang dikutip blog: pada SWE-bench Verified, *"swapping the harness flipped as many tasks as rerunning the same one"* (Liu and Han, 2026, arXiv 2610.04433). `[VIA-blog]`

### 1.4 Biaya: selisih 11,7x

`[READ]`

- Harness terbaik bergantung model: **mini-swe-agent** pada GLM-5.3-Flash, **Hermes Agent** pada DeepSeek-V4.1-Flash, **Kimi Code** pada Flint.
- **mini-swe-agent** seri-di-pertama pada ketiga model.
- **OpenCode dan OpenClaw finis terakhir di semua model.**
- Biaya per task terselesaikan pada GLM-5.3-Flash: **$0,160 dengan Pi** vs **$0,829 dengan OpenCode** (5,2x).
- Tweet: Pi 49,4% dengan **$0,29/task terselesaikan**, ~45% lebih murah dari mini-swe-agent ($0,53). OpenCode **$3,35/task** — **11,7x** lipat Pi. `[X-READ]`

**Kontradiksi internal yang perlu dicatat**: tweet menyebut OpenCode $3,35/task, blog menyebut $0,829 untuk model yang sama. Kemungkinan agregasi berbeda (lintas model vs satu model). Angka ini **tidak konsisten antar dua sumber penulis yang sama** — catat sebagai ambiguitas, jangan dipilih salah satu tanpa klarifikasi. `[AMBIGU]`

### 1.5 Metodologi yang membuat ini kredibel

`[READ]`

- **Versi terpin** — bukan "latest". Claude Code 2.1.300, Codex 0.162.1, Pi 1.2.0, OpenCode 1.19.0, Hermes 0.22.1, mini-swe-agent 2.4.6, Kimi Code 2.2.0, Qwen Code 0.25.2, OpenClaw 2026.11.1.
- **Reasoning effort ditegakkan lewat proxy metering** pada setiap model call — bukan diserahkan ke harness.
- **95% confidence interval**, **paired bootstrap** untuk menandai harness yang seri dengan pemimpin.
- **Semua trajektori publik.**
- **Deviasi didokumentasikan per harness** (lihat §1.6) — ini langka dan sangat berharga.

Kritik metodologis yang mereka tulis sendiri terhadap papan lain:

> "Artificial Analysis runs each open model in a single harness; Vals AI fixes one harness per benchmark; Harness Bench and Red Hat's Coding Agent Leaderboard vary the harness but **run each task once without confidence intervals**."

### 1.6 Deviasi yang harus didokumentasikan — dan relevansinya untuk cache

Registry `hlb/data/harnesses.json` mencatat deviasi per harness. Beberapa sangat relevan untuk topik cache dan routing: `[READ]`

| Harness | Deviasi | Mengapa penting |
|---|---|---|
| **claude-code** | Request diterjemahkan **Anthropic Messages → Chat Completions** di proxy sandbox, "because the router's Messages route ignores reasoning effort" | Artinya Claude Code **tidak** memakai caching Anthropic native di setup ini. Pelajaran: lapisan translasi bisa menghapus semantik cache. |
| **codex** | Lewat bridge `responses.js` lokal karena router menolak body >100 KB. `web_search` dan `multi_agent` dimatikan. Bridge dikonfigurasi sebagai provider Codex sendiri, jadi **Codex meng-compact riwayat panjang secara lokal dengan prompt-nya sendiri** | Persis pola "cache-safe forking" (paket D2 §1.8) tapi dipaksa oleh keterbatasan router |
| **pi** | `supportsDeveloperRole=false`: dengan thinking on, Pi mengirim system prompt sebagai role `developer` dan zai menolaknya | Perbedaan role dalam wire format mengubah prefix → potensi cache miss |
| **opencode** | Lewat bridge `responses.js`; system prompt sampai sebagai `system message`; **sampling pada default provider (router membuang yang pertama, temperature & top_p = 1)** | Perubahan parameter sampling oleh lapisan perantara = perubahan prompt efektif |
| **hermes** | Custom provider Chat Completions "instead of openai-api (Responses, blocked by the router's 100 KB limit)" | — |
| **kimi-code** | Thinking dinyalakan di `config.toml` supaya effort terkirim | Default tanpa thinking = effort tidak terkirim = perbandingan tidak adil |
| **qwen-code** | Effort di `settings.json` → `model.generationConfig.samplingParams.reasoning_effort`; default tidak mengirim apa pun untuk model non-Qwen | — |
| **openclaw** | Butuh Node 24; adapter Harbor memasang Node 22 | Instalasi bisa gagal diam-diam |

**Pelajaran lintas-cutting**: **lapisan perantara (router, proxy, bridge) secara sistematis merusak semantik yang diasumsikan harness.** Ini adalah cache problem (paket D) dalam bentuk paling konkret: bukan harness yang merusak cache, tapi **middleware di antara harness dan provider**.

---

## 2. Harness Lens: kamus 34 harness

Sumber: https://huggingface.co/spaces/harness-hub/harness-lens `[READ]` (struktur repo)

Ini yang disebut tweet sebagai *"a dictionary of how 34 harnesses differ"* — dan yang paling berharga: **system prompt, compaction prompt, dan mode prompt asli** diekstrak ke JSON.

Daftar 35 harness yang tercatat: `aider, claude-code, cline, codex, continue, copilot-vscode, crush, cuga-agent, deepagents, deepseek-harness, exo, gemini-cli, goose, grok-build, hermes-agent, kamchatka, kilo-code, kimi-code, letta-code, mini-swe-agent, minimax-code, mirror, mistral-vibe, oh-my-pi, open-interpreter, openclaw, opencode, openhands, pi, prime-agent, qwen-code, swe-agent, tardigrade, tau, zcode` `[READ]`

Struktur per harness: `harness.yaml` + `extract.yaml` + `extracted/*.json` yang berisi:

- `system_prompt.json` — system prompt asli
- `compaction_prompt.json` — **prompt compaction asli** (untuk aider, claude-code, cline, codex, continue, dst.)
- `mode_prompt_*.json` — prompt per mode (architect, ask, context, help untuk aider; plan_mode untuk claude-code; plan_mode_prompt untuk codex; yolo_prompt untuk cline)
- `system_prompt_*.json` — varian format edit (diff_fenced, editor, patch, udiff, whole untuk aider)

Contoh yang terverifikasi ada: `harnesses/claude-code/extracted/{system_prompt, system_prompt_lean, compaction_prompt, plan_mode}.json` `[READ]`

**Nilai praktis**: ini memungkinkan **perbandingan prompt nyata antar harness** tanpa menebak — sesuatu yang di kompendium ini sebelumnya hanya bisa dilakukan lewat dokumentasi vendor.

**Juga ada** `data/taxonomy.yaml` — kemungkinan taksonomi dimensi perbandingan. `[INVENTORIED]`

---

## 3. Sumber resmi DeepSeek (terverifikasi dari X)

Dari `@deepseek_ai` dan `@DeepSeekHarness` `[X-READ]`:

### 3.1 DeepSeek Harness Creator Mode (2 Nov 2026)

https://x.com/DeepSeekHarness/status/2117256196227019194 — ❤25.183, 👁 ~338.806 (via akun @deepseek_ai RT)

> "Your Harness. You Define It. Meet **Creator Mode** in DeepSeek Harness. Turn ideas into plugins that you can use, from a design workspace to a sandbox game or a 3D LLM visualizer. What will you create?"

Ini mengonfirmasi tesis plugin-first DeepSeek Harness (paket I §Tema A) sampai ke tingkat fitur produk.

### 3.2 DeepSeek-V4.1-Flash-1017 (17 Okt 2026)

https://x.com/deepseek_ai/status/... ❤37.227, 👁 8.370.496 `[X-READ]`

> "DeepSeek-V4.1-Flash-1017 is here! Stronger benchmark performance, faster task completion, and shorter outputs than the previous version—a **Pareto improvement in performance and cost**. Now live on our website, app, and API. Optimized for **@DeepSeekHarness**, Tencent CodeBuddy, WorkBuddy, and more. **Upgrade to DeepSeek Harness v0.2.1-rc.1 or later** for the best experience with the new model."

Poin penting: vendor model **secara eksplisit menyebut versi harness minimum** untuk performa terbaik. Ini adalah konfirmasi dari sisi lab bahwa model dan harness dioptimasi bersama, bukan terpisah.

### 3.3 DeepInfer + deepseek-recipe (20 Okt 2026)

❤43.677, 👁 7.001.081 `[X-READ]`

> "Introducing **DeepInfer**, our in-house inference framework, now fully open source! Powering DeepSeek-V4.1-Flash at scale with high throughput and low latency. We're sharing our production stack to help the community lower compute costs, reduce energy use, and make AI more affordable."

> "Also open-sourcing **deepseek-recipe** — our production token encoding & decoding component, aligned with the processing logic behind the official DeepSeek API to bring the same API behavior to community deployments."

**Relevansi untuk prompt caching**: `deepseek-recipe` adalah komponen encoding/decoding token produksi. Karena cache DeepSeek berbasis **prefix unit dan interval token tetap** (paket C/D), konsistensi encoding adalah prasyarat agar cache hit di deployment komunitas sama dengan API resmi. Ini adalah koneksi yang belum dieksplisitkan di paket lain. `[INFERENSI — bukan klaim DeepSeek]`

### 3.4 Search & Fetch API + harga (17 Okt 2026)

❤3.494, 👁 994.405 `[X-READ]`

> "🔍 Search & Fetch APIs are now open to everyone! Powered by our in-house search engine, serving hundreds of millions of requests daily worldwide. 💰 Each endpoint: **$0.75 per 1,000 calls**. 📌 Search & Fetch calls via server-side tools in DeepSeek Harness, Claude Code, and Codex are currently free for DeepSeek API users. **Billing starts Oct 31, 2026, at 16:00 UTC.**"

---

## 4. Diskursus X: klaim dan kontraklaim

### 4.1 "Harness adalah setengah produk"

Kumpulan tweet yang menandai pergeseran persepsi `[X-READ]`:

- **@wecko_ai** (7 Nov 2026): *"Same model, different harness, different answers. **The harness is half the product now.**"*
- **@theavgcoder** (4 Nov 2026): *"same model, different harness. **the wrapper matters more than people admit.**"*
- **@shrav_10** (4 Nov 2026): *"You're using Opus 5.5 in both Claude Code and Cursor, the exact same model, but somehow they behave differently."*
- **@DynamicWebPaige** (7 Nov 2026): *"Holding the model fixed and still seeing a **~2x swing in solve rate** -- and **~11.7x difference in cost per solved task** -- is proof of how much the harness actually matters."*
- **@johntigue** (7 Nov 2026), sisi sebaliknya: *"So coding models were gimpy, needing crutches in the harness but no more after many months of RL training on usage. Now the two can now be decoupled. Ergo **up goes the value capture in things like @OpenRouter & @opencode, and down goes that of the models.**"*

Kutipan terakhir adalah **argumen Bitter Lesson versi pasar**: model makin mampu → harness jadi komoditas → nilai pindah ke agregator. Ini persis kontradiksi di README §Kontradiksi 1.

### 4.2 Klaim yang perlu diperlakukan skeptis

- **@LatentOperatorX** (3 Nov 2026, ❤700): *"DeepSeek V4.1 with a HARNESS scored 7.8/10. The same model on OpenCode? Just 5.6/10... Harness scored 2.2 points higher. But it took almost 8× longer and cost 5× more."* `[X-READ]`
  → **Metodologi tidak jelas**: satu prompt ("cheetah animation"), penilaian subjektif 10 poin, bukan benchmark. Angka 8x waktu / 5x biaya justru bertentangan dengan Harness Leaderboard (OpenCode paling mahal, bukan termurah). **Jangan dikutip sebagai bukti.** `[UNVERIFIED]`

- **@akshay_pachaar** (3 Nov 2026, ❤1.344): klaim **UHP (Unified Harness Protocol)** — "a standardized interface for running agent tasks across any agent harness", dengan **HarnessRouter** sebagai server open source. `[X-READ]`
  → Status protokol ini **belum terverifikasi**: tidak ditemukan di paket E (yang mencakup MCP, A2A, ACP, AGENTS.md, Skills) dan tidak ada sumber primer. **Catat sebagai klaim yang perlu diverifikasi**; jangan dimasukkan ke taksonomi protokol sebelum ada spesifikasi resmi. `[UNVERIFIED]`

- **@AnatoliKopadze** (5 Nov 2026, ❤961): klaim Google merilis "free 2-hour course on full Harness engineering". `[X-READ]` → Sumber belum diverifikasi. `[UNVERIFIED]`

- **@0xwhrrari** (19 Sep 2026): mengutip Andrew Ng — *"Prompting will be dead in 6 months. Agent harnesses built with loops and graphs will replace it."* `[X-READ]`
  → Kutipan ini **tidak bisa diverifikasi ke sumber asli** dan gaya retorisnya khas clickbait. `[UNVERIFIED]`

### 4.3 Konten teknis yang berkualitas (bukan engagement farming)

- **@akshay_pachaar** (20 Agu 2026, ❤1.887) — penjelasan paling akurat tentang batas prefix matching yang saya temukan di X: `[X-READ]`

  > "prompt caching matches on an exact prefix, byte for byte... ↳ reorder two cached policy documents and both turn into a miss ↳ cache document A alone and document B alone, then query both, and the second one misses because the model computed its cached state without ever seeing the first... in production this looks like a small fraction of your cached blocks serving almost all the hits. The rest just sits there."
  >
  > Solusinya: **CacheBlend** — "recomputes those few and reuses everything else from the separately cached documents. **multi-document queries run two to four times faster, quality holds, and order stops mattering.** It ships in **LMCache**, which is fully open source."

  Ini melengkapi paket C §5 (yang menyebut CacheBlend, arXiv 2405.16444) dengan **konsekuensi praktis**: urutan dokumen di prefix menentukan cache, dan CacheBlend mengatasi itu.

- **@_avichawla** (3 Sep 2026, ❤784) — **taksonomi empat lapis cache** yang lebih rapi daripada yang ada di paket C: `[X-READ]`

  > "Four caches in LLM serving... ↳ **The KV cache** holds the key and value tensors for every token at every layer, for one active request. ↳ **Prefix caching** keeps those tensors on the server instead. **vLLM stores them in 16-token blocks and identifies each block by a hash that chains in the previous block's hash**, so a block only matches if everything before it matched too. The scheduler stops at the first miss and prefills the suffix from there. ↳ **Prompt caching** is the same reuse that runs on a provider's hardware, with a price sheet attached. Anthropic charges 1.25x the base input rate to write an entry and 0.1x to read it. ↳ **Semantic caching** works differently. It embeds the incoming prompt, runs a similarity search over stored prompts, and returns a stored answer outright when the score is above a threshold... The first three match on exact tokens and cannot change what the model produces. This technique matches on similarity, which means it is quite susceptible to generating a wrong response."

  **Detail teknis vLLM yang penting dan belum ada di paket C**: blok **16 token**, hash **berantai** (block hash incorporates previous hash). Konsekuensi: teks identik setelah prefix yang berubah **tidak bisa dipakai ulang**.

- **@IntuitMachine** (1 Okt 2026, ❤1.061) — ringkasan 10 poin laporan context engineering Anthropic. `[X-READ]` (via ringkasan, sumber primer sudah ada di paket B)

---

## 5. Koreksi terhadap paket F

Bagian §6 paket F menyatakan X **GAGAL diakses**. Itu **tidak lagi benar**. Koreksi:

| Klaim di paket F | Status sekarang |
|---|---|
| "Pencarian X/Twitter langsung: **gagal** (auth)" | **Salah** — kredensial valid; yang gagal adalah `twitter-cli search` (endpoint GraphQL). `opencli twitter search` **berhasil**. |
| "Akun resmi @deepseek_ai... tidak berhasil diambil" | **Salah** — `opencli twitter tweets @deepseek_ai` berhasil mengambil timeline lengkap. |
| "Semua thread Reddit: 429" | **Sebagian benar** — `search`/`hot`/`subreddit` tetap 403 WAF, tapi `popular` dan `whoami` berhasil. Reddit tetap **tidak produktif** untuk riset topik ini. |

---

## 6. Sumber

**X (dibaca langsung via OpenCLI)**
1. Joël Niklaus — Harness Leaderboard announcement. 5 Nov 2026. https://x.com/joelniklaus/status/2118373808692437403 `[X-READ]`
2. @DeepSeekHarness — Creator Mode. 2 Nov 2026. https://x.com/DeepSeekHarness/status/2117256196227019194 `[X-READ]`
3. @deepseek_ai — DeepSeek-V4.1-Flash-1017. 17 Okt 2026 `[X-READ]`
4. @deepseek_ai — DeepInfer + deepseek-recipe. 20 Okt 2026 `[X-READ]`
5. @deepseek_ai — Search & Fetch API & harga. 17 Okt 2026 `[X-READ]`
6. @akshay_pachaar — RAG vs CAG, CacheBlend, LMCache. 20 Agu 2026. https://x.com/i/status/2090427358964830612 `[X-READ]`
7. @_avichawla — Four caches in LLM serving. 3 Sep 2026. https://x.com/i/status/2095445303679988200 `[X-READ]`
8. @_avichawla — 4 types of LLM caching. 23 Okt 2026. https://x.com/i/status/2113617883456766031 `[X-READ]`
9. @DynamicWebPaige — komentar pada Harness Leaderboard. 7 Nov 2026 `[X-READ]`
10. @wecko_ai, @theavgcoder, @shrav_10, @johntigue — diskursus "harness is half the product" `[X-READ]`
11. @LatentOperatorX — klaim 7.8 vs 5.6/10 `[X-READ] [UNVERIFIED]`
12. @akshay_pachaar — UHP / HarnessRouter `[X-READ] [UNVERIFIED]`
13. @AnatoliKopadze — klaim kursus Google `[X-READ] [UNVERIFIED]`
14. @0xwhrrari — kutipan Andrew Ng `[X-READ] [UNVERIFIED]`
15. @IntuitMachine — 10 poin context engineering Anthropic. 1 Okt 2026 `[X-READ]`

**Hugging Face (dibaca langsung)**
16. Harness Leaderboard — blog post `docs/blog/post.md`. https://huggingface.co/spaces/joelniklaus/harness-leaderboard `[READ]`
17. Harness Leaderboard — registry `hlb/data/harnesses.json` (9 harness, versi terpin, deviasi) `[READ]`
18. Harness Leaderboard — `hlb/data/benchmarks.json` `[READ]`
19. Harness Lens — struktur 35 harness + prompt terekstrak. https://huggingface.co/spaces/harness-hub/harness-lens `[READ]`

**Rujukan silang**
20. Liu and Han (2026) — arXiv 2610.04433, tentang harness swap di SWE-bench Verified `[VIA-blog] [UNVERIFIED]`
21. CacheBlend — arXiv 2405.16444 `[VIA-X, sudah ada di paket C]`
22. Agent Reach `references/social.md` — peringatan bahwa `twitter search` bisa 404 `[READ]`

---

## 7. Gap

- **Reddit tetap tidak produktif**: `search` 403, hanya `popular`/`whoami` yang jalan. Untuk riset Reddit perlu sesi browser yang di-refresh manual.
- **Angka biaya OpenCode tidak konsisten** antara tweet ($3,35/task) dan blog ($0,829/task pada GLM-5.3-Flash). Butuh klarifikasi penulis.
- **Harness Lens** baru diperiksa strukturnya; isi `system_prompt.json` dan `compaction_prompt.json` per harness belum dibandingkan. Ini pekerjaan lanjutan yang bernilai tinggi (~35 file × 4 kategori prompt).
- **UHP / HarnessRouter**: perlu verifikasi apakah protokol ini nyata dan punya spesifikasi, atau hanya klaim di thread.
- **arXiv 2610.04433** (Liu and Han) belum dibaca langsung.
