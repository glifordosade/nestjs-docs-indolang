### Panduan migrasi

Artikel ini memandu Anda melakukan migrasi dari NestJS versi 11 ke versi 12. Versi 12 berfokus pada package ESM, nilai default CLI yang diperbarui, dukungan kelas satu untuk validasi dan serialisasi berbasis [Standard Schema](https://standardschema.dev/), serta dukungan [observability](/observability/overview) bawaan.

> info **Petunjuk** Jika proyek Anda menggunakan versi mayor yang lebih lama dari v11, lihat [Kompatibilitas versi](/faq/versions) untuk panduan membawanya ke v11 terlebih dahulu.

#### Memperbarui package

Mulailah dengan memperbarui Nest CLI itu sendiri, karena perintah upgrade yang digunakan di bawah ini disertakan di dalamnya:

```bash
$ npm i -g @nestjs/cli@latest @nestjs/schematics@latest
```

Jika proyek Anda menyimpan CLI sebagai dev dependency lokal, perbarui juga di sana, bersamaan dengan TypeScript. `@nestjs/schematics` v12 memerlukan TypeScript 6 sebagai peer dependency, sehingga npm menolak memasangnya bersama TypeScript 5:

```bash
$ npm i -D @nestjs/cli@latest @nestjs/schematics@latest typescript@^6
```

Jika npm masih melaporkan konflik peer dependency, lockfile Anda kemungkinan besar mengunci rilis `ts-jest` atau `typescript-eslint` yang lebih lama yang tidak menerima TypeScript 6. Keduanya disertakan dalam proyek yang dihasilkan oleh CLI v11. Jalankan `npm update ts-jest typescript-eslint` untuk memindahkannya ke rilis yang lebih baru dalam rentang versinya saat ini, lalu jalankan perintah di atas lagi.

Proyek yang dihasilkan oleh CLI v11 sebelum Agustus 2025 juga mencantumkan `@swc/cli` 0.6, yang tidak diterima oleh `@nestjs/cli` v12. Jika pesan kesalahan menyebutkannya, tambahkan `@swc/cli@0.8` ke perintah yang sama.

Setelah CLI terbaru terpasang, jalankan `nest upgrade` dari root proyek Anda:

```bash
$ nest upgrade
```

Perintah tersebut memindahkan setiap package `@nestjs/*` yang dikenali ke versi mayor yang kompatibel dengan v12 sekaligus, sehingga framework, adapter platform, dan package pendamping tetap sinkron, lalu memasangnya. Perintah ini juga menaikkan TypeScript ke v6 dan menerapkan bagian mekanis dari migrasi yang dijelaskan dalam panduan ini (opsi webpack `nest-cli.json`, perubahan `playground` GraphQL dan transport subscription, penggantian package NATS, serta opsi validasi `@nestjs/config`). Terakhir, perintah ini mencetak laporan tentang semua yang diubahnya, ditambah catatan mengenai perubahan perilaku yang tidak dapat dimigrasikan secara otomatis. Untuk melihat laporan tersebut tanpa menyentuh file Anda, jalankan perintah dengan `--dry-run` terlebih dahulu. Lihat [nest upgrade](/cli/usages#nest-upgrade) untuk daftar lengkap langkah dan opsi.

> info **Petunjuk** `nest upgrade` menggantikan alur manual [npm-check-updates (ncu)](https://npmjs.com/package/npm-check-updates) yang sebelumnya direkomendasikan di sini. Anda tetap dapat memperbarui package secara manual jika mau; yang terpenting adalah setiap package Nest berpindah ke versi mayor yang sama sekaligus. Perintah ini hanya menaikkan dependency CLI di dalam proyek Anda, itulah sebabnya Anda memperbarui binary global terlebih dahulu.

#### Persyaratan Node.js

Persyaratan Node.js berbeda tergantung pada apakah Anda sedang **menjalankan** aplikasi atau **menghasilkan** kode dengan CLI:

| Yang Anda lakukan | Minimum Node.js |
| --- | --- |
| Menjalankan aplikasi Nest 12 | **v20.19+**, atau **v22.12+** pada lini 22.x |
| `nest new`, `nest generate`, `nest upgrade` (`@nestjs/schematics`) | **v22.22.3+**, **v24.15+**, atau **v26+** |

`@nestjs/core` sendiri masih mendeklarasikan `>= 20`, tetapi package v12 bersifat ESM-only, dan mengonsumsinya dari aplikasi CommonJS bergantung pada `require(esm)`, yang aktif tanpa flag hanya mulai dari Node.js 20.19 dan 22.12 ke atas. Lini 21.x tidak pernah menerimanya dan tidak didukung. `nest upgrade` memberlakukan aturan ini secara ketat dan menolak berjalan pada rilis yang lebih lama.

AWS Lambda menonaktifkan `require(esm)` secara default pada runtime Node.js 20, 22, dan 24 miliknya, meskipun rilis Node.js upstream yang bersangkutan mengaktifkannya. Untuk menjalankan aplikasi CommonJS Nest 12 pada runtime Lambda tersebut, aktifkan melalui variabel lingkungan `NODE_OPTIONS` fungsi tersebut:

```text
NODE_OPTIONS=--experimental-require-module
```

Jika `NODE_OPTIONS` sudah berisi flag lain, tambahkan flag ini ke nilai yang sudah ada. Lihat [dokumentasi AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/lambda-nodejs.html#nodejs-experimental) untuk detail dan batasan dukungan fitur eksperimental.

Skematik CLI memiliki batas minimum sendiri yang lebih tinggi: `@nestjs/schematics` memerlukan **Node.js v22.22.3+, v24.15+, atau v26+**, yang diwarisi dari Angular devkit tempat ia dibangun. Oleh karena itu, proses scaffolding dan upgrade memerlukan runtime yang lebih baru dibandingkan saat menjalankan framework. Lini 23.x dan 25.x, serta rilis 22.x dan 24.x yang lebih awal, tidak termasuk.

> info **Petunjuk** Cara paling sederhana untuk memenuhi semua persyaratan adalah dengan menjalankan rilis LTS aktif terbaru. Pilih batas minimum hanya jika Anda memiliki alasan khusus untuk tetap di sana. Jika Anda melakukannya, ingatlah bahwa Node.js 20.19 cukup untuk menjalankan aplikasi Anda, tetapi tidak untuk menggunakan generator CLI.

#### Package ESM

Semua package inti Nest kini dirilis sebagai ESM. Bagi sebagian besar aplikasi yang sudah ada, hal ini jauh lebih tidak mengganggu dibandingkan beberapa tahun yang lalu, karena rilis Node.js modern mendukung `require(esm)`.

> info **Petunjuk** Memigrasikan aplikasi **Anda sendiri** ke ESM sepenuhnya bersifat opsional dan **bukan** bagian dari upgrade ke v12. Karena package ESM Nest dapat dikonsumsi dari CommonJS melalui `require(esm)`, aplikasi CommonJS dapat melakukan upgrade ke v12 dan tetap menggunakan CommonJS selama yang Anda inginkan; `nest upgrade` sengaja membiarkan format module Anda tetap apa adanya. Apakah Anda ingin beralih adalah soal preferensi. Jika Anda memutuskan untuk beralih, dua bagian terakhir panduan ini, [Beralih proyek Anda ke ESM](#mengalihkan-proyek-anda-ke-esm) dan [Memindahkan kode Anda sendiri ke ESM](#memindahkan-kode-anda-sendiri-ke-esm), akan memandu Anda melaluinya.

Dalam praktiknya, ini berarti:

- Banyak aplikasi CommonJS yang ada tetap berjalan tanpa penulisan ulang penuh
- Tinjau skrip bootstrap khusus, perkakas build, dan test runner jika membuat asumsi tentang package CommonJS-only
- Jika Anda memelihara bundler atau konfigurasi runtime khusus, pastikan sesuai dengan format module yang benar-benar digunakan proyek Anda
- Dalam aplikasi CommonJS, `@nestjs/axios` memuat build ESM dari `axios`, sedangkan import `axios` Anda sendiri memuat build CommonJS. Untuk kesalahan dari `HttpService`, gunakan `axios.isAxiosError(error)` alih-alih `instanceof AxiosError`. Tetapkan default di `HttpModule.register()` dan interceptor pada `httpService.axiosRef`, karena `axios.defaults` dan `axios.interceptors` global tidak lagi menjangkau `HttpService`.

Untuk proyek baru, CLI kini memungkinkan Anda memilih antara tata letak proyek CommonJS dan ESM.

#### Nilai default proyek baru

`nest new` kini meminta Anda memilih apakah akan menghasilkan proyek CommonJS atau ESM.

- Proyek ESM menggunakan Vitest secara default (proyek CommonJS menggunakan Jest)
- Semua proyek yang dihasilkan menggunakan oxlint secara default

Ini hanya mengubah apa yang di-scaffold oleh CLI untuk Anda. Proyek yang sudah ada dapat mempertahankan perkakas mereka saat ini dan bermigrasi sesuai jadwal mereka sendiri.

#### Stack pengujian

Utilitas pengujian Nest tetap sama. Perubahan utamanya adalah stack default yang digunakan oleh proyek ESM yang dihasilkan serta oleh repository dan contoh milik framework itu sendiri: Vitest kini menjadi default utama untuk alur kerja ESM.

Jika aplikasi Anda sudah menggunakan test runner yang berbeda, Anda tidak perlu segera bermigrasi. `@nestjs/testing` tetap agnostik terhadap test runner.

> warning **Peringatan** Jika Anda tetap menggunakan Jest, perhatikan bahwa Jest hanya dapat memuat package v12 yang bersifat ESM-only pada Node.js v24.9 atau yang lebih baru (versi yang lebih lama gagal dengan `ERR_REQUIRE_ASYNC_MODULE`). Jalankan rangkaian pengujian Anda pada Node.js v24.9+, atau pertimbangkan untuk bermigrasi ke Vitest. `nest upgrade` menaikkan Jest ke v30 dan memperingatkan tentang hal ini.

Saat Anda memutuskan untuk bermigrasi:

- Perbarui skrip `test`, `test:watch`, `test:cov`, dan `test:e2e` Anda
- Tinjau semua global khusus runner dan ganti dengan padanan Vitest jika diperlukan
- Periksa import `supertest` Anda pada pengujian E2E jika pengaturan Vitest Anda mengharapkan default import

#### Nilai default linting

Proyek yang baru dihasilkan menggunakan oxlint secara default. Anda hanya perlu bermigrasi jika ingin repository Anda sesuai dengan scaffolding CLI yang baru.

#### Schema decorator route

Nest menambahkan opsi `schema` baru ke decorator parameter route seperti `@Body()`, `@Query()`, `@Param()`, dan `@RawBody()`. Metadata schema dirancang untuk library yang kompatibel dengan [Standard Schema](https://standardschema.dev/) seperti Zod, Valibot, dan ArkType.

Sebagai contoh:

```typescript
@Post()
create(@Body({ schema: createUserSchema }) body: CreateUserDto) {
  return this.usersService.create(body);
}

@Get(':id')
findOne(@Param('id', { schema: z.coerce.number().int().positive() }) id: number) {
  return this.usersService.findOne(id);
}
```

Secara terpisah, decorator tersebut hanya melampirkan metadata schema. Untuk memvalidasi terhadapnya, daftarkan `StandardSchemaValidationPipe` bawaan:

```typescript
app.useGlobalPipes(new StandardSchemaValidationPipe());
```

Ini adalah alternatif schema-first untuk alur tradisional `ValidationPipe` ditambah `class-validator`. Schema yang sama juga dapat digunakan untuk pembuatan OpenAPI (lihat [Standard Schema (Zod, Valibot)](/openapi/introduction#standard-schema-zod-valibot)).

Pendekatan berbasis decorator yang sudah ada tetap didukung sepenuhnya, dan tidak ada rencana untuk menghapusnya. Opsi `schema` adalah pilihan tambahan bagi tim yang lebih menyukai library schema-first seperti Zod.

#### Serialisasi Standard Schema

Nest juga memperkenalkan `StandardSchemaSerializerInterceptor`, yang memvalidasi dan mentransformasi response keluar dengan ekosistem Standard Schema yang sama.

```typescript
@UseInterceptors(StandardSchemaSerializerInterceptor)
@SerializeOptions({ schema: userResponseSchema })
@Get(':id')
findOne(@Param('id') id: string) {
  return this.usersService.findOne(id);
}
```

Gunakan saat Anda menginginkan schema, alih-alih decorator `class-transformer`, untuk mengatur pembentukan response.

#### Konfigurasi IDE GraphQL

GraphiQL kini menjadi IDE GraphQL default. Jika Anda perlu menyesuaikannya, teruskan objek opsi `graphiql` alih-alih menetapkan `graphiql: true`.

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  graphiql: {
    url: '/graphql',
    headers: {
      authorization: 'Bearer <token>',
    },
    shouldPersistHeaders: true,
    isHeadersEditorEnabled: true,
  },
});
```

Ini menyesuaikan endpoint IDE dan perilaku editor sambil tetap mengaktifkan GraphiQL.

#### Transport subscription GraphQL

Rilis `@nestjs/graphql` terbaru menghapus dukungan untuk `subscriptions-transport-ws`. Gunakan `graphql-ws` untuk subscription GraphQL sebagai gantinya.

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  subscriptions: {
    'graphql-ws': true,
  },
});
```

Jika aplikasi Anda masih bergantung pada `subscriptions-transport-ws`, rencanakan migrasi tersebut sebagai bagian dari upgrade package GraphQL Anda.

#### NATS v3

Package microservices kini menargetkan NATS v3, yang mencakup perubahan dependency yang bersifat breaking. Jika Anda menggunakan transport NATS, ganti package `nats` lama dengan `@nats-io/transport-node`:

```bash
$ npm uninstall nats
$ npm install @nats-io/transport-node
```

Jika aplikasi Anda mengimpor helper NATS secara langsung, pasang `@nats-io/nats-core` juga dan perbarui import tersebut. NATS v3 juga menghapus helper `StringCodec` dan `JSONCodec`. Sebagai contoh, helper `headers()` kini berasal dari `@nats-io/nats-core`:

```typescript
import * as nats from '@nats-io/nats-core';
import { NatsRecordBuilder } from '@nestjs/microservices';

const headers = nats.headers();
headers.set('x-version', '1.0.0');

const record = new NatsRecordBuilder(payload).setHeaders(headers).build();
return this.client.send('record-builder-duplex', record);
```

Tinjau juga serializer atau deserializer kustom apa pun. Nest kini menserialisasi paket NATS sebagai string JSON, dan deserializer NATS kustom menerima objek pesan NATS penuh alih-alih `Uint8Array` mentah. Dalam praktiknya, deserializer kustom harus membaca payload dengan `msg.json()` alih-alih mendekode byte secara manual.

#### Plugin Fastify

Nest v12 hanya mendukung v10 dari `@fastify/static` dan `@fastify/multipart`. Setelah package Nest Anda berada di v12, perbarui yang Anda gunakan:

```bash
$ npm i @fastify/static@10 @fastify/multipart@10
```

Di `@fastify/static` v10, callback `setHeaders` dari `useStaticAssets()` menerima Fastify reply alih-alih response mentah, jadi panggil `reply.header()` alih-alih `res.setHeader()`:

```typescript
app.useStaticAssets({
  root: join(__dirname, '..', 'public'),
  setHeaders: (reply) => {
    reply.header('Cache-Control', 'public, max-age=3600');
  },
});
```

Di `@fastify/multipart` v10, `request.saveRequestFiles()` tidak lagi mengembalikan array. Baca file dari property `files`:

```typescript
const { files } = await request.saveRequestFiles();
```

#### Urutan lifecycle hook

Lifecycle hook kini dipanggil berdasarkan level hierarki komponen. Hal ini dapat mengubah urutan eksekusi hook seperti `onModuleInit`, `onApplicationBootstrap`, dan shutdown hook ketika beberapa provider atau module saling bergantung satu sama lain.

Jika aplikasi Anda bergantung pada urutan hook tertentu di antara provider yang saling terkait, tinjau alur tersebut selama proses upgrade dan perbarui asumsi apa pun pada logika inisialisasi, logika teardown, atau pengujian.

#### `@Optional()` tidak lagi diwarisi oleh konstruktor yang dideklarasikan ulang

Nest kini membaca penanda opsional parameter konstruktor dari class yang mendeklarasikan konstruktor tersebut. Subclass yang mendeklarasikan konstruktornya sendiri tidak lagi mewarisi penanda dari konstruktor induknya, sehingga Nest melempar `UnknownDependenciesException` pada kondisi ketika v11 sebelumnya menyelesaikan parameter tersebut sebagai `undefined`.

Hal ini disengaja: dependency yang benar-benar hilang sebelumnya diselesaikan menjadi `undefined` secara diam-diam. Deklarasikan kembali penanda tersebut pada konstruktor subclass:

```typescript
@Injectable()
class Child extends Base {
  constructor(@Optional() options?: Options) {
    super(options);
  }
}
```

Mulai NestJS v12.1, subclass tanpa konstruktornya sendiri tetap mempertahankan penanda opsional dari konstruktor induknya, seperti pada v11. Versi 12.0.x juga menghapusnya dalam kasus ini.

#### class-validator dan class-transformer

Alur kerja berbasis decorator yang ada tetap berjalan di v12. `ValidationPipe` dan `ClassSerializerInterceptor` tetap didukung dan masih cocok untuk proyek DTO berbasis class.

Versi 12 memperluas opsi bawaan alih-alih menggantikan opsi yang sudah ada:

- Gunakan `ValidationPipe` ketika DTO Anda berbasis class dan mengandalkan decorator
- Gunakan `StandardSchemaValidationPipe` ketika library validasi Anda sudah mengekspos schema yang kompatibel dengan Standard Schema
- Gunakan `ClassSerializerInterceptor` ketika pembentukan response Anda didasarkan pada `class-transformer`
- Gunakan `StandardSchemaSerializerInterceptor` ketika bentuk response Anda harus diturunkan dari schema

#### Config module

`@nestjs/config` beralih dari validasi khusus Joi ke [Standard Schema](https://standardschema.dev/). Opsi `validationSchema` kini menerima schema apa pun yang kompatibel dengan Standard Schema, seperti Zod, Valibot, atau ArkType.

```typescript
import { z } from 'zod';

ConfigModule.forRoot({
  validationSchema: z.object({
    NODE_ENV: z
      .enum(['development', 'production', 'test', 'provision'])
      .default('development'),
    PORT: z.coerce.number().default(3000),
  }),
});
```

Karena validasi tidak lagi terikat pada satu library saja, kami kini merekomendasikan library Standard Schema modern seperti Zod untuk proyek baru, dan [bab Konfigurasi](/application/configuration#validasi-schema) telah ditulis ulang berdasarkan hal tersebut.

Schema Joi yang sudah ada tetap berfungsi, dengan dua catatan:

- Anda harus upgrade ke **Joi v18 atau lebih baru**, yang mengimplementasikan spesifikasi Standard Schema
- Pengaturan khusus library yang sebelumnya diteruskan langsung di bawah `validationOptions` kini ditempatkan di bawah `validationOptions.libraryOptions`

```typescript
// Before
validationOptions: {
  allowUnknown: false,
  abortEarly: true,
},

// After
validationOptions: {
  libraryOptions: {
    allowUnknown: false,
    abortEarly: true,
  },
},
```

Untuk schema Joi, `@nestjs/config` tetap mempertahankan nilai bawaan historisnya yaitu `allowUnknown: true` dan `abortEarly: false`, lalu menggabungkan apa pun yang Anda teruskan di atasnya.

#### Terminus module

API health indicator lama, yang sudah deprecated pada versi 11, telah dihapus. Jika health indicator kustom Anda masih memperluas `HealthIndicator` atau melempar `HealthCheckError`, migrasikan ke `HealthIndicatorService`.

**Pendekatan Sebelumnya**

Sebelum versi 12, health indicator kustom dapat melaporkan status tidak sehat dengan melempar `HealthCheckError`:

```typescript
@Injectable()
export class DogHealthIndicator extends HealthIndicator {
  constructor(private readonly dogService: DogService) {
    super();
  }

  async isHealthy(key: string) {
    const badboys = await this.dogService.getBadboys();
    const isHealthy = badboys.length === 0;
    const result = this.getStatus(key, isHealthy, { badboys: badboys.length });

    if (!isHealthy) {
      throw new HealthCheckError('Dog check failed', result);
    }

    return result;
  }
}
```

**Pendekatan yang Diperbarui (NestJS Terminus v12)**

Pada versi 12, health indicator mengembalikan hasilnya dalam kedua kasus. Melempar error bukan lagi cara untuk melaporkan status tidak sehat. Indicator dapat mengembalikan `up()` / `down()` secara eksplisit, atau menyerahkan operasi ke `attempt()`, yang menandai indicator sebagai `'down'` ketika operasi melempar error:

```typescript
@Injectable()
export class DogHealthIndicator {
  constructor(
    private readonly dogService: DogService,
    // Inject the `HealthIndicatorService` provided by the `TerminusModule`
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  async isHealthy(key: string) {
    const indicator = this.healthIndicatorService.check(key);
    const badboys = await this.dogService.getBadboys();

    if (badboys.length > 0) {
      // Mark the indicator as "down" and add additional info to the response
      return indicator.down({ badboys: badboys.length });
    }

    // Mark the health indicator as "up"
    return indicator.up();
  }
}
```

Jika indicator hanya perlu mengetahui apakah suatu operasi berhasil (misalnya, bahwa layanan dog dapat dijangkau), `attempt()` adalah bentuk yang lebih ringkas:

```typescript
isHealthy(key: string) {
  return this.healthIndicatorService
    .check(key)
    .attempt(() => this.dogService.ping())
    .withTimeout(1000);
}
```

Opsi `timeout` pada indicator basis data, microservice, dan gRPC bawaan (misalnya, `db.pingCheck('database', {{ '{' }} timeout: 1500 {{ '}' }})`) sudah deprecated. Sebagai gantinya, rangkai `.withTimeout(1500)` pada attempt yang dikembalikan. Lihat [bab Terminus](/reliability/terminus#mengonfigurasi-pemeriksaan) untuk detailnya.

#### Penghentian webpack dalam alur kerja CLI

Rilis v12 juga menandai peralihan dari alur kerja CLI yang berpusat pada webpack. Rspack kini menjadi bundler bawaan untuk monorepo, dan flag CLI `--webpack` / `--webpackPath` (serta padanannya `webpack` / `webpackConfigPath` di `nest-cli.json`) sudah deprecated dan digantikan oleh `--builder rspack`. Jika pembuatan proyek atau konfigurasi build Anda bergantung pada webpack, rencanakan untuk memigrasikannya seiring waktu.

CLI juga menambahkan `bun` sebagai package manager yang didukung, dan schematic `decorator` kini menghasilkan decorator dalam bentuk `Reflector.createDecorator()`. Schematic `angular` telah dihapus.

#### Perintah dan flag CLI baru

CLI menambahkan perintah `deploy` yang meneruskan ke [Mau](https://mau.nestjs.com/), dengan memasang `@nestjs/mau` sebagai dev dependency pada penggunaan pertama:

```bash
$ nest deploy
```

`nest build` dan `nest start` juga mendapatkan beberapa opsi baru:

- `--rspackPath [path]`: jalur ke berkas konfigurasi Rspack, padanan dari `--webpackPath` yang sudah deprecated
- `--emit-declarations`: menghasilkan berkas `.d.ts` saat menggunakan builder SWC (juga tersedia sebagai `emitDeclarations` di `nest-cli.json`)
- `--no-type-check`: menonaktifkan pemeriksaan tipe SWC secara eksplisit
- `--silent`: menyembunyikan log informasi compiler

`nest build` juga mendukung `--parallel [concurrency]`, yang membangun proyek monorepo secara paralel ketika digabungkan dengan `--all`. Selain itu, `nest-cli.json` menambahkan properti `includeLibraryAssets` untuk menyalin aset library ke dalam build aplikasi.

#### Diagnostik konflik route

Nest mendaftarkan route sesuai urutan deklarasi. Pada adapter yang sensitif terhadap urutan seperti Express, hal ini berarti `@Get(':id')` dapat menutupi `@Get('me')` yang dideklarasikan setelahnya secara diam-diam. v12 menambahkan dua opsi **opt-in** pada `NestApplicationOptions` untuk mengatasi hal ini:

```typescript
const app = await NestFactory.create(AppModule, {
  routeConflictPolicy: { duplicate: 'error', shadow: 'warn' },
  routeResolutionStrategy: 'specificity',
});
```

Keduanya secara bawaan menggunakan perilaku sebelumnya, sehingga aplikasi yang sudah ada tidak terpengaruh kecuali Anda mengaturnya. Lihat [bab Controllers](/controllers#konflik-route-dan-urutan-resolusi) untuk penjelasan lengkapnya.

#### Kode error yang dapat dibaca mesin

`HttpExceptionOptions` menerima properti `errorCode` baru. Properti ini diserialisasi ke dalam body response, sehingga klien dapat bercabang berdasarkan pengidentifikasi yang stabil alih-alih mengurai string pesan:

```typescript
throw new BadRequestException('Password is too weak', {
  errorCode: 'WEAK_PASSWORD',
});
```

Lihat [Kode error yang dapat dibaca mesin](/exception-filters#kode-error-yang-dapat-dibaca-mesin) pada bab Exception filters.

#### Parameter logging terstruktur

`ConsoleLogger` kini memperlakukan objek biasa yang diteruskan setelah pesan sebagai parameter terstruktur yang dilampirkan ke entri log yang sama, alih-alih memancarkannya sebagai catatan terpisah:

```typescript
logger.log('User created', { userId: 1, email: 'foo@bar.com' });
```

Dalam mode JSON, objek tersebut disarangkan di bawah kunci `params`, atau disebarkan ke objek akar jika Anda mengaktifkan `flattenParams`. Perilaku ini aktif secara bawaan di v12; atur `structuredParams: false` untuk memulihkan perilaku sebelumnya. Lihat [Parameter logging terstruktur](/application/logger#structured-logging-params) pada bab Logger.

#### Dukungan observability bawaan

Versi 12 menambahkan dukungan observability kelas satu melalui SDK resmi [`@nestjs/observe`](/observability/overview). Alih-alih melampirkan agen APM Node.js generik ke server HTTP, SDK ini terhubung langsung ke request lifecycle milik Nest melalui opsi aplikasi `instrument`. Hasilnya, request, job, error, dan trace dilaporkan dalam konteks controller, provider, resolver, dan consumer queue Anda.

```typescript
// app.module.ts
import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [ObserveModule.forRoot({ serviceId: 'cats-app' })],
})
export class AppModule {}
```

```typescript
// main.ts
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

const app = await NestFactory.create(AppModule, {
  instrument: ObserveInstrument,
});
```

Tidak ada yang perlu dimigrasikan di sini: ini adalah kapabilitas opt-in baru. Lihat [bab Observability](/observability/overview) untuk cakupan auto-instrumentation, dan [referensi SDK](/observability/sdk) untuk opsi konfigurasi.

#### Perubahan penting lainnya dalam rilis ini

Bergantung pada package Nest yang Anda gunakan, Anda mungkin juga perlu meninjau perubahan berikut:

- **Signature transform pipe** telah disempurnakan untuk keamanan tipe yang lebih kuat, dan `ArgumentMetadata` kini menerima parameter generik. Pipe kustom dengan signature yang ditulis manual mungkin perlu disesuaikan tipenya.
- **Format error `ValidationPipe`**: opsi `errorFormat` baru (`'list'` atau `'grouped'`) mengontrol bentuk response error validasi.
- **Exception filter gRPC**: `GrpcExceptionFilter`, beserta serangkaian exception khusus status, memetakan error ke kode status gRPC yang tepat alih-alih `UNKNOWN`. Lihat [bab gRPC](/microservices/grpc#penanganan-exception).
- **Pola regex Kafka**: `@MessagePattern()` dan `@EventPattern()` kini menerima `RegExp` pada transport Kafka. Lihat [bab Kafka](/microservices/kafka#pola-ekspresi-reguler).
- **WebSocket gateway dengan cakupan request**: gateway kini mendukung provider bercakupan request, dengan socket yang dapat diinjeksikan melalui token `REQUEST`. Lihat [bab Gateways](/websockets/gateways#gateway-request-scoped).
- **Alasan pemutusan koneksi WebSocket**: `handleDisconnect` kini dapat menerima alasan pemutusan koneksi.
- **Hook pre-request microservices**: hook baru berjalan sebelum message handler dipanggil.
- **Graceful shutdown Express**: adapter Express kini menyelesaikan request yang sedang berjalan saat shutdown.
- **Pemetaan error HTTP adapter** telah dirancang ulang pada adapter core, Express, dan Fastify.

Jika Anda bergantung pada salah satu area ini, verifikasi perilaku terkait dengan rangkaian pengujian Anda setelah melakukan upgrade.

#### Mengalihkan proyek Anda ke ESM

> warning **Opsional** Bagian ini dan bagian berikutnya **bukan** bagian dari upgrade ke v12, itulah sebabnya keduanya ditempatkan di bagian akhir. Aplikasi CommonJS tetap berjalan di v12 tanpa perubahan: `nest upgrade` tidak menyentuh format module Anda, dan tidak ada hal di dalam framework yang mengharuskan Anda beralih. Baca terus hanya jika Anda *ingin* memindahkan proyek Anda ke ESM, sesuai jadwal yang sesuai untuk Anda.

Peralihan itu sendiri terjadi di `package.json`, bukan di `tsconfig.json`. Tambahkan field `type` dengan nilai `module`:

```json
{
  "name": "my-app",
  "type": "module"
}
```

Satu field tersebut memberi tahu Node.js (dan, melalui `"module": "nodenext"`, TypeScript) untuk memperlakukan keluaran `.js` Anda sebagai ESM.

Apakah Anda juga perlu mengubah `tsconfig.json` bergantung pada seberapa lama usia proyek Anda:

- **Proyek yang dibuat dengan CLI v11 terbaru** (`@nestjs/schematics` 11.0.6 atau lebih baru) sudah menggunakan `"module": "nodenext"` dan `"moduleResolution": "nodenext"`. Tidak ada yang perlu diubah di `tsconfig.json`; menambahkan `"type": "module"` sudah cukup.
- **Proyek yang dibuat dengan rilis sebelumnya** (v10, atau awal v11) biasanya masih memiliki `"module": "commonjs"` dan tidak memiliki entri `moduleResolution`. Perbarui keduanya sebelum menambahkan `"type": "module"`:

```json
{
  "compilerOptions": {
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "resolvePackageJsonExports": true,
    "target": "ES2023"
  }
}
```

Sebagai referensi, berikut adalah kumpulan lengkap `compilerOptions` yang digunakan oleh proyek ESM yang dibuat oleh `nest new`:

```json
{
  "compilerOptions": {
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "resolvePackageJsonExports": true,
    "esModuleInterop": true,
    "isolatedModules": true,
    "declaration": true,
    "removeComments": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "target": "ES2023",
    "sourceMap": true,
    "outDir": "./dist",
    "rootDir": ".",
    "incremental": true,
    "skipLibCheck": true,
    "strict": true,
    "strictPropertyInitialization": false,
    "types": ["vitest/globals", "node"]
  }
}
```

> info **Petunjuk** `nest-cli.json` dan `tsconfig.build.json` identik pada varian proyek CommonJS dan ESM, sehingga keduanya tidak perlu diubah. Entri `types` di atas berbeda hanya karena proyek ESM secara bawaan menggunakan Vitest; proyek CommonJS pada Jest menggunakan `["node", "jest"]` sebagai gantinya.

> warning **Peringatan** `"module": "nodenext"` menurunkan format module setiap berkas dari `package.json` terdekat. Oleh karena itu, menambahkan `"type": "module"` mengubah cara **setiap** berkas `.ts` di dalam proyek dihasilkan, dan TypeScript mulai melaporkan ekstensi impor yang hilang seperti yang dijelaskan di bawah ini. Bersiaplah untuk memperbaikinya dalam satu tahap daripada secara bertahap.

#### Memindahkan kode Anda sendiri ke ESM

Setelah konfigurasi selesai, dua hal dalam kode Anda sendiri yang paling sering memerlukan perhatian adalah impor relatif dan variabel global khusus CommonJS.

Impor relatif harus menyertakan ekstensi file:

```typescript
// Before
import { AppModule } from './app.module';

// After
import { AppModule } from './app.module.js';
```

Ekstensinya adalah `.js` meskipun file sumbernya `.ts`, karena specifier tersebut merujuk pada file yang dihasilkan.

`__dirname` dan `__filename` tidak ada di ESM. Gunakan `import.meta.dirname` sebagai gantinya (atau `import.meta.url` dengan `fileURLToPath` pada versi Node.js yang lebih lama):

```typescript
// Before
protoPath: join(__dirname, 'hero/hero.proto'),

// After
protoPath: join(import.meta.dirname, 'hero/hero.proto'),
```

Serupa dengan itu, `require()` tidak tersedia. Jika Anda memerlukannya untuk interoperabilitas, buatlah secara eksplisit dengan `createRequire(import.meta.url)` dari `node:module`.

> info **Petunjuk** Banyak contoh kode di seluruh dokumentasi ini menggunakan konvensi ESM di atas. Jika proyek Anda masih menggunakan CommonJS, hapus ekstensi `.js`, pertahankan `__dirname`, dan panggil `bootstrap()` tanpa `await`.
