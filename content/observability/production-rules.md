### Aturan produksi

Aturan produksi menyatakan apa yang boleh dilakukan oleh satu request atau job, seperti berapa banyak query atau panggilan model yang dibuatnya, dan NestJS Observe memeriksa setiap trace yang disimpan terhadap aturan tersebut.

Beberapa bug tidak pernah melempar error. Percobaan ulang menagih kartu dua kali, relasi baru memuat satu baris per produk, loop agent memanggil model empat puluh kali - setiap request mengembalikan `200`, setiap pengujian lulus, dan dashboard tetap hijau hingga tagihan, latensi, atau pelanggan membuktikan sebaliknya.

Sebuah **aturan produksi** menuliskan apa yang boleh dilakukan oleh satu request atau job - "checkout menagih penyedia pembayaran tepat satu kali", "daftar produk menjalankan paling banyak tiga query", "tidak ada request yang melakukan lebih dari lima panggilan LLM" - dan setiap trace yang disimpan diperiksa terhadap aturan tersebut saat tiba. Trace yang melanggar aturan, beserta rilis asalnya, langsung tampil di hadapan Anda begitu hal itu terjadi. Ketika coding agent yang menulis perubahan tersebut, aturan adalah peninjauan termurah yang ada: satu kalimat tentang apa yang harus tetap dilakukan produksi, diperiksa pada setiap deploy tanpa ada yang perlu membaca ulang diff.

Aturan tidak memerlukan instrumentasi baru: aturan membaca span yang sudah dicatat oleh [SDK](/observability/sdk) - method Anda, span database-query dan outbound-HTTP milik agent, serta panggilan LLM. Aturan disertakan di setiap paket berbayar, hingga 25 aturan per proyek, di bawah **Activity → Rules** pada dashboard. Anggota dengan akses **Write** atau **Admin** dapat membuat dan mengeditnya; anggota **Read** dapat melihatnya. Jika paket berakhir, aturannya tetap disimpan tetapi tidak lagi diperiksa, dan pemeriksaan akan dilanjutkan setelah proyek kembali menggunakan paket berbayar.

#### Aturan yang layak ditulis

| Hal yang harus terpenuhi           | Aturan                                                                       | Arti biasanya jika dilanggar                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Pembayaran diambil satu kali       | `POST /checkout/:orderId/pay` memanggil `POST api.stripe.com` tepat satu kali | Percobaan ulang atau handler duplikat menagih dua kali, atau refaktor yang menghentikan penagihan |
| Daftar produk tidak N+1            | `GET /products` menjalankan `pg SELECT products` paling banyak 3 kali        | Sebuah relasi kini dimuat satu kali per baris                                      |
| Endpoint tetap hemat dijalankan    | Setiap request melakukan panggilan LLM paling banyak 5 kali                  | Tool atau loop agent yang terus memanggil model                                    |
| Perubahan admin diaudit            | `PATCH /admin/users/:id` memanggil `AuditLogService.record` setidaknya satu kali | Jalur kode baru yang melewati penulisan audit                                      |
| Sebuah job mengirim satu ringkasan | Job `send-digest` memanggil `POST api.postmarkapp.com` tepat satu kali       | Job yang diulang setelah kegagalan sebagian, mengirim email ke semua orang dua kali |

Aturan terbaik berasal dari perubahan yang baru saja Anda buat: apa yang harus tetap dilakukannya? Aturan yang ditulis saat Anda masih mengetahui jawabannya akan terus menjaga produksi tetap mematuhinya jauh setelah diff terlupakan.

#### Apa isi sebuah aturan

Sebuah aturan dibaca sebagai satu kalimat, dan formulir di dashboard menampilkan kalimat tersebut saat Anda menuliskannya:

- **Operasi**: satu route dan method (`POST /checkout/:orderId/pay`), satu job berdasarkan nama, atau setiap request maupun setiap job. Route yang belum pernah dilayani tidak masalah: aturan akan berstatus **Unchecked** hingga trace yang disimpan untuk route tersebut masuk.
- **Hal yang dihitung** dalam setiap eksekusi:
  - **Panggilan ke class atau method**: method provider seperti `PaymentsService.charge`, atau pernyataan driver seperti `pg SELECT orders`, yang dinamai sama seperti cara tampilan **Services** menamainya.
  - **Panggilan HTTP keluar ke suatu host**: `api.stripe.com`, secara opsional dengan satu method. Host yang ditulis tanpa port akan cocok di port mana pun.
  - **Panggilan LLM**: setiap panggilan model, atau milik satu penyedia (OpenAI, Anthropic, Azure OpenAI, dan lainnya, atau gateway yang Anda konfigurasikan).
- **Batas**: tepat (exactly), paling banyak (at most), atau paling sedikit (at least) sejumlah kali per eksekusi.

Batas atas (tepat, paling banyak) diberlakukan pada setiap eksekusi, termasuk yang gagal. Batas bawah (tepat, paling sedikit) hanya diberlakukan pada eksekusi yang berhasil - tanpa error, status di bawah `400` - karena request yang gagal di tengah jalan tidak pernah sempat melakukan panggilan-panggilannya.

