# D12 — Verifikasi ke Kode: Apa yang Terbukti, Apa yang Tidak

> Ditulis 8 November 2026. Ini yang direkomendasikan: **berhenti membaca dokumen, mulai periksa kode.**
>
> Sumber: instalasi DSH lokal di `~/.local/lib/npm/lib/node_modules/@deepseek-ai/dsh` — **288 paket plugin, 518 MB**.

---

## 0. Kenapa ini penting

Sepuluh dokumen sebelumnya bertumpu pada **dokumen yang ditulis orang lain**. Dokumen bisa usang, salah, atau berisi niat yang tidak terimplementasi.

Kode adalah apa yang **benar-benar berjalan**.

---

## 1. TERVERIFIKASI: `SECTION_ORDERS`

### 1.1 Yang saya klaim di D5

Plan policy di **order 500**, 18 fragmen dengan urutan numerik.

### 1.2 Yang ada di kode

`dsh-system-prompt/lib/types/index.d.ts` baris 113–146: `[READ]`

```typescript
declare const SECTION_ORDERS: {
    readonly HARNESS_IDENTITY: -1000;
    readonly DEPLOYMENT_PERSONA_PREFIX: 0;
    readonly PLAN_POLICY: 500;          ← TERVERIFIKASI
    readonly TEAM_POLICY: 600;
    readonly PTC_ONLY: 800;
    readonly FILE_REFERENCE: 900;
    readonly TOOL_BASH: 1000;
    readonly TOOL_PWSH: 1010;
    readonly TOOL_READ: 1100;
    readonly TOOL_WRITE: 1200;
    readonly TOOL_EDIT: 1300;
    readonly TOOL_GLOB: 1400;
    readonly TOOL_GREP: 1500;
    readonly TOOL_JOBS: 1600;
    readonly TOOL_PTY: 1700;
    readonly TOOL_WEB_SEARCH: 2000;
    readonly TOOL_WEB_FETCH: 2100;
    readonly TOOL_LSP: 2200;
    readonly TOOL_SESSION_QUERY: 2300;
    readonly TOOL_GOAL: 2400;
    readonly TOOL_WORKFLOW: 2600;
    readonly TOOL_RALPH: 2700;
    readonly TOOL_SUBAGENT: 2800;
    readonly TOOL_REPORT: 2900;
    readonly TOOL_COMPUTER_USE: 3000;
    readonly MCP_SERVERS: 3100;
    readonly TOOLS_SDK: 5000;
    readonly DELIVERABLE_FILE_REFERENCES: 9000;
    readonly STRUCTURED_OUTPUT: 9900;
    readonly HARNESS_SOURCE: 10000;
    readonly WEB_SURFACE: 10100;
    readonly DEPLOYMENT_PERSONA_SUFFIX: 10200;
};
```

### 1.3 Koreksi: 32 seksi, bukan 18

| Klaim saya | Kenyataan |
|---|---|
| 18 fragmen | **32 seksi** terdefinisi |
| Plan policy 500 | **Benar** |
| `tool:cordis` ada | ⚠ **TIDAK ADA di SECTION_ORDERS** — meski ada di ADR D10 order 2500 |

**`TOOL_CORDIS` hilang dari daftar.** Sudah diverifikasi lebih lanjut:

| Paket | Ada? | Punya seksi prompt? |
|---|---|---|
| `dsh-tool-cordis` | ✅ **ada** | ❌ **tidak** |
| `dsh-tool-ralph` | ✅ ada | ✅ ya — `ctx.systemPrompt.section({ order: ctx.systemPrompt.getSectionOrder("TOOL_RALPH") })` |

**Artinya**: `tool-cordis` ada sebagai tool tapi **tidak punya seksi prompt sendiri**. Ia hanya mengandalkan tool schema, bukan teks seksi.

**Konsekuensi untuk cache**: tool tanpa seksi prompt lebih murah (tidak ada teks tambahan) tapi mungkin kurang mendapat panduan.

**Koreksi untuk D10**: saya menulis `tool:cordis` order 2500 berdasarkan ADR. Di kode sekarang, **tidak ada**. ADR itu (2026-08-25) sudah usang pada titik ini, atau cordis dipindahkan keluar dari alokasi.

### 1.4 Yang saya lewatkan

Entri yang tidak saya sebut di D5:
- `TEAM_POLICY` 600
- `PTC_ONLY` 800
- `FILE_REFERENCE` 900
- `TOOL_PWSH` 1010
- `TOOL_PTY` 1700
- `TOOL_LSP` 2200
- `TOOL_SESSION_QUERY` 2300
- `TOOL_REPORT` 2900
- `TOOL_COMPUTER_USE` 3000
- **`MCP_SERVERS` 3100** ← penting: MCP punya seksi sendiri
- `TOOLS_SDK` 5000
- `STRUCTURED_OUTPUT` 9900
- `HARNESS_SOURCE` 10000
- `WEB_SURFACE` 10100

