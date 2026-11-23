# Errata & Verifikasi Silang Paket C (Prompt Caching)

> Ditulis 7 November 2026 setelah verifikasi ulang ke sumber primer. Tujuan: memisahkan **kontradiksi sejati** dari **kesalahan baca** dan **pergeseran versi**.

---

## Ringkasan

Paket C melaporkan 5 kontradiksi. Setelah diverifikasi ulang:

| # | Klaim kontradiksi | Status setelah verifikasi |
|---|---|---|
| 1 | OpenAI explicit breakpoint: LangChain ❌ vs OpenAI docs ✅ | **BUKAN kontradiksi — pergeseran versi.** Sah dicatat sebagai perubahan API. |
| 2 | Gemini explicit: LangChain ✅ vs Google ❌ | **BUKAN kontradiksi — pergeseran versi/produk.** Sah. |
| 3 | Anthropic TTL: API docs "dari awal request" vs Claude Code "dari request terakhir/respons terakhir" | **KONTRADIKSI NYATA, tapi kecil.** Perlu koreksi penekanan. |
| 4 | Anthropic effort invalidation: API docs ✘ vs Claude Code "cache tetap utuh" | **BUKAN kontradiksi — misreading.** Mekanisme berbeda. |
| 5 | Vendor menganjurkan caching maksimal vs Lumer et al. naive caching menaikkan latensi | **KONTRADIKSI NYATA dan penting.** |

Jadi dari 5 yang dilaporkan, hanya **2 yang benar-benar kontradiksi**, 1 salah baca, dan 2 adalah pergeseran versi (tetap berguna, tapi harus dilabeli dengan benar).

---

## 1. Koreksi: effort invalidation **bukan** kontradiksi

**Klaim paket C:** dokumentasi API Anthropic menyatakan mengubah `output_config.effort` selalu membatalkan blok pesan; dokumentasi Claude Code mengklaim cache tetap utuh pada Opus 5.5/Sonnet 5.5/Haiku 5.5/Fable 5.1.

**Verifikasi ke sumber primer:**