Hanya span yang dicatat oleh SDK itu sendiri yang dihitung; span yang Anda buka secara manual dengan [`TracerService`](/observability/manual-instrumentation) tidak pernah dihitung. Ketika satu method melakukan lebih dari 20 panggilan identik, SDK menyimpan beberapa yang paling lambat dan melipat sisanya ke dalam satu span (lihat `spanCollapse` pada [referensi konfigurasi](/observability/sdk#referensi-konfigurasi-lengkap)). Sebuah aturan menghitung panggilan yang dilipat tersebut pada jumlah sebenarnya, sehingga N+1 sebanyak lima puluh query dihitung sebagai lima puluh.

<figure><img src="https://www.observe.nestjs.com/docs/rules/rules.webp" alt="Production rules" /></figure>

#### Menulis aturan di tempat buktinya berada

Anda dapat menulis aturan dari awal di bawah **Activity → Rules**, tetapi dua pintasan dapat memulainya dari telemetri yang menyarankannya:

- **Pin as a rule**, pada halaman **Releases**. Setiap query, panggilan keluar, atau method yang ditambahkan oleh suatu rilis, atau kini dipanggil lebih sering, akan membuka formulir dengan panggilan tersebut dan batas awal yang diambil dari angka rilis tersebut. Pilihan route dibiarkan untuk Anda tentukan, karena angka pada rilis merupakan rata-rata dari seluruh request.
- **Guard with a rule**, pada waterfall sebuah trace. Serangkaian panggilan yang dilipat oleh SDK ke dalam satu span - pola khas N+1 - akan membuka formulir yang sudah terisi dengan route atau job milik trace tersebut, panggilannya, dan batas paling banyak 3.

Keduanya tidak menyimpan apa pun hingga Anda menekan **Create**.

#### Diperiksa pada trace yang disimpan

Aturan diperiksa oleh trace worker pada trace yang disimpannya, sejak saat aturan disimpan - tidak pernah pada trace sebelumnya. Penyuntingan dan pengaktifan/penonaktifan mulai berlaku dalam waktu sekitar 30 detik. Artinya bagi angka-angka yang tampil:

- **Pelanggaran bersifat pasti.** Itu adalah eksekusi yang benar-benar terjadi, dan trace-nya hanya berjarak satu klik.
- **Aturan yang terpenuhi adalah bukti, bukan jaminan.** Saat [kontrol pengeluaran](/observability/overview#berlangganan) mengambil sampel span, error server dan trace yang lebih lambat dari satu detik selalu disimpan sementara sisanya disimpan sesuai rasio penyimpanan, sehingga trace yang diperiksa cenderung berisi trace yang lambat dan gagal.
- **Hitungan adalah trace yang diperiksa, bukan request.** Proporsi trace yang diperiksa bukanlah proporsi request.
- **Jendela waktu yang tipis akan menandainya.** Pada hari ketika trace yang disimpan lebih sedikit dari biasanya, aturan hanya diperiksa pada trace tersebut saja, dan halaman aturan akan menampilkan peringatan di atas angka-angkanya.

Setiap aturan menampilkan statusnya untuk jendela waktu yang Anda pilih (24 jam terakhir atau 7 hari terakhir):

| Status    | Arti                                                                         |
| --------- | ---------------------------------------------------------------------------- |
| Violated  | Setidaknya satu trace yang diperiksa melanggar aturan dalam jendela waktu    |
| Holding   | Diperiksa, dan tidak pernah dilanggar                                        |
| Unchecked | Tidak ada trace tersimpan untuk operasi tersebut, sehingga aturan belum dinilai |
| Disabled  | Dinonaktifkan; hitungan berasal dari waktu sebelumnya                        |

Halaman aturan itu sendiri menampilkan daftar trace terbaru yang melanggarnya, masing-masing membuka waterfall-nya, serta pemeriksaan dan pelanggarannya per rilis, lengkap dengan kapan setiap versi mulai dan berhenti melanggarnya - rilis mana yang melanggar sebuah aturan biasanya menjadi pertanyaan pertama.

<figure><img src="https://www.observe.nestjs.com/docs/rules/rule.webp" alt="A production rule's page" /></figure>

#### Peringatan pada sebuah aturan

Aktifkan **Alert me when this rule breaks** saat Anda membuat aturan, dan sebuah peringatan akan dibuat bersamanya: lebih dari 0 pelanggaran dalam satu jam, tingkat keparahan High, di dalam aplikasi dan melalui email. Peringatan dipicu pada trace pelanggar pertama dan terselesaikan satu jam setelah pelanggaran terakhir, satu kali per episode alih-alih satu kali per request. Setiap [aturan peringatan](/observability/dashboard#alert) juga dapat memantau metrik **Production rule violations**, baik untuk satu aturan maupun untuk setiap aturan di dalam proyek atau aplikasi.

#### Dari coding agent

Melalui [server MCP](/observability/mcp-server), pada setiap paket berbayar, `create_production_rule` memungkinkan agen yang baru merilis perubahan untuk menyematkan hal yang harus terus dijaga di produksi selagi konteksnya masih segar, dan `list_rule_violations` membaca laporan yang sama seperti yang ditampilkan dashboard. Penyuntingan dan penghapusan aturan tetap dilakukan di dashboard.

Agen tidak perlu diberi tahu bahwa aturan itu ada. Instruksi yang dikirim server saat klien terhubung menyebutkan `create_production_rule` sebagai aksi tulis yang perlu dipanggil setelah merilis perubahan, `get_context_pack` mencantumkan daftar aturan proyek beserta bagaimana masing-masing bertahan selama sehari terakhir, dan ketika sebuah rilis menambahkan panggilan keluar atau pernyataan, atau melakukannya lebih sering, `get_release_verdict` diakhiri dengan satu baris yang menyatakan apa yang layak disematkan.

> info **Petunjuk** Sebuah aturan hanya membaca trace yang sudah dikirim oleh SDK. Baik dashboard maupun agen tidak dapat menggunakannya untuk memperluas cakupan yang ditangkap SDK.