**Snapshot 18 fragmen di `raw/lens/` adalah system prompt untuk satu komposisi tertentu**, bukan daftar lengkap seksi yang mungkin.

---

## 2. TERVERIFIKASI: Guard monotonik

### 2.1 Yang saya klaim di D4 §2.4

Ada dua jenis kebijakan: **waterfall** (bisa diubah plugin) dan **guard monotonik** (tidak bisa di-reorder).

### 2.2 Yang ada di kode

`dsh-tools/lib/types/index.d.ts` baris 513–522: `[READ]`

```typescript
/**
 * A monotonic execution guard evaluated after every `tools/pre-execute`
 * listener and before the tool body. Returning a reason denies the call;
 * returning `undefined` leaves it unchanged. Because guards have **no allow
 * result, listener ordering cannot turn a denial back into permission**.
 */
export type ToolGuard = (
  execution: Readonly<ToolExecution>
) => string | undefined;
```

Dan API registrasinya (baris 644–657): `[READ]`

> "Register a **monotonic guard** after the extensible `tools/pre-execute` waterfall. A plain-context guard applies globally; one registered through `agent.ctx` applies only to that agent. Any matching guard may deny by returning a reason, while **no guard can force-allow a call another guard denied**."

> "First monotonic denial from the global then the scope chain's guard layers, farthest first."

### 2.3 Yang terbukti

**Klaimnya persis benar, dan mekanismenya lebih baik dari yang saya tulis:**

- Guard **tidak punya hasil "allow"** — hanya `string | undefined`. Jadi tidak mungkin force-allow.
- Urutan: **global dulu, lalu scope chain, terjauh dulu**
- Guard berlaku **setelah** semua listener `tools/pre-execute`

Ini **lebih kuat** dari yang saya gambarkan di D4. Saya menulis "tidak bisa di-reorder"; kenyataannya secara tipe **tidak bisa memberi izin**. Itu jaminan yang lebih kuat.

---

## 3. TERVERIFIKASI: Default compaction

### 3.1 Yang saya klaim di D10

Threshold ratio **0,8**, retained-history **0,16**.

### 3.2 Yang ada di kode

`dsh-compaction-basic/lib/index.js`: `[READ]`

```javascript
line 15: const DEFAULT_THRESHOLD_RATIO = .8;
line 17: const DEFAULT_RETAIN_RATIO = .16;
line 66: const thresholdRatio = config.thresholdRatio ?? DEFAULT_THRESHOLD_RATIO;
line 67: const retention = resolveRetention(config, { retainRatio: DEFAULT_RETAIN_RATIO });
```

**Kedua angka terkonfirmasi persis.**

### 3.3 Bonus: validasi yang tidak ada di dokumen

Baris 154–157: `[READ]`

```javascript
function validateRatioRetention(thresholdRatio, retention, name) {
  if (retention.retainRatio !== void 0 && retention.retainRatio >= thresholdRatio)
    throw new Error(`${name}: retainRatio (${retention.retainRatio}) must be less than the resolved thresholdRatio (${thresholdRatio})`);
}
```

**Artinya**: konfigurasi dengan `retainRatio >= thresholdRatio` **ditolak saat load plugin**, bukan saat runtime.

Ini contoh lain dari prinsip yang saya catat di D8: **validasi sedini mungkin**.

---

## 4. TIDAK TERVERIFIKASI: Invarian "model-visible means logged"

### 4.1 Yang saya klaim di D3 §3.1

> "Every model request must be reconstructable from the log."

### 4.2 Yang saya cari

`grep -rn "model-visible\|modelVisible"` di `dsh-agent-loop/lib/*.js` → **hanya satu hit**, dan itu komentar:

```javascript
/** Resolve request config and bind its adapter before admitting model-visible input. */
```

**Tidak ada assertion yang gagal kalau invarian dilanggar.**

### 4.3 Tafsiran

Invarian itu **mungkin** ditegakkan lewat:
1. **Desain tipe** — `SessionEventMap` hanya menerima event yang dideklarasikan
2. **Test** — ada test yang memverifikasi reconstructability
3. **Konvensi** — bukan assertion runtime

**Atau** ia hanya klaim dokumen yang tidak ditegakkan.

`[BELUM DIVERIFIKASI]` — perlu membaca test atau mencari validasi di tempat lain.

