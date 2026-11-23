# ACTIVE-SPEC — X5 Optimasi DSH v4.1 (WP-A / WP-B / WP-C)

> Sesi: X5 (`research/agentic-deepdive/new/X5-PLAN-OPTIMASI-DS-GLM-BENCHMARK.md`)
> Executor: `hive/deepseek-ai/deepseek-v4.1-flash-1017`. Workspace: `/home/rafif/Projects/dst-routing-v3`.

## Objective (hasil teramati)

1. `classifyIntent()` berhenti memberi label `BACKEND_FEATURE` pada permintaan tabel
   presentasi (Markdown/perbandingan) dan berhenti memberi `BUGFIX` pada laporan panjang
   yang hanya *mengutip* kata kegagalan.
2. `agent/pre-step` mengenali `<goal_round>` Round 1 sebagai pesan manusia dan mengekstrak
   `Objective: "..."`; Round 2+ tidak menyuntik ulang direktif.
3. `ship-protocol`/`02-global-agents-v4.md` memuat kompensasi silang DeepSeek 1017 vs
   GLM 5.3 + aturan Parent Adjudication, tanpa melewati batas byte.
4. Patch `NINE_MAX_TOKENS` tersedia & terverifikasi untuk `~/.local/bin/nine-api`.

## Honest-claims boundary (yang TIDAK dijanjikan)

- Tidak mengubah `provider`/`allowedModels`; tidak menyentuh `~/.config/secrets/`.
- Tidak menambah model baru ke roster; tidak mengubah perilaku `tools.guard` (tetap milik
  `controller.mjs`).
- Tes baru tidak menambah cakupan untuk intent di luar 6 intent yang ada.

## Parameter konkret (angka wajib, bukan "wajar")

| Parameter | Nilai | Alasan / bukti |
|---|---|---|
| `INTENT_FRAME_SPAN` | `320` karakter | Ambang untuk aturan *dangling fence* (`stripNonIntentBlocks`): di atasnya, ekor setelah fence tak tertutup dianggap data. Di bawah `T2` (laporan 400+ karakter), di atas pesan instruksi normal. |
| `INTENT_FRAME_EDGE` | `200` karakter per sisi | Frame dipakai hanya bila teks > `2 * 200 = 400`, sehingga head/tail tidak pernah tumpang tindih. Pesan 321–400 karakter dikembalikan utuh. |
| `isQuoteMarkerLine` / `stripQuoteBlocks` | pemindai linear, bukan regex | Regex `={3,}[^\n]*={3,}` bersifat **kubik**: 100 char = 12 ms, 400 = 100 ms, 800 = 803 ms, **1600 = 6,4 s** (ditemukan reviewer Gate 2). Rewrite linear: 25.600 char = 0,02 ms. |
| `FENCE_BLOCK_RE` | ` ```...``` ` (non-greedy, dotAll) | Blok kode tidak boleh menyumbang sinyal intent. |
| `DB_TABLE_DDL_GAP_VETO` | 13 kata kualifikasi dokumen | Memblokir `"create a markdown table"` yang lolos lewat celah `{0,2}` kata di `DB_TABLE_DDL_RE`. |
| Kontrak `extractIntentFrame` | `<= 400` char **setelah blok dibuang** | Klaim awal salah tulis: framing berjalan setelah strip + trim, bukan sebelum. |
| `DB_TABLE_CONTEXT_WINDOW` | `40` karakter per sisi | Cukup untuk `"tabel users dan bookings di database postgres"`, tidak cukup untuk menyeret kalimat lain. |
| `DB_TABLE_PRESENTATION_WINDOW` | `40` karakter setelah kata tabel | `"tabel perbandingannya"`, `"tabel ringkasan skor"`. |
| Parser `<goal_round>` | `indexOf` + banding angka `Round` | Regex lama tidak ber-anchor, sehingga `Round: 2/256` + teks `See Round: 1/256` lolos. Parser mengambil `Round:` PERTAMA setelah objective dan membandingkan nilai angkanya. |
| `OBJECTIVE_MAX_CHARS` | `1000` | Batas atas panjang objective yang diklasifikasikan (anti-ReDoS + anti-intent-bocor). |
| `MAX_STEERS_PER_TURN` | `2` (tidak berubah) | Invarian lama; tidak disentuh. |
| `NINE_MAX_TOKENS` default | `8192` | Menutup hidden reasoning 700–5.000 token (`T5`). |
| `SKILL.md` budget | `<= 5200` B | Batas keras dari user. |
| `02-global-agents-v4.md` budget | `<= 8000` B | Batas keras dari user. |
| `[restored]` count | `5` (sama dengan live) | Lihat bagian **Discrepancy** di bawah. |

## Discrepancy yang ditemukan sebelum menulis kode (jujur, bukan diperbaiki diam-diam)

Instruksi menyebut `grep -c '\[restored\]' config-patches/02-global-agents-v4.md` **harus 11**.
Fakta terukur saat baseline (`grep -c`, `grep -o | wc -l`, dan `~/.dsh/AGENTS.md` tujuan):

```
$ grep -c '\[restored\]' config-patches/02-global-agents-v4.md
5
$ grep -o '\[restored\]' config-patches/02-global-agents-v4.md | wc -l
5
```

Angka `11` di dokumen sumber (`WP4-GATE-OUTCOME.md`, `02` baris 6–8) menunjuk pada **11 temuan
review yang dipulihkan**, bukan 11 kemunculan literal penanda. Klaim "11 penanda" tidak dapat
dipenuhi tanpa **mengarang 6 aturan baru** yang tidak ada di mesin live — itu justru merusak
kebenaran policy. Keputusan: **penanda dipertahankan persis 5 (tidak berkurang, tidak
ditambah)**, dan gate diberi gerbang tambahan `>= 5` + bukti bahwa kelima baris `[restored]`
identik dengan versi live. Ini dilaporkan sebagai penyimpangan eksplisit di laporan akhir.

## Slices

- **S1** `v3/plugin/protocol-router.mjs`: `stripNonIntentBlocks`, `extractIntentFrame`,
  `DB_TABLE_RE`/konteks tabel, `goalRoundObjective` + `isHumanMessage` Round 1.
- **S2** `plugin-tests/p1-protocol-router.test.mjs`: ≥ 6 tes baru (2 negatif, 2 batas,
  2 jalur normal) — merah dulu, hijau setelah S1.
- **S3** `v4/skills/ship-protocol/SKILL.md` + `config-patches/02-global-agents-v4.md` + `X4`.
- **S4** `config-patches/04-nine-api-max-tokens.patch` + skrip verifikasi.
- **S5** Gate 1 (316/316, 6/6, byte, dry-run) → Gate 2 (GLM + Sonnet 4.6) → adjudikasi → apply.

## Deterministic oracle (perintah persis)

```bash
ROUTING_PLUGIN=$PWD/v3/plugin/index.js node plugin-tests/run.mjs      # >= 316/316 PASS, 0 skip
node v4/evidence/mutation-check.mjs                                    # 6/6 killed
wc -c v4/skills/ship-protocol/SKILL.md config-patches/02-global-agents-v4.md
grep -c '\[restored\]' config-patches/02-global-agents-v4.md           # = 5 (lihat Discrepancy)
node v3/install/apply-v3.mjs                                           # dry-run, 0 byte
node v4/install-v4-configs.mjs                                         # dry-run, 0 byte
bash config-patches/verify-04-nine-api-max-tokens.sh                   # patch simulasi di /tmp
```
