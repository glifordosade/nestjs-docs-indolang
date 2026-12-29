### Serverless

Komputasi serverless adalah model eksekusi komputasi awan (cloud computing) di mana penyedia cloud mengalokasikan sumber daya mesin sesuai permintaan, serta mengelola server atas nama pelanggannya. Saat aplikasi tidak digunakan, tidak ada sumber daya komputasi yang dialokasikan untuknya. Harga didasarkan pada jumlah sumber daya aktual yang dikonsumsi oleh aplikasi ([sumber](https://en.wikipedia.org/wiki/Serverless_computing)).

Dengan **arsitektur serverless**, Anda berfokus pada fungsi-fungsi individual di dalam kode aplikasi Anda. Layanan seperti AWS Lambda, Google Cloud Functions, dan Microsoft Azure Functions mengelola perangkat keras fisik, sistem operasi mesin virtual, dan perangkat lunak web server.

> info **Petunjuk** Bab ini tidak membahas kelebihan dan kekurangan fungsi serverless, maupun mendalami detail spesifik dari penyedia cloud mana pun.

#### Cold start

Cold start adalah pertama kalinya kode Anda berjalan setelah beberapa waktu tidak aktif. Bergantung pada penyedia cloud Anda, proses ini dapat mencakup beberapa operasi, mulai dari mengunduh kode dan melakukan bootstrap pada runtime hingga menjalankan kode Anda.
Proses ini menambah **latensi yang signifikan**, bergantung pada beberapa faktor seperti bahasa pemrograman dan jumlah package yang dibutuhkan aplikasi Anda.

Beberapa faktor tersebut berada di luar kendali Anda, tetapi masih banyak yang dapat Anda lakukan di sisi Anda untuk menjaga durasi cold start sesingkat mungkin.

Meskipun Nest adalah framework lengkap yang dirancang untuk aplikasi enterprise yang kompleks, Nest juga **cocok untuk aplikasi (atau skrip) yang jauh lebih "sederhana"**. Misalnya, dengan fitur [aplikasi standalone](/standalone-applications), Anda dapat menggunakan sistem DI milik Nest dalam worker sederhana, CRON job, CLI, atau fungsi serverless.

#### Benchmark

Untuk lebih memahami beban penggunaan Nest atau library populer lainnya (seperti `express`) dalam fungsi serverless, mari kita bandingkan berapa banyak waktu yang dibutuhkan runtime Node.js untuk menjalankan skrip berikut:

```typescript
// #1 Express
import express from 'express';

async function bootstrap() {
  const app = express();
  app.get('/', (req, res) => res.send('Hello world!'));
  await new Promise<void>((resolve) => app.listen(3000, resolve));
}
await bootstrap();

// #2 Nest (with @nestjs/platform-express)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();

// #3 Nest as a Standalone application (no HTTP server)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { AppService } from './app.service.js';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  console.log(app.get(AppService).getHello());
}
await bootstrap();

// #4 Raw Node.js script
async function bootstrap() {
  console.log('Hello world!');
}
await bootstrap();
```

Untuk semua skrip ini, kami menggunakan compiler `tsc` (TypeScript), sehingga kode tetap tidak di-bundle (`webpack` tidak digunakan).

|                                      |                   |
| ------------------------------------ | ----------------- |
| Express                              | 0.0079s (7.9ms)   |
| Nest dengan `@nestjs/platform-express` | 0.1974s (197.4ms) |
| Nest (aplikasi standalone)           | 0.1117s (111.7ms) |
| Skrip Node.js mentah                 | 0.0071s (7.1ms)   |

> info **Catatan** Mesin: MacBook Pro Mid 2014, 2.5 GHz Quad-Core Intel Core i7, 16 GB 1600 MHz DDR3, SSD.

Sekarang, mari kita ulangi semua benchmark, kali ini menggunakan `webpack` untuk melakukan bundle aplikasi menjadi satu berkas JavaScript yang dapat dieksekusi (jika Anda telah memasang [Nest CLI](/cli/overview), jalankan `nest build --webpack`).
Alih-alih konfigurasi default `webpack` yang disertakan Nest CLI, kita akan melakukan bundle terhadap semua dependensi (`node_modules`) secara bersamaan, sebagai berikut:

```javascript
module.exports = (options, webpack) => {
  const lazyImports = [
    '@nestjs/microservices',
    '@nestjs/microservices/microservices-module',
    '@nestjs/microservices/microservices-module.js',
    '@nestjs/websockets/socket-module',
    '@nestjs/websockets/socket-module.js',
    'class-validator',
    'class-transformer',
    'class-transformer/storage',
  ];

  return {
    ...options,
    externals: [],
    plugins: [
      ...options.plugins,
      new webpack.IgnorePlugin({
        checkResource(resource) {
          if (lazyImports.includes(resource)) {
            try {
              require.resolve(resource);
            } catch (err) {
              return true;
            }
          }
          return false;
        },
      }),
    ],
  };
};
```

> info **Petunjuk** Agar Nest CLI menggunakan konfigurasi ini, buat berkas `webpack.config.js` di direktori root proyek Anda.

Dengan konfigurasi ini, kami mendapatkan hasil sebagai berikut:

|                                      |                  |
| ------------------------------------ | ---------------- |
| Express                              | 0.0068s (6.8ms)  |
| Nest dengan `@nestjs/platform-express` | 0.0815s (81.5ms) |
| Nest (aplikasi standalone)           | 0.0319s (31.9ms) |
| Skrip Node.js mentah                 | 0.0066s (6.6ms)  |

> info **Catatan** Mesin: MacBook Pro Mid 2014, 2.5 GHz Quad-Core Intel Core i7, 16 GB 1600 MHz DDR3, SSD.

> info **Petunjuk** Anda dapat mengoptimalkannya lebih lanjut dengan teknik minifikasi dan optimasi kode tambahan (misalnya, menggunakan plugin `webpack`).

Cara Anda melakukan kompilasi kode (dan apakah Anda melakukan bundle terhadapnya) memiliki dampak signifikan pada waktu startup secara keseluruhan. Dengan `webpack`, Anda dapat menurunkan waktu bootstrap aplikasi Nest standalone (proyek awal dengan satu module, controller, dan service) hingga rata-rata ~32ms, dan hingga ~81.5ms untuk aplikasi NestJS HTTP biasa berbasis Express.

Untuk aplikasi Nest yang lebih kompleks, misalnya aplikasi dengan 10 resource yang dibuat dengan schematic `$ nest g resource` (10 module, 10 controller, 10 service, 20 class DTO, dan 50 endpoint HTTP, ditambah `AppModule`), keseluruhan waktu startup pada mesin yang sama memakan sekitar 0.1298s (129.8ms). Menjalankan aplikasi monolitik sebagai fungsi serverless jarang masuk akal, jadi anggap benchmark ini sebagai contoh bagaimana waktu bootstrap dapat meningkat seiring pertumbuhan aplikasi Anda.

#### Optimasi runtime

Sejauh ini, kita telah membahas optimasi waktu kompilasi (compile-time). Hal ini tidak berkaitan dengan cara Anda mendefinisikan provider dan memuat module Nest di aplikasi Anda, yang memainkan peran penting seiring berkembangnya aplikasi Anda.

Sebagai contoh, bayangkan sebuah koneksi database yang didefinisikan sebagai [provider asinkron](/fundamentals/async-providers). Provider async dirancang untuk menunda permulaan aplikasi hingga satu atau beberapa tugas asinkron selesai.
Jika fungsi serverless Anda rata-rata membutuhkan 2 detik untuk terhubung ke database saat bootstrap, endpoint Anda membutuhkan setidaknya dua detik tambahan untuk mengirim response saat cold start, karena harus menunggu hingga koneksi terbentuk.

Dalam **lingkungan serverless**, di mana waktu bootstrap sangat penting, Anda menyusun provider secara agak berbeda.
Sebagai contoh, jika Anda menggunakan Redis untuk cache hanya dalam skenario tertentu, Anda sebaiknya tidak mendefinisikan koneksi Redis sebagai provider async: hal itu akan memperlambat bootstrap bahkan untuk pemanggilan fungsi yang tidak membutuhkannya.

Anda juga dapat melakukan lazy load pada seluruh module dengan class `LazyModuleLoader`, seperti yang dijelaskan pada bab [module lazy-loading](/fundamentals/lazy-loading-modules). Caching juga merupakan contoh yang baik di sini.
Bayangkan aplikasi Anda memiliki `CacheModule` yang terhubung ke Redis dan mengekspor `CacheService` untuk berinteraksi dengan penyimpanan Redis. Jika tidak setiap pemanggilan fungsi membutuhkannya,
Anda dapat memuatnya secara lazy, sesuai permintaan. Dengan cara ini, semua pemanggilan yang tidak memerlukan caching mendapatkan waktu startup yang lebih cepat saat cold start.

```typescript
if (request.method === RequestMethod[RequestMethod.GET]) {
  const { CacheModule } = await import('./cache.module.js');
  const moduleRef = await this.lazyModuleLoader.load(() => CacheModule);

  const { CacheService } = await import('./cache.service.js');
  const cacheService = moduleRef.get(CacheService);

  return cacheService.get(ENDPOINT_KEY);
}
```

Contoh lainnya adalah webhook atau worker yang melakukan operasi berbeda tergantung pada kondisi tertentu (misalnya, argumen input).
Dalam kasus ini, Anda dapat menambahkan kondisi di dalam route handler yang memuat module yang sesuai secara lazy untuk pemanggilan fungsi tertentu, serta memuat setiap module lainnya secara lazy juga.

```typescript
if (workerType === WorkerType.A) {
  const { WorkerAModule } = await import('./worker-a.module.js');
  const moduleRef = await this.lazyModuleLoader.load(() => WorkerAModule);
  // ...
} else if (workerType === WorkerType.B) {
  const { WorkerBModule } = await import('./worker-b.module.js');
  const moduleRef = await this.lazyModuleLoader.load(() => WorkerBModule);
  // ...
}
```

#### Contoh integrasi

Tampilan file entri aplikasi Anda (biasanya `main.ts`) **bergantung pada beberapa faktor**, sehingga **tidak ada satu templat tunggal** yang cocok untuk setiap skenario.
Sebagai contoh, file inisialisasi yang diperlukan untuk menjalankan fungsi serverless Anda bervariasi tergantung pada penyedia cloud (AWS, Azure, GCP, dll.).
Selain itu, kode aplikasi Anda akan terlihat berbeda tergantung pada apakah Anda ingin menjalankan aplikasi HTTP standar dengan banyak route/endpoint atau hanya menyediakan satu route (atau mengeksekusi bagian kode tertentu).
Sebagai contoh, untuk pendekatan satu endpoint per fungsi, Anda dapat menggunakan `NestFactory.createApplicationContext()` alih-alih menjalankan server HTTP, menyiapkan middleware, dll.

Untuk tujuan ilustrasi, kita akan mengintegrasikan Nest (menggunakan `@nestjs/platform-express`, sehingga menjalankan seluruh router HTTP yang berfungsi penuh)
dengan framework [Serverless](https://www.serverless.com/) (dalam hal ini menargetkan AWS Lambda). Seperti yang disebutkan sebelumnya, kode Anda akan berbeda tergantung pada penyedia cloud yang Anda pilih, di antara banyak faktor lainnya.

Pertama, instal package yang diperlukan:

```bash
$ npm i @codegenie/serverless-express
$ npm i -D @types/aws-lambda serverless-offline
```

> info **Petunjuk** Untuk mempercepat siklus pengembangan, kita menginstal plugin `serverless-offline`, yang mengemulasi AWS Lambda dan API Gateway secara lokal.

Setelah instalasi selesai, buat file `serverless.yml` untuk mengonfigurasi framework Serverless:

```yaml
service: serverless-example

plugins:
  - serverless-offline

provider:
  name: aws
  runtime: nodejs22.x

functions:
  main:
    handler: dist/main.handler
    events:
      - http:
          method: ANY
          path: /
      - http:
          method: ANY
          path: '{proxy+}'
```

> info **Petunjuk** Untuk mempelajari lebih lanjut tentang framework Serverless, kunjungi [dokumentasi resmi](https://www.serverless.com/framework/docs/).

Setelah selesai, buka file `main.ts` dan perbarui kode bootstrap dengan boilerplate yang diperlukan:

```typescript
import { NestFactory } from '@nestjs/core';
import { configure } from '@codegenie/serverless-express';
import type { Callback, Context, Handler } from 'aws-lambda';
import { AppModule } from './app.module.js';

let server: Handler;

async function bootstrap(): Promise<Handler> {
  const app = await NestFactory.create(AppModule);
  await app.init();

  const expressApp = app.getHttpAdapter().getInstance();
  return configure({ app: expressApp });
}

export const handler: Handler = async (
  event: any,
  context: Context,
  callback: Callback,
) => {
  server = server ?? (await bootstrap());
  return server(event, context, callback);
};
```

> info **Petunjuk** Untuk membuat beberapa fungsi serverless yang berbagi module umum, kami menyarankan penggunaan [mode monorepo CLI](/cli/monorepo#monorepo-mode).

> warning **Peringatan** Jika Anda menggunakan package `@nestjs/swagger`, menyajikan Swagger UI dari fungsi serverless memerlukan satu langkah tambahan. Di balik API Gateway, `originalUrl` milik request mungkin tidak memiliki garis miring di akhir (trailing slash) yang diharapkan Swagger UI, sehingga menyebabkan loop pengalihan tanpa akhir. Daftarkan middleware yang mengembalikannya **sebelum** memanggil `SwaggerModule.setup()`:
>
> ```typescript
> app.use((req, res, next) => {
>   if (req.originalUrl === '/swagger') {
>     req.originalUrl = '/swagger/';
>   }
>   next();
> });
> ```

Selanjutnya, pastikan opsi `esModuleInterop` diaktifkan pada file `tsconfig.json` Anda agar package `@codegenie/serverless-express` dapat dimuat dengan benar (proyek yang dibuat dengan `nest new` mengaktifkannya secara default).

```json
{
  "compilerOptions": {
    ...
    "esModuleInterop": true
  }
}
```

Sekarang build aplikasi (dengan `nest build` atau `tsc`) dan gunakan CLI `serverless` untuk memulai fungsi Lambda secara lokal:

```bash
$ npm run build
$ npx serverless offline
```

Setelah aplikasi berjalan, buka peramban Anda dan navigasikan ke `http://localhost:3000/dev/[ANY_ROUTE]`, di mana `[ANY_ROUTE]` adalah endpoint mana pun yang terdaftar di aplikasi Anda.

Bagian di atas menunjukkan bahwa mem-bundle aplikasi Anda dengan `webpack` dapat memberikan dampak signifikan terhadap keseluruhan waktu bootstrap.
Agar berfungsi dengan contoh ini, bundle harus mengekspos fungsi `handler` yang diekspor. Mulai dari `@nestjs/cli` v12.0.8, konfigurasi `webpack` default melakukan hal ini dengan mengatur `output.library.type` ke `commonjs2`, selama `webpack.config.js` Anda tetap mempertahankan `...options.output` saat menimpa `output`.
Pada versi CLI yang lebih lama, atau dengan konfigurasi yang tidak memperluas `options.output`, tambahkan beberapa pengaturan lagi ke file `webpack.config.js` Anda. Secara khusus, atur property `output.libraryTarget` ke `commonjs2`.

```javascript
return {
  ...options,
  externals: [],
  output: {
    ...options.output,
    libraryTarget: 'commonjs2',
  },
  // ... the rest of the configuration
};
```

Setelah itu selesai, jalankan `$ nest build --webpack` untuk mengompilasi kode fungsi Anda (lalu `$ npx serverless offline` untuk mengujinya).

Kami juga menyarankan (tetapi **tidak mewajibkan**, karena memperlambat proses build) untuk menginstal package `terser-webpack-plugin` dan menimpa konfigurasinya agar nama class tetap utuh saat meminifikasi build produksi Anda. Jika tidak, `class-validator` dapat berperilaku tidak semestinya di aplikasi Anda.

```javascript
const TerserPlugin = require('terser-webpack-plugin');

return {
  ...options,
  externals: [],
  optimization: {
    minimizer: [
      new TerserPlugin({
        terserOptions: {
          keep_classnames: true,
        },
      }),
    ],
  },
  output: {
    ...options.output,
    libraryTarget: 'commonjs2',
  },
  // ... the rest of the configuration
};
```

#### Menggunakan fitur aplikasi standalone

Sebagai alternatif, jika Anda ingin menjaga fungsi Anda tetap ringan dan tidak memerlukan fitur terkait HTTP apa pun (routing, maupun guard, interceptor, pipe, dll.),
gunakan `NestFactory.createApplicationContext()` (seperti yang disebutkan sebelumnya) alih-alih menjalankan seluruh server HTTP (dan `express` di balik layar):

```typescript
@@filename(main)
import { HttpStatus } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Callback, Context, Handler } from 'aws-lambda';
import { AppModule } from './app.module.js';
import { AppService } from './app.service.js';

export const handler: Handler = async (
  event: any,
  context: Context,
  callback: Callback,
) => {
  const appContext = await NestFactory.createApplicationContext(AppModule);
  const appService = appContext.get(AppService);

  return {
    body: appService.getHello(),
    statusCode: HttpStatus.OK,
  };
};
```

> info **Petunjuk** `NestFactory.createApplicationContext()` tidak membungkus method controller dengan enhancer (guard, interceptor, dll.). Jika Anda memerlukan enhancer, gunakan method `NestFactory.create()`.

Anda juga dapat meneruskan objek `event` ke sebuah provider, seperti `EventsService`, yang memprosesnya dan mengembalikan nilai yang sesuai (tergantung pada input dan logika bisnis Anda).

```typescript
export const handler: Handler = async (
  event: any,
  context: Context,
  callback: Callback,
) => {
  const appContext = await NestFactory.createApplicationContext(AppModule);
  const eventsService = appContext.get(EventsService);
  return eventsService.process(event);
};
```
