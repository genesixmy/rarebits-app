# 4G.5C–4G.5E — Akses penjual melalui jemputan

**Status pada 30 Disember 2026** — [Migration 110](../supabase/migrations/20261230000110_invite_only_sellers.sql) dan 111 dipasang di rarebits-staging sahaja. Production kekal tanpa perubahan. Rancangan kini menggunakan satu projek bagi setiap persekitaran. [Sambungan pembeli 4G.5E](vault-buyers.md) menggunakan migration 112 pada kedai contoh staging sahaja. Tetapan lama untuk Auth pembeli berasingan tidak digunakan dalam rancangan baharu.

## Siapa boleh menjadi penjual

- Operator pangkalan data meluluskan penjual sedia ada mengikut UUID sekali sahaja semasa pemasangan. Semak akaun satu per satu. Profil, wallet dan metadata pengguna tidak memberi hak penjual secara automatik.
- Selepas pemasangan, operator mengeluarkan jemputan melalui fungsi dalaman `rarebits_internal.seller_invitation_v1(email, action)`. Tindakan `issue` memulangkan token sekali sahaja dan membatalkan token lama. Tindakan `revoke` membatalkan jemputan yang belum diterima. Fungsi ini tidak menghantar e-mel atau mewujudkan akaun Auth. Belum ada panel admin.
- Token luput selepas 30 hari. Fungsi menyimpan hash token dan hash e-mel. Jika akaun sudah wujud, UUID penerima juga mesti sepadan. Gunakan saluran persendirian untuk token. Jangan rekod token, alamat e-mel atau JWT dalam log, URL pertanyaan atau Git.
- Penerima perlu mempunyai e-mel yang disahkan dan sesi kata laluan aktif. RPC `accept_seller_invite_v1(p_token)` menyemak identiti sesi sendiri. Penerimaan mengaktifkan penjual, mencipta profil jika perlu dan mencipta Dompet Utama RM0 hanya jika tiada wallet. Kesemua operasi ini termasuk penggunaan token berada dalam satu transaksi. Kegagalan membatalkan keseluruhan transaksi.
- Pembeli dan penjual boleh berkongsi identiti. Pautan pembeli mengikut kedai dalam `vault_buyers` kekal berasingan. Jemputan pelanggan plugin Vault tidak memberi hak penjual. Jemputan yang luput tidak memadam pengguna, invois atau rekod pelanggan.

## Sesi dan skop perlindungan

