### SDK

SDK `@nestjs/observe` adalah komponen yang mengirimkan request, job, error, log, dan trace aplikasi Anda ke dashboard [NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe') Anda. SDK ini terhubung langsung ke lifecycle request milik Nest sendiri - controller, interceptor, resolver, queue consumer - alih-alih menempelkan agen Node.js generik ke proses, sehingga sebagian besar data yang muncul di dashboard tidak memerlukan pengaturan span secara manual.

> info **Petunjuk** Belum yakin apakah layak disiapkan sekarang? [Demo langsung](https://www.observe-demo.nestjs.com/dashboard 'NestJS Observe live demo') menampilkan apa yang dihasilkan oleh instrumentasi ini - trace, waterfall, error, dan job dari layanan yang sibuk - tanpa perlu memasang apa pun.

#### Instalasi

Ada dua cara untuk menyiapkan SDK: satu perintah yang melakukannya untuk Anda, atau langkah-langkah yang sama secara manual.

**Dengan satu perintah.** Jalankan perintah berikut di direktori proyek Anda:

```bash
$ npx @nestjs/observe link
```

Perintah tersebut akan mencetak kode delapan huruf. Ketikkan kode itu di [observe.nestjs.com/link](https://www.observe.nestjs.com/link 'Link a project to NestJS Observe'), daftar terlebih dahulu jika Anda belum memiliki akun, lalu setujui. Perintah tersebut kemudian menuliskan pasangan kunci proyek ke dalam `.env` sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET`, memasukkan `.env` ke git-ignore, dan menambahkan `--env-file .env` ke setiap skrip yang menjalankan `nest start` (`start`, `start:dev`, dan `start:debug` pada proyek `nest new`).

Jika aplikasi belum menggunakan SDK, perintah tersebut juga memasang `@nestjs/observe` menggunakan package manager Anda dan melakukan tiga penyuntingan dari bagian [Mulai cepat](#mulai-cepat) di bawah untuk Anda. Perintah tersebut akan memberi tahu Anda terlebih dahulu sebelum Anda menyetujuinya. Lihat [Menautkan dari terminal](#menautkan-dari-terminal) untuk rincian persis apa saja yang diubah.

> warning **Peringatan** SDK membutuhkan `@nestjs/core` v11.1.4 atau lebih baru (karena bergantung pada opsi aplikasi `instrument` yang diperkenalkan pada rilis tersebut), dan `@nestjs/graphql` v13.4.4 atau lebih baru jika aplikasi Anda menggunakan GraphQL. Versi yang lebih lama tidak memiliki hook yang dibutuhkan oleh SDK.

**Secara manual.** Pasang SDK:

```bash
$ npm i @nestjs/observe
```

Kemudian lakukan tiga penyuntingan dari bagian [Mulai cepat](#mulai-cepat) di bawah, buat kunci API di halaman **API Keys** proyek Anda (lihat [Proyek pertama](/observability/overview#proyek-pertama)), dan atur pasangan kunci tersebut sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET`. Cara ini juga tepat digunakan kapan pun perintah otomatis menyerahkan penyambungannya kepada Anda.

#### Mulai cepat

Integrasi ini membutuhkan tiga langkah. Pertama, panggil `createObserveModule()` satu kali, biasanya di `app.module.ts` atau file level root lainnya. Fungsi ini mengembalikan pasangan yang serasi - sebuah module Nest dan sebuah hook `instrument` - yang terikat pada konfigurasi yang sama:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY!,
      appSecret: process.env.OBSERVE_APP_SECRET!,
      serviceId: 'cats-app',
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
```

Kedua, impor `ObserveModule.forRoot()` ke dalam root module Anda dengan minimal sebuah `serviceId` (seperti ditunjukkan di atas). Ketiga, teruskan `ObserveInstrument` ke `NestFactory.create()` agar SDK terpasang ke aplikasi sebelum mulai menangani traffic:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

> warning **Fastify** Dengan `FastifyAdapter` (atau adapter eksplisit apa pun), adapter mengambil argumen kedua, sehingga opsi aplikasi - dan oleh karena itu `instrument` - berpindah ke argumen **ketiga**:
>
> ```typescript
> const app = await NestFactory.create<NestFastifyApplication>(
>   AppModule,
>   new FastifyAdapter(),
>   { instrument: ObserveInstrument },
> );
> ```
>
> Meneruskan objek opsi sebagai argumen kedua bersama sebuah adapter akan mengabaikannya secara diam-diam, dan SDK tidak pernah terpasang.

Itu menyelesaikan proses integrasi. Begitu aplikasi menerima traffic, request, error, dan trace akan muncul di dashboard proyek Anda dalam sekejap, tanpa perlu mengonfigurasi exporter maupun merancang schema. Opsi `instrument` yang sama juga diterima oleh `NestFactory.createMicroservice()` dan `NestFactory.createApplicationContext()`, sehingga worker dan aplikasi standalone diinstrumentasi dengan cara yang sama.

> info **Petunjuk** `createObserveModule()` sendiri menerima objek opsi yang mengontrol bagaimana ID trace dibuat, bagaimana konteks sumber error ditangkap, dan provider mana yang diinstrumentasi - lihat [Korelasi trace](#korelasi-trace) dan [Konteks sumber error](#konteks-sumber-error) di bawah. Selebihnya dikonfigurasi melalui `ObserveModule.forRoot()`.

#### Mengonfigurasi module

Selain kredensial pada panduan memulai cepat, opsi-opsi ini menentukan cara SDK mengidentifikasi aplikasi Anda, ke mana ia mengirim data yang direkam, dan seberapa banyak informasi yang diberikannya tentang dirinya sendiri.

##### Mengautentikasi dan mengidentifikasi aplikasi

```typescript
ObserveModule.forRoot({
  appKey: process.env.OBSERVE_APP_KEY!,
  appSecret: process.env.OBSERVE_APP_SECRET!,
  serviceId: 'cats-app',
});
```

| Opsi             | Tipe     | Default    | Deskripsi                                                                                                                                                                                                   |
| ---------------- | -------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `appKey`         | `string` | wajib      | Ditulis ke dalam `.env` sebagai `OBSERVE_APP_KEY` oleh `npx @nestjs/observe link`, atau dibuat dari halaman **API Keys** proyek Anda - lihat [Proyek pertama](/observability/overview#proyek-pertama). Jauhkan dari source control. |
| `appSecret`      | `string` | wajib      | Diterbitkan bersamaan dengan `appKey`, dengan cara yang sama, dan ditulis sebagai `OBSERVE_APP_SECRET`. Jauhkan dari source control.                                                                                               |
| `serviceId`      | `string` | wajib      | Mengidentifikasi aplikasi ini di dashboard Anda. Jika Anda menjalankan beberapa instance dari layanan yang sama, gunakan nilai yang unik untuk setiap instance (hostname, container id) guna membedakannya di Profiler. |
| `serviceVersion` | `string \| false` | disimpulkan | Mengidentifikasi deployment - berupa versi semantik, hash commit, atau pengenal lainnya, maksimal 50 karakter. Jika tidak diatur, SDK menyimpulkannya saat startup (lihat di bawah); `false` tidak melaporkan apa pun. |

Setiap request dan job merekam rilis yang melayaninya, yang menjadi dasar tampilan **Releases**: setiap versi dibandingkan dengan versi sebelumnya, disertai [penilaian](/observability/dashboard#rilis-dan-putusannya) atas apa yang berubah. Anda biasanya tidak perlu mengatur `serviceVersion`. Jika tidak diatur, SDK menyimpulkan rilis saat aplikasi dimulai, dari yang pertama tersedia di antara sumber berikut:

1. **`OBSERVE_SERVICE_VERSION`** pada environment, untuk deploy yang ingin bersifat eksplisit tanpa menyentuh kode.
2. **Commit yang diekspos oleh platform atau CI Anda saat runtime**: Vercel, Render, Railway, Heroku (dengan metadata dyno), Coolify, dan Dokku, atau GitHub Actions, GitLab CI, Bitbucket Pipelines, CircleCI, Buildkite, Azure Pipelines, dan AWS CodeBuild untuk aplikasi yang dijalankan oleh job CI. `GIT_COMMIT_SHA`, `GIT_COMMIT`, `GIT_SHA`, `COMMIT_SHA`, dan `SOURCE_VERSION` juga dibaca.
3. **Commit yang sedang di-checkout di tempat proses berjalan**, dibaca dari `.git` milik repositori.
4. **Revisi yang digunakan platform container untuk menamai setiap deploy**: `K_REVISION` pada Cloud Run, `CONTAINER_APP_REVISION` pada Azure Container Apps.

Image container yang dibangun oleh pipeline Anda sendiri biasanya tidak membawa satu pun dari informasi ini, karena proses build mengecualikan `.git` dan variabel CI tidak ikut terbawa ke dalam image. Berikan commit tersebut saat waktu build:

```bash
$ docker build --build-arg GIT_SHA=$(git rev-parse HEAD) .
```

dengan `ARG GIT_SHA` dan `ENV OBSERVE_SERVICE_VERSION=$GIT_SHA` di dalam Dockerfile. Nilai `serviceVersion` yang Anda berikan sendiri akan selalu mengesampingkan semua sumber di atas. Commit yang disimpulkan dilaporkan secara penuh, seperti yang dicetak oleh `git rev-parse HEAD`, dan dashboard akan memendekkannya untuk ditampilkan; bentuk penuh tersebut juga yang perlu diberikan sebagai `fixedInVersion` saat menyelesaikan suatu issue.

> info **Petunjuk** Pada proyek yang [terhubung ke GitHub](/observability/dashboard#pull-request-dan-github), sebuah rilis dicocokkan dengan pull request-nya berdasarkan commit. Commit yang disimpulkan sudah langsung berfungsi. Jika Anda mengatur versinya sendiri, gunakan commit tersebut, atau akhiri dengan commit-nya, seperti `1.42.0+9fceb02`.

<figure><img src="https://www.observe.nestjs.com/docs/sdk/deployments.webp" alt="Releases" /></figure>

##### Menautkan dari terminal

`npx @nestjs/observe link` menempatkan pasangan kunci pada komputer pengembang tanpa perlu menyalin secret dari browser, dan menyiapkan SDK pada aplikasi yang belum menggunakannya. Jalankan perintah ini di direktori proyek (yang berisi `package.json`), atau arahkan ke sana dengan `--cwd <dir>`:

1. Perintah ini mencetak kode delapan huruf, seperti `BCDF-GHJK`, dan membuka [observe.nestjs.com/link](https://www.observe.nestjs.com/link 'Link a project to NestJS Observe') di browser Anda. Dengan `--no-browser`, di CI, atau tanpa terminal, perintah ini hanya mencetak alamatnya. Kode berlaku selama 15 menit. Jika aplikasi belum menggunakan SDK, perintah ini juga menyampaikan, di bawah kode, bahwa ia akan menginstal dan menghubungkannya setelah Anda menyetujui.
2. Ketik kode tersebut di halaman itu. Jika Anda belum memiliki akun, Anda harus mendaftar terlebih dahulu; jika Anda belum masuk, Anda harus masuk. Bagaimanapun juga, Anda akan kembali ke halaman kode setelahnya.
3. Periksa request: halaman tersebut menampilkan hostname mesin dan nama package yang dikirim oleh perintah. Kemudian pilih tujuan penyimpanan kunci. Halaman akan mengusulkan proyek terbaru Anda, dan di dalamnya aplikasi yang dinamai sesuai package Anda, atau aplikasi baru jika belum ada. Anda dapat mengubah keduanya, termasuk ke proyek baru.
4. Setujui. Dashboard menerbitkan API key baru untuk aplikasi tersebut, dan perintah menuliskannya ke dalam proyek.

Di setiap proyek, perintah ini mengubah hingga tiga berkas:

- **`.env`** menerima `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET`, diapit tanda kutip tunggal, menggantikan pasangan sebelumnya dan membiarkan baris lainnya tetap seperti semula. Berkas `.env` baru dibuat agar hanya dapat dibaca oleh Anda. Penggunaan tanda kutip ini disengaja: kunci atau secret dapat mengandung `$` dan `&`, yang akan ditulis ulang oleh `dotenv-expand` (atau `ConfigModule` dengan `expandVariables`), dan dapat menghentikan shell yang melakukan sourcing terhadap berkas tersebut.
- **`.gitignore`** mendapatkan entri `.env`, kecuali berkas tersebut sudah diabaikan (seperti pada proyek yang dibuat dengan `nest new`).
- **`package.json`**: setiap skrip yang perintahnya diawali dengan `nest start` mendapatkan `--env-file .env`: `start`, `start:dev`, dan `start:debug` pada proyek yang dibuat dengan `nest new`, serta skrip per aplikasi pada monorepo. Skrip yang sudah menyertakan berkas env dibiarkan apa adanya, begitu pula `start:prod` (`node dist/main`). Skrip `start` atau `start:dev` yang menjalankan aplikasi dengan cara lain juga dibiarkan apa adanya, namun perintah akan menyebutkan namanya sehingga Anda dapat memuat `.env` sendiri di sana (misalnya dengan `node --env-file=.env`).

Pada aplikasi yang belum menggunakan SDK (tidak ada berkas sumber yang mengimpor `@nestjs/observe`), perintah ini juga menyiapkan SDK, sebagaimana yang dilakukan `nest new`:

- **SDK** diinstal pada versi perintah itu sendiri (`@nestjs/observe@^0.3.16` sejak versi 0.3.16). Perintah ini menggunakan package manager yang sesuai dengan lockfile proyek (pnpm, Yarn, Bun, atau npm), mencari hingga ke root repositori, sehingga package di dalam workspace menemukan lockfile milik root. Tanpa lockfile, ia menggunakan yang disebutkan pada field `packageManager` di `package.json`, dan npm jika tidak ada. `@nestjs/observe` yang sudah terinstal tetapi lebih lama dari versi perintah akan diperbarui dengan cara yang sama. Dalam kasus tersebut, jalankan `npx @nestjs/observe@latest link`, karena `npx` biasa akan menjalankan versi yang terinstal di dalam proyek.
- **Root module**, yaitu module yang diteruskan oleh `main.ts` ke `NestFactory.create()` (ditemukan dengan mengikuti import-nya), mendapatkan pemanggilan `createObserveModule()`, dan `ObserveModule.forRoot()` sebagai entri pertama pada `imports`-nya. Opsinya membaca pasangan kunci dari `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET`, serta mengatur `serviceId` ke nama aplikasi yang Anda setujui, dalam huruf kecil, dengan spasi diubah menjadi tanda hubung dan tanda baca lain dihapus (`Cats API` menjadi `cats-api`).
- **`main.ts`** meneruskan `instrument: ObserveInstrument` ke `NestFactory.create()`, di dalam objek opsinya, atau sebagai argumen opsi baru jika belum ada.

Perubahan tersebut mengikuti gaya tanda kutip, titik koma, dan indentasi setiap berkas, dan bersifat atomik: kedua berkas berubah bersama atau tidak keduanya. Perintah mencantumkan berkas-berkas tersebut agar Anda dapat meninjaunya dengan `git diff`.

Pada beberapa proyek, perintah menyerahkan proses penghubungan kode kepada Anda dan menjelaskan alasannya; bagian [Panduan memulai cepat](#mulai-cepat) menunjukkan perubahan yang perlu dilakukan. Hal ini terjadi pada workspace dengan beberapa aplikasi (kunci tersebut milik salah satunya), pada proyek JavaScript, dan di mana pun kode tidak dapat diubah dengan aman, misalnya ketika `main.ts` mengimpor root module melalui path alias alih-alih path relatif, ketika `imports` bukan berupa array biasa, atau ketika opsi `instrument` sudah diberikan. Jika instalasi gagal, perintah mencetak perintah instalasi agar Anda menjalankannya sendiri, dan juga menyerahkan penghubungan kode kepada Anda.

Sebelum meminta kode, perintah akan menolak proyek yang memerlukan instalasi SDK tetapi tidak memiliki `@nestjs/core`, atau menjalankan versi NestJS yang lebih lama dari 11.

Tidak ada yang ditulis hingga kunci diterima, sehingga tautan yang ditolak, kedaluwarsa, atau terputus akan membiarkan proyek tidak berubah.

> warning **Peringatan** Setujui hanya kode yang Anda mulai sendiri, dan hanya jika cocok dengan terminal Anda. Kode diketik secara manual alih-alih dibawa di dalam URL agar tidak ada siapa pun yang dapat mengirimkan tautan kepada Anda untuk menyetujui kunci bagi mereka.

Kunci tersebut muncul di halaman **API Keys** proyek seperti kunci lainnya, diberi nama `CLI` diikuti waktu penerbitannya, dan berlaku selama satu tahun; jalankan perintah lagi untuk mendapatkan yang baru. `.env` tetap berada di mesin yang menjalankan perintah tersebut, sehingga setiap rekan tim (atau setiap mesin tambahan) juga perlu menjalankan `npx @nestjs/observe link` dan mendapatkan kuncinya sendiri untuk aplikasi yang sama.

##### Membaca pasangan key dari environment

Ketika `appKey` atau `appSecret` tidak diatur atau kosong, atau masih berisi placeholder yang dihasilkan oleh `nest new` (`'YOUR_APP_KEY'` dan `'YOUR_APP_SECRET'`), `ObserveModule` membaca `OBSERVE_APP_KEY` atau `OBSERVE_APP_SECRET` dari environment sebagai gantinya. Hal inilah yang memungkinkan proyek yang dibuat dengan Observe melapor begitu ditautkan, tanpa perubahan apa pun pada `AppModule`. Nilai yang Anda teruskan sendiri selalu diprioritaskan, dan fallback yang sama berlaku untuk opsi yang diselesaikan oleh `forRootAsync()`.

Variabel-variabel tersebut dibaca ketika opsi diselesaikan (untuk `forRoot()`, saat berkas `AppModule` diimpor), sehingga variabel tersebut harus sudah ada di `process.env` pada saat itu. Flag `--env-file` memuatnya sebelum module mana pun dijalankan.

Di produksi, atur `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di environment (pengaturan secrets atau environment platform Anda) alih-alih menyertakan `.env`. Proyek yang dibuat oleh `nest new` menjalankan `node dist/main` untuk `start:prod`, yang memang tidak memuat `.env`, dan `nest start` melewati `--env-file` yang tidak ada, sehingga hasil clone baru atau eksekusi CI tanpa `.env` tetap dapat berjalan. Berikan produksi key tersendiri dari halaman **API Keys** proyek, agar pencabutan key pengembangan tidak pernah menghentikannya dari melapor.

> info **Petunjuk** Perintah `link` dan fallback environment memerlukan `@nestjs/observe` 0.3.15 atau yang lebih baru. Memasang dan menghubungkan SDK ke aplikasi yang belum menggunakannya memerlukan 0.3.16 atau yang lebih baru.

##### Menonaktifkan SDK di luar produksi

Untuk mencegah suatu environment melapor - pengembangan lokal, eksekusi CI - biarkan `ObserveModule` tetap diimpor dan nonaktifkan dengan `enabled`, alih-alih meneruskan kredensial palsu yang akan dikirim dan ditolak:

```typescript
ObserveModule.forRoot({
  enabled: process.env.NODE_ENV === 'production',
  appKey: process.env.OBSERVE_APP_KEY ?? '',
  appSecret: process.env.OBSERVE_APP_SECRET ?? '',
  serviceId: 'cats-app',
});
```

`enabled: false` tidak merekam dan tidak mengirim apa pun - tidak ada trace, metrik runtime, atau log, dan tidak ada request ke collector mana pun - serta tidak memerlukan kredensial. Module tetap berada di tempatnya, sehingga `TracerService` tetap dapat diinjeksikan dan memanggilnya tidak menimbulkan masalah. Membiarkan kredensial tidak diatur juga tidak mengirim apa pun, tetapi mencatat peringatan di setiap startup, karena di produksi hal tersebut biasanya berarti variabel environment tidak pernah sampai ke proses. `enabled` memerlukan `@nestjs/observe` 0.3.13 atau yang lebih baru.

##### Konfigurasi asynchronous

Ketika kredensial berasal dari provider konfigurasi dan bukan langsung dari `process.env`, gunakan `forRootAsync()`. Method ini menerima bentuk `useFactory`/`inject`, `useClass`, dan `useExisting` yang sama seperti setiap dynamic module Nest lainnya (sebuah class mengimplementasikan `ObserveOptionsFactory` dengan method `createObserveOptions()`), ditambah `extraProviders` dan `global`:

```typescript
@@filename(app.module)
ObserveModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    appKey: config.getOrThrow('OBSERVE_APP_KEY'),
    appSecret: config.getOrThrow('OBSERVE_APP_SECRET'),
    serviceId: config.get('SERVICE_ID', 'cats-app'),
    serviceVersion: config.get('GIT_SHA'),
  }),
});
```

##### Endpoint collector

```typescript
ObserveModule.forRoot({
  // ...
  endpoint: 'https://observe-api.nestjs.com',
});
```

`endpoint` (default `'https://observe-api.nestjs.com'`) adalah URL dasar dari collector. Telemetri dan profil berbagi endpoint ini, sehingga keduanya tidak akan pernah mengarah ke tempat yang berbeda. Untuk menimpanya tanpa mengubah konfigurasi, atur variabel environment `OBSERVE_ENDPOINT`. NestJS Observe adalah layanan terkelola dan `observe-api.nestjs.com` adalah satu-satunya collector yang dijalankannya; ubah endpoint ketika traffic Anda harus keluar melalui forwarding proxy, atau untuk mengarahkan environment pengujian ke stub yang menerima batch tersebut.

##### Melakukan debug pada SDK itu sendiri

```typescript
ObserveModule.forRoot({
  // ...
  debug: true,
});
```

`debug` (default `false`) mencatat informasi diagnostik tambahan dari SDK ke konsol. Gunakan saat menyiapkan instrumentasi agar berjalan, dan nonaktifkan di produksi.

##### Shutdown

Ketika aplikasi ditutup - `app.close()`, atau `SIGTERM` setelah `app.enableShutdownHooks()` dipanggil - SDK mengirimkan apa yang masih disimpannya sebelum berhenti: request dan job yang selesai sejak batch terakhir, error-nya, baris log yang di-buffer sebelum shutdown dimulai, dan sampel runtime terakhir. SDK menunggu paling lama `shutdownFlushTimeout` (default `2000` ms) untuk collector, lalu membiarkan aplikasi keluar; `0` melewati pengiriman terakhir.

Dua hal menentukan apa yang berhasil terkirim:

- **Sinyal.** Nest menjalankan shutdown hook pada `SIGTERM` hanya jika aplikasi memanggil `app.enableShutdownHooks()` saat bootstrap. Tanpanya, deploy atau scale-in langsung menghentikan proses, dan beberapa detik terakhir telemetri akan hilang.
- **Urutan module.** Global module melakukan shutdown dalam urutan terbalik dari urutan impor. Job yang masih berjalan saat shutdown hanya dilaporkan jika `ObserveModule` berada sebelum `BullModule`, dan sebelum module mana pun yang mendaftarkan queue, di dalam `imports` root module Anda.

Di rangkaian pengujian yang menjalankan aplikasi dengan kredensial asli, atur `shutdownFlushTimeout: 0`, agar setiap `app.close()` tidak mengirimkan request pengujian tersebut ke proyek Anda atau menunggu collector yang tidak dapat dijangkau oleh environment pengujian. Pengiriman terakhir memerlukan `@nestjs/observe` 0.3.10 atau yang lebih baru.

#### Instrumentasi otomatis

Semua yang ada di bagian ini direkam tanpa kode apa pun dari Anda; memasang SDK saja sudah cukup. Opsi yang tersedia hanya mempersempit atau menonaktifkannya.

##### Query basis data dan HTTP keluar

Sejak `@nestjs/observe` 0.3.0, query basis data dan request keluar muncul sebagai span tanpa konfigurasi, bersarang di bawah method yang membuatnya. Pemanggilan repository yang lambat menunjukkan pernyataan _mana_ yang sedang ditunggunya.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/sql.webp" alt="A query opened in the waterfall" /></figure>

Basis data diinstrumentasi di tingkat driver alih-alih ORM: `pg`, `mysql2`, `mssql`, dan `mongodb` terdeteksi jika aplikasi Anda sudah bergantung padanya, yang mencakup TypeORM, MikroORM, Drizzle, Mongoose, Knex, Sequelize, dan adapter driver Prisma tanpa menyebut satu pun dari mereka. SQL Server adalah pengecualian: `mssql` adalah yang dijalankan oleh TypeORM dan adapter SQL Server Prisma, tetapi Knex, Sequelize, dan MikroORM berkomunikasi dengan SQL Server langsung melalui `tedious`, yang belum tercakup (begitu pula `mssql/msnodesqlv8`). ORM yang menyertakan salinan driver bersarangnya sendiri (MikroORM dan Mongoose melakukannya setiap kali versi tidak cocok) juga ditangani. Tugas internal driver sendiri (handshake koneksi, autentikasi, ping) tidak direkam. Span query diberi label dengan verb dan tabelnya (`SELECT users`) dan membawa pernyataan dengan **semua literal dihapus** - string, angka, daftar `IN (...)`, dan komentar diganti sebelum span meninggalkan proses, dan bound parameter tidak pernah dibaca sama sekali. Query berulang di bawah satu induk digabung menjadi satu node dengan hitungan, sehingga N+1 terbaca sebagai `SELECT order_items ×47` alih-alih 47 baris.

Klien lain, termasuk Redis dan Kafka, tidak diinstrumentasi di tingkat library. Namun, aplikasi Nest hampir selalu mendaftarkannya sebagai provider - klien `ioredis` dari sebuah factory, `ClientKafka` dari `ClientsModule` - dan SDK merekam setiap pemanggilan method provider: setiap pemanggilan pada klien adalah span di bawah method yang membuatnya, dan pemanggilan yang mengembalikan promise, seperti perintah `ioredis`, diukur waktunya hingga selesai (settled). Klien yang dibuat dan dipanggil di luar dependency injection tidak direkam.

HTTP keluar dibaca dari kanal diagnostik bawaan Node, sehingga `fetch`, `undici`, dan segala sesuatu yang dibangun di atas `node:http` (axios, got, sebagian besar SDK) tercakup tanpa perlu menambal apa pun. Span diberi label `GET api.example.com` dan membawa URL dengan parameter query sensitif yang disamarkan. SDK juga mengirimkan trace id saat ini sebagai `x-request-id`, yang menjadikan [tracing HTTP-to-HTTP](/observability/distributed-tracing#http-ke-http) otomatis. Dengan opsi [`openTelemetry`](/observability/opentelemetry#berjalan-berdampingan-dengan-opentelemetry) aktif, SDK juga mengirimkan W3C `traceparent`: `http.traceContext: false` menonaktifkan header tersebut, dan `propagateTraceId` menentukan ke mana kedua header dikirim.

```typescript
ObserveModule.forRoot({
  // ...
  outgoing: {
    database: true,
    http: {
      ignore: (url) => url.startsWith('https://internal-metrics.'),
      // Only forward the trace id to your own services
      propagateTraceId: (url) => url.includes('.svc.cluster.local'),
    },
  },
});
```

Atur `outgoing: false` untuk menonaktifkan semuanya, atau `database: false` / `http: false` secara terpisah.

> info **Petunjuk** Span ini **tidak ditagih**. Ini adalah detail mengenai span method yang sudah Anda kirim, sehingga tidak dihitung terhadap Observability Events maupun batas rate Anda. Request yang menjalankan sepuluh query berbiaya sama seperti sebelumnya.

##### Pemanggilan model

Sejak `@nestjs/observe` 0.3.20, sebuah `fetch` ke provider model juga mencatat apa yang digunakan oleh panggilan tersebut pada span keluarnya: model, token input, output, dan cached input yang dinyatakan dalam response provider, serta, untuk stream, waktu hingga event pertamanya. OpenAI, Azure OpenAI, Anthropic, Google Gemini dan Vertex AI, Amazon Bedrock, Mistral, Groq, OpenRouter, Together AI, DeepSeek, xAI, Cohere, dan Perplexity dikenali berdasarkan host, sehingga SDK resmi, Vercel AI SDK, dan LangChain semuanya tercakup tanpa perlu disebutkan.

- **Dibaca saat response lewat.** SDK membaca response sesuai kecepatan kode Anda, termasuk stream, dan meneruskannya tanpa perubahan. Stream yang dibatalkan oleh kode Anda juga ikut dibatalkan di provider.
- **Prompt dan completion tidak pernah dikirim.** Hanya model dan jumlah token yang meninggalkan proses.
- **Hanya `fetch`.** Panggilan yang dilakukan melalui `node:http` - axios, atau client default AWS SDK untuk Bedrock - tetap mempertahankan span keluar biasa tanpa informasi model maupun token.

Gateway di depan provider (LiteLLM, Portkey, proxy Anda sendiri) atau model self-hosted dengan API yang kompatibel dengan OpenAI ditambahkan berdasarkan host, dan panggilannya diberi tag dengan provider `custom`. `outgoing: {{ '{' }} llm: false {{ '}' }}` menghentikan pembacaan pemanggilan model sembari tetap mempertahankan span biasanya:

```typescript
ObserveModule.forRoot({
  // ...
  outgoing: {
    llm: { hosts: ['llm-gateway.internal:4000'] },
  },
});
```

Sebuah [aturan produksi](/observability/production-rules) dapat membatasi berapa banyak pemanggilan model yang dilakukan oleh sebuah request.

##### Gateway WebSocket

Pesan yang ditangani oleh `@SubscribeMessage()` dilaporkan sebagai request dengan protokol `ws` dan id operasi `GatewayClass:pattern`, pada adapter platform mana pun. Blok opsi `ws` menerima hook `ignore`, `tags`, `setAttributes`, dan `getUserId` yang sama seperti transport lainnya; masing-masing menerima `{{ '{' }} gateway, pattern, client, data {{ '}' }}`. Koneksi dan pemutusan koneksi bukan merupakan operasi dan tidak dilaporkan.

##### Antrean

`@nestjs/bullmq` dan `@nestjs/bull` yang asli keduanya diinstrumentasi: setiap eksekusi processor dilaporkan sebagai job, beserta waktu tunggu antrean, nomor percobaan, dan hasilnya. Job yang ditambahkan dari dalam operasi yang di-trace mewarisi trace id operasi tersebut - lihat [Distributed tracing](/observability/distributed-tracing#queue-job-bullmq-dan-bull).

##### Metrik runtime dan profiling

```typescript
ObserveModule.forRoot({
  // ...
  runtimeMetrics: true,
  runtimeMetricsInterval: 60000,
});
```

`runtimeMetrics` (default `true`) mengambil sampel memori, CPU, garbage collection, dan latensi event loop pada interval tertentu (`runtimeMetricsInterval`, default `60000` ms) dan mengirimkannya ke **Profiler**. Sampel yang sama juga berfungsi sebagai heartbeat aplikasi: peringatan **Telemetry silence** akan aktif saat sampel berhenti tiba, sehingga memberikan Anda pemantauan uptime yang ringan tanpa probe eksternal.

#### Error dan request yang gagal

Error yang lolos dari controller, resolver, atau job akan ditangkap secara otomatis. Opsi-opsi ini menentukan informasi apa yang disertakan bersamanya: kode sumber di sekitar frame yang gagal, serta header dan body dari request yang gagal.

##### Konteks sumber error

Error yang menjalar keluar dari controller, resolver, job, atau span akan ditangkap secara otomatis. Saat `sourceContext` diaktifkan (default), SDK juga membaca baris kode sumber di sekitar setiap stack frame dalam aplikasi dari error yang tertangkap dan melampirkannya. Ini memungkinkan dashboard menampilkan kode yang gagal di samping stack trace, bahkan untuk kegagalan di produksi pada build yang tidak Anda miliki secara lokal.

```typescript
@@filename(app.module)
export const { ObserveModule, ObserveInstrument } = createObserveModule({
  sourceContext: {
    linesOfContext: 5,
    maxFrames: 5,
    sourceMaps: false,
  },
});
```

Ini adalah opsi dari `createObserveModule()`, bukan `forRoot()`. Atur `sourceContext: false` untuk menonaktifkannya, atau berikan objek untuk menyesuaikan nilai default:

| Opsi             | Tipe      | Default | Deskripsi                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------- | --------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `linesOfContext` | `number`  | `5`     | Jumlah baris yang dibaca di kedua sisi baris frame. |
| `maxFrames`      | `number`  | `5`     | Berapa banyak frame dalam aplikasi, dihitung dari bagian atas stack, yang dilampirkan kode sumbernya. Membatasi ukuran payload pada stack yang dalam. |
| `sourceMaps`     | `boolean` | `false` | Mengembalikan frame yang telah dikompilasi melalui source map sebelum membaca kode sumber. Hanya diperlukan jika proses menjalankan output hasil kompilasi _tanpa_ dukungan source map bawaan Node (`--enable-source-maps` atau `process.setSourceMapsEnabled(true)`); jika itu diaktifkan, frame sudah membawa posisi asli dan opsi ini menjadi mubazir. Membutuhkan parsing map per berkas yang dikompilasi saat pertama kali diakses, lalu di-cache setelahnya. |

> warning **Peringatan** Mengaktifkan opsi ini akan mengirimkan potongan kode sumber aplikasi Anda (biasanya beberapa baris di sekitar error) ke dashboard Anda, tempat potongan tersebut disimpan bersama error. Frame di dalam `node_modules` dan internal Node tidak pernah dibaca, hanya sumber aplikasi. Nonaktifkan jika pengiriman kode sumber apa pun tidak dapat diterima untuk codebase Anda.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/error-with-source.webp" alt="Error card with source context" /></figure>

##### Menangkap request yang gagal dan lambat

Saat request HTTP **gagal**, SDK mencatat daftar izin (allow-list) kecil dan tetap dari header-nya - `user-agent`, `content-type`, `content-length`, `accept`, `host`, `origin`, dan `referer`. Tidak satu pun dari header ini yang mengautentikasi atau mengidentifikasi pemanggil. Jika Anda mengatur `slowerThanMs`, request yang berjalan setidaknya selama itu akan ditangkap dengan cara yang sama, gagal maupun tidak. Request biasa tidak mencatat apa pun. Body request **nonaktif** secara default; aktifkan secara eksplisit jika Anda menginginkannya:

```typescript
ObserveModule.forRoot({
  // ...
  http: {
    capture: {
      headers: ['user-agent', 'x-tenant-id'],
      body: { maxBytes: 4096 }, // default 2048, at most 16384
      slowerThanMs: 2000,
    },
  },
});
```

Semua yang ditangkap melewati [`redaction`](/observability/sdk#log) sebelum meninggalkan proses: kunci sensitif (`password`, `token`, `authorization`, ...) disamarkan berdasarkan nama di dalam body, dan penyebutan header sensitif akan mencatat `[REDACTED]` alih-alih nilainya. `capture: false` tidak mencatat apa pun. Hasil tangkapan ditampilkan pada halaman detail request sebagai kartu **Request**.

#### Log dan korelasi trace

Setiap eksekusi mendapatkan trace id. Opsi-opsi ini menentukan bagaimana baris log Anda terhubung dengannya: diteruskan ke dashboard, atau hanya diberi penanda id sehingga stack log Anda sendiri dapat menautkannya ke trace.

##### Log

```typescript
ObserveModule.forRoot({
  // ...
  forwardLogs: true,
  redaction: {
    enabled: true,
    keys: ['internalToken'],
    patterns: [/acct_[a-z0-9]{16}/gi],
  },
});
```

`forwardLogs` (default `false`) mengirimkan baris log aplikasi Anda (apa pun yang ditulis melalui `Logger` Nest) ke dashboard, dikorelasikan dengan trace yang aktif saat setiap baris ditulis. Pada halaman eksekusi, setiap baris ditempatkan pada garis waktu trace di samping span yang sedang berjalan saat baris tersebut ditulis. Penerusan log tersedia pada paket Pro ke atas.

Meneruskan log berarti memindahkannya ke infrastruktur yang tidak Anda kendalikan, sehingga redaksi aktif secara default. Redaksi yang sama juga membersihkan pesan dan stack dari setiap error yang tertangkap serta data request yang tertangkap, baik `forwardLogs` aktif maupun tidak:

| Field `redaction`    | Tipe       | Default        | Deskripsi                                                                                                                                                                                                                                                                |
| -------------------- | ---------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`            | `boolean`  | `true`         | Menentukan apakah pembersihan dilakukan sama sekali. |
| `useDefaultPatterns` | `boolean`  | `true`         | Menerapkan pola bawaan: bearer token, JWT, AWS key id, private key PEM, kata sandi di dalam URL (`scheme://user:password@host`), rahasia `key=value`, dan nomor kartu yang valid menurut algoritma Luhn. Nonaktifkan hanya jika Anda menggantinya seluruhnya dengan `patterns` Anda sendiri; tidak ada skenario yang didukung untuk meneruskan log tanpa redaksi. |
| `patterns`           | `RegExp[]` | -              | Pola tambahan untuk disamarkan, bagi rahasia dengan format yang hanya diketahui oleh codebase Anda (awalan token internal, pengidentifikasi pelanggan). Selalu diterapkan seolah-olah bersifat global, sehingga kecocokan tidak pernah terbatas pada kemunculan pertama dalam satu baris. |
| `keys`               | `string[]` | -              | Kunci tambahan yang nilainya langsung disamarkan (dalam atribut log, header dan body yang tertangkap, serta query string URL), sebagai tambahan dari daftar bawaan. Dibandingkan tanpa membedakan huruf besar/kecil serta mengabaikan `-`/`_`, sehingga `apiKey`, `api_key`, dan `API-KEY` dianggap satu entri. |
| `replacement`        | `string`   | `'[REDACTED]'` | Teks pengganti untuk apa pun yang cocok. |

> info **Petunjuk** Bahkan saat `forwardLogs` nonaktif, SDK memperluas `ConsoleLogger` sehingga setiap baris yang ditulis di dalam eksekusi yang di-trace membawa trace id-nya (`attachTraceIdToLogs`, lihat [Korelasi trace](#korelasi-trace)). Hal ini memungkinkan Anda mengorelasikan agregator log Anda sendiri dengan trace di dashboard tanpa mengirimkan konten log ke mana pun.

##### Korelasi trace

Ini juga merupakan opsi dari `createObserveModule()`. Opsi-opsi ini menentukan bagaimana request mendapatkan trace id dan bagaimana id tersebut muncul di log Anda sendiri:

```typescript
@@filename(app.module)
import { randomUUID } from 'node:crypto';

export const { ObserveModule, ObserveInstrument } = createObserveModule({
  traceIdKey: 'traceId',
  traceIdGenerator: (req: any) => req.headers['x-request-id'] ?? randomUUID(),
  attachTraceIdToLogs: true,
});
```

| Opsi | Tipe | Default | Deskripsi |
| ---- | ---- | ------- | --------- |
| `traceIdKey` | `string` | `'traceId'` | Key yang digunakan untuk menyimpan trace id di konteks request, untuk diambil kembali nanti melalui `TracerService`. |
| `traceIdGenerator` | `(req: unknown) => string` | Mengadopsi `x-request-id` yang berformat valid (header HTTP, atau metadata paket microservice) jika ada, atau membuat UUID v7 | Menghasilkan trace id per request. Dipanggil dengan objek request untuk HTTP; untuk protokol lain, fungsi ini menerima konteks transport. |
| `attachTraceIdToLogs` | `boolean` | `true` | Memperkaya `ConsoleLogger` agar menyertakan trace id dalam pesan log, sehingga log dapat dikorelasikan dengan trace bahkan tanpa `forwardLogs`. Dalam format teks default, id berada di akhir baris, setelah pesan (`   Trace ID: <id>`); dengan [pencatatan log JSON](/application/logger#json-logging), id tersebut berupa field `traceId`. Baris yang ditulis di luar eksekusi yang di-trace tidak berubah. |

Karena generator default mengadopsi `x-request-id` yang masuk, rangkaian layanan HTTP sudah berbagi satu trace tanpa konfigurasi tambahan. Layanan yang diinstrumentasi dengan OpenTelemetry meneruskan trace tersebut melalui `traceparent`, yang dibaca dan dikirim oleh opsi `openTelemetry` pada `forRoot()` - lihat [Menjalankan berdampingan dengan OpenTelemetry](/observability/opentelemetry#berjalan-berdampingan-dengan-opentelemetry). Hal yang sama berlaku untuk transport microservice: TCP dan Redis pada `@nestjs/microservices` 12.0.4 atau lebih baru, serta NATS, Kafka, RabbitMQ, MQTT 5, dan gRPC pada 12.3.3 atau lebih baru. Propagasi pada versi yang lebih lama dan GraphQL hanya memerlukan beberapa baris - lihat [Distributed tracing](/observability/distributed-tracing).

#### Menentukan apa yang dicatat

Opsi-opsi ini memperkaya apa yang dicatat oleh SDK (untuk siapa suatu request, apa yang terkait dengannya) dan menyaring apa yang tidak Anda butuhkan.

##### Mengaitkan pengguna dengan telemetri

`getUserId` membaca request yang masuk dan mengembalikan pengenal apa pun yang digunakan sistem Anda untuk seseorang: user id, account id, atau id dalam cakupan tenant. Atur sekali dan tampilan **Users** akan terisi secara otomatis:

```typescript
ObserveModule.forRoot({
  // ...
  http: {
    getUserId: (req) => req.user?.id ?? 'anonymous',
  },
});
```

Opsi yang sama juga tersedia pada `rpc` (menerima transport id dan `BaseRpcContext`), `grpc` (menerima objek call), `graphql` (menerima konteks GraphQL, untuk operasi tanpa request HTTP yang melingkupinya), dan `ws` (menerima pesan gateway), di mana masing-masing membaca konteks transport-nya sendiri alih-alih request HTTP. Melaporkan pengenal pengguna bersifat opsional: lalu lintas tanpa pengenal tetap muncul di semua tempat kecuali tampilan per pengguna. Dasbor memperlakukan pengenal tersebut sebagai string buram (opaque) dan tidak pernah mencoba menerjemahkannya menjadi nama atau email, jadi utamakan id internal yang buram daripada apa pun yang dapat mengidentifikasi seseorang secara pribadi.

##### Tag dan atribut kustom

`http`, `rpc`, `grpc`, `graphql`, dan `jobs` masing-masing menerima dua opsi yang sama untuk melampirkan data Anda sendiri ke setiap request yang dicakupnya:

| Opsi | Penerapan | Deskripsi |
| ---- | --------- | --------- |
| `tags` | `Record<string, string>` statis yang sama ke setiap request | Dikirim ke Observe. Untuk konstanta yang tidak berubah per panggilan, misalnya `project`, `env`, `region`. |
| `setAttributes` | Fungsi dari request/call/job yang mengembalikan pasangan key-value | Disimpan di aplikasi Anda. Untuk konteks per panggilan yang dibaca kode Anda nanti, misalnya tenant id atau feature flag. |

```typescript
ObserveModule.forRoot({
  // ...
  http: {
    tags: { project: 'cats-app', env: process.env.NODE_ENV ?? 'development' },
    setAttributes: (req) => ({ tenantId: req.headers['x-tenant-id'] }),
  },
  jobs: {
    setAttributes: (job) => ({ queueName: job.queueName, jobName: job.name }),
  },
});
```

`tags` muncul sebagai tag pada request atau job yang dihasilkan, serta dapat dicari dan dilihat di halaman detailnya.

Nilai `setAttributes` **tidak dikirim ke Observe** dan tidak muncul di dasbor. Saat setiap panggilan dimulai, nilai tersebut ditulis ke [atribut dalam cakupan request](/observability/manual-instrumentation#atribut-dengan-cakupan-request)-nya, sama seperti memanggil `setAttribute()` sendiri untuk setiap key, sehingga kode mana pun yang menangani panggilan tersebut dapat membacanya dengan `getAttribute()`. Fungsi ini menerima apa pun yang dimiliki oleh transport: request untuk `http`, transport id dan `BaseRpcContext` untuk `rpc`, objek call untuk `grpc`, resolve info dan konteks GraphQL untuk `graphql`, serta `{{ '{' }} queueName, name, id {{ '}' }}` untuk `jobs`.

Key yang bernama sama dengan `traceIdKey`, atau seperti salah satu key berawalan `#` milik SDK sendiri, akan diabaikan disertai peringatan, sehingga request tidak dapat memilih trace id-nya sendiri.

Untuk melihat nilai per panggilan di dasbor, tambahkan sebagai tag pada span menggunakan `TracerService` (lihat [Instrumentasi manual](/observability/manual-instrumentation)):

```typescript
const span = await this.tracerService.activeSpan();
span.addTags({ tenantId: String(this.tracerService.getAttribute('tenantId')) });
```

> info **Petunjuk** Server GraphQL biasanya merupakan endpoint HTTP, sehingga request-nya sudah tunduk pada opsi `http`: `http.ignore` membuang request sebelum lapisan GraphQL melihatnya, dan `http.getUserId` menyediakan pengguna untuk query melalui HTTP. Blok `graphql` mengatur apa yang terjadi _di dalam_ request yang telah diloloskan, per operasi bukan per resolver, dan `graphql.getUserId` hanya digunakan untuk operasi yang belum berada di dalam trace HTTP, seperti subscription melalui WebSocket.

##### Mengabaikan operasi yang tidak perlu

Setiap blok transport masuk (`http`, `rpc`, `grpc`, `graphql`, dan `ws`) memiliki opsi `ignore` yang melewati instrumentasi sepenuhnya untuk panggilan yang cocok, seperti endpoint health check, probe internal, atau apa pun yang tidak perlu di-trace:

```typescript
ObserveModule.forRoot({
  // ...
  http: {
    ignore: ['/health', { method: 'GET', path: /^\/internal\// }],
  },
  rpc: {
    ignore: (transportId, ctx) =>
      ctx instanceof TcpContext && ctx.getPattern() === 'ping',
  },
  grpc: {
    ignore: (call) => call.path.endsWith('/Health/Check'),
  },
  graphql: {
    ignore: (info) => info.fieldName === 'healthcheck',
  },
});
```

`http.ignore` menerima array berisi path, pasangan `{{ '{' }} method, path {{ '}' }}` (`path` dapat berupa string atau `RegExp`), dan `RegExp` biasa atau satu fungsi predikat terhadap request. `rpc.ignore`, `grpc.ignore`, dan `graphql.ignore` adalah predikat terhadap konteks transport-nya sendiri (masing-masing transport id `@nestjs/microservices` dan `BaseRpcContext`, objek call gRPC, serta resolve info GraphQL). Mencocokkan nama field GraphQL akan melewati seluruh operasi yang dipimpin oleh field tersebut, bukan hanya field itu saja: sebuah operasi diukur secara menyeluruh (end to end), jadi operasi tersebut di-trace atau tidak sama sekali.

`ignore` menghentikan pembuatan telemetri sama sekali. Filter drop kontrol biaya pada dasbor adalah alat yang berbeda: filter tersebut membuang event yang sudah dibuat saat proses ingestion untuk mengurangi volume yang ditagihkan. Gunakan `ignore` saat Anda tidak ingin suatu trace ada, dan filter drop saat Anda ingin menyesuaikan biaya pada data yang sudah dihasilkan oleh SDK.

`http` juga menerima `queryParamsObfuscateRegex`, sebuah `RegExp` yang menyamarkan nilai query string sensitif sebelum dikirim. Opsi ini diterapkan di atas redaksi bawaan, yang selalu menyamarkan parameter sensitif yang umum (`token`, `password`, `code`, `signature`, dan sebagainya).

##### Sampling dan batching trace

```typescript
ObserveModule.forRoot({
  // ...
  tracesSampleRate: 0.25,
  maxTracesPerBatch: 1000,
  flushInterval: 5000,
});
```

| Opsi | Tipe | Default | Deskripsi |
| ---- | ---- | ------- | --------- |
| `tracesSampleRate` | `number \| ((protocol: 'http' \| 'rpc' \| 'grpc' \| 'graphql' \| 'ws', attributes) => boolean)` | `1.0` | Persentase trace yang dikirim, atau predikat untuk keputusan per trace. `0` dianggap tidak diatur dan mengirim semuanya; teruskan `() => false` untuk tidak mengirim satu pun. `1.0` mengirim semuanya; `0.1` mengirim 10%. |
| `maxTracesPerBatch` | `number` | `1000` | Membatasi berapa banyak trace yang keluar per batch, untuk membatasi volume pada aplikasi dengan lalu lintas tinggi. |
| `flushInterval` | `number` (ms) | `5000` | Seberapa sering SDK mengelompokkan dalam batch dan mengirim trace yang terkumpul. |

Telemetri di-buffer dalam proses dan dikirim sesuai interval flush, bukan secara langsung bersama setiap request. Sampling di sini menentukan apa yang _dihasilkan_ oleh SDK. Kontrol biaya per proyek pada dasbor (sampling span, batas laju, filter drop) bekerja pada data yang sudah dikirim, dan Anda dapat mengubahnya tanpa melakukan deploy ulang.

#### Mendeklarasikan objektif di dalam kode

`@Objective()` menyatakan apa yang dijanjikan oleh sebuah route di samping handler yang harus memenuhinya, dan Observe mengubah setiap janji tersebut menjadi [SLO](/observability/dashboard#slo). Objektif tersebut ditulis, ditinjau, dan diberi versi bersama route yang dicakupnya dalam perubahan yang sama:

```typescript
import { Objective } from '@nestjs/observe';

@Controller('orders')
export class OrdersController {
  @Post()
  @Objective({ availability: 99.9, latency: { underMs: 300, target: 99 } })
  create(@Body() dto: CreateOrderDto) {
    return this.ordersService.create(dto);
  }
}
```

| Opsi | Apa yang dijanjikan |
| ---- | ------------------- |
| `availability` | Persentase request ini tidak gagal karena error yang tidak tertangani - `99.9` untuk three nines. |
| `latency` | `{{ '{' }} underMs, target {{ '}' }}`: `target` persen request selesai dalam waktu kurang dari `underMs` milidetik. |
| `windowDays` | Rentang waktu bergulir yang menjadi dasar penilaian: 7, 14, 28 (default), atau 30 hari. |
| `name` | Nama yang ditampilkan di dasbor, menggantikan nama route dan janjinya. |

Target berkisar dari 90 hingga 99.999, dan sebuah handler dapat membawa hingga sepuluh `@Objective()`; nilai apa pun di luar batas tersebut akan dicatat di log dan diabaikan saat aplikasi dimulai. Setiap janji menjadi SLO tersendiri, dengan cakupan pada aplikasi dan route yang dilayani handler tersebut, dan akan muncul setelah route menerima lalu lintas. Sejak saat itu kode yang memilikinya: ubah target, rentang waktu, atau nama lalu deploy, dan SLO yang sama akan diperbarui. Dasbor menandai SLO yang dideklarasikan **in code** dan tidak mengeditnya, serta menghapusnya di sana tidak akan bertahan selama decorator masih ada, karena SDK menyatakan ulang objektif setiap route setiap jam. Untuk menghentikannya, hapus decorator tersebut, lalu hapus SLO-nya. SLO memerlukan paket yang menyertakannya (Scale atau Enterprise); pada paket lain, deklarasi tetap dikirim dan diabaikan.

#### Referensi konfigurasi lengkap

Sekilas tentang semua opsi. Opsi yang tercantum di bawah `createObserveModule()` harus ditetapkan di sana; selebihnya masuk ke `forRoot()`/`forRootAsync()`.

| Di mana                 | Opsi                                  | Tujuan                                                                    |
| ----------------------- | ------------------------------------- | ------------------------------------------------------------------------- |
| `createObserveModule()` | `sourceContext`                       | Lampirkan baris sumber ke error stack frame                               |
| `createObserveModule()` | `traceIdKey`                          | Kunci konteks tempat id trace disimpan                                    |
| `createObserveModule()` | `traceIdGenerator`                    | Cara setiap request memperoleh id trace-nya                               |
| `createObserveModule()` | `attachTraceIdToLogs`                 | Tambahkan id trace ke output `ConsoleLogger`                              |
| `createObserveModule()` | `skipInstrumentation`                 | Predikat yang mengecualikan instance provider dari instrumentasi          |
| `forRoot()`             | `appKey`, `appSecret`                 | Pasangan API key proyek (atau `OBSERVE_APP_KEY`, `OBSERVE_APP_SECRET`)    |
| `forRoot()`             | `endpoint`                            | URL dasar collector (atau `OBSERVE_ENDPOINT`)                             |
| `forRoot()`             | `enabled`                             | `false` tidak merekam dan tidak mengirim apa pun, untuk pengembangan dan CI |
| `forRoot()`             | `serviceId`, `serviceVersion`         | Identitas aplikasi dan rilis (rilis disimpulkan jika tidak ditetapkan)    |
| `forRoot()`             | `http`, `rpc`, `grpc`, `graphql`      | `tags`, `setAttributes`, `getUserId`, `ignore` per transport              |
| `forRoot()`             | `jobs`                                | `tags` dan `setAttributes` untuk queue dan scheduled job                  |
| `forRoot()`             | `http.queryParamsObfuscateRegex`      | Samarkan nilai query string yang sensitif                                 |
| `forRoot()`             | `http.capture`                        | Header (dan opsional body) yang direkam untuk request yang gagal dan lambat |
| `forRoot()`             | `outgoing`                            | Span query database dan HTTP keluar; `outgoing.llm` untuk panggilan model |
| `forRoot()`             | `openTelemetry`                       | W3C `traceparent` masuk dan keluar, berdampingan dengan SDK OpenTelemetry |
| `forRoot()`             | `otlp`                                | Ekspor span melalui OTLP ke backend OpenTelemetry Anda                    |
| `forRoot()`             | `ws`                                  | `tags`, `setAttributes`, `getUserId`, `ignore` untuk gateway WebSocket    |
| `forRoot()`             | `runtimeMetrics`, `runtimeMetricsInterval` | Sampel profiler dan heartbeat                                        |
| `forRoot()`             | `forwardLogs`, `redaction`            | Streaming dan penyaringan log                                             |
| `forRoot()`             | `tracesSampleRate`                    | Fraksi (atau predikat) trace yang akan dikirim                            |
| `forRoot()`             | `maxTracesPerBatch`, `flushInterval`  | Pengelompokan batch                                                       |
| `forRoot()`             | `spanCollapse`                        | Gabungkan span sibling yang berulang (ambang default `20`, simpan `3` yang paling lambat) |
| `forRoot()`             | `shutdownFlushTimeout`                | Lama waktu penutupan aplikasi menunggu pengiriman terakhir (default `2000` ms) |
| `forRoot()`             | `debug`                               | Diagnostik SDK                                                            |

#### Langkah selanjutnya

- [Instrumentasi manual](/observability/manual-instrumentation) - tambahkan span Anda sendiri, tangkap error yang ditangani, lampirkan atribut berlingkup request, dan laporkan metrik kustom.
- [Distributed tracing](/observability/distributed-tracing) - pertahankan satu trace di seluruh HTTP, gRPC, transport microservice, dan GraphQL.
- [Dashboard](/observability/dashboard) - apa yang muncul setelah SDK berjalan, dan bagaimana setiap tampilan saling terkait.
