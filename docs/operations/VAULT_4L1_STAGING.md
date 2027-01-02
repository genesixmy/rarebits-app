# 4L.1 · Latihan migrasi Kedai Online

**2 Januari 2027.** Latihan 121–127 lulus pada salinan tempatan. Pada akhir latihan, `rarebits-staging` masih menggunakan struktur sebelum 121. [Pemasangan 4L.2](VAULT_4L2_STAGING.md) dilakukan selepas latihan ini.

## Semakan pada staging

[Semakan awal](../../tools/vault-staging-preflight.sql) menemui 14 tandatangan fungsi yang diperlukan, penanda kod untuk perubahan 126 dan 127, serta kekangan nombor invois mengikut pemilik. Tiada konflik tandatangan dalaman, penanda pemasangan baharu, tempahan aktif atau kes yang menunggu semakan.

Ketiga-tiga tetapan kedai Vault tempatan untuk katalog, checkout dan pembeli sepadan dengan kedai aktif dalam sejarah tiga percubaan bayaran sandbox. Tiada percubaan milik kedai lain. Satu kedai Draf dikekalkan. Ini tidak mengesahkan nilai rahsia dalam Edge Function yang dihoskan.

## Salinan dan pemulihan

- Arkib peribadi di luar Git mengandungi skema dan data `public` serta `rarebits_internal` daripada PostgreSQL 17. Ia mengandungi data pelanggan dan pesanan. Hadkan akses kepada operator. Simpan SHA-256 dan laluan arkib secara berasingan daripada repo.
- Semak checksum, senarai kandungan dan kebolehbacaan arkib sebelum latihan. Gunakan kluster PostgreSQL kosong yang diasingkan pada loopback. Jangan pulihkan arkib ke projek yang sedang digunakan.
- Ujian menggunakan PostgreSQL 18. Arkib mencipta skema public sendiri. Sediakan peranan simulasi termasuk `supabase_admin` tanpa login. Dalam fasa pre-data tempatan, 775 tetapan lajur `pg_attver` yang tidak disokong ditapis daripada aliran SQL sahaja. Fail asal kekal utuh.
- Selepas memuatkan data, sediakan ID pengguna simulasi untuk rujukan kunci asing ke auth.users sebelum memulihkan indeks, kekangan, pencetus dan geran. Metadata Auth dan Storage hanyalah simulasi. Sesi sebenar, log masuk, pemilikan peranan asal, fail media, rahsia Edge dan jadual cron tidak diuji melalui arkib ini.
- Kandungan 76 jadual asal sepadan selepas rollback dan selepas pemasangan tempatan. Perbandingan mengecualikan lajur baharu `address_revision`. Respons status enam pesanan sepadan selain masa pelayan `server_now`. Ulangan tujuh acara terdahulu tidak mengubah rekod. Dua pesanan berinvois kekal sepadan dalam [laporan padanan](../../tools/vault-reconciliation.sql).
- Ujian berasingan dengan data rekaan menyemak kelulusan kedai, rollback, bayaran baharu dimatikan dan bayaran balik lewat RM5. Dua penghantaran untuk refund yang sama menghasilkan satu potongan.

## Pelan pemasangan staging seterusnya

1. Sahkan semula projek, kedai dan pemilik yang diluluskan. Hentikan sementara penulisan di staging termasuk checkout dan tugas latar yang berkaitan. Pastikan acara penyedia boleh dihantar semula. Ambil salinan baharu jika terdapat perubahan. Semak semula kedua-dua laporan SQL. Berhenti jika keputusan berubah atau ada rekod yang memerlukan semakan.
2. Gunakan satu transaksi dengan had menunggu kunci dan tempoh pernyataan. Ulang semakan awal selepas mengasingkan penulis. Jalankan hanya 121–127 secara berurutan. Jangan jalankan seluruh sejarah migrasi berdasarkan senarai CLI yang kosong.
3. Sebelum commit, tetapkan `rarebits.reviewed_demo_shop` untuk transaksi itu sahaja kepada ID awam kedai yang disahkan secara berasingan. Jalankan [pengikatan sandbox](../../tools/vault-staging-demo-scope.sql) sekali. Ia mengekalkan laluan acara lama dengan `enabled=false`. Jangan gunakan kedai pertama secara automatik. Migrasi 124 mengunci pasangan kedai dan pemilik. Jangan aktifkan domain atau penerimaan bayaran baharu.
4. Periksa pemilik, status, invois, Wallet, stok, bilangan rekod, RLS, geran dan akses fungsi lama. Pastikan kedai Draf tidak berubah. Batalkan transaksi jika ada perbezaan. Selepas rollback, sahkan semakan awal kembali lulus dan jumlah rekod sepadan sebelum menyambung semula penggunaan.
5. Selepas commit, sahkan cache skema PostgREST, fungsi Edge yang dipasang, login, jemputan, sejarah pembeli, tempahan dan pembatalan ujian serta penjanaan invois. Uji kegagalan akses silang kedai. Sahkan penjadual luput dan padanan stok. Rekod versi dan hasil sebelum membuka semula penulisan.
6. Jika masalah hanya muncul selepas commit, hentikan penulisan, simpan keadaan terkini serta senarai acara tertunda dan uji pembetulan pada salinan. Rollback transaksi tidak lagi tersedia. Pulihkan ke sasaran berasingan dan padankan perubahan selepas backup sebelum memutuskan pertukaran sasaran. Jangan timpa staging atau ulang bayaran secara automatik.

Semakan proksi dan log Hostinger, pemulihan perkhidmatan Supabase sebenar dan penerimaan pemilik dalam [laporan 4L](VAULT_4L_READINESS.md) masih terbuka.