`seller_session_v1()` mengembalikan boolean untuk pemanggil. Semakan menggunakan [medan JWT Supabase](https://supabase.com/docs/guides/auth/jwt-fields), [sesi Auth](https://supabase.com/docs/guides/auth/sessions) dan rekod penjual aktif. Sesi OTP, pemulihan atau kaedah tidak dikenali gagal semakan. Menetapkan `disabled_at` menyekat semakan berikutnya. Polisi tambahan pada INSERT profil dan wallet masih memerlukan syarat pemilikan asal.

## Kawalan 4G.5D

Dashboard hanya menerima sesi yang diluluskan oleh `seller_session_v1()`. Semakan terikat kepada token semasa dan diulang apabila tab kembali aktif serta setiap minit semasa tab kelihatan. Sesi yang gagal semakan tidak membuka data penjual. Jika permintaan tidak dapat disahkan, pilih **Semak semula**. Log keluar hanya menutup sesi semasa.

Selepas login menggunakan kata laluan, penerima yang belum diluluskan boleh memasukkan kod jemputan penjual dalam skrin **Akses penjual diperlukan**. Kod dibuang selepas percubaan. RPC penerimaan mesti diikuti semakan sesi yang berjaya sebelum dashboard dibuka. Pengeluaran kod masih di bawah kawalan operator. Tiada panel admin atau penghantaran e-mel automatik.

- [Migration 111](../supabase/migrations/20261230000111_seller_access.sql) menambah polisi RLS yang mesti lulus bersama polisi pemilikan asal bagi 58 jadual. `restore_locks` dikhaskan untuk operasi pelayan. Tiga view dan carian tag menggunakan kebenaran pemanggil.
- 47 tandatangan RPC penjual mendapat semakan sesi tambahan. Aliran server yang dibenarkan mengekalkan kebenaran asal. Tujuh tandatangan RPC awam untuk katalog, invois dan kejohanan dikekalkan. Semak mana-mana fungsi atau jadual baharu semasa pembangunan. Senarai migration tidak meliputi objek baharu secara automatik.
- Polisi Storage mengawal operasi atas metadata dan penulisan objek. Fail dalam bucket awam masih boleh dimuat turun melalui URL awam. Simpan resit dalam bucket peribadi.
- Eksport dan kedua-dua fungsi pemulihan mengesahkan sesi melalui klien pengguna sebelum membaca permintaan atau menggunakan akses pelayan. Respons 401 menandakan pengesahan gagal, 403 akses penjual ditolak, 503 semakan tidak tersedia.

## Bukti staging

Pada 30 Disember 2026, pemasangan melalui transaksi SQL pada `rarebits-staging` didahului simulasi ROLLBACK. Dua pemilik kedai yang diluluskan ialah pemilik kedai Draf dan pemilik kedai contoh aktif. 11 akaun lain dikekalkan tanpa kelayakan penjual. Semakan bilangan akaun, profil, wallet, inventori, invois, pesanan, pembeli dan objek Storage serta perbandingan ringkasan baki wallet dan keadaan kedai sepadan sebelum dan selepas pemasangan.

Backup peribadi `before-110-111-4g5d` dalam makmal staging mengandungi definisi fungsi, polisi, kebenaran, metadata skema dan kod asal tiga Edge Function. Ia meliputi perubahan struktur ini sahaja. Ia tidak mengandungi salinan penuh data perniagaan, kata laluan atau fail Storage. Staging tidak menggunakan jadual sejarah migration CLI. Semak objek sebenar sebelum sebarang pemasangan susulan.

- Fungsi staging aktif dengan pengesahan JWT ialah `export-full-backup` v3, `restore-full-backup-to-account` v5 dan `restore-media-from-backup` v2.
- Login melalui port 3002, profil, wallet, inventori dan eksport kedai contoh berjaya. Kedua-dua endpoint pemulihan menolak permintaan tanpa ZIP. Pemulihan sebenar tidak dijalankan di staging.
- Akaun Auth sementara tanpa jemputan tiada profil atau wallet dan ditolak dengan 403 oleh ketiga-tiga fungsi. Akaun sementara dipadam dan kiraan kembali kepada 13.
- Dalam [makmal tempatan](../tests/database/README.md), jalankan `seller-access.mjs`, `backup-restore.mjs`, `vault-buyers.mjs`, `vault-orders.mjs` dan `vault-quotes.mjs` dengan Node test runner. Gunakan build loopback untuk `pilot-flow.mjs` dan `sales-flow.mjs`. Ujian menggunakan identiti rekaan, termasuk sesi OTP untuk penjual dua peranan.

## Baki sebelum production

Jangan terbitkan frontend atau Edge Functions baharu pada persekitaran tanpa 110 dan 111. Login memerlukan RPC semakan dan akan disekat jika RPC tiada. Sebelum pelancaran, sahkan pautan e-mel sebenar, pertukaran e-mel, penukaran kata laluan dan pemulihan akaun dwi-peranan. Kaedah OTP dalam AMR juga boleh muncul ketika pemulihan. Kekalkan semakan permintaan asal dan pengesah PKCE pada pelayan Vault serta rahsia gateway pada Edge Function. Sesi kata laluan selepas pemulihan perlu dinilai secara berasingan daripada sesi OTP. Uji pemulihan backup sebenar secara terasing sebelum pelancaran.

## Urutan pemasangan persekitaran baharu

1. Sahkan projek sasaran, backup yang boleh dipulihkan, definisi fungsi asal dan senarai UUID penjual khusus bagi projek tersebut. Semak semua akaun yang mesti dikekalkan kerana SQL tidak boleh mengesan penjual sah yang tertinggal daripada senarai.
2. Jalankan dalam satu transaksi operator dengan parameter terikat `SELECT set_config('rarebits.reviewed_sellers', $1, true)` sebelum SQL 110 dan 111, dalam urutan itu. Nilai ialah teks tatasusunan PostgreSQL UUID yang diluluskan. Senarai kosong dengan profil sedia ada, UUID pendua, tidak wujud atau belum disahkan akan menghentikan pemasangan. Jangan jalankan db push tanpa input semakan ini.
3. Semak kiraan penjual dan padanan UUID, baki wallet asal serta dua fungsi pendaftaran sebelum COMMIT. Gunakan ROLLBACK jika tidak sepadan. Fungsi pendaftaran RareBits kini hanya memulangkan NEW. Jadual dan trigger milik Auth tidak perlu diubah.
4. Selepas pemasangan staging, sahkan sesi Auth sebenar, pembatalan sesi dan semua sempadan akses dahulu. Jika perlu undur, hentikan pendaftaran dan akses baharu, pulihkan definisi serta polisi yang disandarkan dan semak rekod yang terhasil sebelum menyambung operasi. Jangan aktifkan penciptaan profil automatik lama semasa pembeli masih boleh mendaftar.
