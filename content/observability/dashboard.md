### Dashboard

Setelah sebuah aplikasi diinstrumentasi dan mengirimkan data, dashboard proyeknya terisi secara otomatis, tanpa query yang perlu ditulis dan tanpa dashboard yang perlu dibuat. Bab ini membahas apa yang ditampilkan oleh setiap tampilan, bagaimana tampilan-tampilan tersebut saling berhubungan, dan bagaimana fitur-fitur yang dibangun di atas telemetri (keputusan rilis, koneksi GitHub, halaman status, peringatan, kanal Slack, SLO, issue, ekstensi editor, dan agent handoff) saling melengkapi. Untuk referensi lengkapnya, lihat [dokumentasi NestJS Observe](https://www.observe.nestjs.com/documentation 'NestJS Observe documentation').

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/dashboard.webp" alt="Project dashboard" /></figure>

> info **Petunjuk** Setiap tampilan yang dijelaskan di bawah ini dapat dijelajahi melalui [demo langsung](https://www.observe-demo.nestjs.com/dashboard 'NestJS Observe live demo'), yang menjalankan dashboard pada dataset yang dihasilkan dari layanan yang sibuk: volume request yang realistis, trace dengan waterfall, error, job, dan peringatan. Tidak diperlukan akun dan berjalan sepenuhnya di browser Anda.

#### Bagaimana tampilan saling bersarang

Hampir setiap tampilan telemetri termasuk ke dalam salah satu dari tiga tingkatan, dan Anda berpindah di antara keduanya dengan mengklik:

1. **Analytics** - tampilan daftar. Setiap route, job, span, atau metrik yang dilaporkan oleh aplikasi Anda dalam rentang waktu yang dipilih, yang diagregasi: throughput, latensi, tingkat kegagalan. Di sinilah Anda menyadari adanya sesuatu.
2. **Operation** - satu route (`GET /orders/:id`), satu nama job, satu nama span. Angka yang sama dari waktu ke waktu, ditambah daftar eksekusi individual di baliknya. Di sinilah Anda memastikan bentuk masalahnya: konstan atau melonjak tiba-tiba, terjadi di mana-mana atau hanya pada satu rilis.
3. **Execution** - satu request tunggal, satu eksekusi job tunggal, satu pemanggilan span tunggal. Durasi pastinya, status, pengguna, tag, error yang ditimbulkannya, waterfall dari semua yang dilakukannya, dan log yang ditulisnya. Di sinilah Anda melakukan diagnosis.

Agregat memberi tahu Anda _bahwa_ ada sesuatu yang salah dan seberapa besar dampaknya; satu eksekusi tunggal memberi tahu Anda _mengapa_. Setiap tampilan berbagi satu bilah kontrol (rentang waktu dan filter aplikasi opsional), dan semua yang ada di halaman mengikutinya.

#### Tampilan telemetri

| Tampilan    | Apa yang ditampilkan                                                                                                                                                                                                                                                                                             |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Requests** | Setiap request HTTP, GraphQL, gRPC, microservice, dan WebSocket gateway, yang dirinci berdasarkan operasi. Halaman detail request membandingkan pemanggilan terhadap baseline route itu sendiri ("lebih lambat dari 95% pemanggilan") dan, ketika proses sedang mengalami kendala, menyatakan seberapa besar tekanan host memperlambat operasi ini. |
| **Services** | Waktu yang dihabiskan per **class dan method** NestJS, dibagi menjadi waktu sendiri (dengan semua yang di-await dikurangkan) dan waktu total. Hanya class yang diinstrumentasi yang muncul, sehingga daftar yang pendek berarti cakupan yang rendah, bukan traffic yang rendah. |
| **Errors**   | Setiap error yang tidak tertangani, dikelompokkan berdasarkan operasi, dengan kegagalan yang ditampilkan di bagian atas halaman: class, pesan, stack trace, dan kode sumber. Tombol **Group into defects** menggabungkan kemunculan dengan class dan bentuk stack yang sama ke dalam satu grup ber-fingerprint dengan waktu pertama/terakhir terlihat serta rilis yang memperkenalkannya. Lihat [Pemantauan error](/observability/error-monitoring). |
| **Jobs**     | Pekerjaan latar belakang - consumer antrean, eksekusi cron - dengan waktu tunggu antrean, nomor percobaan, dan alasan kegagalan di samping durasi dan tingkat kegagalan. |
| **Spans**    | Analitik atas custom span yang dibuat oleh kode Anda dengan [`TracerService.createSpan()`](/observability/manual-instrumentation), di setiap route yang memanggilnya - "seberapa lambat `OrdersService.recalculate` di semua tempat", alih-alih "seberapa lambat satu endpoint ini". Span yang direkam SDK secara otomatis dibaca di waterfall setiap eksekusi. |
| **Traces**   | Waterfall untuk sebuah trace id, di setiap layanan yang membagikannya - lihat [Distributed tracing](/observability/distributed-tracing). |
| **Users**    | Aktivitas per pengguna saat `getUserId` dikonfigurasi: tingkat kegagalan per pengguna, pemanggilan yang dikelompokkan ke dalam tindakan yang mereka lakukan, pemutaran ulang setiap tindakan, dan jalur di antara tindakan tersebut. Tombol **Group by customer** menggabungkan identitas berdasarkan domain email. |
| **Custom**   | Counter, gauge, dan summary yang dilaporkan melalui [`TracerService`](/observability/manual-instrumentation#metrik-kustom), dikelompokkan berdasarkan nama metrik dan label. |
| **Releases** | Setiap `serviceVersion` dibandingkan dengan versi sebelumnya - tingkat error, latensi, dan throughput secara berdampingan - dengan keputusan apakah deploy tersebut memperburuk keadaan atau mengubah cara kerja kode. Lihat [Rilis dan keputusannya](/observability/dashboard#rilis-dan-putusannya). |
| **Logs**     | Semua yang dicatat log oleh layanan Anda (dengan `forwardLogs` aktif), yang dikorelasikan dengan trace tempat mereka berjalan. Pada halaman eksekusi, setiap baris ditempatkan pada jam trace di sebelah span yang sedang berjalan. |
| **Profiler** | CPU, memori, penundaan dan utilisasi event loop, serta garbage collection per aplikasi, dengan perbandingan per instance saat aplikasi berjalan di lebih dari satu node. Klik lonjakan pada grafik Memory atau Event loop delay untuk melihat operasi mana yang berjalan pada saat itu, diurutkan berdasarkan penyimpangan dari baseline-nya. |
| **Frontend** | Apa yang dilaporkan oleh SDK browser dari frontend web Anda: tampilan halaman, Web Vitals, dan error JavaScript, dengan panggilan API yang ditunggu setiap halaman. Lihat [Frontend web](/observability/dashboard#frontend-web). |
| **Rules**    | [Production rules](/observability/production-rules): apa yang boleh dilakukan oleh request atau job, diperiksa terhadap setiap trace yang disimpan, beserta trace yang melanggar setiap aturan dan rilis asalnya. Paket berbayar. |

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/services.webp" alt="Services view" /></figure>

#### Query, panggilan keluar, dan request yang ditangkap

Dalam waterfall sebuah trace, query basis data atau request HTTP keluar adalah baris tersendiri di bawah method yang membuatnya: sebuah ikon, operasi (`SELECT orders`, `POST api.stripe.com`), dan pernyataan atau URL di sampingnya, terlihat tanpa perlu mengarahkan kursor. Tanda panah pada baris tersebut membuka pernyataan lengkap yang disusun per klausa, dengan placeholder yang disorot dan tombol salin. Nilai tidak pernah muncul, karena agent menghapusnya sebelum apa pun dikirimkan. Tabel span di bawahnya hanya mencantumkan method aplikasi Anda; span query dari agent dikecualikan dan waktunya dihitung sebagai waktu milik method pemanggil, sehingga tabel tersebut tetap menjawab "method saya mana yang memakan waktu". Halaman **Services** mengikuti aturan yang sama: driver (`pg`, `mysql2`, `mongodb`, `http`) tidak dicantumkan sebagai class, dan waktu tunggu query dihitung sebagai waktu sendiri dari method yang menjalankannya.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/sql.webp" alt="A query opened in the waterfall" /></figure>

Ketika agent menyimpan input dari request itu sendiri (karena gagal, atau berjalan melewati ambang batas [`slowerThanMs`](/observability/sdk#menangkap-request-yang-gagal-dan-lambat) yang Anda konfigurasi), kartu **Details** request tersebut memiliki dua baris terlipat tambahan, *Request headers* dan *Request body*. Request yang tidak memiliki apa pun yang ditangkap tidak memiliki baris tersebut.

#### Peta layanan

Halaman **Activity → Map** sebuah proyek menunjukkan bagaimana aplikasi, antrean, dan basis datanya saling berkomunikasi. Aplikasi dan antrean disusun dari kiri ke kanan sesuai urutan pemanggilan, sementara basis data dan layanan eksternal yang menjadi ketergantungan masing-masing menggantung di bawahnya. Ketebalan garis dan kecepatan traffic di sepanjang garis tersebut menunjukkan volume. Merah lembut menandai tingkat error di atas 1%, merah pekat di atas 5%, dan warna teal berarti sehat. Arahkan kursor ke node mana pun untuk mengisolasi apa yang bersinggungan dengannya, dan klik untuk melihat angkanya: untuk basis data, pernyataan mana yang memakan waktu; untuk aplikasi, apa yang dipanggilnya dan apa yang memanggilnya, dengan tautan ke request-nya.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/map.webp" alt="Service map" /></figure>

Peta ini tidak memerlukan konfigurasi dan tidak mengumpulkan data baru. Basis data dan host eksternal berasal dari [span query dan outbound-HTTP](/observability/sdk#query-basis-data-dan-http-keluar) milik agent, antrean berasal dari job yang dikerjakan aplikasi, dan garis putus-putus di antara aplikasi berasal dari eksekusi yang berbagi [trace id](/observability/distributed-tracing). Setiap aplikasi mendapatkan satu node basis data per driver, sehingga dua layanan di Postgres biasanya tampil sebagai dua basis data, karena tidak ada informasi di jaringan yang menyatakan keduanya berbagi satu basis data. Sebaliknya, host eksternal adalah satu node tunggal yang digunakan bersama oleh setiap pemanggil, hingga delapan yang tersibuk per aplikasi.

Aplikasi yang tidak memiliki garis sama sekali hampir selalu menjalankan SDK yang lebih lama dari `0.3.0`, yang tidak melaporkan query atau panggilan keluar.

> info **Petunjuk** Tautan antar aplikasi disimpulkan dari request terbaru, bukan dihitung sepanjang seluruh rentang waktu. Baca garis putus-putus sebagai "ini memanggil itu", bukan sebagai total yang pasti.

#### Frontend web

Backend adalah setengah dari apa yang ditunggu pengguna. Browser SDK, `@nestjs/observe-browser`, melaporkan setengah lainnya ke dalam proyek yang sama, pada setiap paket: setiap tampilan halaman beserta Web Vitals-nya, panggilan `fetch` dan XHR dari halaman tersebut, serta error JavaScript-nya, yang dipetakan kembali ke kode sumber Anda melalui source map yang diunggah. SDK ini memiliki adapter untuk Angular, React, Next.js, dan Vue.

<figure><img src="https://www.observe.nestjs.com/docs/frontend/overview.webp" alt="Frontend view" /></figure>

Frontend melapor ke sebuah **browser application**, yang dibuat pada halaman **Applications** proyek dengan origin tempat halaman-halamannya disajikan. Public key-nya dimasukkan ke dalam bundle. Setelah tampilan halaman masuk, data tersebut akan muncul di seluruh dashboard:

- **Frontend** menampilkan tampilan halaman, setiap Web Vital pada p75 beserta peringkatnya, Performance Score 0-100, error JavaScript per 1.000 tampilan halaman, sesi bebas crash, serta route yang paling perlu diperbaiki.
- **Errors** dan **Spans** mencantumkan error dan custom span dari frontend di samping backend, atau salah satu sumber saja.
- **Releases** menilai setiap rilis browser terhadap rilis sebelumnya, sama seperti pada sebuah layanan.
- Sebuah **trace** yang dimulai oleh sebuah halaman diawali dengan tampilan halaman tersebut, dan setiap request ke API Nest Anda berada di bawah panggilan yang membuatnya. Lihat [Dari browser](/observability/distributed-tracing#dari-browser).

Karena halaman dan API berbagi satu trace, tiga tampilan menghubungkannya. Drawer sebuah route menelusuri largest paint yang lambat hingga ke operasi Nest yang ditunggunya. Halaman Frontend memeringkat klik yang panggilan API-nya menghabiskan waktu server paling banyak di backend. Halaman endpoint Nest mencantumkan halaman frontend yang memanggilnya, yang patut dibaca sebelum Anda mengubah controller-nya.

Satu tampilan halaman dihitung sebagai 5 Observability Events, dan satu error JavaScript atau custom span dihitung sebagai 1. Panggilan `fetch` dan XHR di dalam tampilan halaman gratis. Untuk penyiapan, sampling, privasi, dan source map, lihat [Pemantauan frontend](https://www.observe.nestjs.com/documentation/frontend 'NestJS Observe frontend monitoring').

#### Rilis dan putusannya

Tampilan **Releases** mencantumkan setiap `serviceVersion` yang dilaporkan aplikasi Anda. Buka salah satunya dan tampilan akan diawali dengan sebuah **putusan**: apakah deploy tersebut memperburuk keadaan, dan apakah ada sesuatu yang berperilaku berbeda sejak saat itu, dalam satu kata dan satu kalimat.

- **Regression** - error server (5xx) meningkat melintasi batas rilis melebihi noise.
- **Changed** - error server tidak meningkat, tetapi rilis melakukan sesuatu yang baru: grup error yang pertama kali terlihat di dalamnya, route yang menjadi sepi, atau perubahan pada apa yang dipanggil oleh kode.
- **Clean** - tidak satu pun dari hal tersebut. Kalimatnya menjelaskan apa yang dibandingkan, sehingga putusan bersih pada telemetri yang terlalu sedikit tidak dibaca melebihi keadaan sebenarnya.
- **Not enough data** - terlalu sedikit request di kedua sisi untuk dinilai.

Di bawah putusan terdapat bukti yang mendasarinya: grup error yang pertama kali terlihat pada rilis tersebut, route yang melayani secara stabil sebelum batas rilis dan tidak ada sama sekali sesudahnya (request tidak pernah di-sample, sehingga route yang menjadi sepi benar-benar berhenti), host keluar, bentuk query, dan method yang hanya dipanggil di salah satu sisi batas rilis, serta catatan penting yang perlu dibaca terlebih dahulu - span yang di-sample, atau rolling deploy yang angkanya menggambarkan campuran versi.

**What changed in the code** kemudian mencantumkan query, panggilan keluar, dan method yang perilakunya bergeser melebihi noise: **New** atau **Gone**, pernyataan yang dibuat **44×** lebih sering per request - N+1 baru biasanya terlihat persis seperti ini, jauh sebelum memengaruhi p95 - atau method yang waktu eksekusinya sendiri **7.6× lebih lambat**. Panggilan yang ditambahkan oleh rilis, atau yang kini dilakukan lebih sering, menawarkan **Pin as a rule**, yang memulai sebuah [aturan produksi](/observability/production-rules) untuk menandai rilis berikutnya yang melanggarnya. Tidak ada satu pun dari ini yang mengumpulkan data tambahan: fitur ini membaca baris request dan telemetri per method yang sama seperti bagian dashboard lainnya. Sebuah agen mendapatkan putusan yang sama melalui [MCP server](/observability/mcp-server) dengan `get_release_verdict`.

#### Pull request dan GitHub

Pada paket berbayar, Admin proyek dapat menghubungkannya ke GitHub dari **Settings** proyek: pasang aplikasi NestJS Observe, lalu pilih repository yang menyimpan kode proyek. Observe mencocokkan sebuah rilis ke pull request-nya berdasarkan commit, sehingga versi yang dilaporkan aplikasi harus berupa commit tersebut, atau diakhiri dengannya: `9fceb02` dan `1.42.0+9fceb02` keduanya berfungsi, sedangkan `1.42.0` saja tidak. SDK biasanya melaporkan commit secara otomatis - lihat [Mengautentikasi dan mengidentifikasi aplikasi](/observability/sdk#mengautentikasi-dan-mengidentifikasi-aplikasi).

Koneksi ini melakukan empat hal:

- **Pull request di setiap rilis.** Sebuah rilis mencantumkan pull request yang disertakannya, lengkap dengan nomor, judul, dan penulisnya: di halaman **Releases**, di panel error untuk rilis tempat error tersebut pertama kali terlihat, di catatan insiden sebuah issue, dan pada peringatan yang dimulai tepat setelah rilis. Daftar tersebut berisi setiap pull request yang di-merge ke branch yang sama sejak rilis sebelumnya. Ini adalah titik awal untuk menelusuri, bukan putusan mengenai pull request mana yang menyebabkan error.
- **Pemeriksaan perbaikan.** Cantumkan alamat halaman error atau issue di dalam deskripsi pull request, atau key issue sebagai `Observe: STO-042`. Setelah perubahan di-merge dan di-deploy, Observe berkomentar pada pull request dengan apa yang dikatakan produksi: **Fixed**, **Not fixed**, atau **Not enough data**. Observe menjawab **Fixed** setelah rilis dengan perubahan tersebut telah melayani cukup banyak request sehingga error seharusnya sudah terjadi setidaknya lima kali pada laju lamanya, dan tidak pernah lebih cepat dari 30 menit setelah perubahan mulai aktif. Observe terus memantau selama 7 hari, dan berkomentar lagi jika error kembali muncul.
- **Komentar tentang rilis yang buruk.** Ketika sebuah rilis jelas memperburuk produksi, pull request-nya akan mendapatkan komentar yang menyebutkan route mana yang memburuk dan seberapa besar, bahkan ketika pull request tersebut tidak menautkan error apa pun. Untuk sebuah layanan, artinya error server atau waktu response rata-rata pada suatu route setidaknya berlipat ganda dibandingkan 24 jam sebelum rilis, pada request rilis itu sendiri, dan berlangsung secara berkelanjutan. Rilis yang berjalan baik tidak mendapatkan komentar, dan Anda dapat mematikan komentar ini di pengaturan proyek. Kabar yang sama dapat dikirim ke [channel Slack](/observability/dashboard#channel-slack-proyek) proyek, yang memiliki pengaturannya sendiri.
- **Apa yang diubah oleh pull request yang terbuka.** Selama sebuah pull request terbuka, sebuah komentar menjelaskan apa yang dilakukan oleh method dan route yang diubahnya di produksi, sehingga reviewer tahu baris mana yang paling penting. Fitur ini memerlukan satu langkah di CI Anda, yang dijelaskan di bawah.

<figure><img src="https://www.observe.nestjs.com/docs/github/fixed-comment.webp" alt="A pull request comment saying the error is fixed in production" /></figure>

Komentar pada pull request yang terbuka diawali dengan porsi request proyek yang dilayani oleh route yang diubah. Sebuah tabel kemudian mencantumkan setiap method dan route yang diubah, dimulai dari yang paling sibuk, beserta trafik untuk masing-masing hari penuh terakhir, waktu response, dan error-nya. Sebuah [SLO](/observability/dashboard#slo) pada route yang diubah juga disebutkan, dan ditempatkan paling atas dalam bentuk peringatan ketika seperempat atau kurang dari error budget-nya tersisa atau peringatannya sedang aktif. Sebuah pull request mendapatkan satu komentar, dan commit baru akan memperbaruinya. Ketika tidak ada hal yang diubah memiliki data produksi, tidak ada komentar yang dikirim.

<figure><img src="https://www.observe.nestjs.com/docs/github/pull-request-impact-comment.webp" alt="A pull request comment saying what share of production requests the changed routes serve" /></figure>

Kode Anda dibaca di CI Anda sendiri, bukan oleh Observe, sehingga komentar ini memerlukan workflow GitHub Actions. Hubungkan repository terlebih dahulu, lalu tambahkan `.github/workflows/observe.yml`:

```yaml
name: Observe
on: pull_request

permissions:
  contents: read
  id-token: write

concurrency:
  group: observe-{{ '${{' }} github.event.pull_request.number {{ '}}' }}
  cancel-in-progress: true

jobs:
  impact:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 2
      - uses: nestjs/observe-action@v1
```

Tidak ada key yang perlu disimpan. Dengan `id-token: write`, GitHub memberi tahu Observe repository dan pull request mana yang menjadi milik run tersebut, dan tidak memberikan akses ke kode Anda. Langkah ini mengirimkan nama class dan method yang diubah, path route-nya, serta apakah masing-masing diubah, baru, atau dihapus. Langkah ini tidak mengirimkan kode, nama file, atau pesan commit, dan tidak pernah menggagalkan build Anda.

Perubahan adalah kode atau decorator milik method itu sendiri, atau path controller-nya. Kode yang memanggil method yang diubah tidak dihitung, sehingga komentar tidak mencantumkan route yang menjangkaunya. Ketika beberapa trace tidak disimpan, baris method mencantumkan "setidaknya" dan tidak menyertakan rata-rata, sedangkan route selalu dihitung secara penuh. Pull request dari fork tidak mendapatkan komentar.

Aplikasi ini meminta satu izin kepada GitHub, yaitu membaca dan menulis pull request. Pesan error dan data pengguna tidak pernah diposting. Pada repository publik, pemeriksaan perbaikan hanya menampilkan hasilnya saja, dan komentar tentang rilis yang buruk atau tentang apa yang diubah oleh pull request yang terbuka tidak diposting kecuali Admin mengaktifkan detail lengkap untuk repository tersebut. Lihat [GitHub](https://www.observe.nestjs.com/documentation/github 'NestJS Observe GitHub documentation') untuk folder monorepo, apa yang disimpan, dan apa yang perlu diperiksa ketika komentar tidak muncul.

#### Halaman status

Pada paket Pro ke atas, sebuah aplikasi dapat memiliki **halaman status** publik: ketersediaan dan waktu response p95 untuk setiap hari yang disimpan oleh paket Anda, hingga 90 hari, pada sebuah alamat yang dapat Anda bagikan kepada para penggunanya. Pada daftar **Applications**, klik ikon siaran di baris aplikasi tersebut, atau pilih **Status page** dari menunya, lalu aktifkan - akses Write atau Admin sudah cukup. Tarik kembali dari tempat yang sama; memublikasikannya lagi akan mengembalikan alamat yang sama. **Show response times** aktif secara default; jika dimatikan, halaman hanya menampilkan ketersediaan.

<figure><img src="https://www.observe.nestjs.com/docs/applications/status-page.webp" alt="Status page" /></figure>

Ketersediaan adalah porsi request yang tidak gagal karena error server (5xx); error klien (4xx) tidak dihitung sebagai kegagalan. Suatu hari berstatus **Operational** pada 99,5% atau lebih, menampilkan **Elevated errors** mulai dari 95%, dan **Major errors** di bawah angka tersebut; hari dengan kurang dari 20 request menampilkan angkanya tanpa status. Halaman ini tidak pernah menampilkan seberapa banyak trafik yang diterima aplikasi, dan tidak pernah menyebut aplikasi sedang *down* karena sesuatu yang dilakukan Observe: hari tanpa request yang tercatat akan ditampilkan apa adanya, dan hari ketika pengumpulan kuota berlebih (overage) dijeda akan ditandai tercatat sebagian dan tidak dimasukkan ke dalam angka perhitungan. Halaman ini diperbarui setiap menit dan tidak diindeks oleh mesin pencari.

#### Menyerahkan kegagalan ke agen pemrograman

Membaca trace memberi tahu Anda apa yang terjadi. Langkah berikutnya selalu sama: temukan kode tersebut dan ubah. Tombol **Copy agent prompt** melakukan serah terima tersebut dalam satu klik. Tombol ini menyalin seluruh halaman sebagai prompt markdown yang mandiri, siap ditempelkan ke Claude Code, Cursor, atau alat lain yang membuka repository Anda.

Tombol tersebut hanya muncul ketika ada sesuatu yang perlu diselidiki: request atau job yang gagal atau berjalan lebih lambat dari 95% rekan sejawatnya, atau trace yang mengandung error. Prompt tersebut memuat kerangka tugas, konteks operasi, error beserta stack trace yang telah dipangkas dan baris kode sumbernya (path ditulis ulang relatif terhadap root proyek Anda, sehingga `src/orders/orders.service.ts:35` alih-alih `/var/app/current/dist/orders/orders.service.js:35`), perbandingan panggilan tersebut dengan rata-rata dan p95 operasi, span teratas berdasarkan self time, hingga 40 baris log yang dipilih dengan memprioritaskan error, serta instruksi penutup yang meminta agen menjelaskan akar penyebab dari kode dan mengusulkan perbaikan berupa diff beserta pengujian.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/copy-agent-prompt.webp" alt="Copy agent prompt" /></figure>

Untuk agen yang perlu terus mengajukan pertanyaan (mengikuti trace hingga ke log-nya, memeriksa apakah suatu error masih terjadi), hubungkan ke [server MCP](/observability/mcp-server) sebagai gantinya.

#### Angka produksi di editor Anda

Pada paket berbayar, **NestJS Observe** untuk VS Code, WebStorm, dan IntelliJ IDEA menampilkan angka yang sama di atas kode yang dijelaskannya. Sebuah route handler mendapatkan baris berisi jumlah request per jam, p95, dan error server. Sebuah method dari service, repository, atau class lain yang diinstrumentasi oleh SDK mendapatkan jumlah panggilan per jam, durasi rata-rata, dan error. Arahkan kursor ke nama method untuk melihat lebih banyak: p50, error klien, p95 pada periode sebelumnya, error terbaru, dan query paling lambat. Klik sebuah baris untuk membuka halamannya di dasbor.

<figure><img src="https://www.observe.nestjs.com/docs/editor/hover.webp" alt="Requests and p95 above each route in VS Code" /></figure>

Di VS Code, pasang dari [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=nestjs.observe 'NestJS Observe for VS Code'), atau melalui terminal:

```bash
$ code --install-extension nestjs.observe
```

Kemudian buka folder service Anda dan jalankan **NestJS Observe: Sign In** dari Command Palette.

Di WebStorm, atau IntelliJ IDEA dengan dukungan JavaScript (2025.3 atau yang lebih baru), pasang dari [JetBrains Marketplace](https://plugins.jetbrains.com/plugin/37477-nestjs-observe 'NestJS Observe for JetBrains IDEs'), atau cari di **Settings | Plugins | Marketplace**. Buka folder service Anda, percayai proyek jika IDE memintanya, lalu pilih **Tools | NestJS Observe | Sign In**. Hover mempertahankan dokumentasi yang sudah ditampilkan IDE dan menambahkan angka-angka tersebut di bawahnya.

<figure><img src="https://www.observe.nestjs.com/docs/editor/webstorm-hover.webp" alt="Requests and p95 above each route in WebStorm, with a hover open on one of them" /></figure>

Di kedua editor tersebut, browser Anda akan meminta persetujuan akses hanya-baca (read-only), dan aplikasi Anda akan ditemukan berdasarkan namanya. **Observe** di bilah status mengganti rentang waktu antara 1 jam, 24 jam, dan 7 hari.

Kode Anda tidak pernah meninggalkan mesin Anda: tidak ada kode, nama file, nama folder, maupun nilai yang dikirim. File yang dibuka dibaca secara lokal, dan yang dikirim hanyalah nama-nama class-nya, path yang mungkin dimiliki oleh route-nya, method yang Anda arahkan kursornya beserta class dan route-nya, serta proyek, aplikasi, dan rentang waktu yang Anda pilih. Sebuah method tanpa baris berarti tidak memiliki data dalam rentang waktu tersebut, atau panggilannya tidak tercatat, jadi baris yang hilang tidak pernah berarti method tersebut tidak digunakan. Lihat [Ekstensi editor](https://www.observe.nestjs.com/documentation/editor 'NestJS Observe editor extension') untuk mengetahui semua yang dikirim dan apa yang perlu diperiksa ketika angka tidak muncul.

#### Alert

Alert memberi tahu Anda ketika telemetri melewati ambang batas yang Anda perhatikan, sehingga Anda tidak mengetahuinya dari pelanggan. Sebuah aturan memantau satu metrik dari salah satu kelompok berikut:

| Kelompok | Metrik | Ruang lingkup |
| -------- | ------ | ------------- |
| Request | Tingkat error, latensi p95, rata-rata latensi, throughput | Satu aplikasi, dan secara opsional satu route + method |
| Job | Tingkat kegagalan job, throughput job, waktu tunggu antrean p95 | Satu aplikasi, dan secara opsional satu nama job + antrean |
| Absence | Keheningan telemetri, keheningan job | Satu aplikasi, atau satu nama job + antrean |
| Logs | Baris log yang cocok | Sebuah pola, dan secara opsional level + konteks logger |
| Errors | Grup error baru | Satu aplikasi, atau seluruh proyek |
| Runtime | Penundaan event loop, penggunaan CPU, penggunaan memori | Satu aplikasi (diambil sampel per proses) |
| Custom | Metrik kustom apa pun yang dilaporkan aplikasi Anda | Nama metrik, dan secara opsional satu label |
| SLO | Tingkat konsumsi (burn rate) SLO | SLO itu sendiri |
| Production rules | Pelanggaran aturan produksi | Satu aturan, atau setiap aturan dalam proyek atau aplikasi |

**Error rate** hanya menghitung error server (5xx). Error 4xx berasal dari klien - misalnya 404 dari crawler, 401 dari sesi yang kedaluwarsa, atau validasi yang gagal - sehingga tidak pernah memicu aturan error rate, meskipun tetap ditampilkan pada tampilan Requests dan Errors.

Setiap aturan berjalan dalam salah satu dari dua mode: **ambang batas tetap** ("error rate di atas 5%"), atau **deteksi anomali**, yang aktif ketika metrik menyimpang dari garis dasar (baseline) terbarunya melebihi tingkat sensitivitas yang Anda tetapkan. Mode anomali sering kali menjadi pilihan yang lebih baik untuk metrik runtime: ambang batas CPU tetap yang tepat untuk satu service bisa jadi salah untuk service lainnya, tetapi "berbeda dari garis dasar terbarunya sendiri" berlaku untuk keduanya.

Dua kelompok bergantung secara langsung pada instrumentasi SDK:

- **Deteksi ketiadaan (absence detection).** Aturan **Telemetry silence** memantau detak runtime yang dikirimkan oleh sampler `runtimeMetrics` milik SDK meskipun aplikasi sedang idle, dan akan aktif jika tidak ada sinyal melebihi batas toleransi yang Anda tetapkan (2 menit hingga 7 hari). Aturan **Job silence** melakukan hal yang sama untuk satu job bernama, misalnya cron yang tidak berjalan. Mekanisme yang sama memberikan Anda pemantauan uptime yang ringan tanpa probe eksternal sekaligus pemantauan cron. Ruang lingkup yang belum pernah melaporkan apa pun tidak akan memicu alert: "belum terintegrasi" berbeda dengan "down".
- **Alert pola log** menghitung baris log yang mengandung substring tertentu dalam jendela waktu ("beri tahu saya ketika `payment declined` muncul lebih dari 10 kali dalam 15 menit"), dan mewajibkan `forwardLogs` dalam keadaan aktif.

Sebuah aturan dapat mengirim notifikasi melalui **email**, **Slack** ([kanal proyek](/observability/dashboard#channel-slack-proyek), atau incoming webhook tersendiri), **webhook** generik, notifikasi **dalam aplikasi**, atau dengan **membuat issue** yang sudah terisi tingkat keparahan dan ruang lingkup aturan tersebut. Aturan dapat memiliki jadwal senyap berulang untuk jam tenang, dan setiap transisi status (OK → Firing → Resolved) dicatat beserta status pengiriman per kanal.

<figure><img src="https://www.observe.nestjs.com/docs/alerts/create-alert.webp" alt="Create alert" /></figure>

**Alert awal.** Paket berbayar tidak dimulai dalam keadaan kosong. Saat dimulai, dan setiap kali aplikasi ditambahkan ke proyek yang dibayar, setiap aplikasi mendapatkan dua aturan yang mengirim email ke pemilik akun dan muncul di dalam aplikasi:

- **Unusual error rate** - aturan anomali pada tingkat error selama 15 menit. Aturan ini tidak pernah aktif pada garis dasar yang terlalu sedikit untuk dinilai, dan menunggu setidaknya 20 request serta 5 error server lebih banyak daripada biasanya pada aplikasi tersebut, sehingga satu request yang gagal tidak memicu alert.
- **Went quiet** - aturan keheningan telemetri dengan toleransi 15 menit, ditambahkan setelah aplikasi melaporkan data sepanjang waktu selama satu minggu, sehingga laptop yang tidur semalaman tidak akan memicu notifikasi.

Keduanya adalah aturan biasa: Anda dapat mengedit kanal atau ambang batasnya, mematikannya, atau menghapusnya. Pada paket Free, yang tidak memiliki aturan alert, dua hal yang sama tetap dipantau untuk Anda: aplikasi yang berjalan sepanjang waktu akan diperiksa terkait tingkat error yang tidak biasa maupun kondisi terhenti, dengan maksimal satu email alert per akun setiap 30 hari.

**Error baru.** Aturan *grup error baru* akan aktif ketika muncul error yang belum pernah dilihat oleh Observe sebelumnya. Aturan ini hanya menghitung kegagalan yang tidak tertangani: grup yang kemunculan pertamanya mengembalikan status 5xx, atau gagal pada entry point tanpa status HTTP (handler RPC, pesan gateway). Error yang sengaja dilempar oleh kode Anda, seperti `NotFoundException` atau validasi yang gagal, tetap muncul di tampilan Errors tetapi tidak dihitung sebagai bug baru. Setiap paket, termasuk Free, juga mendapatkan **email error baru** bawaan tanpa perlu membuat aturan: satu email per proyek yang mencantumkan error baru, maksimal enam kali sehari. Setiap orang dapat mematikannya di **Settings → New error emails**.

#### Channel Slack proyek

Pada paket berbayar, Admin proyek dapat menghubungkannya ke channel Slack melalui **Add to Slack** di bagian **Settings** proyek. Anda memilih channel tersebut langsung di halaman Slack, sehingga tidak ada alamat webhook yang perlu disalin. Empat tombol sakelar menentukan apa yang dikirim, dan keempatnya aktif secara bawaan:

| Sakelar | Kapan dikirim | Isi pesan |
| ------- | ------------- | --------- |
| **Alerts** | Aturan alert proyek terpicu, dan dikirim lagi saat kembali pulih | Aturan tersebut, tingkat keparahannya, nilai yang melewati batas, serta lokasinya, beserta rilis yang diluncurkan dalam dua jam sebelumnya jika ada |
| **New errors** | Error yang belum pernah dilaporkan proyek sebelumnya, diperiksa setiap lima menit | Tipe dan pesan error, aplikasi, serta versinya |
| **Bad releases** | Rilis yang membuat produksi jelas memburuk, paling cepat setengah jam setelah diluncurkan | Setiap route yang memburuk, beserta error atau waktu response sebelum dan sesudahnya, serta pull request rilis tersebut jika GitHub terhubung |
| **Weekly digest** | Senin pukul 07:00 UTC, jika proyek memiliki traffic atau issue baru | Jumlah request, error rate, latensi p95, dan issue baru dibandingkan minggu sebelumnya, beserta operasi paling lambat dan error budget SLO Anda |

Setiap pesan menautkan ke alert, error, rilis, atau proyek yang terkait. Channel ini sengaja dijaga agar tidak berisik: satu pesan mencantumkan hingga lima error baru, sebuah proyek menerima paling banyak enam pesan semacam itu dalam 24 jam, dan error yang sudah tercakup oleh aturan *new error groups* yang mengirim ke channel tersebut tidak diumumkan dua kali. Aturan yang memiliki webhook Slack sendiri hanya mengirim ke sana, dan aturan yang dibisukan tidak mengirim apa pun.

Pada beberapa minggu, ringkasan tersebut, baik di Slack maupun melalui email, juga menyebutkan satu hal yang **layak diperbaiki**: sebuah route yang menjalankan query database yang sama, atau panggilan HTTP keluar yang sama, berulang kali pada setiap request, yang sering kali merupakan masalah N+1. Pesan tersebut menjelaskan berapa kali panggilan dijalankan dan berapa besar porsi waktu request yang dihabiskannya, serta menautkan ke request yang menunjukkannya. Baris ini hanya muncul ketika route tersebut ramai dan setidaknya 80% trace yang diperiksa menunjukkan pola tersebut, jadi pada sebagian besar minggu baris ini tidak muncul.

Sebuah rilis dianggap buruk berdasarkan aturan di balik [komentar mengenai rilis yang buruk](/observability/dashboard#pull-request-dan-github) di GitHub, tetapi pesan Slack tidak memerlukan GitHub. Aplikasi Anda hanya perlu melaporkan versi yang berubah di setiap deploy, dan teks apa pun bisa digunakan: `1.42.0` sudah cukup. Rilis dinilai berdasarkan tiga jam pertamanya, atau hingga rilis berikutnya diluncurkan, dan hanya jika channel sudah terhubung sebelumnya. Dependency yang lambat atau gangguan layanan pada jam-jam tersebut dapat terlihat serupa, jadi perlakukan pesan tersebut sebagai alasan untuk memeriksa.

Aplikasi ini hanya meminta satu izin dari Slack: mengirim pesan ke channel yang Anda pilih. Aplikasi tidak dapat membaca pesan, berkas, atau daftar anggota. Lihat [Slack](https://www.observe.nestjs.com/documentation/slack 'NestJS Observe Slack documentation') untuk mengubah atau memutuskan hubungan channel.

#### SLO

SLO mengubah "error rate di atas 5%" menjadi "kami menjanjikan 99,9% dan kami menghabiskan budget terlalu cepat". Ini adalah objektif atas telemetri yang sudah Anda kumpulkan, sehingga tidak diperlukan instrumentasi baru. Sebuah SLO dibangun dari tiga konsep berlapis:

- **SLI (service level indicator)**: rasio event yang berhasil terhadap total event selama suatu jendela waktu, untuk mengukur ketersediaan (request tanpa error yang tidak tertangani), latensi (request di bawah ambang batas yang Anda tetapkan), atau keberhasilan job.
- **Objective**: SLI ditambah persentase target (90-99,999%) selama jendela kepatuhan bergulir 7, 14, 28, atau 30 hari.
- **Error budget**: seberapa besar ruang toleransi untuk meleset dari target (`1 − target`), dan **burn rate**, yaitu seberapa cepat budget tersebut dihabiskan. Burn rate sebesar 1,0 menghabiskannya tepat sesuai jadwal; 14,4 berarti budget 28 hari akan habis dalam sekitar dua hari.

Sebuah SLO juga dapat dideklarasikan tepat di sebelah handler yang dicakupnya, dengan [`@Objective()`](/observability/sdk#mendeklarasikan-objektif-di-dalam-kode), sehingga ditinjau dan diberi versi bersama route tersebut. Alert burn-rate adalah aturan alert biasa yang diarahkan ke SLO alih-alih ke metrik mentah. Titik awal yang umum adalah aturan fast-burn (jendela 1 jam, 14,4×), aturan slow-burn (6 jam, 6×), dan aturan trickle (3 hari, 1×). Jendela kepatuhan tidak dapat melebihi durasi penyimpanan telemetri pada paket Anda.

#### Issue

Issue adalah pelacakan ringan lingkup proyek untuk pekerjaan yang muncul dari telemetri Anda, seperti error berulang yang layak diperbaiki atau regresi latensi yang perlu diselidiki. Buat issue secara manual dari halaman eksekusi mana pun, promosikan grup error menjadi issue, atau biarkan alert yang terpicu membukanya secara otomatis. Sebuah issue menautkan ke request, error, job, atau trace asalnya, sehingga siapa pun yang membukanya nanti memiliki konteks telemetrinya, bukan hanya deskripsinya.

Setiap issue yang tertaut ke telemetri dibuka dengan **catatan insiden** miliknya: tentang apa insiden tersebut (class error, route, atau job, serta aturan alert yang memicunya), kapan dimulai dan berakhir, rilis yang membawanya, siapa yang terdampak - pengguna, dan perusahaan pelanggan di balik domain email mereka - serta rilis yang memperbaikinya, dalam satu linimasa. **Copy summary** menyalin seluruh catatan tersebut ke clipboard Anda sebagai teks biasa, untuk postmortem, pembaruan status, atau catatan kepada pelanggan.

<figure><img src="https://www.observe.nestjs.com/docs/issues/incident-record.webp" alt="Incident record" /></figure>

Issue yang dipromosikan dari grup error juga menjawab **Did a release fix this?** Pilih sebuah rilis, dan jawabannya dinilai berdasarkan request dari rilis tersebut sendiri, pada route tempat error gagal, dibandingkan dengan seberapa sering error tersebut gagal di sana sebelumnya: **Fixed**, **Not fixed**, **Too early to tell**, atau **Not enough data**. Ini juga menampilkan grup error yang pertama kali terlihat pada rilis tersebut di route yang sama, karena perbaikan yang hanya memindahkan lokasi error dilempar akan menghasilkan fingerprint baru. Perhitungan berasal dari baris request yang tidak pernah disampel, sehingga jawabannya tersedia segera setelah rilis melayani cukup banyak route tersebut. Agen menanyakan pertanyaan yang sama dengan `verify_fix`. Dengan [GitHub terhubung](/observability/dashboard#pull-request-dan-github), pull request yang menautkan error atau issue akan mendapatkan jawabannya sebagai komentar setelah di-merge dan di-deploy.

Ketika Anda menandai issue sebagai selesai dan issue tersebut menyebutkan sesuatu yang dapat diukur (sebuah operasi, ruang lingkup aturan alert), dasbor akan memantau telemetri operasi tersebut terhadap baseline pra-insidennya dan memberi tahu Anda apakah perbaikan tersebut bertahan. Status issue berpindah ke **Verifying**, lalu ditutup secara otomatis atau dipindahkan kembali ke **Open** beserta hasil pembacaan yang melanggarnya. Setelah 7 hari tanpa hasil yang pasti - biasanya karena traffic terlalu sedikit untuk dinilai - dasbor akan menyatakannya sebagai **Unverified**, dan Anda menutup issue tersebut secara manual. Jika Anda menyebutkan rilis tempat perbaikan disertakan (`serviceVersion` Anda), verifikasi akan menunggu hingga rilis tersebut muncul dalam telemetri.

#### Alur kerja penelusuran di dasbor

Tampilan-tampilan ini dirancang untuk digunakan secara berurutan. Berikut contoh investigasi yang umum:

1. Sebuah alert terpicu, atau grafik **Requests** menunjukkan p95 terus meningkat.
2. Urutkan daftar route berdasarkan durasi atau tingkat kegagalan untuk menemukan operasi mana yang berubah.
3. Buka operasi tersebut. Apakah peningkatannya konstan atau melonjak tiba-tiba? Apakah dimulai saat deploy? Periksa **Releases**, vonis rilis tersebut, dan pull request yang disertakannya.
4. Buka satu eksekusi dari ujung distribusi, misalnya eksekusi yang disebut kartu baseline _lebih lambat dari 95% panggilan_.
5. Baca **waterfall**: span mana yang menyimpan self time terbanyak?
6. Jika gagal, baca **error card** - stack trace dan baris kode sumber di sekitar lokasi error dilempar.
7. Periksa **logs** untuk trace tersebut, arahkan kursor ke baris log untuk menyejajarkannya dengan span.
8. **Copy the agent prompt** dan serahkan semuanya ke coding agent, atau buka **issue** yang tertaut ke eksekusi tersebut agar siapa pun yang melanjutkannya memulai dari titik Anda berhenti.

Alur yang sama tersedia bagi agen melalui [server MCP](/observability/mcp-server), satu tool per langkah, ketika Anda lebih memilih mengajukan pertanyaan daripada mengklik satu per satu tampilan.
