# 4L.7.2 · Sesi pembeli ujian

**Skop pada 2 Januari 2027.** Fungsi `vault-buyer-session` versi 1 dipasang pada `rarebits-staging` sahaja. Alamat pelayar tepat ialah `http://localhost:4107`. Pengguna dan kedai tunggal sepadan dengan konfigurasi peribadi 4L.7.1. Tiada migrasi. Tiada pemasangan di Hostinger atau production.

## Kawalan akses

- Hanya pelayan login tempatan boleh meminta tindakan `open`. Permintaan perlu membawa kelayakan gateway dan sesi OAuth yang lulus semakan identiti Supabase serta sejarah kedai. Fungsi menggunakan pengendali `vault-buyer` daripada repo sebagai modul dalaman. Fungsi lama yang dipasang berasingan kekal seperti sebelum ini.
- Semakan JWT automatik platform dimatikan untuk fungsi baharu ini sahaja bagi aliran ini. Pelayar memerlukan CORS dan token JWE khusus untuk tindakan `orders` serta `logout`. Origin sahaja tidak pernah memberikan akses. JWT Supabase tidak diterima sebagai ganti JWE pada laluan pelayar. Fungsi tidak mengeluarkan refresh token.
- Kunci 32 bait dijana secara rawak untuk staging. Tetapan tunggal `VAULT_BUYER_SESSION_CONFIG` mengandungi JSON dengan `key` dalam heksadesimal serta `buyerHash` dan `shopHash` daripada semakan 4L.7.1. Simpan hanya dalam stor rahsia projek. Jangan letakkan dalam Git atau frontend. Putaran kunci membatalkan token JWE lama. Ia tidak menamatkan sesi Supabase Auth yang mendasari secara automatik.
- Token terhad kepada asal, penerima, pembeli dan kedai yang ditetapkan. Had masa ialah 15 minit atau baki hayat token Auth jika lebih singkat. Setiap bacaan memeriksa semula sesi aktif dan pautan pesanan melalui RPC sedia ada. Tindakan log keluar meminta pembatalan sesi Auth semasa sahaja. Jika kawalan gagal, hentikan pratonton, nyahaktifkan fungsi baharu dan semak sesi pembeli ujian tanpa mengubah data kedai.
- Token sesi disulitkan masih boleh digunakan oleh sesiapa yang memilikinya. Sebelum akses awam, semak penyimpanan token, dasar log, kawalan kadar, pemulihan selepas gangguan serta sempadan kedai. Jangan memperluas senarai origin kepada hos awam secara terus.

## Bukti ujian

**Pengesahan pemilik, 2 Januari 2027.** Login Google sebenar lulus. RM125 dan RM93.50 kekal selepas navigasi, F5 dan muat semula pesanan. Selepas log keluar, Back tidak memaparkan pesanan. Semakan agregat pembeli staging selepas ujian mengesahkan login dalam 10 minit terakhir tanpa sesi baharu yang masih terbuka dalam tempoh itu. Tamat tempoh 15 minit diuji menggunakan jam simulasi.

```powershell
deno check --no-config --node-modules-dir=none supabase/functions/vault-buyer-session/index.ts
deno test --no-config --node-modules-dir=none tests/vault-buyer-session.test.ts
deno lint --no-config supabase/functions/vault-buyer-session tests/vault-buyer-session.test.ts
node --test tests/vault-buyer.test.ts
```

Tiga ujian Deno meliputi CORS, akses gateway, skop kedai dan pembeli, tamat tempoh serta bacaan selepas log keluar menggunakan respons rekaan. Enam ujian pengendali pembeli sedia ada lulus. Semakan staging menerima 204 untuk preflight dan 401 untuk bacaan tanpa sesi. Selepas penambahan tetapan, nombor versi lapan fungsi sedia ada meningkat satu. Hanya fungsi baharu dipasang melalui arahan deploy. Kod fungsi lama `vault-buyer` yang dimuat turun sepadan dengan salinan staging terdahulu selepas menyeragamkan penghujung baris.

Lihat [panduan ujian Vault](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) untuk semakan pelayar dan cara menjalankan pratonton semula.