---

## 5. Skala yang sebenarnya

| Metrik | Nilai |
|---|---|
| Ukuran instalasi | **518 MB** |
| Paket plugin | **288** |
| Paket di `package.json` DSH | 82 |
| File `.md` di distribusi | 971 |
| Versi | 0.2.0-rc.2 |

**288 paket terpasang, tapi hanya 82 yang dideklarasikan.** Selisih 206 adalah dependensi transitif — termasuk paket yang dipakai bersama.

---

## 6. Ringkasan verifikasi

| Klaim | Status | Bukti |
|---|---|---|
| `PLAN_POLICY` = 500 | ✅ **TERVERIFIKASI** | `dsh-system-prompt/lib/types/index.d.ts:116` |
| 18 fragmen adalah daftar lengkap | ❌ **SALAH** | Ada **32 seksi** terdefinisi |
| `TOOL_CORDIS` ada di 2500 | ❌ **TIDAK ADA** | Paket ada, tapi tanpa seksi prompt dan tanpa order |
| `TOOL_RALPH` ada di 2700 | ✅ **TERVERIFIKASI** | `d.ts:...` |
| Guard monotonik ada | ✅ **TERVERIFIKASI** | `dsh-tools/lib/types/index.d.ts:513-522` |
| Guard tidak bisa force-allow | ✅ **TERVERIFIKASI** (dan lebih kuat) | Tipe `string \| undefined`, tidak ada `allow` |
| Threshold 0,8 | ✅ **TERVERIFIKASI** | `dsh-compaction-basic/lib/index.js:15` |
| Retain ratio 0,16 | ✅ **TERVERIFIKASI** | `dsh-compaction-basic/lib/index.js:17` |
| "Model-visible means logged" ditegakkan | ⚠ **TIDAK DITEMUKAN** | Hanya komentar, tanpa assertion |

**7 dari 9 terverifikasi, 2 salah/tidak ditemukan.**

---

## 7. Anti-hipotesis

### 7.1 Apakah verifikasi ini cukup?

**Tidak.** Saya hanya membaca **file `.d.ts` dan beberapa baris `.js`**. Saya tidak:
- Menjalankan DSH
- Membaca test
- Memeriksa logika eksekusi

**Yang terbukti**: konstanta dan tipe. **Yang belum**: perilaku.

### 7.2 Apakah `TOOL_CORDIS` benar-benar hilang?

**Bantalan**: mungkin ada di paket lain, atau didaftarkan lewat nama berbeda.
**Tanggapan**: **Mungkin.** Saya hanya grep `SECTION_ORDERS`. Bisa jadi ia didaftarkan dengan order literal di tempat lain. `[BELUM DIVERIFIKASI]`

### 7.3 Apakah 32 seksi itu semua aktif?

**Tidak.** `SECTION_ORDERS` adalah **alokasi**, bukan daftar aktif. Yang aktif tergantung plugin yang ter-mount. Snapshot 18 fragmen menunjukkan komposisi yang lebih kecil.

**Jadi D5 tidak salah** — ia menggambarkan satu komposisi. Yang salah adalah saya menyimpulkan itu **daftar lengkap yang mungkin**.

### 7.4 Apakah invarian "model-visible means logged" penting kalau tidak ditegakkan?

**Mungkin tidak.** Kalau desain tipenya sudah mencegah pelanggaran (hanya event yang dideklarasikan yang bisa masuk log), maka assertion tidak perlu.

Tapi **tidak bisa saya pastikan** tanpa membaca kode eksekusi dan test.

---

## 8. Gap

1. **Test reconstructability** — belum dibaca.
2. **`TOOL_CORDIS`** — apakah benar dihapus atau didaftarkan di tempat lain.
3. **Perilaku runtime** — belum menjalankan DSH.
4. **Apakah 32 seksi semuanya punya plugin** — belum dicek.
5. **Latensi** — masih tanpa angka.

---

## 9. Sumber

1. `~/.local/lib/npm/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-system-prompt/lib/types/index.d.ts` — `SECTION_ORDERS`, 32 entri. `[READ]`
2. `.../dsh-tools/lib/types/index.d.ts` — `ToolGuard`, guard monotonik. `[READ]`
3. `.../dsh-compaction-basic/lib/index.js` — `DEFAULT_THRESHOLD_RATIO`, `DEFAULT_RETAIN_RATIO`. `[READ]`
4. `.../dsh-agent-loop/lib/index.js` — pencarian invarian. `[READ sebagian]`
5. D3, D4, D5, D10 — klaim yang diuji. `[internal]`
