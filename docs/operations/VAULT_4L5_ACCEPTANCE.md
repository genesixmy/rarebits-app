# 4L.5 · Penerimaan Kedai Online

2 Januari 2027. Latihan menggunakan RareBits staging dan Vault tempatan. Katalog dibaca melalui hos UAT yang terhad kepada peranti. Sesi pembeli dan checkout masih melalui pelayan tempatan.

## Semakan automatik

- RareBits pada port 3002 menggunakan konfigurasi staging dengan plugin Kedai Online aktif. Vault 4105 memberi respons sebagai pratonton pembeli 4J.6.
- 73 ujian unit Vault lulus. Tujuh senario pesanan melalui port 3101 lulus menggunakan respons rekaan. Liputan termasuk penerimaan semula respons selepas gangguan, sejarah, pelepasan stok, bayaran disahkan, semakan manual, bayaran balik separa dan penuh serta tamat tempoh. Tiada transaksi Stripe dilakukan.
- [Ujian pelayar Vault](https://github.com/genesixmy/vault-app/blob/25fbf2f/tests/buyer-preview.mjs) lulus dalam Edge pada lebar 390 dan 1440 piksel. Dalam konteks pelayar kosong, buka Robot Mini Unit 04, pilih Merah dan tambah satu unit. Troli kekal satu selepas membuka maklumat penghantaran dari butiran produk dan dari Koleksi. Ujian memeriksa permulaan Google dengan PKCE dan berhenti sebelum pemilihan akaun. Tiada pegangan stok atau pesanan baharu.
- Untuk mengulang dari repo Vault semasa kedua-dua pelayan ujian berjalan, jalankan `node tests/buyer-preview.mjs --online` dan `node tests/checkout-orders.mjs`. Pastikan variasi Merah tersedia di kedai contoh. Gunakan profil ujian sahaja.

## Semakan pemilik

| Semakan | Keputusan |
| --- | --- |
| [Laman Kedai](http://127.0.0.1:3002/plugins/vault?tab=website) → Profil Kedai → bahagian seterusnya, Sepanduk Utama. Tambah UAT di hujung Tajuk tanpa menyimpan. Cari robot dalam Senarai Produk dan kembali ke Laman Kedai. Semak tambahan itu kekal dan buang semula tanpa menyimpan. | Lulus. Disahkan pemilik pada 2 Januari 2027. |
| [Akaun Vault](http://127.0.0.1:4105/account) → Google asal → Muat semula pesanan. Semak RM125 dan RM93.50 berstatus Dibatalkan. | Lulus. Disahkan pemilik pada 2 Januari 2027. |
| [Koleksi](http://127.0.0.1:4105/store) → produk → tambah satu item pada troli kosong → maklumat penghantaran. Pastikan troli masih satu. | Lulus. Disahkan pemilik pada 2 Januari 2027. |
| Batalkan pesanan dan semak sejarah pada laluan hos yang diluluskan. | Belum diuji pada hos. Pemilik mengesahkan pembatalan tempatan RM125 dalam 4J.6. |

## Keputusan pelancaran

4M masih ditangguhkan. Sebelum membuka akses pembeli di hos, selesaikan [semakan proksi dan log](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) serta [pemulihan perkhidmatan](VAULT_4L4_RECOVERY.md). Ulang penerimaan pada laluan hos yang diluluskan dengan peranti sebenar dan rekod keputusan pemilik. Jangan gunakan alamat loopback laptop pada telefon yang berasingan.
