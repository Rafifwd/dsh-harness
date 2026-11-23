# Bridge `ocp/*` mode server — v3

Menggantikan bridge yang men-spawn CLI 178 MB per request dengan klien tipis ke daemon `opencode serve` yang persisten.

## Angka yang memotivasi

Diukur 2026-11-03 di mesin ini:

| Metode | Token input | Latensi |
|---|---|---|
| spawn per request, prompt berbeda | **14.326** | 9,6–20,9 s |
| spawn per request, prompt identik | 2.364 (11.968 cached) | 7,2 s |
| **server persisten + override `system`/`tools`** | **7.013** | **5,7 s** |
| jalur langsung `hive/*` | 2.034 | sekejap |

Cache pada cara lama hanya kena bila prompt **persis sama**, jadi kerja nyata selalu membayar 14k. Server persisten memangkas ~51% token dan ~70% latensi. **Tetap 3,5× lebih mahal** dari jalur langsung — ini membuat `ocp` bisa dipakai, bukan murah.

## Yang tidak bisa dilakukan cara lama

| Kapabilitas | Endpoint |
|---|---|
| Timeout keras | `POST /session/:id/abort` |
| Jawab permintaan izin | `POST /session/:id/permissions/:permissionID` |
| Sesi anak sungguhan | `POST /session` `{parentID}` |

Dua yang pertama adalah **persis** penyebab child menggantung yang berulang di proyek ini.

## Batas keras (ditiru dari `agy_bridge.py`)

`agy_bridge.py` mencatat sendiri: *"burned ~100k tokens per call (measured) instead of ~12k"* saat tool diundang tanpa workspace. Pelajarannya: batas keras, bukan imbauan.

| Batas | Env | Default |
|---|---|---|
| Token input maksimum | `OCP_BRIDGE_MAX_INPUT_TOKENS` | 20000 |
| Wall clock | `OCP_BRIDGE_TIMEOUT` | 120 s |
| Konkurensi | `OCP_BRIDGE_MAX_CONCURRENCY` | 3 |
| Tool yang ditolak | `OCP_BRIDGE_DENY_TOOLS` | bash,edit,write,read,grep,glob,webfetch,list,task,todowrite,patch |

## Keamanan

**Temuan review yang paling serius:** daemon `opencode serve` tanpa password dapat dihubungi oleh proses lokal mana pun, termasuk leaf ter-sandbox yang berbagi network namespace. Daemon itu berjalan **tanpa sandbox** dengan `HOME` asli dan semua tool aktif — jadi `:4097` tanpa auth adalah **sandbox escape**, bukan kenyamanan.

Karena itu bridge **menolak start** bila `OPENCODE_SERVER_PASSWORD` atau `OCP_BRIDGE_TOKEN` kosong. Override eksplisit `--allow-unauth-daemon` hanya untuk mesin satu-pengguna yang risikonya diterima sadar.

Tiga lapis pada bridge, karena port di `127.0.0.1` **bukan** batas:

1. **Host allowlist** — menahan DNS-rebinding.
2. **Origin / Sec-Fetch-Site** — menahan browser.
3. **`OCP_BRIDGE_TOKEN`** — menahan proses lokal lain, termasuk leaf ter-sandbox.

Ketiganya diuji lewat entry point `do_GET`/`do_POST`, bukan hanya fungsi internal.

## Pemasangan

```bash
# 1. Salin unit systemd
cp opencode-serve.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now opencode-serve

# 2. Jalankan bridge
OCP_BRIDGE_TOKEN="$(openssl rand -hex 16)" python3 ocp_server_bridge.py

# 3. Cek
curl -s -H "X-Bridge-Token: $OCP_BRIDGE_TOKEN" http://127.0.0.1:8879/health | jq
```

**Kenapa systemd, bukan background process:** sesi agent DSH berjalan di sandbox `--die-with-parent` dengan `/tmp` privat. Daemon yang dijalankan dari dalam tool call mati saat call itu selesai.

## Test

```bash
python3 -m unittest test_ocp_server_bridge -v   # 44 tes, tanpa jaringan
```

Suite ini diuji-mutasi. Setiap mutasi berikut **menggagalkan** suite:

| Mutasi | Tertangkap |
|---|---|
| hapus `preflight_check` | ya |
| hapus proteksi system prompt | ya |
| `parse_model` kembali ke perilaku lama | ya |
| hapus `abort()` saat timeout | ya |
| hapus `preflight_security()` dari `main()` | ya |
| lepas slot release | ya |
| cabut gate dari `do_POST` | ya |

Test yang tidak gagal saat guard-nya dihapus tidak membuktikan apa pun. Dua test pada versi pertama suite ini lolos salah alasan dan sudah diperbaiki:

- `test_slot_is_released_even_on_error` membandingkan `SLOTS._value` sebelum/sesudah — identik baik `release()` dipanggil maupun tidak. Sekarang diuji dengan perilaku (acquire setelah error berulang).
- `test_bare_model_defaults_provider` justru **mengunci bug**: ia menganggap `ag/gemini-3.8-flash` seharusnya menghasilkan provider `ag`.

## Perbaikan setelah review lintas-family

| # | Cacat | Perbaikan |
|---|---|---|
| 1 | `parse_model` mengirim `providerID="ag"` untuk model bare → gateway tak terjangkau | provider selalu `nine-router`, prefix di-strip |
| 2 | `parse_model(123)` → `AttributeError` → HTTP 500 | non-string jatuh ke default |
| 3 | Token cap **post-hoc** (teater: sudah dibayar) | `preflight_check` sebelum memanggil daemon |
| 4 | `system` dari klien **menggantikan** preamble safety | preamble tetap, teks klien ditambahkan |
| 5 | `main()` start dengan daemon tanpa auth = sandbox escape | menolak start, kecuali override eksplisit |
| 6 | `messages_to_text` crash pada 5 bentuk input | semua bentuk menghasilkan string, tak pernah raise |
| 7 | `Content-Length` non-integer → 500 | 400 eksplisit |
| 8 | `server_healthy` bisa mematikan startup | menangkap semua eksepsi |
| 9 | `ConnectionResetError`/`JSONDecodeError` tak tertangkap | dibungkus jadi `BridgeError` |
| 10 | Batas body 2 MiB | 256 KB, dapat dikonfigurasi |

## Yang belum diverifikasi

- Apakah `system` override benar-benar **mengganti** prompt OpenCode, atau menambah. Saya melihat 7.013 token, tapi belum membandingkan isi prompt akhirnya.
- Apakah `tools: false` benar-benar mematikan tool atau hanya menyembunyikan skemanya.
- Apakah cache prefix bekerja antar turn dengan server persisten — uji saya selalu `cache.read=0`, mencurigakan.
- Latensi `abort` sebenarnya saat child menggantung.
- Perilaku jangka panjang daemon (memory, jumlah sesi) setelah berhari-hari.
