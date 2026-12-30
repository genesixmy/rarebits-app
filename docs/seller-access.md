# 4G.5C — Akses penjual melalui jemputan

**Status pada 30 Disember 2026** — [Migration 110](../supabase/migrations/20261230000110_invite_only_sellers.sql) diuji dalam makmal tempatan. Belum dipasang di Supabase. Rancangan kini menggunakan satu projek bagi setiap persekitaran. Kekalkan sambungan pembeli sebenar dimatikan sehingga semakan 4G.5D dan integrasi 4G.5E selesai. Tetapan lama untuk Auth pembeli berasingan tidak digunakan dalam rancangan baharu.

## Siapa boleh menjadi penjual

- Operator pangkalan data meluluskan penjual sedia ada mengikut UUID sekali sahaja semasa pemasangan. Semak akaun satu per satu. Profil, wallet dan metadata pengguna tidak memberi hak penjual secara automatik.
- Selepas pemasangan, operator mengeluarkan jemputan melalui fungsi dalaman `rarebits_internal.seller_invitation_v1(email, action)`. Tindakan `issue` memulangkan token sekali sahaja dan membatalkan token lama. Tindakan `revoke` membatalkan jemputan yang belum diterima. Fungsi ini tidak menghantar e-mel atau mewujudkan akaun Auth. Belum ada panel admin.
- Token luput selepas 30 hari. Fungsi menyimpan hash token dan hash e-mel. Jika akaun sudah wujud, UUID penerima juga mesti sepadan. Gunakan saluran persendirian untuk token. Jangan rekod token, alamat e-mel atau JWT dalam log, URL pertanyaan atau Git.
- Penerima perlu mempunyai e-mel yang disahkan dan sesi kata laluan aktif. RPC `accept_seller_invite_v1(p_token)` menyemak identiti sesi sendiri. Penerimaan mengaktifkan penjual, mencipta profil jika perlu dan mencipta Dompet Utama RM0 hanya jika tiada wallet. Kesemua operasi ini termasuk penggunaan token berada dalam satu transaksi. Kegagalan membatalkan keseluruhan transaksi.
- Pembeli dan penjual boleh berkongsi identiti. Pautan pembeli mengikut kedai dalam `vault_buyers` kekal berasingan. Jemputan pelanggan plugin Vault tidak memberi hak penjual. Jemputan yang luput tidak memadam pengguna, invois atau rekod pelanggan.

## Sesi dan skop perlindungan

`seller_session_v1()` mengembalikan boolean untuk pemanggil. Semakan menggunakan [medan JWT Supabase](https://supabase.com/docs/guides/auth/jwt-fields), [sesi Auth](https://supabase.com/docs/guides/auth/sessions) dan rekod penjual aktif. Sesi OTP, pemulihan atau kaedah tidak dikenali gagal semakan. Menetapkan `disabled_at` menyekat semakan berikutnya. Polisi tambahan pada INSERT profil dan wallet masih memerlukan syarat pemilikan asal.

Pengesahan JWT dan tarikh luput token ialah tanggungjawab gerbang Auth. Semakan ini belum digunakan menyeluruh pada dashboard, Storage, operasi data lain, RPC dan Edge Functions. UI penerimaan jemputan penjual juga belum disambungkan. Pada 4G.5D uji juga penukaran kata laluan dan pemulihan bagi pemilik dua peranan supaya sesi pembeli tidak memberi laluan kepada pengurusan penjual. Kekalkan halaman awam dan kawalan plugin sedia ada.

## Sebelum pemasangan staging

1. Sahkan projek sasaran, backup yang boleh dipulihkan, definisi dua fungsi asal dan senarai UUID penjual staging. Jangan guna UUID production. Semak semua akaun yang mesti dikekalkan kerana SQL tidak boleh mengesan penjual sah yang tertinggal daripada senarai.
2. Jalankan dalam satu transaksi operator dengan parameter terikat `SELECT set_config('rarebits.reviewed_sellers', $1, true)` sebelum SQL 110. Nilai ialah teks tatasusunan PostgreSQL UUID yang diluluskan. Senarai kosong dengan profil sedia ada, UUID pendua, tidak wujud atau belum disahkan akan menghentikan pemasangan. Jangan jalankan db push tanpa input semakan ini.
3. Semak kiraan penjual dan padanan UUID, baki wallet asal serta dua fungsi pendaftaran sebelum COMMIT. Gunakan ROLLBACK jika tidak sepadan. Fungsi pendaftaran RareBits kini hanya memulangkan NEW. Jadual dan trigger milik Auth tidak perlu diubah.
4. Selepas pemasangan staging, sahkan sesi Auth sebenar, pembatalan sesi dan semua sempadan akses dahulu. Jika perlu undur, hentikan pendaftaran dan akses baharu, pulihkan definisi serta polisi yang disandarkan dan semak rekod yang terhasil sebelum menyambung operasi. Jangan aktifkan penciptaan profil automatik lama semasa pembeli masih boleh mendaftar.

## Bukti ujian

Dalam [makmal database](../tests/database/README.md), jalankan `node --test <repo>/tests/database/seller-access.mjs`. Suite membina semula trigger signup melalui skema tempatan, menggunakan sesi dan tuntutan JWT rekaan, menguji senarai kelulusan serta memeriksa pemisahan penjual dan pembeli. Ujian ini tidak menghantar e-mel atau menghubungi Supabase.
