### Antrean

Antrean (queue) adalah pola desain yang membantu Anda menangani tantangan penskalaan dan performa aplikasi yang umum. Beberapa contoh masalah yang dapat dibantu oleh antrean adalah:

- Meratakan lonjakan pemrosesan. Misalnya, jika pengguna dapat memicu tugas yang membutuhkan banyak sumber daya pada waktu yang tidak menentu, Anda dapat menambahkan tugas tersebut ke dalam antrean alih-alih menjalankannya secara sinkron. Proses worker kemudian menarik tugas dari antrean secara terkendali. Seiring berkembangnya aplikasi, Anda dapat menambahkan consumer antrean untuk meningkatkan skala penanganan tugas back-end.
- Memecah tugas monolitik yang berpotensi memblokir event loop Node.js. Misalnya, jika request pengguna memerlukan pekerjaan intensif CPU seperti transcoding audio, Anda dapat mendelegasikan tugas ini ke proses lain sehingga proses yang berhadapan langsung dengan pengguna tetap responsif.
- Menyediakan saluran komunikasi yang andal antar layanan. Misalnya, Anda dapat mengantrekan tugas (job) di satu proses atau layanan dan mengonsumsinya di proses atau layanan lain. Dengan mendengarkan event status, proses atau layanan mana pun dapat diberi tahu tentang penyelesaian, error, atau perubahan state lainnya dalam lifecycle job. Ketika producer atau consumer antrean mengalami kegagalan, state mereka tetap terjaga, dan penanganan tugas dapat dilanjutkan secara otomatis saat node dimulai ulang.

Nest menyediakan package `@nestjs/bullmq` untuk integrasi BullMQ dan package `@nestjs/bull` untuk integrasi Bull. Kedua package membungkus library masing-masing, yang dikembangkan oleh tim yang sama. Bull berada dalam mode pemeliharaan (tim hanya memperbaiki bug), sedangkan BullMQ dikembangkan secara aktif dan menawarkan implementasi TypeScript modern dengan serangkaian fitur yang berbeda. Jika Bull memenuhi kebutuhan Anda, Bull tetap menjadi pilihan yang andal dan teruji.

