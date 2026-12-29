# Kadar penghantaran 4G.4B

Tetapan ini dimiliki oleh penjual. [Panduan Tetapan](learning-center/09-tetapan-sistem.md) menerangkan cara menggunakannya.

## Penyimpanan

[Migration 106](../supabase/migrations/20261229000106_shipping_policy.sql) menambah satu medan JSONB pilihan pada `public.invoice_settings` dan fungsi validasi dalam `rarebits_internal`. Polisi akses pemilik dan jadual sandaran tetapan sedia ada dikekalkan. Maklumat akaun dan invois lama tidak perlu ditulis semula.

- `shipping_policy` kosong menandakan penjual belum menetapkan kadar. Versi 1 menggunakan caj tetap MYR dalam sen bagi satu pesanan.
- `zones` menyimpan `peninsula`, `sabah`, `sarawak` dan `labuan`. Setiap kawasan mempunyai `enabled`, `rateSen` dan `free`. Kadar yang dimatikan boleh dikekalkan untuk kegunaan kemudian. Nilai sifar ialah pilihan sah bagi penghantaran percuma.
- `freeEnabled` mengaktifkan promosi untuk kawasan layak sahaja. Gunakan perbandingan ketat `subtotalSen > aboveSen` sebelum caj pos dan cukai. `pickup` membolehkan pilihan ambil sendiri pada harga RM0.
- [Pengiraan bersama](../src/lib/shippingPolicy.js) memulangkan sebut harga atau `null` jika tiada perkhidmatan yang sah. Pilihan manual pada invois membolehkan penjual menetapkan caj sendiri. Invois terus menyimpan amaun akhir melalui `shipping_charged`. Kadar kawasan tidak dipilih secara automatik ketika menyunting draf lama.

## Integrasi seterusnya

Pada 4G.4B hanya RareBits menggunakan kadar ini. Paparan promosi Vault masih menggunakan profil contoh. Untuk checkout, backend perlu mendapatkan pemilik daripada kedai yang telah disahkan dan membaca medan polisi miliknya sahaja. Hadkan data awam kepada pilihan penghantaran yang aktif. Kira semula amaun berdasarkan destinasi dan baris tempahan yang disahkan sebelum memanggil `vault_order_v1`. Jangan terima kos yang dihantar oleh pelayar atau anggap kawasan tidak aktif sebagai penghantaran percuma.

## Pelaksanaan

Migration 106 diuji dalam transaksi dengan ROLLBACK sebelum dipasang di rarebits-staging. Sebelum pelancaran, semak prasyarat skema, sandarkan tetapan dan uji pemulihan termasuk `shipping_policy` pada projek berasingan. Pasang migration sebelum frontend. Untuk kembali kepada frontend terdahulu, kekalkan medan pilihan supaya kadar tersimpan tidak hilang.
