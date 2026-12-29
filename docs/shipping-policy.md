# Kadar penghantaran 4G.4B

Tetapan ini dimiliki oleh penjual. [Panduan Tetapan](learning-center/09-tetapan-sistem.md) menerangkan cara menggunakannya.

## Penyimpanan

[Migration 106](../supabase/migrations/20261229000106_shipping_policy.sql) menambah satu medan JSONB pilihan pada `public.invoice_settings` dan fungsi validasi dalam `rarebits_internal`. Polisi akses pemilik dan jadual sandaran tetapan sedia ada dikekalkan. Maklumat akaun dan invois lama tidak perlu ditulis semula.

- `shipping_policy` kosong menandakan penjual belum menetapkan kadar. Versi 1 menggunakan caj tetap MYR dalam sen bagi satu pesanan.
- `zones` menyimpan `peninsula`, `sabah`, `sarawak` dan `labuan`. Setiap kawasan mempunyai `enabled`, `rateSen` dan `free`. Kadar yang dimatikan boleh dikekalkan untuk kegunaan kemudian. Nilai sifar ialah pilihan sah bagi penghantaran percuma.
- `freeEnabled` mengaktifkan promosi untuk kawasan layak sahaja. Gunakan perbandingan ketat `subtotalSen > aboveSen` sebelum caj pos dan cukai. `pickup` membolehkan pilihan ambil sendiri pada harga RM0.
- [Pengiraan bersama](../src/lib/shippingPolicy.js) memulangkan sebut harga atau `null` jika tiada perkhidmatan yang sah. Pilihan manual pada invois membolehkan penjual menetapkan caj sendiri. Invois terus menyimpan amaun akhir melalui `shipping_charged`. Kadar kawasan tidak dipilih secara automatik ketika menyunting draf lama.

## Checkout Vault 4G.4E

[Migration 109](../supabase/migrations/20261230000109_vault_checkout_quotes.sql) menambah `vault_checkout_quote_v1` untuk pelayan staging. Pasang selepas migration 108 dan sebelum menggunakan versi Vault-App ini. Permintaan menggunakan ID kedai yang ditetapkan oleh pelayan dan ID tempahan yang terikat pada sesi tab. Fungsi menyemak tempahan melalui `vault_checkout_v1`, menjumlahkan kuantiti dan harga dalam sen daripada troli terkunci, kemudian membaca polisi milik penjual kedai aktif. Ia mengembalikan jumlah kecil, caj, jumlah akhir dan kelayakan promosi mengikut kaedah yang tersedia. Pemasa menggunakan beza masa tamat dan masa semasa pangkalan data.

- Pelanggan memilih negeri untuk penghantaran atau memilih ambil sendiri. Sabah, Sarawak dan Labuan mempunyai kadar masing-masing. Negeri serta wilayah lain di Semenanjung menggunakan kadar Semenanjung.
- Caj RM0 hanya tersedia jika penjual mengaktifkan kaedah berkadar sifar, ambil sendiri atau promosi yang layak. Ketiadaan tetapan tidak memberi penghantaran percuma.
- Menekan **Semak pesanan** memuatkan semula kadar. Jika kadar berubah, semak semula jumlah baharu. Tempahan tidak dipanjangkan.
- Portal staging hanya menyemak medan pembeli dalam memori tab. Ia tidak menulis pesanan atau mencipta akaun. Maklumat ini belum disahkan oleh pembekal identiti. Sebelum pembayaran, backend perlu mengesahkan pembeli dan destinasi serta mengira semula caj daripada polisi semasa dalam transaksi pesanan. Jangan terima caj daripada pelayar.

Dalam [makmal PostgreSQL](../tests/database/README.md), jalankan `tests/database/vault-quotes.mjs` bersama `tests/database/vault-orders.mjs`. Ujian membandingkan pengiraan dengan `shippingQuote` pada harga di bawah, tepat dan melebihi ambang serta menyemak kedai tanpa kadar, kedai dijeda, akses dan pembatalan.

## Pelaksanaan

Migration 106 diuji dalam transaksi dengan ROLLBACK sebelum dipasang di rarebits-staging. Sebelum pelancaran, semak prasyarat skema, sandarkan tetapan dan uji pemulihan termasuk `shipping_policy` pada projek berasingan. Pasang migration sebelum frontend. Untuk kembali kepada frontend terdahulu, kekalkan medan pilihan supaya kadar tersimpan tidak hilang.
