### Ringkasan

[NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe') adalah platform pemantauan performa aplikasi (APM) dan observabilitas resmi dengan auto-instrumentasi untuk aplikasi NestJS. Instal SDK, tambahkan API key, dan aplikasi Anda mulai mengalirkan request, background job, error, log, dan trace ke dashboard Anda - tanpa penyiapan span manual, tanpa collector yang harus dijalankan, tanpa schema yang harus dirancang, tanpa dashboard yang harus dibangun secara manual.

> info **Petunjuk** Bab ini membahas cara menginstrumentasi aplikasi NestJS dengan SDK `@nestjs/observe` dan apa saja yang diberikan oleh instrumentasi tersebut. Jika Anda mencari dashboard-nya sendiri, buka [observe.nestjs.com](https://www.observe.nestjs.com/ 'NestJS Observe'), atau buka [demo langsung](https://www.observe-demo.nestjs.com/dashboard 'NestJS Observe live demo') - dashboard lengkap berisi data layanan yang sibuk, tanpa perlu mendaftar dan tanpa perlu menginstal apa pun.

#### Perbedaannya dengan APM Node.js generik

Agen APM Node.js generik menempel pada server HTTP dan driver database serta membiarkan segala sesuatu di antaranya sebagai kotak hitam. NestJS Observe dibangun di sekitar request lifecycle Nest sendiri - controller, guard, interceptor, pipe, resolver, queue consumer - sehingga telemetri dinyatakan dalam kosakata tempat Anda menulis kodenya: `OrdersService.recalculate`, bukan `POST /orders`. Itulah juga sebabnya ia dapat menampilkan waktu yang dihabiskan per **class dan method** NestJS, bukan hanya per route, dan mengapa trace waterfall dari aplikasi yang tidak dimodifikasi sudah terbaca seperti call graph.

SDK menempel ke framework melalui opsi aplikasi `instrument` pada `NestFactory.create()` (tersedia sejak `@nestjs/core` v11.1.4), sehingga ia melihat setiap controller, provider, resolver, dan queue consumer saat Nest merangkainya - tanpa patching di seluruh proses, dan tanpa apa pun yang perlu diimpor sebelum bagian kode Anda lainnya.

Ini bukan pengganti OpenTelemetry: Observe mencakup layanan Nest di sistem Anda, baik itu seluruh backend Anda maupun sebagian darinya, berdiri sendiri atau berdampingan dengan OpenTelemetry yang sudah Anda miliki, dan layanan yang ditulis dalam bahasa lain berbagi trace-nya melalui OpenTelemetry. Lihat [OpenTelemetry](/observability/opentelemetry#berjalan-berdampingan-dengan-opentelemetry).

#### Apa yang ditawarkannya

Setelah SDK berjalan, setiap paket - termasuk paket gratis - memberi Anda:

- **Pemantauan request** untuk transport HTTP, GraphQL, gRPC, dan `@nestjs/microservices`: throughput, latensi (rata-rata dan p95), tingkat kegagalan per operasi, dan halaman detail untuk setiap eksekusi.
- **Distributed tracing** dengan waterfall dari setiap span yang dijalankan request, peringkat self-time untuk menemukan ke mana waktu sebenarnya digunakan, dan korelasi lintas layanan setelah trace id diteruskan (lihat [Distributed tracing](/observability/distributed-tracing)).
- **Pemantauan error** dengan stack trace, baris kode sumber di sekitar frame yang gagal, dan pengelompokan kemunculan di sisi server menjadi defect.
- **Jobs** - queue consumer dan eksekusi cron (misalnya, BullMQ) mendapatkan perlakuan yang sama seperti request, ditambah waktu tunggu antrean dan percobaan ulang.
- **Services** - rincian per class, per method untuk waktu sendiri vs. waktu total di seluruh aplikasi Anda.
- **Runtime profiling** - CPU, memori, penundaan dan utilisasi event loop, serta garbage collection, diambil sampelnya dari dalam proses dan dibandingkan per instance.
- **Releases** - setiap request dan job mencatat versi yang melayaninya, dan setiap rilis mendapatkan penilaian: apakah deploy memperburuk keadaan, dan query, panggilan keluar, serta method mana yang berperilaku berbeda sejak saat itu (lihat [Rilis dan penilaiannya](/observability/dashboard#rilis-dan-putusannya)).
- **Metrik kustom** - counter, gauge, dan summary yang dilaporkan dari kode Anda sendiri.
- **Pemantauan frontend** - SDK browser, `@nestjs/observe-browser`, mencatat page view frontend web Anda beserta Web Vitals-nya, error JavaScript-nya, dan panggilannya ke API Anda, dan sebuah page view berbagi satu trace dengan request Nest yang ditimbulkannya (lihat [Frontend web](/observability/dashboard#frontend-web)).
- **Users** - aktivitas per pengguna, dikelompokkan ke dalam tindakan yang benar-benar mereka lakukan, ketika aplikasi Anda melaporkan pengenal pengguna.
- **Issues** - pelacakan dalam cakupan proyek untuk pekerjaan yang dimunculkan telemetri Anda, dengan catatan insiden, pemeriksaan apakah suatu rilis memperbaiki error, dan verifikasi terhadap baseline pra-insiden setelah Anda menyelesaikannya.
- **Peringatan bawaan** - email ketika muncul error yang belum pernah dilihat Observe, dan, untuk aplikasi yang berjalan sepanjang waktu, ketika tingkat error-nya menjadi tidak biasa atau berhenti mengirim data.
- **Salin prompt agen** - satu klik mengubah request yang gagal, job yang lambat, atau trace yang gagal menjadi prompt mandiri untuk agen coding.

Paket berbayar menambahkan **streaming log** (berkorelasi dengan trace, dengan redaksi aktif secara default), **aturan peringatan** (ambang batas, deteksi anomali, deteksi ketiadaan, kanal Slack/webhook/email, dan set awal untuk setiap aplikasi), **[production rules](/observability/production-rules)** yang diperiksa terhadap setiap trace yang disimpan, **[halaman status](/observability/dashboard#halaman-status)** publik, **[kanal Slack](/observability/dashboard#channel-slack-proyek)** per proyek untuk peringatan, error baru, rilis buruk, dan ringkasan mingguan, **[koneksi GitHub](/observability/dashboard#pull-request-dan-github)** yang mencantumkan pull request di setiap rilis, memberi tahu pull request yang terbuka tentang dampak perubahannya di produksi, dan berkomentar lagi setelah perbaikan aktif, **[ekstensi editor](/observability/dashboard#angka-produksi-di-editor-anda)** yang menampilkan angka produksi di atas method Anda, manajemen tim dengan audit log, dan **server MCP** sehingga agen yang kompatibel dengan MCP dapat melakukan query pada telemetri Anda, menilai deploy-nya sendiri, dan menyiapkan layanan baru (lihat [Server MCP](/observability/mcp-server)). Paket yang lebih tinggi menambahkan **SSO** dan **SLO** dengan error budget dan peringatan burn-rate.

#### Bagaimana cara mengorganisasikannya

NestJS Observe mengorganisasikan telemetri Anda dalam tiga lapisan:

- Sebuah **team** adalah kumpulan pengguna. Setiap proyek dimiliki tepat oleh satu team, dan keanggotaan team adalah cara Anda memberikan akses kepada seseorang ke lebih dari satu proyek sekaligus. Langganan dikelola per team.
- Sebuah **project** adalah kumpulan aplikasi yang dirilis bersama, biasanya satu per produk atau lingkungan (misalnya `storefront-production`, `storefront-staging`). Project adalah cakupan untuk peringatan, issue, SLO, dan API key.
- Sebuah **application** adalah satu layanan NestJS - REST API, worker, microservice - yang diinstrumentasi dengan SDK dan melapor ke sebuah project. Sebuah project biasanya memiliki lebih dari satu aplikasi (API web dan queue worker di belakangnya, misalnya), sehingga Anda dapat melihatnya sebagai satu sistem sambil tetap memfilter ke salah satunya.

<figure><img src="https://www.observe.nestjs.com/docs/overview/projects.webp" alt="Projects overview" /></figure>

Setiap anggota proyek memiliki salah satu dari tiga tingkat akses - **Read**, **Write**, atau **Admin** - yang mengontrol apakah mereka dapat melihat telemetri, membuat aturan peringatan, aplikasi, dan API key, atau mengelola anggota dan kontrol pengeluaran.

#### Berlangganan

Daftar di [observe.nestjs.com](https://www.observe.nestjs.com/ 'NestJS Observe'). Paket **Free** tidak memerlukan detail pembayaran dan sudah menyertakan pemantauan error, distributed tracing, serta auto-instrumentasi, sehingga Anda dapat menginstrumentasi aplikasi dan melihat trace nyata sebelum memutuskan apakah Anda membutuhkan lebih banyak.

Penggunaan dihitung dalam **Observability Events (OEs)** - satu per request, eksekusi background job, error, entri log, atau trace span yang dilaporkan aplikasi Anda. Event dijumlahkan alih-alih digabungkan: sebuah request yang berjalan melalui tiga method Anda sendiri, menulis dua baris log, dan memunculkan satu error dihitung sebagai tujuh event. Sebuah page view dari [SDK browser](/observability/dashboard#frontend-web) dihitung sebagai lima. Span database-query dan outbound-HTTP milik agen sendiri tidak dihitung, karena keduanya adalah detail tentang span method yang sudah dihitung. Paket Anda menetapkan kuota bulanan event yang disertakan, jendela retensi, dan fitur mana yang dibuka:

| Paket      | Event disertakan / bulan | Retensi    | Log & peringatan | SSO & SLO |
| ---------- | -----------------------: | ---------- | ---------------- | --------- |
| Free       |                     300k | 3 hari     | ✗                | ✗         |
| Pro        |                      25M | 30 hari    | ✓                | ✗         |
| Scale      |                     200M | 90 hari    | ✓                | ✓         |
| Enterprise |            Dinegosiasikan | Dinegosiasikan | ✓            | ✓         |

Free tetap mencatat request, job, dan error melewati kuotanya, dan mengurangi detail secara bertahap sebagai gantinya:

- **Hari yang dibatasi lajunya.** Setelah aplikasi Anda mengirim 30.000 event dalam satu hari UTC (sepersepuluh dari kuota bulanan), sebagian besar trace waterfall dijeda hingga 00:00 UTC, sehingga satu hari yang ramai tidak menghabiskan kuota sebulan. Span yang ditahan tidak dihitung ke dalam kuota.
- **Ingest dikurangi, melewati 300k event.** Grafik tetap aktif, tetapi sebagian besar trace tiba tanpa span-nya.
- **Ditolak, pada 600k event.** Pada dua kali lipat kuota, collector menjawab telemetri baru dengan `429` hingga periode berikutnya. Data tersebut dibuang, bukan diantrekan.

Saat suatu hari dibatasi lajunya atau ingest dikurangi, error server, job yang gagal, dan apa pun yang lebih lambat dari 1 detik tetap menyimpan trace lengkapnya. Pro dan Scale mengizinkan overage alih-alih penghentian keras, ditagih per juta event tambahan, sehingga bulan yang sibuk tidak berarti hilangnya telemetri.

Pada paket yang menyimpan data lebih dari 7 hari, span tree dari eksekusi yang cepat sekaligus berhasil (di bawah 1 detik, tanpa 5xx, tanpa job yang gagal) dihapus setelah 7 hari; yang lambat dan gagal tetap menyimpan waterfall-nya selama jendela retensi penuh. Eksekusi itu sendiri, dan setiap persentil, tingkat error, serta SLO, disimpan selama seluruh jendela. Penagihan tahunan mendapat diskon dibandingkan harga bulanan. Untuk harga terkini, jumlah kursi, dan tarif overage, lihat [halaman harga](https://www.observe.nestjs.com/ 'NestJS Observe').

Untuk melakukan upgrade, buka **Billing → Manage subscription** untuk team yang memiliki project Anda. Dari area yang sama, halaman **Usage** melacak Observability Events Anda terhadap kuota, dirinci per project, dan memungkinkan Anda mengatur **notifikasi kuota** (hingga lima ambang batas, misalnya 50%, 80%, 100%) untuk mendapatkan email saat penggunaan melewati salah satunya.

> info **Petunjuk** Volume ingestion dapat dikendalikan tanpa redeploy melalui **kontrol pengeluaran** per project: trace-coherent span sampling, batas laju per menit, dan filter penghapusan untuk lalu lintas yang diketahui bising seperti `/health*`. Sampling selalu menyimpan error server dan trace yang lambat. Batas laju adalah plafon untuk volume yang tak terkendali: satu batch yang ditolak karena melebihi batas tersebut hilang seluruhnya, termasuk error. Anda juga dapat menghentikan telemetri agar tidak dihasilkan sama sekali di sisi SDK - lihat [Mengabaikan operasi yang bising](/observability/sdk#mengabaikan-operasi-yang-tidak-perlu).

Pada Pro dan Scale, **Billing → Spend controls** juga membatasi berapa biaya yang dapat ditimbulkan oleh overage. **Perlindungan lonjakan** (aktif secara default pada Pro, dan untuk bulan pertama pada Scale) menjeda overage ketika penggunaan melonjak dan overage bulan ini, dengan laju hari ini, akan mencapai $50 atau lebih. **Anggaran overage bulanan** menjedanya setelah overage bulan ini mencapai jumlah yang Anda tetapkan; anggaran $0 tidak mengumpulkan apa pun melewati event yang disertakan. Saat overage dijeda, error server, job yang gagal, serta metrik runtime dan kustom tetap mengalir tanpa ditagih; segala sesuatu lainnya yang melewati event yang disertakan dibuang, tidak ditagih, hingga tanggal 1, atau hingga Anda melanjutkan, mengubah anggaran, atau melakukan upgrade. SDK 0.3.13 dan yang lebih baru beralih untuk mengirim hanya apa yang dipertahankan oleh jeda selama jeda berlangsung.

#### Proyek pertama

Cara tercepat untuk membuat proyek pertama dimulai dari terminal Anda. Jalankan `npx @nestjs/observe link` di direktori proyek Anda dan setujui kode yang dicetaknya di [observe.nestjs.com/link](https://www.observe.nestjs.com/link 'Link a project to NestJS Observe'), dengan mendaftar terlebih dahulu jika Anda belum memiliki akun. Persetujuan ini akan membuat proyek dan aplikasi jika Anda belum memilikinya serta menerbitkan API key, yang kemudian ditulis oleh perintah tersebut ke dalam `.env` proyek. Jika aplikasi belum menggunakan [SDK](/observability/sdk), perintah tersebut juga akan menginstal dan menghubungkannya - lihat [Menghubungkan dari terminal](/observability/sdk#menautkan-dari-terminal). Proyek yang dibuat oleh `nest new` dengan Observe menawarkan langkah ini tepat setelah instalasi.

Jika dimulai dari dashboard, akun baru akan ditawari **panduan penyiapan** singkat yang memandu Anda melewati halaman-halaman sebenarnya - panduan ini menyoroti *Create Project*, lalu membawa Anda ke proyek baru untuk menambahkan aplikasi dan API key, serta berakhir pada banner yang menunggu event pertama Anda. Langkah-langkah yang sama secara manual:

1. **Buat proyek** dan beri nama.
2. **Tambahkan aplikasi** ke dalamnya. Sebuah aplikasi tidak memerlukan apa pun selain nama - route yang dilayani, job yang diproses, dan metrik yang dilaporkan semuanya ditemukan dari telemetri yang dikirim oleh SDK.
3. **Buat API key** dari halaman **API Keys** proyek. Setiap key memiliki nama (satu untuk pengembangan lokal, satu untuk CI, satu untuk produksi) dan tanggal kedaluwarsa opsional. Pasangan key (`appKey` dan `appSecret`) ditampilkan sekali saat pembuatan, jadi segera salin ke penyimpanan rahasia Anda. Key memiliki cakupan pada satu proyek: setiap aplikasi yang telemetrinya harus masuk ke proyek tersebut menggunakan key yang sama.
4. **Instrumentasikan aplikasi Anda** dengan mengikuti bab [SDK](/observability/sdk). Telemetri akan mulai muncul beberapa saat setelah aplikasi Anda menerima trafik.

> info **Petunjuk** Jika Anda melakukan penyiapan dengan coding agent, gunakan tombol **Copy setup prompt** pada dialog yang menampilkan secret dari key baru. Tombol ini menggabungkan perintah instalasi, tiga perubahan kode, dan kredensial ke dalam satu prompt. Agent yang terhubung ke [MCP server](/observability/mcp-server#menyiapkan-layanan) dapat membuat aplikasi dan key itu sendiri.

<figure><img src="https://www.observe.nestjs.com/docs/applications/api-keys.webp" alt="API keys" /></figure>

> warning **Peringatan** Perlakukan `appKey` dan `appSecret` seperti kredensial lainnya: baca keduanya dari environment variable atau secrets manager, dan jangan pernah melakukan commit ke source control. Anda dapat mencabut key dari halaman yang sama kapan saja; aplikasi yang masih menggunakannya tidak lagi dapat mengirim telemetri.

#### Overhead performa

SDK hanya menambahkan sangat sedikit beban pada setiap request: sekitar sepersepuluh milidetik pada latensi median endpoint tipikal, dan beberapa mikrodetik CPU per panggilan yang dilacak. Span dicatat pada thread yang melayani request; setiap `flushInterval`, thread tersebut melakukan serialisasi batch, dan worker thread mengompresi serta mengirimkannya. Diukur pada Oktober 2026 dibandingkan aplikasi Nest 12 yang sama tanpa SDK, pada Express, Node 24, dan Apple M1 Pro:

| Endpoint dengan                                          | 1 panggilan yang dilacak | 9 panggilan yang dilacak | 102 panggilan yang dilacak |
| -------------------------------------------------------- | ------------------------ | ------------------------ | -------------------------- |
| Latensi median yang ditambahkan pada 150 request/detik   | +0.10 ms                 | +0.09 ms                 | +0.45 ms                   |
| CPU yang ditambahkan per request, proses sibuk penuh     | +9 µs                    | +29 µs                   | +115 µs                    |
| CPU yang ditambahkan pada 150 request/detik              | +3.5% dari satu core     | +4% dari satu core       | +10% dari satu core        |

Sembilan panggilan tersebut adalah sebuah guard, interceptor, pipe, controller, service, dan dua repository; sementara 102 panggilan adalah sebuah service yang memanggil provider lain dalam loop. Sebagai aturan praktis, biaya CPU adalah sekitar 8 µs per request ditambah 1-2,5 µs per panggilan yang dilacak, dan pada beban ringan request yang memakan waktu 10 ms menjadi sekitar 1% lebih lambat. Memori bertambah sekitar 11 MB saat boot dan 32-64 MB di bawah beban, serta proses yang idle menggunakan 0,3-0,6% dari satu core untuk SDK, hampir semuanya pada worker thread.

Sebagai perbandingan skala, throughput yang hilang oleh agent Node.js lain pada benchmark pihak ketiga untuk endpoint yang hampir kosong setara dengan 45 µs per request untuk Sentry, 130 µs untuk Datadog, dan 200 µs untuk New Relic ([NodeSource](https://benchmark.nodesource.com/ 'NodeSource Node.js benchmarks')), serta 31-77 µs untuk OpenTelemetry ([Platformatic](https://blog.platformatic.dev/the-hidden-cost-of-context 'The hidden cost of context')). Jika dihitung dengan cara yang sama, SDK menambahkan 7 µs pada endpoint satu panggilan dan 20 µs pada endpoint sembilan panggilan. Mesin dan apa yang dicatat oleh masing-masing agent berbeda, jadi anggap angka ini sebagai gambaran arah, bukan peringkat.

> info **Petunjuk** Benchmark beserta hasil lengkapnya ada di [repository SDK](https://github.com/nestjs/observe/blob/master/bench/README.md 'NestJS Observe SDK benchmark'). Jalankan `npm run bench` di dalam clone untuk mereproduksinya di perangkat keras Anda sendiri dalam waktu sekitar 8 menit.

#### Langkah selanjutnya

- [SDK](/observability/sdk) - instalasi, panduan mulai cepat tiga baris, dan setiap opsi konfigurasi.
- [Instrumentasi manual](/observability/manual-instrumentation) - span kustom, error yang ditangani, atribut berbasis cakupan request, dan metrik kustom.
- [Distributed tracing](/observability/distributed-tracing) - meneruskan trace id di seluruh HTTP, gRPC, transport microservice, dan GraphQL.
- [Pemantauan error](/observability/error-monitoring) - apa saja yang ditangkap, konteks sumber, pengelompokan error menjadi defect, dan perjalanan dari error hingga perbaikan yang terverifikasi.
- [Dashboard](/observability/dashboard) - apa yang ditampilkan setiap tampilan setelah telemetri mengalir, bagaimana peringatan, SLO, dan issue dibangun di atasnya, serta bagaimana ia terhubung ke Slack, GitHub, dan editor Anda.
- [Aturan produksi](/observability/production-rules) - menuliskan apa yang boleh dilakukan oleh request atau job, yang diperiksa pada setiap trace yang disimpan.
- [MCP server](/observability/mcp-server) - melakukan query terhadap telemetri Anda dari Claude Code, Cursor, VS Code, atau agent Anda sendiri.
