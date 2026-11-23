# Langkah 3 — menyambungkan modul v3 ke `index.js`

## Kenapa skrip, bukan edit tangan

Editnya bedah tapi tersebar di enam titik pada berkas 869 baris. Diff tulisan tangan mengundang hunk yang terlewat. Skrip ini memverifikasi setiap anchor **sebelum** menulis apa pun, dan batal total kalau ada yang tidak cocok.

## Kenapa Anda yang menjalankan

Sandbox sesi agent bersifat read-only di luar `dst-routing-v3`. Saya tidak bisa menulis ke `~/Projects/dsh-routingV2/`. Skrip ini sudah saya uji pada salinan dan hasilnya **74/74**.

## Jalankan

```bash
cd ~/Projects/dst-routing-v3

# 1. lihat rencananya dulu (tidak menulis apa pun)
node v3/install/apply-v3.mjs

# 2. kalau semua anchor "ok", terapkan
node v3/install/apply-v3.mjs --apply

# 3. verifikasi
ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node plugin-tests/run.mjs
# harus 89/89
```

Kalau ada anchor yang tidak cocok, skrip **berhenti tanpa menulis** dan menyebutkan yang mana. Kirim keluarannya ke saya.

## Yang diubah

| # | Perubahan |
|---|---|
| 0 | **menyalin tujuh modul v3** — skrip membandingkan isi dan hanya menyalin yang berbeda | 
| 1 | `import` dari modul v3 |
| 2 | `family()` mendelegasikan ke v3 |
| 3 | `selfReviewGuard()` mendelegasikan ke v3, meneruskan `options` |
| 4 | `WORK_TOOLS` tetap (dikomentari sebagai milik v3) |
| 5 | re-export surface v3 (`sameFamily`, `pathGuard`, `ChildRegistry`, dll.) |
| 6 | `delegationController()` mendelegasikan ke v3; implementasi lama disimpan sebagai `delegationControllerLegacy` |

Implementasi lama **tidak dihapus**, hanya tidak dipakai. Kalau ada yang salah, rollback mudah.

## Rollback

Skrip membuat backup otomatis:

```bash
ls ~/Projects/dsh-routingV2/index.js.bak-v3-*
cp ~/Projects/dsh-routingV2/index.js.bak-v3-<timestamp> ~/Projects/dsh-routingV2/index.js
```

## Mode rilis

| Guard | Default |
|---|---|
| `family()` / review gate | **block** |
| `@workspace:` + timeout | **block** |
| konkurensi | **block** |
| **path guard** | **warn** |

Path guard sengaja `warn` dulu. Untuk mengaktifkan blokir:

```bash
export ROUTING_PATH_ENFORCE=block
```

Setelah cukup sesi tanpa false positive, baru jadikan default.

## Kalau instalasi Anda sudah sebagian

Skrip ini **menaikkan versi instalasi, bukan melewatinya**. Tiga kegagalan nyata yang sudah diperbaiki:

| Gejala | Sebab | Perbaikan |
|---|---|---|
| `controller.mjs` basi tetap terpasang | skrip menganggap manusia sudah menyalin | skrip memiliki penyalinan modul sendiri, membandingkan isi |
| 12 tes G5 gagal padahal modul ada | satu cek "sudah wired?" di awal menelan langkah re-export baru | setiap langkah memeriksa dirinya sendiri |
| `statePath` tidak diteruskan | wrapper lama terdeteksi "selesai" oleh marker | wrapper lama dikenali bentuknya dan **ditulis ulang** |
| `Duplicate export of shellWriteTargets` | marker berbasis teks persis tidak mengenali format lama | marker berbasis nama modul |

Bukti: saya siapkan salinan yang meniru kondisi persis Anda (wrapper lama tanpa `statePath`, tanpa re-export persistence) → skrip menerapkan **dua** perubahan → **89/89**.

## Bukti bahwa ini sudah diuji

Saya jalankan skrip pada salinan plugin **dengan `controller.mjs` basi dan tanpa `persistence.mjs`**, lalu:

```
  ok  delegationController() upgraded
  ok  re-export persistence
wrote index.js
ROUTING_PLUGIN=<salinan>/index.js node plugin-tests/run.mjs
# tests 89 / pass 89 / fail 0
```

Smoke test `apply()` dengan konteks palsu:

```
apply() tidak melempar
guard terdaftar: true
perintah: ["routing"]
seksi prompt: ["routing:policy"]
command tree: ["routing"]
guard(write /etc/passwd) [warn]  -> allow (dicatat)
guard(write /etc/passwd) [block] -> block
```
