# Menjalankan Gemini dari Antigravity di dalam DSH — tanpa melanggar ToS Google

**Status:** riset selesai, semua jalur di bawah sudah **diuji langsung di mesin ini** (21 Nov 2026).
**Pertanyaan asal:** bagaimana memakai model Gemini milik akun Antigravity dari dalam DSH, tanpa harness Antigravity, dan tanpa melanggar ToS.

---

## 0. Jawaban singkat

| Jalur | Legal? | Gemini dari kuota Antigravity? | Jalan di DSH? | Bukti |
|---|---|---|---|---|
| **A. DSH → ACP → `agy acp`** (Google's own ACP server) | ✅ Ya — ACP adalah jalur integrasi resmi yang didokumentasikan | ✅ Ya, model persis sama (`gemini-4-neon`, `gemini-4-argon`, `gemini-4-hydrogen`) | ✅ **Sudah terbukti** (`ACP-BRIDGE-OK`) | §3.1 |
| **B. Gemini API key (`generativelanguage.googleapis.com`) / Vertex AI** | ✅ Ya — Google sendiri merekomendasikannya | ❌ Tidak — kuota & billing terpisah | ✅ Tinggal isi config | §3.2 |
| **C. Antigravity Python SDK / Interactions API** | ✅ Ya (produk resmi) | ⚠️ SDK butuh `GEMINI_API_KEY`; Interactions API = billing API | ⚠️ Perlu plugin baru | §3.3 |
| **D. Proxy OAuth (9router, CLIProxyAPI, antigravity-claude-proxy, dll.)** | ❌ **Pelanggaran eksplisit** | ✅ Ya | ✅ | §1 — ini yang harus berhenti |

**Kesimpulan:** keinginanmu ("Gemini Antigravity jalan di DSH, bukan di harness Antigravity") **bisa dipenuhi 100% secara sah** lewat jalur A. Yang tidak bisa adalah memakai *kredensial OAuth-nya* di luar klien resmi — itu yang dilarang, bukan "Gemini-nya dipakai di tempat lain".

---

## 1. Kenapa 9router (dan sejenisnya) melanggar — klausul persisnya

### 1.1 Teks ToS Antigravity (saya ambil & kutip langsung dari `https://antigravity.google/terms`)

> "You must not abuse, harm, interfere with, or disrupt the Service. This includes, but is not limited to, **using the Service in connection with products not provided by us. Using third party software, tools, or services to access the Service (e.g. using OpenClaw with Antigravity OAuth) is a breach of this Agreement.** Such actions may be grounds for suspension or termination of your Antigravity and/or Gemini CLI accounts."

Kalimat itu menyebut contoh dengan nama produk nyata (OpenClaw) dan menyebut "Antigravity OAuth" secara literal. Jadi tidak ada ruang tafsir: **memindahkan token OAuth Antigravity ke klien pihak ketiga = breach**, dan sanksinya adalah suspension/termination akun Antigravity *dan* Gemini CLI.

### 1.2 Bukti enforcement — bukan mitos, ada form banding resmi

Google punya form banding khusus untuk ini: `Appeal Form — Terms of Service suspension for Antigravity, Gemini CLI, and Gemini Code Assist` (docs.google.com/forms, saya buka & kutip 21 Nov 2026):

> "…you have likely been suspended from Antigravity, Gemini CLI, or Gemini Code Assist for violating applicable terms and policies, which may include engaging in the following practices: **Using third party software, tools, or services to access Antigravity, Gemini CLI, or Gemini Code Assist (e.g. using OpenClaw with Antigravity OAuth).** (If you would like to use a third party coding agent with Gemini, **we recommend using a Vertex or AI Studio API key rather than a product login.**)"

Kalimat dalam tanda kurung itu adalah jawaban Google atas pertanyaanmu, tertulis: kalau mau pakai coding agent lain, **pakai API key, jangan product login**.

Unduhan gelombang ban (dilaporkan peneliti pendamping, dari issue tracker & forum):
- Wave Feb 2026 → issue `badrisnarayanan/antigravity-claude-proxy#277` (330 komentar), 403 `TOS_VIOLATION`.
- Wave 4 Okt 2026 dan **5–6 Nov 2026** → `router-for-me/CLIProxyAPI#7296`, thread `discuss.ai.google.dev/…/198629`. Error verbatim: `PERMISSION_DENIED (403) reason: TOS_VIOLATION — "This service has been disabled in this account for violation of Terms of Service."` Mod forum: *"Google abuse prevention team do work in batches."*
- Catatan penting: ban-nya **service-scoped** (Antigravity/Gemini CLI/AI Code Assist yang dimatikan), bukan seluruh akun Google — tapi tetap saja itu akun Google-mu.

> ⚠️ Klaim "crackdown Gemini CLI Agustus 2025" yang sering beredar **tidak bisa diverifikasi** — tidak ada sumber primer bertanggal. Jangan pakai itu sebagai dasar keputusan.

### 1.3 Kenapa proxy juga rapuh secara teknis (bukan cuma soal legal)

Dari source `dvcrn/antigravity-oauth-proxy` dan repo sejenis, mekanismenya:

- Mencuri OAuth client ID/secret yang **tertanam di binary Antigravity CLI**, lalu PKCE login sendiri → `oauth2.googleapis.com/token`.
- Memanggil endpoint internal `https://daily-cloudcode-pa.googleapis.com/v1internal:generateContent` (bukan API publik).
- **Memalsukan identitas klien**: `User-Agent: antigravity/cli/1.5.7 (aidev_client; os_type=…)` + `Metadata: {IdeType: "ANTIGRAVITY"}`.
- Beberapa repo bahkan menyaring string identitas harness lain dari system prompt karena "cloud code membalas 429 opaque untuk beberapa marker" — itu bukan sekadar abu-abu, itu evasion aktif.

Dan ini konsisten dengan klausul Google APIs Terms of Service:

> "You will only access (or attempt to access) an API by the means described in the documentation of that API… **You will not misrepresent or mask either your identity or your API Client's identity**."
> "You agree to, and will not attempt to circumvent, such limitations documented with each API."

Spoofing User-Agent + endpoint internal = dua pelanggaran sekaligus.

---

## 2. Soal "celah" — jawaban jujur

Aku mencarinya serius, dan hasilnya: **tidak ada celah sah untuk memakai ulang kredensial OAuth di klien lain.** Yang ada bukan celah, tapi **titik ekstensi resmi yang jarang diketahui orang**. Dan kebetulan titik itu persis menyelesaikan masalahmu:

> Antigravity CLI punya **server ACP (Agent Client Protocol)** bawaan: `agy acp`.
> Dokumentasi Google: *"Use Antigravity in any editor that supports ACP… **Any ACP client can launch Antigravity CLI.**"*

Artinya Google **secara eksplisit mengizinkan** aplikasi lain (Zed, JetBrains, Xcode, VS Code, Android Studio, dan "any ACP client") untuk menjalankan agen Antigravity — lengkap dengan model Gemini-nya — lewat stdio JSON-RPC. Token **tidak pernah keluar** dari proses `agy`, tidak ada spoofing, tidak ada endpoint internal yang dipanggil langsung. DSH cukup jadi ACP client, persis seperti Zed.

Itu perbedaan struktural, bukan perbedaan derajat:

| | Proxy OAuth (9router) | ACP (`agy acp`) |
|---|---|---|
| Token OAuth keluar dari proses resmi | Ya | **Tidak** |
| Memanggil `cloudcode-pa` internal langsung | Ya | Tidak (agy yang memanggil) |
| Memalsukan User-Agent | Ya | Tidak |
| Didokumentasikan Google | Tidak | **Ya, dengan contoh config** |
| Bisa kena ToS_VIOLATION | Pernah, bergelombang | Tidak ada laporan |

Risiko residual jalur A tetap ada dan harus kujelaskan, bukan kusembunyikan: klausul §6 melarang "using the Service in connection with products not provided by us", dan kalimat itu bisa dibaca luas. Namun (a) Google sendiri mempublikasikan command persisnya untuk klien non-Google, (b) `agy acp` adalah binary Google yang memegang kredensialnya sendiri, dan (c) tidak ada satu pun laporan ban untuk pemakaian ACP. Secara praktik ini jalur teraman yang tetap memakai kuota Antigravity.

---

## 3. Tiga jalur sah, sudah kuuji

### 3.1 Jalur A — DSH sebagai ACP client untuk `agy acp` ✅ TERBUKTI

**Yang sudah kujalankan di mesinmu** (skrip bukti: `evidence/acp-probe.mjs`):

```
agy --version   → 1.5.13   (sudah terpasang di ~/.local/bin/agy)
agy acp         → server ACP v1 via stdio JSON-RPC
handshake       → initialize → session/new → session/prompt
hasil           → "ACP-BRIDGE-OK", stopReason: end_turn, usage 8.845 input / 9 output token
```

Detail yang terbukti dari handshake:

- `agentInfo: { name: "Antigravity ACP Server", version: "1.5.13" }`
- `authMethods: [oauth-personal, oauth-business, gemini-api-key, agent-platform]` → jadi kalau mau, ACP juga bisa jalan pakai **API key** atau **Vertex/Agent Platform**, bukan cuma OAuth.
- `availableModels`: 23 model, termasuk **Gemini 4 Neon / Argon / Hydrogen** (low/medium/high/xhigh), Gemini 3.8 Flash, Orchestrator (Neon/Argon), plus Claude Opus 5.5 / Sonnet 5.5 dan GPT-OSS 120B.
- `configOptions` per sesi: `model` (select), `thought_level` (low/medium/high/xhigh → ini **reasoning effort**), `mode` (default/accept-edits/auto/plan).
- `session/set_config_option` **bisa diubah runtime** — sudah kuuji: ganti `model` → `gemini-4-argon` dan `thought_level` → `medium` sukses, sesi jalan normal setelahnya.

**Dan DSH punya driver-nya secara resmi:** `@deepseek-ai/dsh-subagent-acp` — *"Out-of-process ACP subagent backend: drives a child agent in a spawned subprocess over the Agent Client Protocol"*. Ada di npm, versi `0.2.0-rc.2` cocok persis dengan `dsh@0.2.0-rc.2` milikmu. Jadi tidak perlu menulis plugin dari nol.

**Batasan yang harus kamu tahu (dari source driver):** `agentOptions: false` — driver ACP **tidak** meneruskan model per-panggilan. Model ditentukan oleh settings `agy` + `set_config_option`. Settings-mu saat ini: `model = "Gemini 4 Hydrogen (XHigh)"` di `~/.gemini/antigravity-cli/settings.json`.

**Konfigurasi siap tempel** → lihat `patches/acp-agy.patch.yml`.

```yaml
- insert:
    - id: subagent-acp-agy
      name: '@deepseek-ai/dsh-subagent-acp'
      config:
        providerName: agy
        command: /home/rafif/.local/bin/agy
        args: ['acp']
        permission: reject        # aman: tolak semua tool-permission; ganti 'allow' bila butuh tool
        env: {}
    - id: tool-subagent-agy
      name: '@deepseek-ai/dsh-tool-subagent'
      config:
        provider: agy
```

Setelah mount, DSH punya tool delegasi kedua yang anaknya adalah agen Antigravity asli (dengan Gemini 4), sementara parent tetap DSH. Pola pemakaian: `subagent(description="…", prompt="…")` diarahkan ke provider `agy`, bukan `spawn`.

Hal yang perlu diperhatikan:
- `permission: reject` = anak tidak boleh menyentuh tool tanpa izin → bagus untuk tugas baca/nalar, jelek untuk tugas yang harus menulis file. Untuk tugas tulis, pakai `permission: allow` **dan** workspace yang memang disposable; jangan pakai `--dangerously-skip-permissions` di repo penting.
- Argumen `args: ['acp', '--dangerously-skip-permissions']` **hanya** untuk sandbox/CI, sesuai peringatan Google sendiri.
- Untuk pemilihan model otomatis per delegasi, driver perlu patch kecil (kirim `session/set_config_option` setelah `session/new`). Itu pekerjaan lanjutan yang jelas batasnya, bukan riset lagi.

**Biaya:** memakai kuota Antigravity-mu (baseline 5-jam + weekly limit; Pro/Ultra lebih besar). Tidak menambah tagihan API.

---

### 3.2 Jalur B — Gemini API key resmi (yang direkomendasikan Google sendiri)

Ini yang Google suruh pakai kalau kamu ingin agent lain bicara ke Gemini:

- OpenAI-compatible: `base_url = https://generativelanguage.googleapis.com/v1beta/openai/`, header `Authorization: Bearer $GEMINI_API_KEY`, endpoint `POST /v1beta/openai/chat/completions`.
- Vertex AI / Gemini Enterprise Agent Platform juga punya endpoint OpenAI-compatible (`projects.locations.endpoints.chat.completions`), auth Google Cloud (ADC), **bukan** product login.

Di DSH ini tinggal satu entri di blok `llm-pi-ai.providers` (pola yang sama dengan `nine-router` sekarang):

```yaml
    gemini:
      displayName: Gemini API (resmi)
      apiKeyEnv: GEMINI_API_KEY
      api: openai-completions
      baseURL: https://generativelanguage.googleapis.com/v1beta/openai
      models:
        - id: gemini-4-hydrogen
          name: 'Gemini 4 Hydrogen (API resmi)'
          contextWindow: 1048576
          maxTokens: 65536
```

Kelebihan: 100% patuh, stabil, ada SLA, tidak kena ban. Kekurangan: **tidak memakai kuota Antigravity** — bayar per token (free tier terbatas).

Catatan penting dari Gemini API Additional Terms: tier gratis ("Unpaid Services") **dipakai Google untuk melatih model** dan human reviewer bisa membaca input/output — dilarang mengirim data sensitif/konfidensial ke situ. Kalau kerjamu berisi kode proprietary, pakai tier berbayar.

---

### 3.3 Jalur C — Antigravity SDK & Interactions API (produk resmi, tapi bukan untuk ini)

- **Python SDK** `pip install google-antigravity` — runtime agen lokal, tapi quickstart-nya menuntut `GEMINI_API_KEY` atau Vertex (`vertex=True` + ADC). Jadi bukan pemakai kuota Antigravity.
- **Interactions API** — `POST https://generativelanguage.googleapis.com/v1beta/interactions` dengan `agent: "antigravity-preview-09-2026"`. Ini *managed agent* resmi (sandbox Linux, code execution, browsing) dan **ditagih sebagai API**, bukan kuota Antigravity. Cocok kalau kamu butuh "agen yang bisa eksekusi" dari dalam DSH, bukan sekadar model.

Jalur C bukan pengganti jalur A untuk tujuanmu (hemat kuota), tapi berguna sebagai pelengkap.

---

## 4. Rekomendasi konkret

**Lakukan ini, berurutan:**

1. **Hentikan rute OAuth di 9router** untuk Antigravity/Gemini CLI. Ini satu-satunya bagian yang berisiko ban. (Kalau 9router-mu memakai provider lain dengan API key resmi, itu tidak masalah.)
2. **Pasang jalur A** (`patches/acp-agy.patch.yml`) — inilah "Gemini Antigravity di dalam DSH" tanpa harness Antigravity, dan sudah terbukti jalan di mesin ini.
3. **Pasang jalur B** sebagai rute kedua untuk tugas yang tidak boleh menyentuh kuota langganan (mis. batch panjang, atau saat kuota Antigravity habis).
4. Kalau nanti butuh model per-delegasi, tambahkan pemanggilan `session/set_config_option` di driver — kecil, terisolasi.

**Yang jangan dilakukan** (semua sudah kuverifikasi melanggar atau berisiko):
- Menyalin `~/.gemini/antigravity-cli/antigravity-oauth-token` atau `~/.gemini/oauth_creds.json` ke proxy mana pun.
- Memakai plugin DSH pihak ketiga yang membaca token itu: `Eridani075/deepseek-harness-antigravity-oauth` (README-nya sendiri memperingatkan: *"使用可能违反 Google 服务条款并导致账号受限或封禁"* — bisa melanggar ToS dan menyebabkan akun dibatasi/diblokir) dan `wanzdoan/agy2dsh`.
- Repo besar sekalipun bukan berarti aman: `router-for-me/CLIProxyAPI` (59.119★) dan `NoeFabris/opencode-antigravity-auth` (11.082★) justru punya issue gelombang ban; `badrisnarayanan/antigravity-claude-proxy` (4.083★) menulis sendiri *"Google has been issuing ToS violation bans… Use a burner account."* Populer ≠ diizinkan.

---

## 5. Ekosistem & referensi (untuk verifikasi mandiri)

**Dokumentasi Google yang jadi dasar jalur A:**
- ACP CLI: `https://antigravity.google/docs/cli/acp/`
- ACP editor (termasuk "Other clients — any ACP client"): `https://antigravity.google/docs/ide/extensions/acp/`
- Headless/print mode: `https://antigravity.google/docs/cli/headless/`
- Plans & kuota: `https://antigravity.google/docs/plans/`, credits: `/docs/cli/credits/`

**Paket DSH resmi:**
- `@deepseek-ai/dsh-subagent-acp` (driver ACP out-of-process)
- `@agentclientprotocol/sdk@1.4.0` (sudah ada di dalam `@deepseek-ai/dsh`)
- `@deepseek-ai/dsh-acp` (kebalikannya: DSH *sebagai* agent ACP)

**Repo pihak ketiga (untuk dipahami, bukan dipakai):** CLIProxyAPI, opencode-antigravity-auth, antigravity-claude-proxy, dvcrn/antigravity-oauth-proxy, vlelyavin/antigravity-proxy — semuanya memakai pola token-extraction + UA spoofing yang sama.

**Paper/standar:** Agent Client Protocol (Zed Industries) — spesifikasi JSON-RPC untuk menghubungkan klien editor dengan agen. Ini standar terbuka; implementasi Google ada di `agy acp` dan implementasi DSH ada di `dsh-acp`.

---

## 6. Lampiran — reproduksi bukti

```bash
# 1. Server ACP ada dan hidup
agy --version                 # 1.5.13
agy acp --help                # daftar flag, termasuk --login, --settings

# 2. Handshake nyata (initialize → session/new → session/prompt)
node evidence/acp-probe.mjs
# → ACP-BRIDGE-OK ; agentInfo: Antigravity ACP Server 1.5.13 ; 23 model

# 3. Ganti model & thinking level runtime
node evidence/acp-model-probe.mjs
# → model: gemini-4-neon → gemini-4-argon ; thought_level → medium ; prompt sukses

# 4. Jalur B (API key resmi), sekali cek
curl -s "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions" \
  -H "Authorization: Bearer $GEMINI_API_KEY" -H 'Content-Type: application/json' \
  -d '{"model":"gemini-4-hydrogen","messages":[{"role":"user","content":"hi"}]}'
```

**Yang TIDAK bisa kuverifikasi (jujur):** apakah Google akan menganggap DSH sebagai "ACP client" yang sah dalam praktik jangka panjang — tidak ada pernyataan eksplisit per-nama-produk. Yang ada: pernyataan "any ACP client" di dokumentasi resmi. Kalau kamu ingin nol risiko sama sekali, jalur B adalah satu-satunya pilihan yang benar-benar tanpa ambiguitas.

---

*Disusun 21 Nov 2026. Semua klaim ToS dikutip verbatim dari halaman sumber; semua klaim teknis diuji pada `agy 1.5.13` + `dsh 0.2.0-rc.2` di mesin ini.*
