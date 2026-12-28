# Vault 4C.5 — API katalog staging

Kemas kini 4D.1 menambah [medan dan bacaan gambar](vault-gallery.md) melalui Edge Function versi 2. Kontrak di bawah merekodkan versi 1.

Lihat [pengurusan penjual 4C.6](vault-management.md) untuk menyediakan kedai, meluluskan variasi dan menjeda katalog selepas pemasangan API ini.

29 Disember 2026 · [Migration 100](../supabase/migrations/20261229000100_vault_read_api.sql) menyambung [asas katalog 99](vault-database-plan.md). [Edge Function](../supabase/functions/vault-catalog/index.ts) v1 dipasang pada rarebits-staging sahaja. Belum ada sambungan Hostinger, pemprosesan pesanan atau penerbitan produk melalui UI.

## Permintaan

Gunakan GET pada `<staging-supabase-url>/functions/v1/vault-catalog`. Gateway staging memerlukan JWT Supabase yang sah dalam Authorization Bearer. Untuk simulasi tanpa log masuk pelanggan, gunakan JWT anon staging dan header apikey anon staging. Jangan hantar service role kepada pelayar. JWT anon membolehkan bacaan data yang diterbitkan. Ia tidak memberikan hak penjual. Gunakan ID awam kedai sahaja.

| Tujuan | Query |
| --- | --- |
| Senarai | `?store=<store_public_id>&limit=20` |
| Halaman seterusnya | `?store=<store_public_id>&limit=20&after=<next_after>` |
| Variasi satu produk | `?store=<store_public_id>&product=<product_id>` |
| Harga dan baki satu variasi | `?store=<store_public_id>&variant=<variant_id>` |

Semua ID ialah UUID. Senarai dan produk menerima limit 1–50 (lalai 20) serta after. Jangan gabungkan variant dengan product, limit atau after. Parameter berulang atau tidak dikenali ditolak. OPTIONS hanya untuk preflight. Origin pelayar yang dibenarkan ialah http://localhost:3000 dan http://127.0.0.1:3000. Klien tanpa Origin masih tertakluk kepada gateway. Jangan tambah domain Preview sebelum 4C.3B lulus.

## Respons

Contoh rekaan bagi satu item tunggal.

```json
{
  "items": [{
    "product_id": "10000000-0000-4000-8000-000000000001",
    "variant_id": "10000000-0000-4000-8000-000000000001",
    "price_sen": 12500,
    "currency": "MYR",
    "available": 1,
    "availability": "Available",
    "name": "Robot",
    "description": null,
    "attributes": {}
  }],
  "next_after": null
}
```

- Satu baris mewakili satu variasi. Gabungkan mengikut product_id merentas halaman dan teruskan sehingga next_after null. Untuk permintaan produk, kekalkan product bersama after. ID produk boleh berubah selepas penerbitan berubah. Jika pautan lama gagal, muat semula senarai. Penomboran halaman tidak membekukan stok.
- Pertanyaan variant memulangkan satu baris tanpa name, description atau attributes. Harga dalam sen MYR. Available membenarkan pemilihan sehingga baki semasa. Reserved, Sold dan Unavailable tidak boleh dibeli. Bacaan tidak mengunci stok. Checkout masa hadapan mesti menyemak semula dalam transaksi.
- Papar teks dan atribut sebagai teks biasa. Tiada imej, SKU, ID dalaman, kos, rak, pelanggan, invois atau wallet dalam medan API. Penjual mesti menyemak teks bebas sebelum penerbitan. Tiada cache respons dalam handler.
- Ralat handler berbentuk `{"error":"not_found"}`. 400 parameter tidak sah, 403 origin ditolak, 404 tiada kedai aktif atau padanan diterbitkan, 405 kaedah ditolak, 429 kuota penuh dan 503 kegagalan upstream. Gateway boleh menolak JWT dengan 401 sebelum handler. Senarai kosong yang sah memulangkan 200.
- Had staging ialah 120 bacaan seminit bagi setiap kedai aktif, dikongsi semua pelawat dan instance. Kaunter pangkalan data dikemas kini secara atomik, satu baris bagi setiap kedai. Seminit dikira mengikut jam server. Hormati Retry-After 60 saat. Permintaan ke ID kedai yang tiada tidak mencipta kaunter. Had ini tidak mengehadkan trafik masuk ke gateway. Sebelum production, nilai had per klien di gateway serta beban sebenar dan semak semula saiz respons.

## Operasi dan bukti

- RPC public.vault_read_v1 hanya membenarkan service_role. Edge memanggil RPC tetap dengan kredensial server. Jangan matikan verify_jwt. Panggilan klien terus ke RPC tidak disokong. Role aplikasi tiada akses terus ke jadual kaunter atau fungsi dalaman. Untuk menghentikan akses, jeda kedai atau tarik hak EXECUTE pada RPC daripada service_role. Kekalkan rekod.
- Semak sasaran projek sebelum deployment. Repo utama dipautkan kepada production. Gunakan direktori staging tersendiri dan project ref yang disahkan. Staging menerima migration 100 sebagai SQL terus selepas simulasi rollback, diikuti ujian dalam savepoint yang dibatalkan sebelum commit. Tiada db push pukal. Backup logik dibaca semula dan 106 item dipulihkan ke PostgreSQL sementara. Ujian pemulihan ini tidak meliputi fail Storage atau keseluruhan projek.
- Dari makmal [fixture](../tests/database/README.md), jalankan `node --test <laluan-mutlak-ke-vault-catalog.mjs>`. Runner memuatkan 99 dan 100 serta kedua-dua probe dalam transaksi berasingan yang dibatalkan. [Probe API](../tests/database/vault-api.sql) hanya untuk dua identiti rekaan. Ujian PostgreSQL tempatan dan staging meliputi kebenaran, dua kedai, cursor, perubahan tempahan, unpublish, pause dan sempadan kuota.
- Dari akar repo, jalankan `deno check --no-config supabase/functions/vault-catalog/index.ts`, `deno test --no-config tests/vault-api.test.ts`, `deno lint --no-config supabase/functions/vault-catalog tests/vault-api.test.ts` dan `npm test`. Lulus 3 kumpulan ujian HTTP dan 51 ujian aplikasi.
- HTTPS staging mengesahkan akses anon melalui gateway, 401 tanpa JWT, penolakan panggilan terus ke RPC oleh anon dan sesi Auth rekaan, CORS, GET sahaja, harga, perubahan Available → Reserved → Available dan 429 dengan kaunter disediakan berhampiran had. Ujian beban masih diperlukan. Akaun, kedai dan produk rekaan telah dibuang. Selepas ujian terdapat 0 kedai dan 0 listing. Gunakan data rekaan baharu untuk ujian interaktif seterusnya.
