# 4E — Pesanan Vault dan rekod pembayaran ujian

29 Disember 2026 · [Migration 104](../supabase/migrations/20261229000104_vault_orders.sql) dipasang pada rarebits-staging selepas 103. Kod sesi dan webhook diuji secara tempatan dengan SDK Stripe dan data sintetik. Tiada endpoint pembayaran awam, akaun Stripe tersambung, caj, refund melalui gerbang atau perubahan Hostinger dan production.

## Aliran server

1. Backend mengesahkan identiti pembeli dan pemilikan sesi, memilih kedai dan menjana UUID permintaan sendiri. Selepas [tempahan 4D.5](vault-checkout-holds.md), panggil `vault_order_v1(p_store,p_request,'create',p_data)` melalui service role. Contoh data ialah `{"method":"delivery","shipping_sen":800}` atau `{"method":"pickup","shipping_sen":0}`. Backend menentukan caj penghantaran daripada kadar dipercayai. Jumlah MYR dalam sen datang daripada troli terkunci dan caj itu. Harga, mata wang, kuantiti dan identiti pesanan tidak boleh ditentukan melalui halaman kejayaan.
2. [Pembantu sesi](../supabase/functions/_shared/vault-test-session.ts) menerima sebut harga server, dua URL HTTPS tetap, kunci ujian dan callback bind. Gunakan Stripe test berasingan khusus untuk Vault. Kaedah semasa ialah kad. Hantar jumlah sebagai satu baris. Invois RareBits menyimpan setiap variasi. Panggil tindakan `bind` dengan sesi Stripe yang sah sebelum membenarkan redirect. Hanya satu sesi ujian boleh dipautkan. ID pesanan ialah kunci idempotensi Stripe.
3. Tempahan biasa kekal 10 minit. Stripe [menetapkan julat 30 minit hingga 24 jam](https://docs.stripe.com/api/checkout/sessions/create) untuk Checkout Session. Minta sesi serta-merta dengan masa tamat tetap 1,850 saat selepas penciptaan pesanan. Selepas bind, tempahan tamat dua minit selepas sesi untuk memberi ruang kepada webhook. Jika penciptaan sesi terlalu lewat atau bind gagal, jangan hantar URL. Semak dan tamatkan sesi tertinggal sebelum percubaan baharu. Batal pesanan tanpa sesi melalui `cancel`. Selepas bind, tamatkan sesi melalui penyedia dan tunggu acara tamat. Jangan panggil pembatalan 4D.5 secara langsung bagi sesi berpaut.
4. [Webhook](../supabase/functions/vault-stripe-test/handler.ts) menggunakan [pengesahan Stripe](https://docs.stripe.com/webhooks/signature) pada badan mentah. Acara completed atau async_payment_succeeded hanya diterima sebagai jualan jika dibayar. Expired melepaskan tempahan. [Refund](https://docs.stripe.com/refunds) berstatus succeeded melalui refund.created atau refund.updated mengurangkan wallet. Jika sesi belum dipautkan atau RPC terganggu, respons 503 membolehkan penyedia mencuba semula. Halaman kejayaan hanya membaca status daripada backend yang menyemak pemilik.
5. `vault_event_v1` menerima acara yang telah disahkan oleh server. Bayaran dipadankan dengan sesi, ID pesanan, mata wang dan jumlah. Refund dipadankan dengan PaymentIntent dan ID refund. Kunci pesanan, rekod acara, penggunaan tempahan, invois, stok dan wallet dikomit serentak. ID acara berulang dan ID acara lain bagi operasi sama tidak membuat catatan tambahan. Bayaran kedua atau selepas tempahan dilepaskan menetapkan review_required. Semak secara manual sebelum sebarang penghantaran atau tindakan kewangan.
6. Refund wang sahaja menggunakan kategori goodwill core dengan sebab Vault refund. Tiada penambahan stok automatik. Pengesahan pemulangan fizikal, caj gerbang, diskaun, cukai khas dan alamat pelanggan memerlukan kerja berasingan. Jangan ulang refund manual untuk bayaran yang telah diselaraskan.

## Sempadan operasi

- RPC baharu hanya untuk service role. UI, manifest dan suis plugin tidak berubah. Tiada penyamaran sesi penjual. Adapter dalam rarebits_internal membekukan logik dua fungsi core yang disemak, dengan semakan pemilikan melalui pautan pesanan dan invois. Semak semula adapter apabila mark_invoice_as_paid atau create_invoice_refund berubah. Semakan definisi bertujuan mengesan perubahan versi.
- Integrasi sebenar masih memerlukan endpoint checkout dengan pengesahan pembeli, kadar penghantaran, had permintaan, URL tetap dan pengendalian percubaan semula. Sebelum ujian Stripe hujung ke hujung, sahkan pengasingan Preview 4C.3B dan gunakan persekitaran Stripe test khusus. Tetapkan rahsia webhook hanya di server. Gunakan Stripe-Signature untuk mengesahkan webhook Stripe. Jangan matikan pengesahan JWT untuk fungsi lain.
- Sebelum production, lengkapkan rekonsiliasi termasuk bayaran lewat, perbezaan manual, sejarah refund, pemulangan barang dan pemulihan metadata peribadi. Pautan pesanan melindungi invois daripada pemadaman. ZIP akaun sedia ada tidak memulihkan sejarah Vault. Jeda checkout baharu semasa penyelenggaraan dan teruskan pemprosesan acara tertunggak.

## Bukti ujian

- Backup logik pra-4E meliputi public, rarebits_internal, auth dan storage. Pemulihan tempatan disahkan untuk 106 item, 13 tempahan, 17 invois dan 13 wallet. Fail objek Storage tidak termasuk. Ujian migration ROLLBACK mendahului pemasangan. SHA-256 fail SQL tempatan semasa pemasangan ialah `968e339dc9be04cc4973184457f29f6c8bc98ec03299cc29a1ad6f582374518f`.
- Dalam [makmal tempatan](../tests/database/README.md), jalankan vault-orders.mjs dengan node --test dan reservation-race.mjs berasingan untuk tiga sesi sebenar. Jalankan `deno test --no-lock --node-modules-dir=none tests/vault-stripe.test.ts` dari root. Ujian SDK menjana tandatangan rekaan dan menggantikan penciptaan sesi dengan fungsi ujian.
- HTTPS staging menggunakan acara sintetik selepas peringkat pengesahan. Akses anon dan penjual ditolak. Harga RM31 dan caj RM8 menghasilkan satu invois ready_to_ship serta satu kredit RM39 walaupun dua permintaan tiba serentak. Nilai RM25 ditolak. Refund RM5 berulang dan baki RM34 mengembalikan wallet ke baki awal. Tempahan manual bertahan dan tiada restock.
- Akaun rekaan dibersihkan. Kekangan refunds_issued_by_fkey memerlukan rekod refund rekaan dibersihkan sebelum profil. Kiraan staging kembali kepada baseline. Tiada order, event, checkout atau tempahan web tertinggal. Definisi dua fungsi core awam kekal sama.

## 4G.6B — Stripe Checkout di rarebits-staging

[Migration 116](../supabase/migrations/20261230000116_vault_test_payment.sql) dan [vault-checkout-test](../supabase/functions/vault-checkout-test/handler.ts) digunakan bersama Vault tempatan di port 3101. Kod 4E di atas menerangkan reka bentuk asal. Dalam 4G.6B, masa sesi dikira daripada klik pembayaran pertama supaya pelanggan boleh membaca pesanan terlebih dahulu.

- Pelayan Vault meminta status konfigurasi melalui tindakan `ready`. Kunci ujian khusus Vault berada dalam rahsia fungsi Supabase bernama `VAULT_STRIPE_TEST_KEY` untuk rarebits-staging sahaja. Tiada kunci dalam repo, Vite atau data pelayar. Tanpa kunci berformat ujian, fungsi menolak `pay`. Respons `ready` tidak mengesahkan kunci dengan Stripe.
- Kekalkan `verify_jwt=true`. Fungsi memerlukan token pelayan projek staging, kunci gateway dan kedai contoh sedia ada. RPC hanya menerima service_role melalui token pemanggil. Pelayan menyemak pemilik tab dan identiti pembeli sebelum panggilan. RPC mengesahkan pemilik, status tempahan, butiran pesanan, jumlah dan kedai aktif.
- Tindakan `start` menetapkan masa tamat tetap 1,850 saat selepas percubaan pertama. Stok masih mengikut tempahan biasa sehingga `bind` berjaya. Selepas itu stok dipegang dua minit lagi selepas tamat sesi. Had [Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create) untuk sesi baharu bermula pada 30 minit. Jika penciptaan gagal melepasi tempoh itu, batalkan pesanan yang belum dipautkan dan tempah semula. Jika respons hilang, semak status dahulu.
- Kunci idempotensi berdasarkan UUID pesanan. Cubaan selepas pemautan membaca sesi asal. Hanya sesi ujian terbuka, belum dibayar, dalam MYR dan padan dengan pesanan boleh dibuka. Kedua-dua URL pulang tetap ke `http://127.0.0.1:3101/checkout` untuk ujian tempatan. Tiada input dalam URL boleh menanda pesanan dibayar. Selepas pemautan, butang batal disembunyikan dan RPC 104 terus menyekat pembatalan biasa.
- Uji dengan `deno test --no-lock --node-modules-dir=none tests/vault-checkout.test.ts tests/vault-stripe.test.ts` dan ujian PostgreSQL `seller-access.mjs`. Ujian rekaan tidak membuktikan keserasian redirect atau penyelesaian bayaran Stripe sebenar. Fasa 4G.6C perlu mengesahkan webhook sebelum sebarang pemenuhan pesanan. Sekiranya sesi pembeli tamat, log masuk semula untuk menyemak sejarah. Tetamu memerlukan tab dan proses server yang sama.

## 4G.6C — Webhook Stripe sandbox

Pemasangan 30 Disember 2026 di `rarebits-staging` sahaja. [Migration 117](../supabase/migrations/20261230000117_vault_stripe_events.sql) menggunakan rekod acara dan transaksi jualan daripada 104 serta pemilikan pesanan daripada 114–116.

### Konfigurasi untuk ujian penyedia

1. Gunakan sandbox khas Vault. Destinasi HTTPS untuk acara akaun ini ialah `https://wjmuqyzwccaaydpkipnb.supabase.co/functions/v1/vault-stripe-test`. Pilih acara penuh (snapshot) untuk `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `refund.created` dan `refund.updated`.
2. Simpan kunci sandbox dalam `VAULT_STRIPE_TEST_KEY` dan rahsia tandatangan destinasi yang sama dalam `VAULT_STRIPE_TEST_WEBHOOK_SECRET` melalui tetapan rahsia Edge Functions staging. Elakkan chat, frontend dan Git. Tanpa kedua-duanya pilihan pembayaran kekal dimatikan. Semakan kesediaan mengesahkan format sahaja.
3. Semasa deploy, hanya `vault-stripe-test` menggunakan `--no-verify-jwt`. Endpoint ini menggunakan [pengesahan tandatangan Stripe pada badan asal](https://docs.stripe.com/webhooks) mengikut [panduan Supabase untuk webhook](https://supabase.com/docs/guides/functions/auth). Kekalkan JWT untuk `vault-checkout-test`, `vault-buyer` dan `vault-catalog`. Semak nama projek sebelum deploy.
4. Uji satu tempahan rekaan kedai contoh pada port 3101. Semak satu jualan, perubahan kuantiti, invois dibayar, baki wallet, status penghantaran serta sejarah pembeli. Hantar semula acara yang sama melalui sandbox dan pastikan kiraan kekal. Semak juga bayaran balik dan luput. Sahkan melalui rekod penyedia sebelum menganggap konfigurasi ini lulus.

### Semakan operasi

- Fungsi menerima acara ujian bertandatangan dalam tempoh lima minit. Ia menghantar hanya maklumat transaksi yang diperlukan kepada `vault_stripe_event_v1`. Pangkalan data menyemak kedai, pautan sesi, pesanan serta jumlah. Jika penyimpanan gagal atau pautan masih belum tersedia, HTTP 503 membolehkan percubaan semula. Semak penghantaran yang berulang kali gagal dalam sandbox.
- `vault_payment_status_v1` mengesahkan pemilik tempahan. Selepas pulang, Vault menunggu status server. Pembeli berdaftar juga boleh menyemak sejarah. Pembayaran lewat atau kedua bagi pesanan sama memerlukan semakan penjual. Semak di **Vault → Pesanan** sebelum menghubungi pembeli. Tangguhkan penghantaran sehingga padanan transaksi disahkan.
- Bayaran balik yang berjaya direkodkan sebagai goodwill. Pengesahan pemulangan barang secara fizikal kekal berasingan. Penghantaran acara berulang tidak menggandakan catatan.
- Bukti setakat ini meliputi ujian Deno bertandatangan rekaan, PostgreSQL tempatan, transaksi staging yang diundur, penolakan semasa rahsia tiada dan pengalihan pelayar rekaan. Hasil penghantaran Stripe Sandbox direkodkan dalam 4G.6E dan 4G.6F.

## 4G.6D — Urus pesanan dan penghantaran

[Migration 118](../supabase/migrations/20261230000118_vault_fulfillment.sql) menambah paparan dalaman penghantaran, rekod ambil sendiri dan tiga fungsi akses. Tiada perubahan pada konfigurasi pembayaran. Hanya pesanan dibayar yang mempunyai invois sepadan dan butiran penerima membenarkan tindakan.

Dalam **Vault → Pesanan**, pilih penapis dan buka **Lihat butiran**.

- **Perlu dipos** — semak alamat, isi kurier dan nombor penjejakan selepas menyerahkan barang kepada kurier. Pilih **Tanda telah dipos** dan sahkan. Untuk membetulkan nombor yang sudah disimpan, buka pautan invois. Kos kurier kekal diurus pada invois.
- **Telah dipos** — selepas penerimaan disahkan, pilih **Tanda telah diterima**. Penjual mengemas kini status secara manual. Tarikh pos asal dikekalkan.
- **Ambil sendiri** — pilih **Tanda sedia diambil** apabila barang sudah siap. Selepas serahan, pilih **Tanda telah diambil**. Tiada penghantaran atau nombor penjejakan diperlukan.
- **Selesai** memaparkan pesanan diterima atau diambil. **Perlu semakan** memisahkan isu bayaran, bayaran balik separa yang belum diserahkan, rekod penghantaran berkongsi dan data tidak sepadan. Semak invois sebelum tindakan lanjut. Jika perubahan gagal disahkan, muat semula sebelum mencuba lagi.

RPC penjual `vault_seller_orders_v2` menapis sebelum penomboran halaman. `vault_fulfill_order_v1` menyemak sesi penjual, pemilik dan peralihan status selepas mengunci pesanan, invois dan rekod penghantaran. Ia menggunakan rekod kurier yang sama dengan halaman invois. Ia tidak mencipta transaksi jualan, memindahkan wang atau mengubah kuantiti stok. Pembeli berdaftar melihat ringkasan melalui `vault-buyer` dan `vault_buyer_orders_v2`. Nombor penjejakan hanya disertakan bagi penghantaran individu yang telah dipos, diterima atau dikembalikan.

Ujian lokal dalam `tests/database/seller-access.mjs` meliputi dua aliran lengkap dengan data rekaan, akses silang kedai, OTP, pesanan belum dibayar, penjejakan tidak sah dan pengulangan tindakan. Semak juga `node --test tests/vault-buyer.test.ts`. Pratonton HTML luar talian menggunakan data rekaan dalam memori dan tiada pautan ke invois sebenar.

## 4G.6E — Stripe Sandbox pada 31 Disember 2026

Ujian tetamu menggunakan kedai contoh aktif dalam `rarebits-staging`, Vault di port 3101 dan kad rekaan Stripe. Kedai Draf dan production tidak terlibat. Semakan `ready` mengesahkan konfigurasi sahaja. Rekod berikut disahkan melalui acara Stripe, invois dan transaksi staging.

| Senario | Hasil |
| --- | --- |
| Kad ujian ditolak | Stok kekal ditempah, tiada invois, tiada transaksi dan baki Wallet kekal RM0. |
| Kurier ke Sarawak | Robot Mini Biru RM85.50 dan penghantaran RM15. Invois RM100.50 dibayar, satu transaksi dan penghantaran menunggu pos. Stok bebas turun daripada satu kepada sifar. |
| Ambil sendiri | Robot Mini Merah RM125 tanpa caj atau rekod penghantaran. Invois dibayar dan pesanan menunggu persediaan. Stok bebas turun daripada dua kepada satu. Tempahan lama satu unit kekal. |

Dua acara pembayaran menghasilkan dua invois dan dua transaksi. Baki Wallet perniagaan menjadi RM225.50. Rekod ujian dikekalkan untuk semakan penjual. Gunakan baki dan stok semasa sebagai titik mula bagi ujian berikutnya.

Pautan Stripe yang diterima menggunakan laluan `/g/pay/`. Vault kini menerima laluan ujian itu dan `/c/pay/`. Pelayan tempatan dimuat semula semasa pembaikan, menyebabkan sesi tab tetamu pertama tamat. Sesi Stripe terikat yang sama digunakan untuk menyelesaikan ujian kurier. Ujian ambil sendiri mengesahkan aliran penuh dalam tab asal termasuk kembali ke Vault, paparan bayaran disahkan dan troli kosong.

Pengguna melaporkan respons HTTP 2xx selepas menghantar semula acara `checkout.session.completed` bernilai RM100.50 daripada Dashboard Stripe Sandbox. Semakan staging pada 31 Disember 2026 mengesahkan setiap pesanan kekal mempunyai satu acara bayaran, satu invois dibayar dan satu catatan Wallet. Baki kekal RM225.50. Stok bebas Biru kekal sifar dan Merah kekal satu dengan satu tempahan terdahulu. Ujian bayaran balik dan sesi luput diteruskan dalam 4G.6F.

## 4G.6F — Bayaran balik dan sesi luput pada 31 Disember 2026

Ujian ini menggunakan kedai contoh di `rarebits-staging` dan Stripe Sandbox. Pesanan RM125 untuk ambil sendiri kekal sebagai rujukan. Tiada perubahan pada kedai Draf atau production.

Kedua-dua acara `refund.created` dan `refund.updated` mula-mula menerima HTTP 400. Ujian tempatan berjaya mengulangi ralat dengan membuang medan `livemode` yang tersilap ditambah pada objek refund rekaan. Mulai versi 6, `vault-stripe-test` menyemak `livemode: false` pada [acara bertandatangan](https://docs.stripe.com/api/events/object). Hanya dua jenis acara refund di atas boleh menerima [objek refund](https://docs.stripe.com/api/refunds/object) tanpa medan tersebut. Nilai mod yang bercanggah ditolak. Sesi checkout masih perlu menunjukkan mod ujian pada kedua-dua peringkat.

Hanya refund berstatus `succeeded` diteruskan. Jika webhook gagal, periksa status refund dan hantar semula acara sedia ada melalui **Event deliveries**. Jangan cipta refund kedua sebagai cara mencuba semula. Semak jumlah terkumpul, baki invois, catatan Wallet dan stok sebelum meneruskan.

| Semakan staging | Hasil |
| --- | --- |
| Robot Mini Biru RM100.50, refund RM10 | Selepas penghantaran semula, dua acara untuk refund yang sama menghasilkan satu pelarasan RM10. Jumlah bersih invois menjadi RM90.50 dan Wallet RM215.50. Pesanan masuk ke **Perlu semakan**. Stok Biru kekal sifar. |
| Robot Mini Merah RM140, sesi tanpa bayaran | Satu acara `checkout.session.expired` direkodkan. Tiada tempahan aktif untuk sesi ini, invois atau catatan jualan. Daripada dua unit, satu kekal ditempah oleh tempahan asal dan satu kembali tersedia dalam katalog pembeli. |
| Robot Mini Merah RM125, ambil sendiri | Satu invois dibayar dan satu transaksi jualan kekal. Pesanan masih dalam persediaan. |
| Robot Mini Biru, baki RM90.50 | Empat acara Stripe menghasilkan dua transaksi refund, RM10 dan RM90.50. Jumlah refund RM100.50, jumlah bersih invois RM0 dan baki Wallet RM125. Pesanan berstatus `refunded` dengan penghantaran `stopped`. Stok Biru kekal sifar. |

Invois asal kekal `paid` dan rekod kurier masih `pending`. Sebelum pembetulan, penapis Dashboard dan senarai invois memasukkan pesanan ini dalam senarai perlu dipos. Selepas pembetulan, kedua-duanya mengecualikan pesanan itu apabila diuji dengan medan daripada rekod staging yang sama. Untuk invois Vault dengan refund separa, semak pesanan di **Pengurusan Kedai → Pesanan** sebelum memutuskan tindakan. Penapis ini tidak mengubah rekod kurier atau stok.

Ujian tempatan dalam `tests/vault-stripe.test.ts` memeriksa tandatangan, mod, format dan status refund. `tests/database/seller-access.mjs` menguji acara berulang, baki invois dan Wallet, sejarah pembeli, sekatan penghantaran dan pelepasan stok. Ujian pelayar Vault menggunakan respons rekaan. Pesanan tetamu sandbox tidak dipautkan ke akaun pembeli.