Baik BullMQ maupun Bull menggunakan [Redis](https://redis.io/) untuk menyimpan data job secara persisten, sehingga Anda memerlukan instance Redis yang sedang berjalan. Karena didukung oleh Redis, arsitektur antrean Anda dapat sepenuhnya terdistribusi dan independen terhadap platform. Misalnya, Anda dapat menjalankan beberapa <a href="application/queues#producers">producer</a>, <a href="application/queues#consumers">consumer</a>, dan <a href="application/queues#event-listeners">listener</a> antrean di Nest pada satu atau lebih node, serta producer, consumer, dan listener lain di platform Node.js lain pada node jaringan yang berbeda.

> info **Petunjuk** Untuk melihat contoh antrean yang mengirim email dalam aplikasi lengkap, lengkap dengan percobaan ulang dan tanpa pengiriman ganda, ikuti [Kirim email dan jalankan background job di Node.js](/tutorials/background-jobs).

Bab ini membahas package `@nestjs/bullmq` dan `@nestjs/bull`. Untuk latar belakang dan detail implementasi lebih lanjut, lihat [dokumentasi BullMQ](https://docs.bullmq.io/) dan [referensi Bull](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md).

#### Instalasi BullMQ

Untuk mulai menggunakan BullMQ, pasang dependensi yang diperlukan.

```bash
$ npm install --save @nestjs/bullmq bullmq ioredis
```

Setelah proses instalasi selesai, impor `BullModule` ke dalam `AppModule` root.

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';

@Module({
  imports: [
    BullModule.forRoot({
      connection: {
        host: 'localhost',
        port: 6379,
      },
    }),
  ],
})
export class AppModule {}
```

Method `forRoot()` mendaftarkan objek konfigurasi `bullmq` yang digunakan oleh semua antrean yang terdaftar dalam aplikasi (kecuali ditentukan lain). Berikut adalah beberapa property konfigurasi:

- `connection: ConnectionOptions` - Opsi untuk mengonfigurasi koneksi Redis. Lihat [Connections](https://docs.bullmq.io/guide/connections) untuk informasi lebih lanjut.
- `backendFactory: BullMQBackendFactory` - Fungsi factory untuk backend yang dapat diganti-ganti (misalnya, PostgreSQL). Lihat [Backend pluggable](/application/queues#backend-pluggable-postgresql) untuk informasi lebih lanjut.
- `prefix: string` - Prefix untuk semua key antrean (default-nya adalah `bull`).
- `defaultJobOptions: DefaultJobOptions` - Pengaturan default untuk job baru. Lihat [DefaultJobOptions](https://docs.bullmq.io/api/interfaces/v6.DefaultJobOptions.html) untuk informasi lebih lanjut. Pengaturan ini tidak berlaku untuk job yang ditambahkan melalui `FlowProducer`; lihat [bullmq#1034](https://github.com/taskforcesh/bullmq/issues/1034) untuk penjelasannya.
- `defaultWorkerOptions: Omit<WorkerOptions, 'connection'>` - Pengaturan default untuk setiap worker, seperti `lockDuration` atau `drainDelay`. `connection` tidak dapat diatur di sini, karena worker mewarisinya dari antrean. Lihat [Opsi worker](/application/queues#opsi-worker) untuk informasi lebih lanjut.
- `settings: AdvancedRepeatOptions` - Pengaturan lanjutan untuk job yang dapat diulang. Pengaturan ini biasanya tidak perlu diubah. Lihat [AdvancedRepeatOptions](https://docs.bullmq.io/api/interfaces/v6.AdvancedRepeatOptions.html) untuk informasi lebih lanjut.
- `extraOptions` - Opsi tambahan untuk inisialisasi module. Lihat [Registrasi manual](/application/queues#registrasi-manual).

Semua opsi bersifat opsional. Selain `extraOptions` dan `defaultWorkerOptions`, opsi-opsi tersebut diteruskan langsung ke konstruktor `Queue` BullMQ. Lihat [referensi API QueueOptions](https://docs.bullmq.io/api/interfaces/v6.QueueOptions.html) untuk daftar lengkapnya.

Untuk mendaftarkan antrean, impor dynamic module `BullModule.registerQueue()`, sebagai berikut:

```typescript
BullModule.registerQueue({
  name: 'audio',
});
```

> info **Petunjuk** Buat beberapa antrean dengan meneruskan beberapa objek konfigurasi (sebagai argumen terpisah) ke method `registerQueue()`.

Method `registerQueue()` membuat instance dan/atau mendaftarkan antrean. Antrean dibagikan di seluruh module dan proses yang terhubung ke database Redis yang sama dengan kredensial yang sama. Setiap antrean diidentifikasi oleh property `name` miliknya. Nama antrean berfungsi baik sebagai token injeksi (untuk menyuntikkan antrean ke dalam controller dan provider) maupun sebagai argumen bagi decorator yang mengaitkan class consumer dan listener dengan antrean.

Anda juga dapat menimpa beberapa opsi yang telah dikonfigurasi sebelumnya untuk antrean tertentu, sebagai berikut:

```typescript
BullModule.registerQueue({
  name: 'audio',
  connection: {
    port: 6380,
  },
});
```

BullMQ juga mendukung hubungan induk-anak (parent-child) antar job. Hal ini memungkinkan terjadinya flow, di mana job menjadi node dari struktur pohon dengan kedalaman bebas. Lihat [Flows](https://docs.bullmq.io/guide/flows) di dokumentasi BullMQ untuk mempelajari lebih lanjut.

Untuk mendaftarkan flow producer, gunakan method `registerFlowProducer()`:

```typescript
BullModule.registerFlowProducer({
  name: 'flowProducerName',
});
```

Karena job disimpan secara persisten di Redis, setiap kali antrean bernama diinstansiasi (misalnya, saat aplikasi dimulai atau dimulai ulang), antrean tersebut mencoba memproses job lama yang tersisa dari sesi sebelumnya yang belum selesai.

Setiap antrean dapat memiliki satu atau banyak producer, consumer, dan listener. Consumer mengambil job dari antrean dalam urutan tertentu: FIFO (default), LIFO, atau berdasarkan prioritas. Bagian <a href="application/queues#job-options">opsi job</a> menjelaskan cara mengontrol urutan pemrosesan.

<app-banner-enterprise></app-banner-enterprise>

#### Konfigurasi bernama

Jika antrean Anda terhubung ke beberapa instance Redis, Anda dapat menggunakan teknik yang disebut **konfigurasi bernama**. Fitur ini memungkinkan Anda mendaftarkan beberapa konfigurasi di bawah key tertentu, yang kemudian dapat Anda rujuk dalam opsi antrean.

Misalnya, dengan asumsi Anda memiliki instance Redis tambahan (selain instance default) yang digunakan oleh beberapa antrean di aplikasi Anda, Anda dapat mendaftarkan konfigurasinya sebagai berikut:

```typescript
BullModule.forRoot('alternative-config', {
  connection: {
    port: 6381,
  },
});
```

Pada contoh di atas, `'alternative-config'` adalah key konfigurasi (dapat berupa string apa saja).

Sekarang Anda dapat merujuk ke konfigurasi ini dalam objek opsi `registerQueue()`:

```typescript
BullModule.registerQueue({
  configKey: 'alternative-config',
  name: 'video',
});
```

#### Backend pluggable (PostgreSQL)

BullMQ mendukung backend penyimpanan pluggable (seperti PostgreSQL) melalui factory backend kustom. Backend PostgreSQL memerlukan package `pg` (`npm install --save pg`) sebagai pengganti `ioredis`. Anda dapat mengonfigurasi `backendFactory` secara global di `BullModule.forRoot()` atau per antrean di `BullModule.registerQueue()`.

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { createPostgresBackend } from 'bullmq';

@Module({
  imports: [
    BullModule.forRoot({
      backendFactory: createPostgresBackend,
      connection: {
        host: 'localhost',
        port: 5432,
        user: 'postgres',
        password: 'password',
        database: 'mydb',
        migrate: true,
      },
    }),
  ],
})
export class AppModule {}
```

`migrate: true` membuat tabel-tabel BullMQ saat startup, dalam schema `bullmq` tersendiri. Tanpa opsi ini, aplikasi akan gagal pada database yang belum memiliki tabel tersebut.

`backendFactory` yang telah dikonfigurasi secara otomatis disebarkan ke seluruh komponen BullMQ yang mendasarinya (`Queue`, `Worker`, `QueueEvents`, dan `FlowProducer`), termasuk worker host `@Processor()` dan `@QueueEventsListener()`.

#### Producer

Producer job menambahkan job ke dalam antrean. Producer biasanya berupa service aplikasi ([provider](/providers) Nest). Untuk menambahkan job ke dalam antrean, suntikkan antrean tersebut terlebih dahulu ke dalam service:

```typescript
import { Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';

@Injectable()
export class AudioService {
  constructor(@InjectQueue('audio') private audioQueue: Queue) {}
}
```

> info **Petunjuk** Decorator `@InjectQueue()` mengidentifikasi antrean berdasarkan namanya, sebagaimana diberikan pada pemanggilan method `registerQueue()` (misalnya, `'audio'`).

Sekarang, tambahkan job dengan memanggil method `add()` milik antrean, lalu teruskan nama job dan objek data yang ditentukan pengguna. Data job harus dapat diserialisasi, karena job disimpan di Redis. Bentuk datanya bebas; gunakan untuk merepresentasikan semantik job Anda. Nama tersebut memungkinkan <a href="application/queues#consumers">consumer</a> membedakan berbagai jenis job.

```typescript
const job = await this.audioQueue.add('transcode', {
  foo: 'bar',
});
```

#### Opsi job

Job dapat memiliki opsi tambahan yang terkait dengannya. Teruskan objek opsi sebagai argumen ketiga dari method `Queue.add()`, setelah data job. Beberapa opsi job tersebut adalah:

- `priority`: `number` - Nilai prioritas, dari 0 hingga 2.097.151. `0` (default) berarti tidak ada prioritas eksplisit; job tanpa prioritas diproses sebelum job berprioritas, dan di antara job berprioritas, angka yang lebih kecil diproses terlebih dahulu. Penggunaan prioritas sedikit berdampak pada performa, jadi gunakan hanya jika diperlukan.
- `delay`: `number` - Waktu (dalam milidetik) untuk menunggu hingga job ini dapat diproses. Untuk penundaan yang akurat, jam pada worker dan producer harus disinkronkan.
- `attempts`: `number` - Jumlah total percobaan untuk menjalankan job hingga selesai (default-nya adalah 1).
- `backoff`: `number | BackoffOptions` - Pengaturan backoff untuk percobaan ulang otomatis jika job gagal. Lihat [BackoffOptions](https://docs.bullmq.io/api/interfaces/v6.BackoffOptions.html).
- `lifo`: `boolean` - Jika `true`, menambahkan job ke ujung kanan antrean alih-alih ujung kiri (default `false`).
- `jobId`: `string` - Menimpa ID job. Secara default, ID job berupa bilangan bulat unik. Jika Anda menggunakan opsi ini, Anda bertanggung jawab memastikan ID tersebut unik. Job dengan ID yang sudah ada tidak akan ditambahkan.
- `removeOnComplete`: `boolean | number | KeepJobs` - Jika `true`, menghapus job saat berhasil diselesaikan. Angka menentukan berapa banyak job yang disimpan, dan objek `KeepJobs` menentukan usia maksimum dan/atau jumlah maksimum. Secara default, job tetap disimpan di set completed.
- `removeOnFail`: `boolean | number | KeepJobs` - Jika `true`, menghapus job saat gagal setelah semua percobaan. Angka atau objek `KeepJobs` bekerja sama seperti pada `removeOnComplete`. Secara default, job tetap disimpan di set failed.
- `stackTraceLimit`: `number` - Membatasi jumlah baris stack trace yang dicatat untuk job yang gagal.

> info **Petunjuk** BullMQ tidak lagi menerima opsi `repeat` di `Queue.add()`. Untuk menjalankan job secara berulang (misalnya, dengan pola cron), buat job scheduler dengan method `Queue#upsertJobScheduler()`. Lihat [Job Schedulers](https://docs.bullmq.io/guide/job-schedulers) di dokumentasi BullMQ.

Berikut adalah beberapa contoh penyesuaian job menggunakan opsi job.

Untuk menunda dimulainya job, gunakan property `delay`.

```typescript
const job = await this.audioQueue.add(
  'transcode',
  {
    foo: 'bar',
  },
  { delay: 3000 }, // 3 seconds delayed
);
```

Untuk menambahkan job ke ujung kanan antrean (yaitu, memprosesnya sebagai **LIFO**, Last In First Out), atur property `lifo` menjadi `true`.

```typescript
const job = await this.audioQueue.add(
  'transcode',
  {
    foo: 'bar',
  },
  { lifo: true },
);
```

Untuk memprioritaskan job, gunakan property `priority`.

```typescript
const job = await this.audioQueue.add(
  'transcode',
  {
    foo: 'bar',
  },
  { priority: 2 },
);
```

Untuk daftar lengkap opsi, lihat referensi API [JobsOptions](https://docs.bullmq.io/api/types/v6.JobsOptions.html) dan [BaseJobOptions](https://docs.bullmq.io/api/interfaces/v6.BaseJobOptions.html).

#### Consumer

Consumer adalah sebuah **class** yang mendefinisikan method untuk memproses job yang ditambahkan ke queue, mendengarkan event pada queue, atau keduanya. Deklarasikan class consumer menggunakan decorator `@Processor()` sebagai berikut:

```typescript
import { Processor } from '@nestjs/bullmq';

@Processor('audio')
export class AudioConsumer {}
```

> info **Petunjuk** Consumer harus didaftarkan sebagai `providers` agar package `@nestjs/bullmq` dapat mengenalinya.

Argumen string pada decorator (misalnya, `'audio'`) adalah nama queue yang diasosiasikan dengan class tersebut. Class consumer harus meng-extend `WorkerHost` dan mengimplementasikan method `process()` miliknya:

```typescript
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';

@Processor('audio')
export class AudioConsumer extends WorkerHost {
  async process(job: Job<any, any, string>): Promise<any> {
    let progress = 0;
    for (let i = 0; i < 100; i++) {
      await doSomething(job.data);
      progress += 1;
      await job.updateProgress(progress);
    }
    return {};
  }
}
```

Method `process()` dipanggil setiap kali worker sedang idle dan terdapat job yang perlu diproses di dalam queue. Method ini menerima objek `job` sebagai satu-satunya argumen. Nilai yang dikembalikannya disimpan di dalam objek job dan dapat diakses kemudian, misalnya pada listener untuk event `completed`.

Objek `Job` memiliki beberapa method yang memungkinkan Anda berinteraksi dengan state-nya. Sebagai contoh, kode di atas menggunakan method `updateProgress()` untuk memperbarui progres job. Lihat [referensi API Job](https://docs.bullmq.io/api/classes/v6.Job.html) untuk daftar lengkapnya.

Di Bull, Anda dapat menentukan bahwa sebuah method handler job **hanya** menangani job dengan tipe tertentu (job dengan `name` spesifik) dengan meneruskan `name` tersebut ke decorator `@Process()`, seperti yang ditunjukkan di bawah ini.

> warning **Peringatan** Hal ini tidak berlaku pada BullMQ. Baca terus untuk mengetahui pendekatan BullMQ.

```typescript
@Process('transcode')
async transcode(job: Job<unknown>) { ... }
```

BullMQ tidak mendukung perilaku ini karena menimbulkan kebingungan. Sebagai gantinya, gunakan pernyataan `switch` pada nama job untuk memanggil service atau logika yang berbeda bagi setiap jenis job:

```typescript
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';

@Processor('audio')
export class AudioConsumer extends WorkerHost {
  async process(job: Job<any, any, string>): Promise<any> {
    switch (job.name) {
      case 'transcode': {
        let progress = 0;
        for (let i = 0; i < 100; i++) {
          await doSomething(job.data);
          progress += 1;
          await job.updateProgress(progress);
        }
        return {};
      }
      case 'concatenate': {
        await doSomeLogic2();
        break;
      }
    }
  }
}
```

Hal ini dibahas pada bagian [named processor](https://docs.bullmq.io/patterns/named-processor) dalam dokumentasi BullMQ.

#### Opsi worker

Setiap consumer berjalan pada `Worker` BullMQ miliknya sendiri. Untuk mengonfigurasinya, teruskan opsi worker sebagai argumen kedua dari decorator `@Processor()`. Lihat [WorkerOptions](https://docs.bullmq.io/api/interfaces/v6.WorkerOptions.html) untuk daftar lengkapnya.

```typescript
@Processor('audio', { concurrency: 5, lockDuration: 60000 })
export class AudioConsumer extends WorkerHost {}
```

Argumen decorator dievaluasi saat class didefinisikan, sehingga tidak dapat berasal dari provider yang diinjeksi seperti `ConfigService`. Untuk menetapkan opsi worker sekali bagi setiap consumer, atau untuk memuatnya secara async, teruskan `defaultWorkerOptions` ke `forRoot()` atau `registerQueue()`, atau kembalikan dari factory milik `forRootAsync()` atau `registerQueueAsync()`:

```typescript
BullModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: async (configService: ConfigService) => ({
    connection: {
      host: configService.get('QUEUE_HOST'),
      port: configService.get('QUEUE_PORT'),
    },
    defaultWorkerOptions: {
      lockDuration: configService.get('QUEUE_LOCK_DURATION'),
      drainDelay: 30,
    },
  }),
  inject: [ConfigService],
});
```

Opsi worker digabungkan dengan urutan berikut, di mana opsi yang muncul belakangan memiliki prioritas lebih tinggi:

1. Pengaturan yang dibagikan dengan queue-nya, seperti `connection`, `prefix`, `telemetry`, dan `skipVersionCheck`.
2. `defaultWorkerOptions`. Jika baik `forRoot()` maupun `registerQueue()` menetapkannya, objek milik queue akan menggantikan objek root secara keseluruhan (key tidak digabungkan).
3. Opsi yang diteruskan ke `@Processor()` atau ke entri `processors` pada `registerQueue()`.

> info **Petunjuk** `defaultWorkerOptions` hanya berlaku untuk worker. Instance `QueueEvents` di balik [listener event queue](/application/queues#event-listener) tidak menggunakannya.

#### Consumer ber-scope request

Ketika sebuah consumer ditandai sebagai request-scoped (lihat [scope injeksi](/fundamentals/injection-scopes#provider-scope)), instance baru dari class tersebut dibuat secara eksklusif untuk setiap job. Instance tersebut akan di-garbage-collect setelah job selesai.

```typescript
@Processor({
  name: 'audio',
  scope: Scope.REQUEST,
})
```

Karena class consumer yang bersifat request-scoped diinstansiasi secara dinamis dan dibatasi pada satu job saja, Anda dapat menginjeksi job saat ini melalui constructor menggunakan token `JOB_REF`.

```typescript
constructor(@Inject(JOB_REF) jobRef: Job) {
  console.log(jobRef);
}
```

> info **Petunjuk** Token `JOB_REF` diimpor dari package `@nestjs/bullmq`.

#### Event listener

BullMQ memancarkan serangkaian event ketika terjadi perubahan state pada queue dan/atau job. Anda dapat berlangganan event ini di tingkat worker menggunakan decorator `@OnWorkerEvent(event)`, atau di tingkat queue dengan class listener khusus dan decorator `@OnQueueEvent(event)`.

Event worker harus dideklarasikan di dalam class <a href="application/queues#consumers">consumer</a> (yaitu, di dalam class yang diberi decorator `@Processor()`). Untuk mendengarkan sebuah event, gunakan decorator `@OnWorkerEvent(event)` dengan event yang ingin Anda tangani. Sebagai contoh, untuk mendengarkan event yang dipancarkan ketika sebuah job memasuki state active pada queue `audio`, gunakan konstruksi berikut:

```typescript
import { Processor, WorkerHost, OnWorkerEvent } from '@nestjs/bullmq';
import { Job } from 'bullmq';

@Processor('audio')
export class AudioConsumer extends WorkerHost {
  @OnWorkerEvent('active')
  onActive(job: Job) {
    console.log(
      `Processing job ${job.id} of type ${job.name} with data ${job.data}...`,
    );
  }

  // ...
}
```

Daftar lengkap event worker beserta argumennya tersedia sebagai property pada interface [WorkerListener](https://docs.bullmq.io/api/interfaces/v6.WorkerListener.html).

Listener event queue harus menggunakan decorator `@QueueEventsListener(queue)` dan meng-extend class `QueueEventsHost` yang disediakan oleh `@nestjs/bullmq`. Untuk mendengarkan sebuah event, gunakan decorator `@OnQueueEvent(event)` dengan event yang ingin Anda tangani. Sebagai contoh, untuk mendengarkan event yang dipancarkan ketika sebuah job memasuki state active pada queue `audio`, gunakan konstruksi berikut:

```typescript
import {
  QueueEventsHost,
  QueueEventsListener,
  OnQueueEvent,
} from '@nestjs/bullmq';

@QueueEventsListener('audio')
export class AudioEventsListener extends QueueEventsHost {
  @OnQueueEvent('active')
  onActive(job: { jobId: string; prev?: string }) {
    console.log(`Processing job ${job.jobId}...`);
  }

  // ...
}
```

> info **Petunjuk** Listener event queue harus didaftarkan sebagai `providers` agar package `@nestjs/bullmq` dapat mengenalinya.

Daftar lengkap event queue beserta argumennya tersedia sebagai property pada interface [QueueEventsListener](https://docs.bullmq.io/api/interfaces/v6.QueueEventsListener.html).

#### Manajemen queue

Queue memiliki API untuk fungsi manajemen seperti menjeda dan melanjutkan, serta mengambil jumlah job dalam berbagai state. Lihat [referensi API Queue](https://docs.bullmq.io/api/classes/v6.Queue.html) untuk API lengkapnya. Panggil method-method ini secara langsung pada objek `Queue`, seperti yang ditunjukkan pada contoh jeda dan lanjutkan di bawah ini.

Jeda sebuah queue dengan method `pause()`. Queue yang dijeda tidak akan memproses job baru hingga dilanjutkan kembali, tetapi job yang sudah sedang diproses akan tetap berjalan sampai selesai.

```typescript
await audioQueue.pause();
```

Untuk melanjutkan queue yang dijeda, gunakan method `resume()` sebagai berikut:

```typescript
await audioQueue.resume();
```

#### Mengamati queue di produksi

Queue mengalami kegagalan dengan cara yang berbeda dari endpoint HTTP. Sebuah job tidak mengembalikan kode status kepada pengguna yang tidak sabar. Job tersebut melakukan percobaan ulang secara diam-diam, tiga kali, dengan backoff, dan satu-satunya gejala adalah sesuatu di hilir tidak pernah terjadi. Oleh karena itu, dua pertanyaan yang penting adalah *"apakah queue ini mampu mengimbangi beban?"* dan *"apakah job itu benar-benar berjalan?"*, dan log milik consumer sendiri tidak dapat menjawab salah satu pun dari keduanya.

[NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe') menginstrumentasi consumer queue secara otomatis, sama seperti menginstrumentasi controller: class `@Processor()` beserta handler-nya dikenali sebagai job, sehingga tidak diperlukan pengaturan span manual:

- **Waktu tunggu queue diukur secara terpisah dari waktu eksekusi.** Job yang membutuhkan waktu 200 ms untuk dijalankan tetapi menunggu di dalam queue selama empat menit adalah masalah kapasitas, bukan handler yang lambat. Kedua angka tersebut dilaporkan berdampingan, sehingga Anda dapat mengetahui masalah mana yang sedang terjadi.
- **Jumlah percobaan dan alasan kegagalan dicatat per eksekusi.** Anda dapat melihat bahwa sebuah job berhasil pada percobaan ke-3 alih-alih hanya melihat status berhasil, yang biasanya menjadi pembeda antara "baik-baik saja" dan "mengalami penurunan secara diam-diam".
- **Ketiadaan aktivitas dapat diberi peringatan.** Aturan *job silence* akan terpicu ketika job bernama tertentu tidak melaporkan aktivitas lebih lama dari toleransi yang Anda pilih. Begitulah cara Anda mengetahui bahwa consumer penagihan malam berhenti berjalan pada malam itu juga, alih-alih di akhir bulan.

Job yang gagal membawa kartu error yang sama seperti request yang gagal: stack trace yang telah diselesaikan beserta baris sumbernya, log yang ditulis selama eksekusi, dan waterfall dari apa yang dilakukan job sebelum melempar error. Lihat bab [Observabilitas](/observability/overview) untuk penyiapannya.

#### Proses terpisah

Handler job juga dapat berjalan di proses terpisah (di-fork) (lihat [Sandboxed processors](https://docs.bullmq.io/guide/workers/sandboxed-processors) di dokumentasi BullMQ). Hal ini memiliki beberapa keunggulan:

- Proses berada dalam sandbox, sehingga jika mengalami crash, worker tidak terpengaruh.
- Anda dapat menjalankan kode blocking tanpa memengaruhi antrean (job tidak macet).
- Pemanfaatan CPU multi-core yang lebih baik.
- Lebih sedikit koneksi ke Redis.

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { join } from 'node:path';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'audio',
      processors: [join(import.meta.dirname, 'processor.js')],
    }),
  ],
})
export class AppModule {}
```

> warning **Peringatan** Karena fungsi Anda berjalan di proses yang di-fork, dependency injection (dan IoC container) tidak tersedia. Fungsi processor Anda harus memuat (atau membuat) semua instance dependensi eksternal yang dibutuhkannya.

#### Konfigurasi async

Anda mungkin ingin meneruskan opsi `bullmq` secara asinkron alih-alih secara statis. Dalam kasus ini, gunakan method `forRootAsync()`, yang menyediakan beberapa cara untuk menangani konfigurasi async. Demikian pula, untuk meneruskan opsi antrean secara asinkron, gunakan method `registerQueueAsync()`.

Salah satu pendekatannya adalah menggunakan fungsi factory:

```typescript
BullModule.forRootAsync({
  useFactory: () => ({
    connection: {
      host: 'localhost',
      port: 6379,
    },
  }),
});
```

Factory tersebut berperilaku seperti [provider asinkron](/fundamentals/async-providers) lainnya (misalnya, dapat berupa `async` dan dapat menginjeksi dependensi melalui `inject`).

```typescript
BullModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: async (configService: ConfigService) => ({
    connection: {
      host: configService.get('QUEUE_HOST'),
      port: configService.get('QUEUE_PORT'),
    },
  }),
  inject: [ConfigService],
});
```

Sebagai alternatif, Anda dapat menggunakan sintaks `useClass`:

```typescript
BullModule.forRootAsync({
  useClass: BullConfigService,
});
```

Konstruksi di atas menginstansiasi `BullConfigService` di dalam `BullModule` dan menggunakannya untuk menyediakan objek opsi dengan memanggil `createSharedConfiguration()`. Artinya, `BullConfigService` harus mengimplementasikan interface `SharedBullConfigurationFactory`, seperti yang ditunjukkan di bawah ini:

```typescript
@Injectable()
class BullConfigService implements SharedBullConfigurationFactory {
  createSharedConfiguration(): BullRootModuleOptions {
    return {
      connection: {
        host: 'localhost',
        port: 6379,
      },
    };
  }
}
```

Untuk menggunakan kembali provider yang diimpor dari module lain alih-alih membuat `BullConfigService` di dalam `BullModule`, gunakan sintaks `useExisting`.

```typescript
BullModule.forRootAsync({
  imports: [ConfigModule],
  useExisting: ConfigService,
});
```

Konstruksi ini bekerja sama seperti `useClass` dengan satu perbedaan penting: `BullModule` mencari di module yang diimpor untuk menggunakan kembali `ConfigService` yang sudah ada alih-alih menginstansiasi yang baru.

Demikian pula, untuk meneruskan opsi antrean secara asinkron, gunakan method `registerQueueAsync()`. Tentukan atribut `name` di luar fungsi factory.

```typescript
BullModule.registerQueueAsync({
  name: 'audio',
  useFactory: () => ({
    connection: {
      host: 'localhost',
      port: 6379,
    },
  }),
});
```

#### Registrasi manual

Secara default, `BullModule` secara otomatis mendaftarkan komponen BullMQ (antrean, processor, dan service event listener) di dalam lifecycle hook `onModuleInit`. Dalam beberapa kasus, perilaku ini bukanlah yang Anda inginkan. Untuk mencegah registrasi otomatis, aktifkan `manualRegistration` di `BullModule`:

```typescript
BullModule.forRoot({
  extraOptions: {
    manualRegistration: true,
  },
});
```

Untuk mendaftarkan komponen-komponen ini secara manual, injeksikan `BullRegistrar` dan panggil method `register()` miliknya, idealnya di dalam lifecycle hook `onModuleInit()` atau `onApplicationBootstrap()`.

```typescript
import { Injectable, OnModuleInit } from '@nestjs/common';
import { BullRegistrar } from '@nestjs/bullmq';

@Injectable()
export class AudioService implements OnModuleInit {
  constructor(private bullRegistrar: BullRegistrar) {}

  onModuleInit() {
    if (yourConditionHere) {
      this.bullRegistrar.register();
    }
  }
}
```

Hingga Anda memanggil `BullRegistrar#register()`, tidak ada komponen BullMQ yang berfungsi, yang berarti tidak ada job yang diproses.

#### Instalasi Bull

> info **Catatan** Jika Anda menggunakan BullMQ, lewati bagian ini dan bagian-bagian berikutnya.

Untuk mulai menggunakan Bull, instal dependensi yang diperlukan.

```bash
$ npm install --save @nestjs/bull bull
```

Setelah proses instalasi selesai, impor `BullModule` ke dalam root `AppModule`.

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';

@Module({
  imports: [
    BullModule.forRoot({
      redis: {
        host: 'localhost',
        port: 6379,
      },
    }),
  ],
})
export class AppModule {}
```

Method `forRoot()` mendaftarkan objek konfigurasi `bull` yang digunakan oleh semua antrean yang terdaftar di aplikasi (kecuali ditentukan lain). Sebuah objek konfigurasi terdiri dari property berikut (semuanya opsional):

- `limiter: RateLimiter` - Opsi untuk mengontrol laju pemrosesan job dalam antrean. Lihat [RateLimiter](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#queue) untuk informasi selengkapnya.
- `redis: RedisOpts` - Opsi untuk mengonfigurasi koneksi Redis. Lihat [RedisOpts](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#queue) untuk informasi selengkapnya.
- `prefix: string` - Awalan untuk semua kunci antrean.
- `defaultJobOptions: JobOpts` - Opsi untuk mengontrol pengaturan default bagi job baru. Lihat [JobOpts](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#queueadd) untuk informasi selengkapnya.
- `settings: AdvancedSettings` - Pengaturan konfigurasi antrean tingkat lanjut. Ini biasanya tidak perlu diubah. Lihat [AdvancedSettings](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#queue) untuk informasi selengkapnya.

Opsi-opsi ini diteruskan langsung ke konstruktor `Queue` Bull. Lihat [bagian Queue pada referensi Bull](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#queue) untuk detailnya.

Untuk mendaftarkan antrean, impor dynamic module `BullModule.registerQueue()`, sebagai berikut:

```typescript
BullModule.registerQueue({
  name: 'audio',
});
```

> info **Petunjuk** Buat beberapa antrean dengan meneruskan beberapa objek konfigurasi (sebagai argumen terpisah) ke method `registerQueue()`.

Method `registerQueue()` menginstansiasi dan/atau mendaftarkan antrean. Antrean dibagikan di seluruh module dan proses yang terhubung ke database Redis yang sama dengan kredensial yang sama. Setiap antrean diidentifikasi oleh property `name` miliknya. Nama antrean berfungsi baik sebagai token injeksi (untuk menginjeksi antrean ke dalam controller dan provider) maupun sebagai argumen pada decorator yang mengaitkan class consumer dan listener dengan antrean.

Anda juga dapat menimpa beberapa opsi yang telah dikonfigurasi sebelumnya untuk antrean tertentu, sebagai berikut:

```typescript
BullModule.registerQueue({
  name: 'audio',
  redis: {
    port: 6380,
  },
});
```

Karena job disimpan di Redis, setiap kali antrean bernama diinstansiasi (misalnya, saat aplikasi dimulai atau dimulai ulang), antrean tersebut mencoba memproses job lama yang tersisa dari sesi sebelumnya yang belum selesai.

Setiap antrean dapat memiliki satu atau banyak producer, consumer, dan listener. Consumer mengambil job dari antrean dalam urutan tertentu: FIFO (default), LIFO, atau sesuai prioritas. Bagian <a href="application/queues#job-options">opsi job</a> menjelaskan cara mengontrol urutan pemrosesan.

<app-banner-enterprise></app-banner-enterprise>

#### Konfigurasi bernama

Jika antrean Anda terhubung ke beberapa instance Redis, Anda dapat menggunakan teknik yang disebut **konfigurasi bernama**. Fitur ini memungkinkan Anda mendaftarkan beberapa konfigurasi dengan kunci tertentu, yang kemudian dapat Anda rujuk di opsi antrean.

Misalnya, dengan asumsi Anda memiliki instance Redis tambahan (selain instance default) yang digunakan oleh beberapa antrean di aplikasi Anda, Anda dapat mendaftarkan konfigurasinya sebagai berikut:

```typescript
BullModule.forRoot('alternative-config', {
  redis: {
    port: 6381,
  },
});
```

Pada contoh di atas, `'alternative-config'` adalah kunci konfigurasi (dapat berupa string apa saja).

Sekarang Anda dapat merujuk ke konfigurasi ini di dalam objek opsi `registerQueue()`:

```typescript
BullModule.registerQueue({
  configKey: 'alternative-config',
  name: 'video',
});
```

#### Producer

Producer job menambahkan job ke dalam antrean. Producer biasanya merupakan service aplikasi ([provider](/providers) Nest). Untuk menambahkan job ke antrean, injeksikan terlebih dahulu antrean tersebut ke dalam service:

```typescript
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bull';
import { InjectQueue } from '@nestjs/bull';

@Injectable()
export class AudioService {
  constructor(@InjectQueue('audio') private audioQueue: Queue) {}
}
```

> info **Petunjuk** Decorator `@InjectQueue()` mengidentifikasi antrean berdasarkan namanya, sebagaimana diberikan pada pemanggilan method `registerQueue()` (misalnya, `'audio'`).

Sekarang, tambahkan job dengan memanggil method `add()` pada antrean, sambil meneruskan objek data yang ditentukan pengguna. Data job harus dapat diserialisasi, karena job disimpan di Redis. Bentuk datanya bebas; gunakan untuk merepresentasikan semantik job Anda.

```typescript
const job = await this.audioQueue.add({
  foo: 'bar',
});
```

#### Job bernama

Job dapat memiliki nama. Hal ini memungkinkan Anda membuat <a href="application/queues#consumers">consumer</a> khusus yang hanya memproses job dengan nama tertentu.

```typescript
const job = await this.audioQueue.add('transcode', {
  foo: 'bar',
});
```

> warning **Peringatan** Saat menggunakan job bernama, Anda harus membuat processor untuk setiap nama unik yang ditambahkan ke antrean, atau antrean akan melaporkan bahwa processor untuk job tersebut tidak ada. Lihat <a href="application/queues#consumers">consumer</a> untuk informasi selengkapnya tentang mengonsumsi job bernama.

#### Opsi job

Job dapat memiliki opsi tambahan yang terkait dengannya. Teruskan objek opsi setelah data job pada method `Queue.add()`. Opsi job tersebut meliputi:

- `priority`: `number` - Nilai prioritas opsional. Rentangnya dari 1 (prioritas tertinggi) hingga MAX_INT (prioritas terendah). Penggunaan prioritas sedikit memengaruhi performa, jadi gunakan dengan hati-hati.
- `delay`: `number` - Waktu (dalam milidetik) untuk menunggu hingga job ini dapat diproses. Untuk penundaan yang akurat, jam server dan klien harus disinkronkan.
- `attempts`: `number` - Jumlah total percobaan untuk menjalankan job hingga selesai.
- `repeat`: `RepeatOpts` - Mengulang job sesuai spesifikasi cron. Lihat [RepeatOpts](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#queueadd).
- `backoff`: `number | BackoffOpts` - Pengaturan backoff untuk percobaan ulang otomatis jika job gagal. Lihat [BackoffOpts](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#queueadd).
- `lifo`: `boolean` - Jika `true`, menambahkan job ke ujung kanan antrean alih-alih kiri (default `false`).
- `timeout`: `number` - Jumlah milidetik setelahnya job dianggap gagal dengan error timeout.
- `jobId`: `number | string` - Menimpa ID job. Secara default, ID job adalah bilangan bulat unik. Jika Anda menggunakan opsi ini, Anda bertanggung jawab memastikan ID tersebut unik. Job dengan ID yang sudah ada tidak akan ditambahkan.
- `removeOnComplete`: `boolean | number` - Jika `true`, menghapus job saat berhasil diselesaikan. Angka menentukan berapa banyak job yang disimpan. Secara default, job disimpan dalam set yang selesai.
- `removeOnFail`: `boolean | number` - Jika `true`, menghapus job saat gagal setelah semua percobaan. Angka menentukan berapa banyak job yang disimpan. Secara default, job disimpan dalam set yang gagal.
- `stackTraceLimit`: `number` - Membatasi jumlah baris stack trace yang dicatat untuk job yang gagal.

Berikut beberapa contoh penyesuaian job menggunakan opsi job.

Untuk menunda dimulainya job, gunakan property `delay`.

```typescript
const job = await this.audioQueue.add(
  {
    foo: 'bar',
  },
  { delay: 3000 }, // 3 seconds delayed
);
```

Untuk menambahkan job ke ujung kanan antrean (yaitu, memprosesnya sebagai **LIFO**, Last In First Out), atur property `lifo` menjadi `true`.

```typescript
const job = await this.audioQueue.add(
  {
    foo: 'bar',
  },
  { lifo: true },
);
```

Untuk memprioritaskan job, gunakan property `priority`.

```typescript
const job = await this.audioQueue.add(
  {
    foo: 'bar',
  },
  { priority: 2 },
);
```

#### Consumer

Consumer adalah sebuah **class** yang mendefinisikan method untuk memproses job yang ditambahkan ke queue, mendengarkan event pada queue, atau keduanya. Deklarasikan class consumer menggunakan decorator `@Processor()` sebagai berikut:

```typescript
import { Processor } from '@nestjs/bull';

@Processor('audio')
export class AudioConsumer {}
```

> info **Petunjuk** Consumer harus didaftarkan sebagai `providers` agar package `@nestjs/bull` dapat mengenalinya.

Argumen string pada decorator tersebut (misalnya, `'audio'`) adalah nama queue yang akan diasosiasikan dengan method-method di dalam class tersebut.

Di dalam class consumer, deklarasikan handler job dengan menambahkan decorator `@Process()` pada method handler.

```typescript
import { Processor, Process } from '@nestjs/bull';
import type { Job } from 'bull';

@Processor('audio')
export class AudioConsumer {
  @Process()
  async transcode(job: Job<unknown>) {
    let progress = 0;
    for (let i = 0; i < 100; i++) {
      await doSomething(job.data);
      progress += 1;
      await job.progress(progress);
    }
    return {};
  }
}
```

Method yang diberi decorator (misalnya, `transcode()`) akan dipanggil setiap kali worker sedang menganggur dan terdapat job yang perlu diproses di dalam queue. Method ini menerima objek `job` sebagai satu-satunya argumen. Nilai yang dikembalikannya disimpan di dalam objek job dan dapat diakses kemudian, misalnya di dalam listener untuk event `completed`.

Objek `Job` memiliki beberapa method yang memungkinkan Anda berinteraksi dengan statusnya. Sebagai contoh, kode di atas menggunakan method `progress()` untuk memperbarui progres job. Lihat [bagian Job pada referensi Bull](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#job) untuk API `Job` yang lengkap.

Anda dapat menetapkan bahwa suatu method handler job **hanya** menangani job dengan tipe tertentu (job dengan `name` spesifik) dengan meneruskan `name` tersebut ke decorator `@Process()`, seperti yang ditunjukkan di bawah ini. Sebuah class consumer dapat memiliki beberapa handler `@Process()`, satu untuk setiap tipe job (`name`). Saat Anda menggunakan named job, pastikan tersedia handler untuk setiap nama.

```typescript
@Process('transcode')
async transcode(job: Job<unknown>) { ... }
```

> warning **Peringatan** Ketika Anda mendefinisikan beberapa consumer untuk queue yang sama, opsi `concurrency` pada `@Process({{ '{' }} concurrency: 1 {{ '}' }})` tidak berlaku. Nilai `concurrency` minimum akan mengikuti jumlah consumer yang didefinisikan. Hal ini berlaku bahkan jika handler `@Process()` menggunakan nama yang berbeda untuk menangani named job.

#### Consumer ber-scope request

Ketika sebuah consumer ditandai sebagai request-scoped (lihat [scope injection](/fundamentals/injection-scopes#provider-scope)), instance baru dari class tersebut akan dibuat secara eksklusif untuk setiap job. Instance tersebut akan dihapus oleh garbage collector setelah job selesai.

```typescript
@Processor({
  name: 'audio',
  scope: Scope.REQUEST,
})
```

Karena class consumer yang bersifat request-scoped diinstansiasi secara dinamis dan memiliki scope untuk satu job saja, Anda dapat menginjeksi job saat ini melalui constructor menggunakan token `JOB_REF`.

```typescript
constructor(@Inject(JOB_REF) jobRef: Job) {
  console.log(jobRef);
}
```

> info **Petunjuk** Token `JOB_REF` diimpor dari package `@nestjs/bull`.

#### Event listener

Bull memancarkan serangkaian event ketika terjadi perubahan status pada queue dan/atau job. Package `@nestjs/bull` mengekspor serangkaian decorator yang memungkinkan Anda berlangganan sekumpulan inti event standar.

Event listener harus dideklarasikan di dalam class <a href="application/queues#consumers">consumer</a> (yaitu, di dalam class yang diberi decorator `@Processor()`). Untuk mendengarkan suatu event, gunakan salah satu decorator pada tabel di bawah ini untuk mendeklarasikan handler bagi event tersebut. Sebagai contoh, untuk mendengarkan event yang dipancarkan ketika sebuah job memasuki status aktif pada queue `audio`, gunakan konstruksi berikut:

```typescript
import { Processor, Process, OnQueueActive } from '@nestjs/bull';
import type { Job } from 'bull';

@Processor('audio')
export class AudioConsumer {

  @OnQueueActive()
  onActive(job: Job) {
    console.log(
      `Processing job ${job.id} of type ${job.name} with data ${job.data}...`,
    );
  }
  ...
```

Karena Bull beroperasi di lingkungan terdistribusi (multi-node), Bull mendefinisikan konsep lokalitas event. Event dapat dipicu sepenuhnya di dalam satu proses, atau pada queue bersama dari proses yang berbeda. Event **lokal** dihasilkan ketika suatu aksi atau perubahan status dipicu pada queue di proses lokal. Dengan kata lain, ketika producer dan consumer event Anda berada secara lokal di dalam satu proses, semua event yang terjadi pada queue bersifat lokal.

Ketika sebuah queue dibagikan di beberapa proses, event **global** akan berperan. Agar listener di satu proses dapat menerima notifikasi event yang dipicu oleh proses lain, listener tersebut harus mendaftar ke event global.

Event handler akan dipanggil setiap kali event yang sesuai dipancarkan. Setiap handler dipanggil dengan signature yang ditunjukkan pada tabel di bawah ini, yang memberikan akses ke informasi yang relevan dengan event tersebut. Satu perbedaan utama antara signature event handler lokal dan global akan dibahas di bawah tabel.

<table>
  <tr>
    <th>Event listener lokal</th>
    <th>Event listener global</th>
    <th>Signature method handler / Kapan dipicu</th>
  </tr>
  <tr>
    <td><code>@OnQueueError()</code></td><td><code>@OnGlobalQueueError()</code></td><td><code>handler(error: Error)</code> - Terjadi error. <code>error</code> berisi error yang memicunya.</td>
  </tr>
  <tr>
    <td><code>@OnQueueWaiting()</code></td><td><code>@OnGlobalQueueWaiting()</code></td><td><code>handler(jobId: number | string)</code> - Sebuah job sedang menunggu untuk diproses segera setelah worker menganggur. <code>jobId</code> berisi ID dari job yang memasuki status ini.</td>
  </tr>
  <tr>
    <td><code>@OnQueueActive()</code></td><td><code>@OnGlobalQueueActive()</code></td><td><code>handler(job: Job)</code> - Job <code>job</code> telah dimulai.</td>
  </tr>
  <tr>
    <td><code>@OnQueueStalled()</code></td><td><code>@OnGlobalQueueStalled()</code></td><td><code>handler(job: Job)</code> - Job <code>job</code> ditandai sebagai macet (stalled). Ini berguna untuk melakukan debugging pada worker job yang mengalami crash atau menjeda event loop.</td>
  </tr>
  <tr>
    <td><code>@OnQueueProgress()</code></td><td><code>@OnGlobalQueueProgress()</code></td><td><code>handler(job: Job, progress: number)</code> - Progres job <code>job</code> diperbarui ke nilai <code>progress</code>.</td>
  </tr>
  <tr>
    <td><code>@OnQueueCompleted()</code></td><td><code>@OnGlobalQueueCompleted()</code></td><td><code>handler(job: Job, result: any)</code> - Job <code>job</code> berhasil diselesaikan dengan hasil <code>result</code>.</td>
  </tr>
  <tr>
    <td><code>@OnQueueFailed()</code></td><td><code>@OnGlobalQueueFailed()</code></td><td><code>handler(job: Job, err: Error)</code> - Job <code>job</code> gagal dengan alasan <code>err</code>.</td>
  </tr>
  <tr>
    <td><code>@OnQueuePaused()</code></td><td><code>@OnGlobalQueuePaused()</code></td><td><code>handler()</code> - Queue telah dijeda.</td>
  </tr>
  <tr>
    <td><code>@OnQueueResumed()</code></td><td><code>@OnGlobalQueueResumed()</code></td><td><code>handler()</code> - Queue telah dilanjutkan.</td>
  </tr>
  <tr>
    <td><code>@OnQueueCleaned()</code></td><td><code>@OnGlobalQueueCleaned()</code></td><td><code>handler(jobs: Job[], type: string)</code> - Job lama telah dibersihkan dari queue. <code>jobs</code> adalah array dari job yang dibersihkan, dan <code>type</code> adalah tipe job yang dibersihkan.</td>
  </tr>
  <tr>
    <td><code>@OnQueueDrained()</code></td><td><code>@OnGlobalQueueDrained()</code></td><td><code>handler()</code> - Dipancarkan setiap kali queue telah memproses semua job yang menunggu (meskipun sebagian job yang tertunda belum diproses).</td>
  </tr>
  <tr>
    <td><code>@OnQueueRemoved()</code></td><td><code>@OnGlobalQueueRemoved()</code></td><td><code>handler(job: Job)</code> - Job <code>job</code> berhasil dihapus.</td>
  </tr>
</table>

Saat mendengarkan event global, signature method dapat sedikit berbeda dari padanan lokalnya. Secara khusus, setiap handler yang menerima objek `job` pada versi lokal akan menerima `jobId` (`number | string`) pada versi global. Untuk mendapatkan referensi ke objek `job` yang sebenarnya dalam kasus tersebut, gunakan method `Queue#getJob()`. Pemanggilan ini mengembalikan sebuah promise, sehingga deklarasikan handler sebagai `async` dan gunakan await. Sebagai contoh:

```typescript
@OnGlobalQueueCompleted()
async onGlobalCompleted(jobId: number, result: any) {
  const job = await this.immediateQueue.getJob(jobId);
  console.log('(Global) on completed: job ', job.id, ' -> result: ', result);
}
```

> info **Petunjuk** Untuk mengakses objek `Queue` (untuk melakukan pemanggilan `getJob()`), Anda harus menginjeksinya. Queue tersebut juga harus didaftarkan pada module tempat Anda menginjeksinya.

Selain decorator event listener spesifik tersebut, Anda dapat menggunakan decorator generik `@OnQueueEvent()` yang dikombinasikan dengan enum `BullQueueEvents` atau `BullQueueGlobalEvents`. Lihat [bagian Events pada referensi Bull](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#events) untuk mempelajari lebih lanjut tentang event.

#### Manajemen queue

Queue memiliki API untuk fungsi-fungsi manajemen seperti menjeda dan melanjutkan, serta mengambil jumlah job pada berbagai status. Lihat [bagian Queue pada referensi Bull](https://github.com/OptimalBits/bull/blob/master/REFERENCE.md#queue) untuk API lengkapnya. Panggil method-method tersebut secara langsung pada objek `Queue`, seperti yang ditunjukkan pada contoh jeda dan lanjutkan di bawah ini.

Jeda sebuah queue dengan method `pause()`. Queue yang dijeda tidak akan memproses job baru hingga dilanjutkan kembali, tetapi job yang sedang diproses akan tetap berjalan sampai selesai.

```typescript
await audioQueue.pause();
```

Untuk melanjutkan queue yang dijeda, gunakan method `resume()` sebagai berikut:

```typescript
await audioQueue.resume();
```

#### Proses terpisah

Handler job juga dapat dijalankan dalam proses terpisah (forked) (lihat [Separate processes](https://github.com/OptimalBits/bull#separate-processes) pada dokumentasi Bull). Hal ini memiliki beberapa keuntungan:

- Proses bersifat terisolasi (sandboxed), sehingga jika mengalami crash, worker tidak akan terpengaruh.
- Anda dapat menjalankan kode blocking tanpa memengaruhi queue (job tidak akan macet).
- Pemanfaatan CPU multi-core yang lebih baik.
- Lebih sedikit koneksi ke Redis.

```ts
@@filename(app.module)
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { join } from 'node:path';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'audio',
      processors: [join(import.meta.dirname, 'processor.js')],
    }),
  ],
})
export class AppModule {}
```

Karena fungsi Anda berjalan dalam proses terpisah (forked), dependency injection (dan IoC container) tidak tersedia. Fungsi processor Anda harus memuat (atau membuat) seluruh instance dari dependensi eksternal yang dibutuhkan.

```ts
@@filename(processor)
import { Job, DoneCallback } from 'bull';

export default function (job: Job, cb: DoneCallback) {
  console.log(`[${process.pid}] ${JSON.stringify(job.data)}`);
  cb(null, 'It works');
}
```

#### Konfigurasi async

Anda mungkin ingin meneruskan opsi `bull` secara asinkron alih-alih secara statis. Dalam kasus ini, gunakan method `forRootAsync()`, yang menyediakan beberapa cara untuk menangani konfigurasi async.

Salah satu pendekatannya adalah menggunakan fungsi factory:

```typescript
BullModule.forRootAsync({
  useFactory: () => ({
    redis: {
      host: 'localhost',
      port: 6379,
    },
  }),
});
```

Factory ini berperilaku seperti [provider asinkron](/fundamentals/async-providers) lainnya (misalnya, dapat bersifat `async` dan dapat menginjeksi dependensi melalui `inject`).

```typescript
BullModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: async (configService: ConfigService) => ({
    redis: {
      host: configService.get('QUEUE_HOST'),
      port: configService.get('QUEUE_PORT'),
    },
  }),
  inject: [ConfigService],
});
```

Sebagai alternatif, Anda dapat menggunakan sintaks `useClass`:

```typescript
BullModule.forRootAsync({
  useClass: BullConfigService,
});
```

Konstruksi di atas menginstansiasi `BullConfigService` di dalam `BullModule` dan menggunakannya untuk menyediakan objek opsi dengan memanggil `createSharedConfiguration()`. Ini berarti `BullConfigService` harus mengimplementasikan interface `SharedBullConfigurationFactory`, seperti yang ditunjukkan di bawah ini:

```typescript
@Injectable()
class BullConfigService implements SharedBullConfigurationFactory {
  createSharedConfiguration(): BullRootModuleOptions {
    return {
      redis: {
        host: 'localhost',
        port: 6379,
      },
    };
  }
}
```

Untuk menggunakan kembali provider yang diimpor dari module lain alih-alih membuat `BullConfigService` di dalam `BullModule`, gunakan sintaks `useExisting`.

```typescript
BullModule.forRootAsync({
  imports: [ConfigModule],
  useExisting: ConfigService,
});
```

Konstruksi ini bekerja sama seperti `useClass` dengan satu perbedaan penting: `BullModule` akan mencari di dalam module yang diimpor untuk menggunakan kembali `ConfigService` yang sudah ada alih-alih menginstansiasi yang baru.

Dengan cara yang sama, untuk meneruskan opsi queue secara asinkron, gunakan method `registerQueueAsync()`. Tentukan atribut `name` di luar fungsi factory.

```typescript
BullModule.registerQueueAsync({
  name: 'audio',
  useFactory: () => ({
    redis: {
      host: 'localhost',
      port: 6379,
    },
  }),
});
```

#### Contoh

Contoh yang dapat dijalankan tersedia di [sampel 26-queues](https://github.com/nestjs/nest/tree/master/sample/26-queues).
