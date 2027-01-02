# 4L.2 · Pemasangan Kedai Online di staging

Pada 2 Januari 2027 migrasi 121 hingga 127 dipasang dalam satu transaksi di `rarebits-staging` menggunakan fail RareBits `8e30f47a`. Tiada pemasangan ke production, Hostinger, DNS atau Stripe. Tiada domain baharu. Kedai Draf kekal sebagai draf. Bayaran baharu dimatikan.

## Bukti pemasangan

- Salinan baharu 76 jadual skema public dan rarebits_internal disimpan dalam folder peribadi di luar Git. Aliran SQL yang diekstrak sepadan dengan arkib [latihan 4L.1](VAULT_4L1_STAGING.md). Ia tidak menyertakan Auth atau fail Storage.
- Ketika transaksi berjalan, jadual aplikasi dikunci untuk menghalang penulisan serentak. Percubaan pertama dibatalkan kerana konflik nama pemboleh ubah dalam skrip semakan. Semakan selepas rollback mengesahkan 76 jadual, enam pesanan dan tujuh acara. Laporan padanan bersih.
- Selepas pembetulan skrip, perbandingan kandungan semua 76 jadual asal lulus sebelum commit. Lajur baharu address_revision kosong bagi rekod lama. Enam jadual ditambah. Pasangan pemilik dan kedai contoh bagi tiga percubaan bayaran terdahulu dikekalkan dengan enabled=false supaya acara lewat masih mempunyai laluan.
- SQL dijalankan terus melalui CLI dengan sasaran staging disahkan. Sejarah migrasi CLI lama tidak dibaiki. Jangan jalankan semula fail ini berdasarkan sejarah kosong.

## Semakan selepas pemasangan

Jalankan [semakan akses](../../tools/vault-staging-postflight.sql) dan [padanan rekod](../../tools/vault-reconciliation.sql) dengan akses operator baca sahaja. Kedua-duanya hanya memaparkan agregat. Untuk keadaan staging 4L.2, tujuh fungsi dipindahkan, tiga peranan API ditemui, 20 jadual Vault mengaktifkan RLS, semua pembilang percanggahan sifar, bayaran baharu disekat dan pencetus nombor invois aktif.

| Semakan | Keputusan |
| --- | --- |
| Katalog dan Google | Paparan 390 dan 1440 piksel lulus semakan katalog dan permulaan OAuth di port 4105 sehingga pemilihan akaun |
| Penjual | Log masuk akaun kedai Draf, akses penjual, senarai domain kosong dan bacaan status jemputan melalui API lulus. Tiada jemputan dihantar |
| Pesanan tetamu | Robot Mini Merah RM125, pos RM8 atau RM15 dan ambil sendiri RM0. Muat semula, sekatan bayaran, pembatalan dan pengembalian stok lulus |
| Tempahan dua produk | RM172.90 dengan penghantaran percuma Semenanjung dan RM187.90 ke Sabah. Kedua-dua stok kembali selepas pelepasan |
| Padanan akhir | Tujuh pesanan termasuk satu pesanan tetamu baharu yang dibatalkan, dua berinvois, tujuh acara, tiada pegangan atau kes semakan. Penjadual berjaya 10 kali dalam tempoh 10 minit yang diperiksa |
| Ujian tempatan | 29 ujian Node dan 15 ujian Deno lulus. Latihan empat kedai mengesahkan pengasingan, pemulihan dan nombor invois serentak. Ujian naik taraf PGlite mengesan perubahan geran, RLS dan status sandbox dalam transaksi rekaan |

## Penerimaan pengguna

Gunakan [Vault pembeli](http://127.0.0.1:4105/login) untuk memilih akaun Google ujian asal dan memuat semula sejarah. Sahkan RM93.50 dan RM125 berstatus Dibatalkan. Kedua-dua rekod masih terdapat dalam pangkalan data. Semakan visual selepas login Google sebenar perlu disahkan oleh pemilik. [RareBits penjual](http://127.0.0.1:3002/plugins/vault) menggunakan akaun berasingan.

Ujian ini tidak menghantar webhook atau bayaran baharu ke Stripe. Penghantaran semula acara telah diuji dalam salinan tempatan. Semakan hos, pemulihan Auth dan Storage sebenar serta penerimaan pengguna masih diperlukan sebelum 4M.