Dokumentasi API Anthropic (https://platform.claude.com/docs/en/build-with-claude/prompt-caching) — sel tabel invalidation untuk **Effort setting**:

> "Changing the `output_config.effort` value always invalidates message blocks, with the same model-specific effect on tool and system caches as thinking parameters. **On models that support per-message effort, an effort change carried in a `role: "system"` message inside `messages` leaves the cached prefix intact.**" `[READ]`

Dokumentasi Claude Code (https://code.claude.com/docs/en/prompt-caching):

> "On most models, changing the effort level mid-session means the next request reads the entire conversation history with no cache hits... **On Opus 5.5, Sonnet 5.5, Haiku 5.5, and Fable 5.1 with an API key or a Claude subscription, you keep the cache when you change effort.** Claude Code applies the new level without asking." `[READ]`

**Kesimpulan:** keduanya konsisten. Dokumentasi API sudah menyebutkan mekanisme **per-message effort** (pesan `role: "system"` di dalam `messages`) yang mempertahankan prefix. Claude Code memakai mekanisme itu pada model yang mendukung. Tidak ada kontradiksi — yang ada adalah **dua jalur API**: parameter top-level (invalidasi) vs pesan per-turn (aman).

Ini justru temuan yang **lebih berguna** daripada kontradiksi: **ada cara resmi mengubah effort tanpa memutus cache**, dan itu bukan default.

Catatan tambahan dari sumber yang sama: pada Bedrock, Google Agent Platform, Claude apps gateway, atau bila `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` diset / org punya konfigurasi HIPAA, perilakunya kembali seperti model biasa (invalidasi). Dan sebelum v2.1.260, Fable 5.1 dengan API key juga menginvalidasi. `[READ]`

→ **Implikasi untuk harness pihak ketiga**: kalau kamu mengubah effort lewat parameter top-level, kamu membayar prefill penuh. Kalau lewat pesan system per-turn, tidak. Ini perbedaan implementasi yang nilainya bisa 20x–50x lipat biaya.

---

## 2. Koreksi: TTL — kontradiksi nyata tapi perlu dirumuskan ulang

**Dokumentasi API Anthropic:**

> "The lifetime is measured from the **start of the request** that writes or reads the cache entry, **not from the end of its response**. Time spent generating a response counts against the lifetime: if a response takes 4 minutes to stream, a follow-up request that reuses the same cached prefix must start within about 1 minute of that response completing." `[READ]`

**Dokumentasi Claude Code:**

> "The cache stays warm for one cache TTL after **Claude Code last sent a request in this conversation or Claude last responded**." `[READ]`

**Rumusan yang benar:** ini bukan "dua definisi berbeda tentang TTL", melainkan **perbedaan granularitas yang bisa menyesatkan**:

- API: timer mulai di **awal request**. Waktu generasi memakan jatah TTL.
- Claude Code: menyebut "request terakhir **atau** respons terakhir" — yang secara praktis berarti Claude Code memperlakukan timer seolah mulai dari titik terakhir aktivitas, bukan dari awal request.

Konsekuensi praktis: pada respons streaming 4 menit dengan TTL 5 menit, **sisa waktu hanya ~1 menit**. Ini adalah detail yang sangat mudah salah dihitung saat mendesain kebijakan compaction.

Contoh nyata yang terdampak: idle compaction Claude Code memakai **54 menit** untuk TTL 1 jam. Angka 54 menit itu masuk akal hanya jika menghitung bahwa waktu generasi memakan sebagian TTL.

→ **Yang harus dipakai untuk desain**: pakai definisi API (timer dari awal request) sebagai angka konservatif. Abaikan formulasi "respons terakhir" kecuali kamu memverifikasi pada provider tersebut.

---

## 3. Pergeseran versi yang sah dicatat (bukan kontradiksi)

### 3.1 OpenAI explicit breakpoint + prewarm

Klaim LangChain (Jun 2026): OpenAI `Explicit Breakpoints ❌`, `Cache Prewarm ❌`.

Verifikasi ke docs OpenAI (https://developers.openai.com/api/docs/guides/prompt-caching): `[READ]`

- `prompt_cache_options.mode = "explicit"` ✅ ada
- `prompt_cache_breakpoint: { "mode": "explicit" }` per content block ✅ ada
- Maksimum **4 cache write** per request ✅
- `prompt_cache_options.prewarm = true` ✅ ada — dan ini eksplisit:

> "For GPT-5.6 and later, prepare known context ahead of time to reduce time to first token on a subsequent request. For example, an interactive application can prewarm shared instructions, tool definitions, or reference material during startup, before the user asks their first question." `[READ]`

> "Tokens written to the cache during a prewarm request are billed at the cache-write rate for the selected lifetime." `[READ]`

**Kesimpulan**: LangChain benar untuk model yang mereka uji (gpt-5.4-mini dan sebelumnya); OpenAI benar untuk GPT-5.6+. **Pelajaran metodologis**: tabel dukungan fitur provider punya tanggal kedaluwarsa yang sangat pendek — jangan dikutip tanpa tanggal.

### 3.2 Gemini explicit caching

Klaim LangChain: Gemini `Explicit Breakpoints ✅`.
Dokumentasi Google (https://ai.google.dev/gemini-api/docs/caching): `[READ]`

> "The **Interactions API** only supports implicit caching. Explicit caching (manually creating and managing cache objects) is **not supported in the Interactions API, or for Gemini 4 Argon and onward**. To use explicit caching on supported Gemini 3 and 2.5 models, switch to the generateContent API." `[READ]`

**Kesimpulan**: keduanya benar untuk generasi model berbeda. Gemini 3/2.5 via `generateContent` mendukung explicit; Gemini 4 Argon+ tidak.

### 3.3 Angka Gemini yang penting dan mudah terlewat

> "**Multi-turn and agent loops on Gemini 4 (Argon and newer):** Gemini caches the full previous request only if the new request adds **at least 2,050 tokens**. Model output, thought, and function results all count toward this total. For smaller additions, Gemini re-processes the last 2,050 tokens of the previous request at the standard input rate. Most agent turns exceed this threshold." `[READ]`

Dan minimum implicit caching: **4.096 token** untuk Gemini 4 Argon, 3.8 Flash, 3.6 Flash, 3.1 Pro Preview; **2.048** untuk Gemini 2.5 Flash/Pro. `[READ]`

**Implikasi desain yang keras**: pada Gemini 4, turn kecil **tidak** mendapat cache hit penuh, dan akan memproses ulang 2.050 token terakhir dengan tarif standar. Harness yang melakukan banyak turn kecil (mis. polling status, cek cepat) akan membayar ekstra tanpa mendapat manfaat cache. Ini adalah aturan yang **tidak dimiliki provider lain** dalam bentuk yang sama.

---

## 4. Kontradiksi sejati yang layak dipertahankan

### K-A. "Cache seluas mungkin" vs "naive full caching menaikkan latensi"

- **Vendor** (Anthropic automatic caching, DeepSeek default-on): aktifkan caching seluas mungkin; DeepSeek bahkan tidak perlu konfigurasi.
- **Lumer et al.** (arXiv 2601.06007): *"strategic prompt cache block control, such as placing dynamic content at the end of the system prompt, avoiding dynamic traditional function calling, and excluding dynamic tool results, provides more consistent benefits than naive full-context caching, which can paradoxically increase latency."* `[READ]`

Ini kontradiksi nyata dan **tidak diselesaikan** oleh sumber mana pun dalam korpus. Kedua sisi punya bukti. Yang bisa dikatakan: rekomendasi vendor bersifat default-untuk-kasus-umum, sedangkan temuan paper bersifat spesifik untuk loop agen panjang dengan tool result dinamis.

### K-B. TTL start (dirumuskan ulang di §2)

---

## 5. Satu hal yang **tidak** dilaporkan paket C tapi penting

Dokumentasi Claude Code menambahkan fakta yang tidak ada di docs API: `[READ]`

> "[`/rewind`] truncates your conversation back to an earlier turn. The remaining history is the same content the cache was built from at that point, and the system prompt and project context layers are unchanged, so the next request hits the earlier cache entry. **Every turn since then has read through that prefix, which kept the entry warm even if the original turn was longer ago than the TTL.**" `[READ]`

Ini menunjukkan sesuatu yang bertentangan dengan intuisi: **entri cache lama bisa tetap hidup karena setiap turn membacanya**, bukan karena ditulis ulang. Jadi "rewind" bukan operasi yang otomatis merusak cache — ia justru bisa mendarat di cache hit yang masih hangat.

Dan tentang compaction asli (bukan idle): `[READ]`

> "To produce the summary, Claude Code sends a separate request. The request repeats your conversation's system prompt, tools, and the history being summarized. It ends with a summarization instruction. **While the cache is warm, that request reads your prefix from the cache.** A mid-session `/compact` then costs a fraction of what the context size suggests... After a break longer than the cache lifetime, there is no cache left to read, so the summarization request reprocesses that history as uncached input. This is why `/compact` costs the most when you resume an old session." `[READ]`

**Ini konfirmasi vendor paling jelas** untuk pola "cache-safe forking" yang ditulis di blog Claude Code: request summarisasi **mengulang system prompt + tools + history yang sama**, lalu menambahkan instruksi summarisasi di akhir. Persis pola yang di paket D2 §1.8.

Dan konsekuensi operasional yang eksplisit: **`/compact` paling mahal saat melanjutkan sesi lama.** Ini aturan praktis yang bisa langsung dipakai.

---

## 6. Sumber verifikasi

1. Anthropic — Prompt caching docs. https://platform.claude.com/docs/en/build-with-claude/prompt-caching `[READ]`
2. Claude Code — How Claude Code uses prompt caching. https://code.claude.com/docs/en/prompt-caching `[READ]`
3. OpenAI — Prompt caching guide (mode explicit, prewarm, 4 slot). https://developers.openai.com/api/docs/guides/prompt-caching `[READ]`
4. Google — Gemini API context caching. https://ai.google.dev/gemini-api/docs/caching `[READ]`
5. Lumer et al. — arXiv 2601.06007. https://arxiv.org/abs/2601.06007 `[READ]`
6. LangChain — Prompt caching with Deep Agents (tabel fitur, Jun 2026). https://www.langchain.com/blog/deep-agents-prompt-caching `[READ]`
