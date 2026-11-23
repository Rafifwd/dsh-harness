# Baseline guard suite — G0..G4

Tanggal: 2026-11-03
Dijalankan dengan: `node plugin-tests/run.mjs`
Plugin diuji: `~/Projects/dsh-routingV2/index.js` (diimpor **read-only**, tidak disalin, tidak diubah)

## Hasil

```
# tests 25
# pass 8
# fail 17
```

**Delapan "pass" itu bukan delapan bukti.** Empat di antaranya lolos hanya karena guard yang seharusnya memblokir memang belum ada — hijau yang menyesatkan. Rinciannya di bawah.

## Tes per tahap

### G0 — `family()` klasifikasi model

| Tes | Status | Arti |
|---|---|---|
| same GPT model behind two providers is ONE family | **MERAH** | `family('ag/gpt-oss-120b-medium')` = `ag`, `family('zd/gpt-6.1-sol')` = `zd` → dua GPT dianggap independen |
| same model over two access paths (glm) | hijau sah | `ocp/glm-5.3-flash` dan `hive/zai-org/glm-5.3-flash` sama-sama `glm` |
| same model over two access paths (deepseek) | hijau sah | keduanya `deepseek` |
| different model families stay different | hijau sah | gemini/deepseek/glm/claude tidak saling tumpang tindih |
| an unrecognized model is not silently its own family | **MERAH** | `made-up-provider/x` vs `another-provider/x` dianggap berbeda family |

### G1 — directive `@workspace:` dan timeout anak

| Tes | Status | Arti |
|---|---|---|
| ocp dispatch without `@workspace:` is blocked | **MERAH** | dispatch `ocp/*` tanpa direktif lolos; leaf akan mendarat di scratch kosong |
| ocp dispatch WITH `@workspace:` is allowed | hijau **belum terbukti** | lolos karena tidak ada yang memeriksa apa pun |
| non-ocp dispatch does not need `@workspace:` | hijau **belum terbukti** | sama |
| a child that makes no progress is aborted | **MERAH** | `childTimeoutGuard` tidak ada |
| thresholds are configurable | **MERAH** | `CHILD_TIMEOUTS` tidak ada |

### G2 — deteksi review struktural dan cakupan delegation-only

| Tes | Status | Arti |
|---|---|---|
| same-family "check the diff" after a write is review | **MERAH** | `"Check the edge cases"` dari gemini ke gemini lolos |
| independent reviewer still allowed after a write | hijau **belum terbukti** | lolos karena guard tidak melihat apa pun |
| read-only scout before any write is not review | hijau sah | tidak ada penulisan sebelumnya, jadi bukan review |
| `workflow` blocked under delegation-only | **MERAH** | mode memblokir `bash` tetapi meloloskan orkestrasi massal |
| `ralph` blocked under delegation-only | **MERAH** | sama |
| `read`/`grep` stay allowed | hijau **belum terbukti** | lolos karena `workflow` juga lolos |

### G3 — batas konkurensi

| Tes | Status | Arti |
|---|---|---|
| controller exposes reserve/release/activeCount | **MERAH** | tidak ada permukaan reservasi slot |
| third dispatch on balanced is blocked | **MERAH** | dispatch ke-3 lolos |
| eco allows exactly one | **MERAH** | tidak ada penghitung |
| releasing a slot frees capacity | **MERAH** | tidak ada yang bisa dilepas |

### G4 — batas path

| Tes | Status | Arti |
|---|---|---|
| plugin exposes a path guard | **MERAH** | `pathGuard` tidak ada |
| write inside workspace allowed | **MERAH** | tidak bisa diuji tanpa guard |
| traversal out of workspace blocked | **MERAH** | `../../outside/secret.txt` lolos |
| symlink out of workspace blocked | **MERAH** | symlink ke luar tidak terdeteksi |
| read outside not hard-blocked by default | **MERAH** | tidak bisa dibedakan read vs write |

## Hijau yang tidak boleh dihitung

Empat tes ALLOW lulus secara trivial. Lihat `plugin-tests/audit-greens.mjs`:

| ALLOW | Pasangan BLOCK yang membuktikannya |
|---|---|
| independent reviewer allowed | same-family review blocked |
| non-ocp dispatch needs no directive | ocp dispatch without directive blocked |
| read/grep allowed under delegation-only | workflow blocked under delegation-only |
| write inside workspace allowed | traversal outside blocked |

**Aturan yang saya pakai:** tes ALLOW baru menjadi bukti setelah pasangan BLOCK-nya hijau. Sampai itu terjadi, statusnya `belum terbukti`, bukan `tercakup`.

## Cara mereproduksi

```bash
cd /home/rafif/Projects/dst-routing-v3
node plugin-tests/run.mjs          # semua
node plugin-tests/run.mjs g0-family # satu tahap
node plugin-tests/audit-greens.mjs  # daftar hijau yang belum terbukti
```

Override path plugin bila perlu:

```bash
ROUTING_PLUGIN=/path/to/index.js node plugin-tests/run.mjs
```

## Yang belum dikerjakan

- Tes ini **belum** ada di repo plugin. Kebijakan sandbox sesi ini read-only di luar `dst-routing-v3`, jadi berkas disiapkan di sini untuk disalin manusia.
- Belum ada implementasi guard. Baseline ini sengaja merah; setiap perbaikan harus mengubah tes yang sesuai menjadi hijau **tanpa** membuat tes ALLOW-nya berubah alasan.
- Belum ada `freeze-sessions.mjs` dan `fix-log/baseline.json`. Keduanya menyusul setelah pemilik memutuskan apakah snapshot disimpan di repo plugin atau di sini.
