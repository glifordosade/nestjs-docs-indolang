### Health check

Integrasi Terminus menyediakan health check **readiness/liveness**. Health check sangat penting dalam pengaturan backend yang kompleks. Dalam pengembangan web, health check biasanya terdiri dari alamat khusus, misalnya `https://my-website.com/health/readiness`.
Sebuah layanan atau komponen infrastruktur Anda (misalnya, [Kubernetes](https://kubernetes.io/)) memeriksa alamat ini secara terus-menerus. Bergantung pada kode status HTTP yang dikembalikan dari request `GET` ke alamat ini, layanan tersebut mengambil tindakan saat menerima response "tidak sehat" ("unhealthy").
Karena definisi "sehat" atau "tidak sehat" berbeda-beda sesuai jenis layanan yang Anda sediakan, integrasi **Terminus** menawarkan serangkaian **indikator kesehatan (health indicators)**.

Sebagai contoh, jika server web Anda menggunakan MongoDB untuk menyimpan datanya, informasi apakah MongoDB masih berjalan merupakan hal yang vital.
Dalam hal ini, Anda dapat menggunakan `MongooseHealthIndicator`. Setelah dikonfigurasi (seperti dijelaskan di bawah), alamat health check Anda akan mengembalikan
kode status HTTP sehat atau tidak sehat, bergantung pada apakah MongoDB sedang berjalan.

#### Memulai

Untuk mulai menggunakan `@nestjs/terminus`, instal dependensi yang diperlukan:

```bash
$ npm install --save @nestjs/terminus
```

#### Menyiapkan health check

Sebuah health check merepresentasikan ringkasan dari **indikator kesehatan**. Indikator kesehatan memeriksa apakah suatu layanan berada dalam kondisi sehat atau tidak sehat. Health check bernilai positif jika seluruh indikator kesehatan yang ditetapkan sedang aktif dan berjalan.

Untuk memulai health check pertama kita, mari buat `HealthModule` dan tambahkan `TerminusModule` ke dalam array `imports`-nya.

> info **Petunjuk** Untuk membuat module menggunakan [Nest CLI](/cli/overview), jalankan perintah `$ nest g module health`.

```typescript
@@filename(health.module)
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

@Module({
  imports: [TerminusModule]
})
export class HealthModule {}
```

Health check dijalankan oleh sebuah [controller](/controllers), yang dapat Anda hasilkan dengan [Nest CLI](/cli/overview).

```bash
$ nest g controller health
```

> info **Petunjuk** Kami sangat menyarankan untuk mengaktifkan shutdown hook di aplikasi Anda. Saat diaktifkan, integrasi Terminus menggunakan event lifecycle ini untuk melaporkan status `'shutting_down'` dan menerapkan [batas waktu graceful shutdown](#timeout-graceful-shutdown). Pelajari lebih lanjut di bagian [application shutdown](/fundamentals/lifecycle-events#penutupan-aplikasi).

#### Liveness dan readiness

Setelah Anda menginstal `@nestjs/terminus`, mengimpor `TerminusModule`, dan membuat controller baru, Anda siap membuat health check.

Orchestrator seperti Kubernetes menanyakan dua hal berbeda, sehingga sebagian besar aplikasi memiliki dua health check:

- **Liveness**: apakah proses sedang rusak? Jika pemeriksaan ini gagal, orchestrator akan memulai ulang container. Jangan periksa dependensi di sini. Memulai ulang container tidak memperbaiki basis data yang sedang mati.
- **Readiness**: apakah aplikasi dapat melayani request saat ini? Jika pemeriksaan ini gagal, orchestrator berhenti mengirim trafik hingga pemeriksaan berhasil kembali. Periksa dependensi yang tanpanya aplikasi tidak dapat bekerja.

```typescript
@@filename(health.controller)
import { Controller, Get } from '@nestjs/common';
import { HealthCheckService, FetchHealthIndicator, DiskHealthIndicator, HealthCheck } from '@nestjs/terminus';

@Controller('health')
export class HealthController {
  constructor(
    private health: HealthCheckService,
    private http: FetchHealthIndicator,
    private disk: DiskHealthIndicator,
  ) {}

  @Get('live')
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.http.pingCheck('payments', 'https://payments.example.com/health'),
      () => this.disk.checkStorage('storage', { path: '/', thresholdPercent: 0.9 }),
    ]);
  }
}
@@switch
import { Controller, Dependencies, Get } from '@nestjs/common';
import { HealthCheckService, FetchHealthIndicator, DiskHealthIndicator, HealthCheck } from '@nestjs/terminus';

@Controller('health')
@Dependencies(HealthCheckService, FetchHealthIndicator, DiskHealthIndicator)
export class HealthController {
  constructor(health, http, disk) {
    this.health = health;
    this.http = http;
    this.disk = disk;
  }

  @Get('live')
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.http.pingCheck('payments', 'https://payments.example.com/health'),
      () => this.disk.checkStorage('storage', { path: '/', thresholdPercent: 0.9 }),
    ]);
  }
}
```

Pemeriksaan liveness tidak memiliki indikator: adanya jawaban menunjukkan bahwa proses masih hidup. Anda tetap dapat menambahkan indikator yang hanya memeriksa proses itu sendiri, seperti [indikator kesehatan memori](#indikator-kesehatan-memori).

Jika API pembayaran merespons dan kurang dari 90% disk yang digunakan, route di `http://localhost:3000/health/ready` akan mengembalikan
objek berikut dengan kode status `200`:

```json
{
  "status": "ok",
  "info": {
    "payments": { "status": "up", "responseTime": 87 },
    "storage": { "status": "up", "responseTime": 1 }
  },
  "error": {},
  "details": {
    "payments": { "status": "up", "responseTime": 87 },
    "storage": { "status": "up", "responseTime": 1 }
  }
}
```

Package `@nestjs/terminus` mengekspor tipe objek response ini sebagai `HealthCheckResult`.

|           |                                                                                                                                                                                             |                                      |
|-----------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------|
| `status`  | Jika ada indikator kesehatan yang gagal, statusnya adalah `'error'`. Jika tidak ada indikator yang gagal tetapi setidaknya satu berstatus `'degraded'`, statusnya adalah `'degraded'`. Jika aplikasi Nest sedang dimatikan tetapi masih menerima request HTTP, statusnya adalah `'shutting_down'`. | `'error' \| 'ok' \| 'degraded' \| 'shutting_down'` |
| `info`    | Objek yang berisi informasi tentang setiap indikator kesehatan yang statusnya `'up'` atau `'degraded'`, dengan kata lain, "masih melayani".                                                                              | `object`                             |
| `error`   | Objek yang berisi informasi tentang setiap indikator kesehatan yang statusnya `'down'`, dengan kata lain, "tidak sehat".                                                                          | `object`                             |
| `details` | Objek yang berisi informasi tentang setiap indikator kesehatan.                                                                                                                                | `object`                             |

Status dari health check mengikuti indikator-indikatornya:

| Indikator | `status` | Kode status HTTP |
|---|---|---|
| Semua `'up'` | `'ok'` | `200` |
| Setidaknya satu `'degraded'`, tidak ada `'down'` | `'degraded'` | `200` |
| Setidaknya satu `'down'` | `'error'` | `503` |

#### Indikator kesehatan bawaan

Karena banyak aplikasi memerlukan indikator kesehatan serupa, [`@nestjs/terminus`](https://github.com/nestjs/terminus) menyediakan serangkaian indikator yang sudah didefinisikan:

| Indikator | Memeriksa bahwa | Package yang diperlukan |
|---|---|---|
| [`FetchHealthIndicator`](#health-check-http) (menggantikan `HttpHealthIndicator` yang sudah usang) | endpoint HTTP merespons | tidak ada |
| [`TypeOrmHealthIndicator`](#indikator-kesehatan-typeorm) | basis data menjawab sebuah query | `@nestjs/typeorm`, `typeorm` |
| [`MongooseHealthIndicator`](#indikator-basis-data-lainnya) | basis data menjawab sebuah ping | `@nestjs/mongoose`, `mongoose` |
| [`SequelizeHealthIndicator`](#indikator-basis-data-lainnya) | basis data menjawab sebuah query | `@nestjs/sequelize`, `sequelize` |
| [`MikroOrmHealthIndicator`](#indikator-basis-data-lainnya) | basis data menjawab sebuah query | `@mikro-orm/nestjs`, `@mikro-orm/core` |
| [`PrismaHealthIndicator`](#indikator-basis-data-lainnya) | basis data menjawab sebuah query | `@prisma/client` |
| [`MicroserviceHealthIndicator`](#indikator-kesehatan-microservice) | transport microservice terhubung | `@nestjs/microservices` |
| [`GRPCHealthIndicator`](#indikator-kesehatan-grpc) | layanan gRPC melaporkan `SERVING` | `@nestjs/microservices`, `@grpc/grpc-js`, `@grpc/proto-loader` |
| [`MemoryHealthIndicator`](#indikator-kesehatan-memori) | proses tetap berada di bawah batas memori | tidak ada |
| [`DiskHealthIndicator`](#indikator-kesehatan-disk) | disk tetap berada di bawah batas penggunaan | tidak ada |

Terminus hanya memuat package dari indikator yang Anda inject.

#### Health check HTTP

`FetchHealthIndicator` memeriksa sebuah endpoint HTTP dengan fungsi native `fetch()`:

```typescript
@@filename(health.controller)
// Within the `HealthController`-class

@Get()
@HealthCheck()
check() {
  return this.health.check([
    () => this.http.pingCheck('nestjs-docs', 'https://docs.nestjs.com'),
  ]);
}
```

Jika alamat merespons dengan kode status `2xx` dalam waktu satu detik, indikator bernilai `'up'`.

##### Memeriksa kode response HTTP tertentu

Dalam kasus tertentu, Anda mungkin ingin memeriksa kriteria spesifik dan memvalidasi response. Misalnya, asumsikan
`https://my-external-service.com` mengembalikan kode response `204`. Dengan opsi `verify`, Anda dapat
memeriksa kode response tersebut secara spesifik dan menganggap semua kode lainnya tidak sehat.

`verify` adalah sebuah fungsi (sync atau async) yang menerima response dan mengembalikan boolean yang menunjukkan apakah
response tersebut dianggap sehat (`true`) atau tidak sehat (`false`).

```typescript
@@filename(health.controller)
// Within the `HealthController`-class

@Get()
@HealthCheck()
check() {
  return this.health.check([
    () =>
      this.http.pingCheck('my-external-service', 'https://my-external-service.com', {
        verify: (res) => res.status === 204,
      }),
  ]);
}
```

Jika layanan merespons dengan response yang tidak sehat, `statusCode` dan `statusText` dari response tersebut akan ditambahkan ke hasil.

##### Menggunakan klien HTTP lain

Secara default, request dikirim menggunakan fungsi native `fetch()`. Untuk menggunakan klien HTTP Anda sendiri, teruskan sebuah fungsi melalui opsi `fetch`.

Dengan [`@nestjs/http-client`](/application/http-client), teruskan method `request()`:

```typescript
this.http.pingCheck('billing', 'https://billing.example.com/health', {
  fetch: this.httpClient.request,
});
```

Klien akan melempar error pada response `4xx` atau `5xx`, dan secara default mencoba ulang sebagian di antaranya, seperti `503`, dalam batas waktu pemeriksaan. Untuk memeriksa response tersebut dengan `verify`, atur `throwOnHttpError` dan `retry` ke `false`:

```typescript
this.http.pingCheck('billing', 'https://billing.example.com/health', {
  fetch: (url, init) => this.httpClient.request(url, { ...init, throwOnHttpError: false, retry: false }),
  verify: (res) => res.status === 503,
});
```

Dengan `@nestjs/axios`, ubah Observable menjadi Promise:

```typescript
this.http.pingCheck('billing', 'https://billing.example.com/health', {
  fetch: (url, init) => lastValueFrom(this.httpService.request({ url, ...init })),
});
```

> warning **Peringatan** `HttpHealthIndicator`, yang memerlukan package `@nestjs/axios`, sudah usang (deprecated). Gunakan `FetchHealthIndicator` sebagai gantinya.

#### Indikator kesehatan TypeOrm

Terminus memungkinkan Anda menambahkan pemeriksaan basis data ke health check Anda. Sebelum menggunakan indikator kesehatan ini, baca
bab [basis data](/data/typeorm) dan pastikan koneksi basis data aplikasi Anda telah terhubung.

> info **Petunjuk** Di balik layar, `TypeOrmHealthIndicator` mengeksekusi perintah SQL `SELECT 1`, yang umum digunakan untuk memverifikasi apakah basis data masih aktif. Untuk basis data Oracle, perintah yang digunakan adalah `SELECT 1 FROM DUAL`, dan untuk SAP HANA, `SELECT now() FROM dummy`.

Inject `TypeOrmHealthIndicator` ke dalam `HealthController` Anda dan tambahkan ke health check:

```typescript
@@filename(health.controller)
// Within the `HealthController`-class

@Get()
@HealthCheck()
check() {
  return this.health.check([
    () => this.db.pingCheck('database').withTimeout('1s'),
  ]);
}
```

Jika basis data Anda dapat dijangkau, request `GET` ke `http://localhost:3000/health` akan mengembalikan hasil JSON berikut:

```json
{
  "status": "ok",
  "info": {
    "database": { "status": "up", "responseTime": 12 }
  },
  "error": {},
  "details": {
    "database": { "status": "up", "responseTime": 12 }
  }
}
```

Jika aplikasi Anda menggunakan [banyak basis data](/data/typeorm#multiple-database), inject setiap
data source ke dalam `HealthController` Anda. Lalu, teruskan referensi data source tersebut ke `TypeOrmHealthIndicator` menggunakan opsi `connection`.

```typescript
@@filename(health.controller)
@Controller('health')
export class HealthController {
  constructor(
    private health: HealthCheckService,
    private db: TypeOrmHealthIndicator,
    @InjectDataSource('albumsConnection')
    private albumsConnection: DataSource,
    @InjectDataSource()
    private defaultConnection: DataSource,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.db.pingCheck('albums-database', { connection: this.albumsConnection }).withTimeout('1s'),
      () => this.db.pingCheck('database', { connection: this.defaultConnection }).withTimeout('1s'),
    ]);
  }
}
```


#### Indikator basis data lainnya

Indikator basis data lainnya bekerja seperti `TypeOrmHealthIndicator`. Inject indikator tersebut dan tambahkan pemeriksaannya:

```typescript
this.mongoose.pingCheck('mongodb');
this.sequelize.pingCheck('database');
this.mikroOrm.pingCheck('database');
this.prisma.pingCheck('database', this.prismaClient);
```

#### Indikator kesehatan disk

`DiskHealthIndicator` memeriksa seberapa banyak ruang penyimpanan yang sedang digunakan. Untuk memulai, inject `DiskHealthIndicator`
ke dalam `HealthController` Anda. Contoh berikut memeriksa ruang penyimpanan yang digunakan oleh path `/` (di Windows, gunakan `C:\\`).
Jika lebih dari 50% total ruang penyimpanan telah digunakan, health check akan melaporkan status tidak sehat.

```typescript
@@filename(health.controller)
// Within the `HealthController`-class

@Get()
@HealthCheck()
check() {
  return this.health.check([
    () => this.disk.checkStorage('storage', { path: '/', thresholdPercent: 0.5 }),
  ]);
}
```

Method `DiskHealthIndicator.checkStorage()` juga dapat memeriksa berdasarkan jumlah ruang tetap.
Contoh berikut bernilai tidak sehat jika ruang penyimpanan yang digunakan oleh path `/` melebihi 250GB.

```typescript
@@filename(health.controller)
// Within the `HealthController`-class

@Get()
@HealthCheck()
check() {
  return this.health.check([
    () => this.disk.checkStorage('storage', { path: '/', threshold: '250gb' })
  ]);
}
```

#### Indikator kesehatan memori

Gunakan `MemoryHealthIndicator` untuk memastikan proses Anda tidak melebihi batas memori tertentu.
Contoh berikut memeriksa heap dari proses Anda.

> info **Petunjuk** Heap adalah bagian memori tempat memori yang dialokasikan secara dinamis berada. `checkHeap()` membandingkan nilai `heapUsed` yang dilaporkan oleh `process.memoryUsage()` (memori heap V8 yang sedang digunakan) dengan ambang batas yang diberikan: berupa jumlah byte atau string seperti `'512kb'`, `'150mb'`, atau `'2gb'`.

```typescript
@@filename(health.controller)
// Within the `HealthController`-class

@Get()
@HealthCheck()
check() {
  return this.health.check([
    () => this.memory.checkHeap('memory_heap', '150mb'),
  ]);
}
```

Anda juga dapat memverifikasi RSS dari proses Anda dengan `MemoryHealthIndicator.checkRSS()`. Contoh berikut
mengembalikan kode response tidak sehat jika proses Anda memiliki lebih dari 150MB memori yang dialokasikan.

> info **Petunjuk** RSS (Resident Set Size) menunjukkan seberapa banyak memori yang dialokasikan ke proses dan disimpan di RAM.
> Ini tidak mencakup memori yang di-swap keluar. Ini mencakup memori dari shared library, selama halaman-halaman dari
> library tersebut benar-benar berada di memori, serta seluruh memori stack dan heap.


```typescript
@@filename(health.controller)
// Within the `HealthController`-class

@Get()
@HealthCheck()
check() {
  return this.health.check([
    () => this.memory.checkRSS('memory_rss', '150mb'),
  ]);
}
```


#### Indikator kesehatan microservice

`MicroserviceHealthIndicator` memeriksa apakah aplikasi Anda dapat terhubung ke [transport microservice](/microservices/basics), seperti Redis, NATS, atau TCP. Indikator ini memerlukan package `@nestjs/microservices` dan package dari transport terkait.

Teruskan `transport` dan `options` yang sama dengan yang Anda gunakan untuk klien transport tersebut. Contoh berikut memeriksa server Redis:

```typescript
@@filename(health.controller)
// Within the `HealthController`-class

@Get()
@HealthCheck()
check() {
  return this.health.check([
    () =>
      this.microservice.pingCheck<RedisOptions>('redis', {
        transport: Transport.REDIS,
        options: { host: 'localhost', port: 6379 },
      }),
  ]);
}
```

Jika koneksi tidak terbentuk dalam waktu satu detik, indikator bernilai `'down'`.

#### Indikator kesehatan gRPC

`GRPCHealthIndicator` memeriksa layanan [gRPC](/microservices/grpc) yang mengimplementasikan [protokol pemeriksaan kesehatan gRPC](https://github.com/grpc/grpc/blob/master/doc/health-checking.md) standar. Indikator ini memerlukan package `@nestjs/microservices`, `@grpc/grpc-js`, dan `@grpc/proto-loader`.

Argumen kedua adalah nama layanan yang akan ditanyakan. Indikator bernilai `'up'` jika layanan melaporkan `SERVING` dalam waktu satu detik.

```typescript
@@filename(health.controller)
// Within the `HealthController`-class

@Get()
@HealthCheck()
check() {
  return this.health.check([
    () =>
      this.grpc.checkService<GrpcOptions>('hero_service', 'hero.health.v1', {
        url: 'localhost:5000',
      }),
  ]);
}
```

#### Indikator kesehatan kustom

Dalam beberapa kasus, indikator kesehatan bawaan yang disediakan oleh `@nestjs/terminus` tidak mencakup semua kebutuhan pemeriksaan kesehatan Anda. Dalam kasus tersebut, Anda dapat membuat indikator kesehatan kustom.

Sebagian besar indikator kesehatan mengikuti pola yang sama: jalankan sebuah operasi, lalu tandai indikator sebagai `'up'` jika berhasil dan sebagai `'down'` jika gagal. `HealthIndicatorService` mengimplementasikan pola ini dengan `attempt()`. Untuk menunjukkan cara menyusun sebuah indikator, kita akan membuat contoh `QueueHealthIndicator`. Indikator ini memiliki status `'up'` selama [queue](/application/queues) `emails` merespons dalam waktu satu detik.

```typescript
@@filename(queue.health)
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { Queue } from 'bullmq';

@Injectable()
export class QueueHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    @InjectQueue('emails') private readonly queue: Queue,
  ) {}

  isHealthy(key: string) {
    return this.healthIndicatorService
      .check(key)
      .attempt(() => this.queue.getWaitingCount())
      .withSuccessData((waiting) => ({ waiting }))
      .withTimeout('1s');
  }
}
@@switch
import { getQueueToken } from '@nestjs/bullmq';
import { Injectable, Dependencies } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';

@Injectable()
@Dependencies(HealthIndicatorService, getQueueToken('emails'))
export class QueueHealthIndicator {
  constructor(healthIndicatorService, queue) {
    this.healthIndicatorService = healthIndicatorService;
    this.queue = queue;
  }

  isHealthy(key) {
    return this.healthIndicatorService
      .check(key)
      .attempt(() => this.queue.getWaitingCount())
      .withSuccessData((waiting) => ({ waiting }))
      .withTimeout('1s');
  }
}
```

`attempt()` menerima fungsi sync atau async dan menandai indikator sebagai `'up'` setelah berhasil diselesaikan. `withSuccessData()` menerima nilai yang dikembalikan oleh fungsi tersebut dan memilih data yang ditambahkan ke hasil (lihat [Data tambahan](#data-tambahan)). Jika fungsi melempar error, indikator ditandai sebagai `'down'` dan pesan error ditambahkan ke hasil. Dalam kedua kasus, waktu yang dibutuhkan fungsi dilaporkan sebagai `responseTime`. `withTimeout()` membatasi waktu yang dapat ditempuh oleh percobaan tersebut (lihat [Mengonfigurasi pemeriksaan](#mengonfigurasi-pemeriksaan)).

Selanjutnya, daftarkan indikator kesehatan sebagai provider:

```typescript
@@filename(health.module)
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './health.controller.js';
import { QueueHealthIndicator } from './queue.health.js';

@Module({
  controllers: [HealthController],
  imports: [TerminusModule, BullModule.registerQueue({ name: 'emails' })],
  providers: [QueueHealthIndicator],
})
export class HealthModule {}
```

Langkah terakhir adalah menambahkan indikator kesehatan baru ke endpoint pemeriksaan kesehatan:

```typescript
@@filename(health.controller)
import { HealthCheckService, HealthCheck } from '@nestjs/terminus';
import { Controller, Get } from '@nestjs/common';
import { QueueHealthIndicator } from './queue.health.js';

@Controller('health')
export class HealthController {
  constructor(
    private health: HealthCheckService,
    private queueHealthIndicator: QueueHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  healthCheck() {
    return this.health.check([
      () => this.queueHealthIndicator.isHealthy('queue'),
    ]);
  }
}
@@switch
import { HealthCheckService, HealthCheck } from '@nestjs/terminus';
import { Controller, Dependencies, Get } from '@nestjs/common';
import { QueueHealthIndicator } from './queue.health.js';

@Controller('health')
@Dependencies(HealthCheckService, QueueHealthIndicator)
export class HealthController {
  constructor(health, queueHealthIndicator) {
    this.health = health;
    this.queueHealthIndicator = queueHealthIndicator;
  }

  @Get()
  @HealthCheck()
  healthCheck() {
    return this.health.check([
      () => this.queueHealthIndicator.isHealthy('queue'),
    ]);
  }
}
```

Jika queue merespons tepat waktu, pemeriksaan kesehatan mengembalikan hasil berikut:

```json
{
  "status": "ok",
  "info": {
    "queue": { "status": "up", "waiting": 3, "responseTime": 4 }
  },
  "error": {},
  "details": {
    "queue": { "status": "up", "waiting": 3, "responseTime": 4 }
  }
}
```

> info **Petunjuk** Terminus mengeksekusi percobaan itu sendiri, sehingga Anda dapat meneruskan sebuah percobaan ke `health.check([...])` baik secara langsung (`this.queueHealthIndicator.isHealthy('queue')`) maupun dibungkus dalam sebuah fungsi, seperti pada contoh di atas.

##### Kontrol eksplisit dengan up() dan down()

Terkadang "sehat" berarti lebih dari sekadar "operasi tidak melempar error". Untuk menentukan statusnya sendiri, kembalikan `up()` atau `down()` secara langsung alih-alih menggunakan `attempt()`. Indikator berikut hanya sehat selama cache terhubung.

```typescript
@@filename(cache.health)
@Injectable()
export class CacheHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly cache: CacheService,
  ) {}

  async isHealthy(key: string) {
    const indicator = this.healthIndicatorService.check(key);
    const isConnected = await this.cache.isConnected();

    if (!isConnected) {
      return indicator.down('cache unreachable');
    }

    return indicator.up();
  }
}
```

Baik `up()` maupun `down()` menerima objek dengan data tambahan yang ditambahkan ke hasil, atau string yang ditambahkan sebagai property `message`.

##### Status degraded

Tidak setiap masalah membenarkan dikeluarkannya aplikasi dari rotasi. Cache yang tidak dapat dijangkau, misalnya, memperlambat aplikasi tetapi tidak merusaknya. Untuk kasus seperti itu, sebuah indikator dapat mengembalikan `degraded()`. Indikator yang mengalami degradasi tidak menggagalkan pemeriksaan kesehatan: indikator tersebut dicantumkan di bawah `info`, status keseluruhan menjadi `'degraded'`, dan kode status HTTP tetap `200`. Orkestrator tetap merutekan lalu lintas, sementara statusnya tetap terlihat di pemantauan.

```typescript
@@filename(cache.health)
// Within the `CacheHealthIndicator`-class
if (!isConnected) {
  return indicator.degraded('cache unreachable, serving without cache');
}
```

```json
{
  "status": "degraded",
  "info": {
    "cache": { "status": "degraded", "message": "cache unreachable, serving without cache" }
  },
  "error": {},
  "details": {
    "cache": { "status": "degraded", "message": "cache unreachable, serving without cache" }
  }
}
```

Seperti `up()` dan `down()`, `degraded()` menerima objek dengan data tambahan atau string pesan. Begitu ada indikator yang bernilai `'down'`, status keseluruhan menjadi `'error'` terlepas dari adanya indikator yang berstatus degraded.

> warning **Peringatan** Indikator kesehatan yang dibangun dengan `up()`, `down()`, dan `degraded()` melaporkan statusnya dengan mengembalikan salah satu dari ketiganya. Error yang dilempar oleh indikator semacam itu dianggap sebagai bug, bukan status tidak sehat: error tersebut membatalkan seluruh pemeriksaan kesehatan dan menghasilkan response `500` alih-alih `503`. Jika indikator Anda membungkus operasi yang dapat melempar error, gunakan `attempt()`, yang menerjemahkan error yang dilempar menjadi status `'down'`.

#### Mengonfigurasi pemeriksaan

Setiap pemeriksaan yang dibangun dengan `attempt()` mengembalikan sebuah `HealthCheckAttempt`. Ini mencakup indikator kustom Anda serta indikator bawaan, kecuali `HttpHealthIndicator` yang sudah deprecated. Sebelum percobaan dieksekusi, Anda dapat mengonfigurasinya dengan merangkai method-method di bawah ini. Urutan perangkaiannya tidak berpengaruh.

Setiap nilai waktu menerima milidetik atau string seperti `'200ms'`, `'2s'` atau `'15m'`.

##### Timeout

`withTimeout()` membatasi waktu yang dapat ditempuh oleh percobaan tersebut. Setelah waktunya habis, indikator ditandai sebagai `'down'` dan `AbortSignal` yang diterima fungsi Anda sebagai property `signal` dari argumennya akan dibatalkan. Teruskan `signal` tersebut ke operasi yang mendasarinya, misalnya ke `fetch()`, sehingga operasi tersebut juga dibatalkan, alih-alih terus berjalan di latar belakang.

```typescript
@@filename(health.controller)
// Within the `HealthController`-class
@Get()
@HealthCheck()
check() {
  return this.health.check([
    () => this.db.pingCheck('database').withTimeout('1.5s'),
    () => this.queueHealthIndicator.isHealthy('queue'),
  ]);
}
```

Jika queue dari indikator kustom tidak merespons dalam waktu satu detik, pemeriksaan kesehatan merespons dengan hasil berikut:

```json
{
  "status": "error",
  "info": {
    "database": { "status": "up", "responseTime": 12 }
  },
  "error": {
    "queue": { "status": "down", "message": "timeout of 1000ms exceeded", "responseTime": 1001 }
  },
  "details": {
    "database": { "status": "up", "responseTime": 12 },
    "queue": { "status": "down", "message": "timeout of 1000ms exceeded", "responseTime": 1001 }
  }
}
```

> warning **Peringatan** Opsi `timeout` dari indikator database, microservice, dan gRPC bawaan (mis., `this.db.pingCheck('database', {{ '{' }} timeout: 1500 {{ '}' }})`) sudah deprecated. Rangkaikan `.withTimeout()` pada percobaan yang dikembalikan sebagai gantinya.

##### Caching

Orkestrator biasanya melakukan polling pemeriksaan kesehatan setiap beberapa detik, dan beberapa pemeriksaan terlalu mahal untuk dijalankan pada setiap request. `cacheFor()` menyimpan hasil percobaan ke cache selama waktu yang ditentukan. Selama hasil yang masih baru tersedia, fungsi tidak dieksekusi lagi, dan pemeriksaan kesehatan yang berjalan bersamaan berbagi satu eksekusi yang sedang berlangsung. Cache dibagikan lintas request dan diberi kunci berdasarkan kunci indikator.

```typescript
@@filename(health.controller)
// Within the `HealthController`-class
@Get()
@HealthCheck()
check() {
  return this.health.check([
    () => this.db.pingCheck('database').withTimeout('1.5s').cacheFor('5s'),
  ]);
}
```

Hasil yang disajikan dari cache ditandai dengan `cachedResponse: true`:

```json
{
  "status": "ok",
  "info": {
    "database": { "status": "up", "responseTime": 12, "cachedResponse": true }
  },
  "error": {},
  "details": {
    "database": { "status": "up", "responseTime": 12, "cachedResponse": true }
  }
}
```

##### Pemeriksaan lambat

Dependensi yang masih merespons, tetapi lambat, tidak berstatus `'down'`. `degradedAfter()` menandai percobaan sebagai `'degraded'` alih-alih `'up'` jika berhasil tetapi membutuhkan waktu selama atau lebih lama dari waktu yang ditentukan. Kombinasikan dengan `withTimeout()` untuk menentukan kapan lambat berubah menjadi `'down'`.

```typescript
@@filename(health.controller)
// Within the `HealthController`-class
@Get()
@HealthCheck()
check() {
  return this.health.check([
    // < 200ms: up, 200-1000ms: degraded, > 1000ms: down
    () => this.db.pingCheck('database').degradedAfter('200ms').withTimeout('1s'),
  ]);
}
```

Jika database merespons setelah 800 milidetik, pemeriksaan kesehatan tetap merespons dengan kode status `200`, tetapi melaporkan status `'degraded'` (lihat [Status degraded](#status-degraded)):

```json
{
  "status": "degraded",
  "info": {
    "database": { "status": "degraded", "responseTime": 800 }
  },
  "error": {},
  "details": {
    "database": { "status": "degraded", "responseTime": 800 }
  }
}
```

##### Pemeriksaan non-kritis

Beberapa dependensi tidak diperlukan untuk melayani request. Jika queue `emails` tidak dapat dijangkau, misalnya, email dikirim kemudian, tetapi aplikasi tetap berfungsi. Anda ingin melihat masalah tersebut di pemeriksaan kesehatan, tetapi orkestrator tidak boleh mengeluarkan aplikasi dari rotasi. `degradedOnFailure()` menandai percobaan yang gagal sebagai `'degraded'` alih-alih `'down'`. Ini berlaku untuk error yang dilempar maupun untuk timeout. Pesan error tetap ada di dalam hasil.

```typescript
@@filename(health.controller)
// Within the `HealthController`-class
@Get()
@HealthCheck()
check() {
  return this.health.check([
    () => this.db.pingCheck('database').withTimeout('1.5s'),
    () => this.queueHealthIndicator.isHealthy('queue').degradedOnFailure(),
  ]);
}
```

Jika queue tidak merespons tepat waktu, pemeriksaan kesehatan merespons dengan kode status `200` dan hasil berikut:

```json
{
  "status": "degraded",
  "info": {
    "database": { "status": "up", "responseTime": 12 },
    "queue": { "status": "degraded", "message": "timeout of 1000ms exceeded", "responseTime": 1001 }
  },
  "error": {},
  "details": {
    "database": { "status": "up", "responseTime": 12 },
    "queue": { "status": "degraded", "message": "timeout of 1000ms exceeded", "responseTime": 1001 }
  }
}
```

Anda dapat menggabungkan kedua method pada percobaan yang sama. Percobaan yang lambat dan percobaan yang gagal keduanya akan berstatus `'degraded'`; hanya percobaan yang gagal yang memiliki `message`.

##### Data tambahan

Tiga method menambahkan data Anda sendiri ke hasil pemeriksaan:

- `withData()` menambahkan data statis ke setiap hasil, seperti tim yang memiliki dependensi tersebut.
- `withSuccessData()` mengambil data dari nilai yang dikembalikan oleh fungsi percobaan, saat pemeriksaan berhasil.
- `withFailureData()` mengambil data dari error, saat pemeriksaan gagal.

```typescript
this.healthIndicatorService
  .check('payments')
  .attempt(() => this.payments.ping())
  .withData({ owner: 'team-billing' })
  .withSuccessData((result) => ({ region: result.region }))
  .withFailureData((error) => ({ code: (error as PaymentError).code }));
```

Jika layanan pembayaran menolak koneksi, hasilnya terlihat seperti ini:

```json
{
  "status": "error",
  "info": {},
  "error": {
    "payments": { "status": "down", "message": "connect ECONNREFUSED 10.0.0.7:443", "owner": "team-billing", "code": "ECONNREFUSED", "responseTime": 4 }
  },
  "details": {
    "payments": { "status": "down", "message": "connect ECONNREFUSED 10.0.0.7:443", "owner": "team-billing", "code": "ECONNREFUSED", "responseTime": 4 }
  }
}
```

`withSuccessData()` dan `withFailureData()` menerima fungsi sync atau async, atau sebuah objek. Method ini juga berfungsi pada indikator bawaan, misalnya `this.db.pingCheck('database').withData({{ '{' }} owner: 'team-billing' {{ '}' }})`.

Perlu diingat hal-hal berikut saat Anda menambahkan data:

- Pemanggilan ke method yang sama akan digabungkan, dan pemanggilan terakhir yang digunakan.
- Kunci `status`, `responseTime`, dan `cachedResponse` dicadangkan oleh Terminus. Di dalam data Anda, kunci-kunci tersebut diabaikan dan sebuah peringatan dicatat sekali per indikator.

#### Logging

Secara default, Terminus mencatat error saat pemeriksaan kesehatan gagal. Saat timeout graceful shutdown dikonfigurasi, Terminus juga mencatat progres shutdown tersebut. Method `TerminusModule.forRoot()` memberi Anda kontrol lebih besar atas cara error dicatat, dan memungkinkan Anda mengambil alih logging sepenuhnya.

Bagian ini memandu Anda membuat logger kustom, `TerminusLogger`. Logger ini memperluas `ConsoleLogger` bawaan,
sehingga Anda dapat memilih bagian mana dari logger yang akan di-override.

> info **Petunjuk** Untuk mempelajari lebih lanjut tentang logger kustom di Nest, lihat [menginjeksi logger kustom](/application/logger#injecting-a-custom-logger).


```typescript
@@filename(terminus-logger.service)
import { Injectable, Scope, ConsoleLogger } from '@nestjs/common';

@Injectable({ scope: Scope.TRANSIENT })
export class TerminusLogger extends ConsoleLogger {
  error(message: any, stack?: string, context?: string): void;
  error(message: any, ...optionalParams: any[]): void;
  error(
    message: unknown,
    stack?: unknown,
    context?: unknown,
    ...rest: unknown[]
  ): void {
    // Override how error messages are logged here
  }
}
```

Setelah Anda membuat logger kustom, teruskan ke `TerminusModule.forRoot()`:

```typescript
@@filename(health.module)
@Module({
imports: [
  TerminusModule.forRoot({
    logger: TerminusLogger,
  }),
],
})
export class HealthModule {}
```


Untuk menekan semua pesan log dari Terminus, termasuk pesan error, atur opsi `logger` ke `false`:

```typescript
@@filename(health.module)
@Module({
imports: [
  TerminusModule.forRoot({
    logger: false,
  }),
],
})
export class HealthModule {}
```



Anda juga dapat mengonfigurasi cara error pemeriksaan kesehatan ditampilkan di log Anda.

| Gaya Log Error          | Deskripsi                                                                                                                        | Contoh                                                              |
|:------------------|:-----------------------------------------------------------------------------------------------------------------------------------|:---------------------------------------------------------------------|
| `json`  (default) | Mencetak ringkasan hasil pemeriksaan kesehatan sebagai objek JSON saat pemeriksaan gagal                                                    | <figure><img src="/assets/Terminus_Error_Log_Json.png" /></figure>   |
| `pretty`          | Mencetak ringkasan hasil pemeriksaan kesehatan dalam kotak berformat saat pemeriksaan gagal, menyoroti hasil yang berhasil dan gagal      | <figure><img src="/assets/Terminus_Error_Log_Pretty.png" /></figure> |

Untuk mengubah gaya log, gunakan opsi konfigurasi `errorLogStyle`:

```typescript
@@filename(health.module)
@Module({
  imports: [
    TerminusModule.forRoot({
      errorLogStyle: 'pretty',
    }),
  ]
})
export class HealthModule {}
```

#### Timeout graceful shutdown

Jika aplikasi Anda perlu menunda shutdown-nya, Terminus dapat menanganinya untuk Anda dengan opsi `gracefulShutdownTimeoutMs` (dalam milidetik, default `0`).
Pengaturan ini sangat berguna dengan orkestrator seperti Kubernetes.
Dengan mengatur penundaan yang sedikit lebih lama dari interval pemeriksaan kesiapan, Anda dapat mencapai zero downtime saat mematikan kontainer: begitu sinyal terminasi diterima, pemeriksaan kesehatan melaporkan `'shutting_down'` dengan kode status `503`, sehingga orkestrator berhenti merutekan lalu lintas baru sementara aplikasi menyelesaikan request yang sedang berlangsung selama masa penundaan.

```typescript
@@filename(health.module)
@Module({
  imports: [
    TerminusModule.forRoot({
      gracefulShutdownTimeoutMs: 1000,
    }),
  ]
})
export class HealthModule {}
```

> warning **Peringatan** Penundaan hanya diterapkan pada `SIGTERM`, yang merupakan sinyal yang dikirim orkestrator seperti Kubernetes saat menghentikan kontainer. Sinyal lain (mis. `SIGINT` dari `Ctrl+C`) tetap mengalihkan pemeriksaan kesehatan ke `'shutting_down'` tetapi langsung mematikan aplikasi. Pastikan [shutdown hooks](/fundamentals/lifecycle-events#penutupan-aplikasi) diaktifkan; jika tidak, Terminus tidak akan pernah menerima sinyal tersebut.

#### Dokumentasi Swagger

Jika package `@nestjs/swagger` terpasang, decorator `@HealthCheck()` akan mendokumentasikan endpoint untuk Anda. Decorator ini mendeskripsikan response `200` dan `503` serta mendaftarkan dua schema yang dibagikan oleh semua endpoint pemeriksaan kesehatan Anda: `TerminusHealthCheckResult` dan `TerminusHealthIndicatorResult`.

Untuk menonaktifkan dokumentasi bagi sebuah endpoint, atur opsi `swaggerDocumentation` ke `false`:

```typescript
@@filename(health.controller)
// Within the `HealthController`-class
@Get()
@HealthCheck({ swaggerDocumentation: false })
check() {
  return this.health.check([]);
}
```

#### Bundling

Terminus memuat peer dependency opsionalnya (misalnya, `@nestjs/typeorm` atau `@nestjs/mongoose`) menggunakan `import()`, sehingga bundler dapat menyertakannya. Jika build Anda menjaga `node_modules` tetap eksternal, yang merupakan bawaan dari Nest CLI, Anda tidak perlu melakukan apa pun.

Jika Anda melakukan bundle pada aplikasi Anda bersama dengan dependensinya, bundler juga akan mencari peer dependency opsional yang belum Anda instal, dan build akan gagal. Tandai package tersebut sebagai eksternal. Misalnya, dengan esbuild:

```typescript
await build({
  entryPoints: ['dist/main.js'],
  bundle: true,
  platform: 'node',
  external: ['@nestjs/mongoose', '@nestjs/sequelize', '@mikro-orm/core'],
});
```

Dengan webpack atau Rspack, gunakan opsi `externals` atau `IgnorePlugin`. Rollup, Rolldown, dan Vite secara bawaan menjaga package yang tidak dapat di-resolve tetap eksternal.

Package `@nestjs/swagger` merupakan pengecualian: Terminus memuatnya dengan `require()`, yang hanya diikuti oleh webpack. Dengan bundler lain, jaga `@nestjs/swagger` tetap eksternal, atau endpoint pemeriksaan kesehatan akan hilang di [dokumentasi Swagger](#dokumentasi-swagger). Endpoint tersebut juga hilang pada bundle CommonJS yang dibuat dengan esbuild, yaitu output bawaannya untuk `platform: 'node'`, karena Terminus tidak dapat memuat package tersebut di sana.

#### Pengujian

Untuk menguji bagaimana aplikasi Anda melaporkan dependensi yang gagal, ganti indikator tersebut dalam [pengujian end-to-end](/fundamentals/testing#end-to-end-testing):

```typescript
const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
  .overrideProvider(QueueHealthIndicator)
  .useValue({
    isHealthy: () => ({ queue: { status: 'down', message: 'queue unreachable' } }),
  })
  .compile();

const app = moduleRef.createNestApplication();
await app.init();

await request(app.getHttpServer()).get('/health').expect(503);
```

> info **Petunjuk** `@nestjs/terminus` dipublikasikan sebagai ES module. Jika pengujian Anda dijalankan dengan Jest, lihat [panduan migrasi](/migration-guide#testing-stack).

#### Observabilitas

Pemeriksaan kesehatan menjawab satu pertanyaan bagi orkestrator: haruskah instance ini menerima lalu lintas? Pemeriksaan ini tidak memberi tahu Anda route mana yang menjadi lebih lambat setelah deploy terakhir, atau apa yang sedang dikerjakan oleh instance yang gagal pada readiness probe-nya. [NestJS Observe](https://www.observe.nestjs.com/?ref=docs-terminus 'NestJS Observe'), platform observabilitas resmi kami, merekam sisanya - request, job, error, query, dan trace, ditambah CPU, memori, dan penundaan event loop yang diambil sampelnya dari dalam setiap instance - dan dua pengaturannya bekerja berdampingan dengan pemeriksaan dalam bab ini.

Probe memanggil endpoint kesehatan setiap beberapa detik, dan jika dibiarkan masuk, mereka akan mengubur lalu lintas sebenarnya di dalam metrik request. Kecualikan probe tersebut dengan opsi `http.ignore` pada SDK (lihat [Mengabaikan operasi yang bising](/observability/sdk#mengabaikan-operasi-yang-tidak-perlu)):

```typescript
@@filename(app.module)
ObserveModule.forRoot({
  // ...
  http: { ignore: ['/health'] },
});
```

Liveness check yang lolos juga tidak berarti ada sesuatu yang sedang dilayani. Untuk aplikasi yang berjalan sepanjang waktu, peringatan bawaan akan mengirimi Anda email saat aplikasi menjadi senyap atau tingkat error-nya menjadi tidak biasa, di setiap paket termasuk paket gratis. Lihat bab [Observabilitas](/observability/overview).

#### Contoh lainnya

[Sampel kitchen sink](https://github.com/nestjs/terminus/tree/master/sample/000-kitchen-sink-app) adalah aplikasi kecil yang menggabungkan sebagian besar isi bab ini: liveness check dan readiness check, indikator kesehatan bawaan dan kustom, status `'degraded'`, serta pengujian. Sampel ini tidak memerlukan database.

Lebih banyak contoh yang berfungsi, satu untuk setiap indikator kesehatan bawaan, tersedia di [direktori sampel Terminus](https://github.com/nestjs/terminus/tree/master/sample).
