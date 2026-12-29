### Adapter HTTP

Nest tidak berkomunikasi secara langsung dengan server HTTP. Nest melalui sebuah **adapter HTTP**, yang tugas utamanya adalah mem-proxy middleware dan handler ke implementasi spesifik library yang sesuai. Hal ini membuat Nest independen terhadap framework: controller, provider, guard, pipe, dan filter Anda berjalan tanpa perubahan pada setiap adapter di bawah ini, dan Anda dapat bermigrasi dari satu adapter ke adapter lainnya.

| Adapter          | Package                    | Dibangun di atas                                                          |
| ---------------- | -------------------------- | ------------------------------------------------------------------------- |
| `ExpressAdapter` | `@nestjs/platform-express` | [Express](https://expressjs.com/) (default)                               |
| `FastifyAdapter` | `@nestjs/platform-fastify` | [Fastify](https://fastify.dev/)                                           |
| `NodeAdapter`    | `@nestjs/platform-node`    | Module [`node:http`](https://nodejs.org/api/http.html) dari Node.js       |

> info **Petunjuk** Adapter framework hanya dapat diimplementasikan untuk library yang menyediakan pemrosesan pipeline request/response yang serupa dengan Express.

#### Memilih adapter

Mulai dari NestJS v12.3, kami merekomendasikan `NodeAdapter`. Adapter ini adalah yang tercepat dari ketiganya (lihat [Performa](/http/performance#performa)), dan objek request serta response-nya dilengkapi dengan helper bergaya Express, sehingga sebagian besar middleware Express dan sebagian besar kode yang ditulis untuk adapter Express dapat berjalan dengannya tanpa perubahan. Nest masih menggunakan Express jika Anda tidak meneruskan adapter, sehingga Anda perlu mengaktifkannya secara eksplisit, seperti yang ditunjukkan pada [Node adapter](/http/performance#node-adapter). Di NestJS v13, `NodeAdapter` akan menjadi default.

Pilih `FastifyAdapter` untuk menggunakan plugin dan fitur Fastify seperti [route constraint](/http/performance#route-constraints). Tetap gunakan `ExpressAdapter` jika aplikasi Anda bergantung pada API Express yang tidak diimplementasikan oleh adapter Node (lihat [Kompatibilitas Express](/http/performance#kompatibilitas-express)), atau pada package yang hanya mendukung Express.

#### Performa

Dalam benchmark kami (`wrk` dengan 100 koneksi pada Node.js 24, terhadap route `GET` biasa, route `GET` dengan parameter, dan route `POST` dengan body JSON), Nest menangani sekitar 50% lebih banyak request per detik pada `NodeAdapter` dibandingkan `ExpressAdapter`, dan sekitar 5% lebih banyak dibandingkan `FastifyAdapter`. Untuk menjalankan benchmark yang sama di mesin Anda, ikuti langkah-langkah di [nestjs/nest#18063](https://github.com/nestjs/nest/pull/18063#reproducing-the-benchmark).

Perlu diingat bahwa adapter hanya menangani sebagian kecil dari setiap request. Sebuah route yang melakukan query ke database atau memanggil service lain menghabiskan sebagian besar waktunya menunggu hal tersebut, sehingga pemilihan adapter paling berpengaruh pada route yang ringan dengan tingkat request yang tinggi.

Untuk melihat dampak perubahan adapter pada aplikasi Anda sendiri daripada di benchmark, lakukan deploy perubahan tersebut sebagai rilis tersendiri dengan [NestJS Observe](https://www.observe.nestjs.com/?ref=docs-http-adapters 'NestJS Observe') terpasang. Observe mencatat request dengan cara yang sama pada ketiga adapter, dan setiap rilis mendapatkan penilaian yang membandingkan latensi dan tingkat error per route sebelum dan sesudahnya, sehingga route ringan yang menjadi lebih cepat maupun route berat yang tidak berubah keduanya akan terlihat (lihat [Rilis dan penilaiannya](/observability/dashboard#rilis-dan-putusannya)).

#### Node adapter

`NodeAdapter` menjalankan Nest secara langsung di atas module `node:http`, tanpa framework lain di antaranya. Pertama, pasang package yang diperlukan:

```bash
$ npm i --save @nestjs/platform-node
```

Kemudian teruskan instance `NodeAdapter` ke `NestFactory.create()`:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestNodeApplication>(
    AppModule,
    new NodeAdapter(),
  );
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Tipe `NestNodeApplication` memberi Anda method spesifik platform pada objek aplikasi: `useBodyParser()`, `useStaticAssets()`, `setViewEngine()`, `setBaseViewsDir()`, `setLocal()`, dan `inject()`.

Teruskan juga instance `NodeAdapter` ke `createNestApplication()` pada pengujian end-to-end Anda. Tanpa itu, module pengujian akan membuat aplikasi Express, sehingga pengujian tidak berjalan pada adapter yang digunakan aplikasi Anda, dan pengujian akan gagal jika package `@nestjs/platform-express` tidak terpasang:

```typescript
app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
```

Seperti halnya adapter Fastify, `app.inject()` mengirimkan request tiruan ke aplikasi menggunakan [light-my-request](https://github.com/fastify/light-my-request), sehingga pengujian tidak memerlukan server yang aktif (listening), cukup `app.init()`:

```typescript
const result = await app.inject({ method: 'GET', url: '/cats' });
expect(result.statusCode).toEqual(200);
```

##### Kompatibilitas Express

Request dan response adalah instance dari `NodeRequest` dan `NodeResponse` (diekspor dari `@nestjs/platform-node`). Keduanya memperluas `IncomingMessage` dan `ServerResponse` milik Node dengan property dan method bergaya Express yang biasanya diandalkan oleh middleware, exception filter, dan handler `@Res()`, seperti `req.get()`, `req.is()`, `req.route`, `req.ip`, `req.ips`, `req.hostname`, `res.status()`, `res.send()`, `res.json()`, `res.set()`, `res.type()`, `res.cookie()`, `res.redirect()`, `res.sendFile()`, dan `res.locals`. Middleware berjalan dalam stack bergaya Express dan menggunakan signature `(req, res, next)` yang sama.

Package middleware Express yang populer, seperti `helmet`, `compression`, `cookie-parser`, `express-session`, `express-rate-limit`, `csrf-csrf`, `morgan`, dan `passport` (beserta guard `@nestjs/passport`), bekerja seperti pada adapter Express. Ketika sebuah bab dalam dokumentasi ini menampilkan instruksi terpisah untuk Express dan Fastify (misalnya, [Compression](/http/compression) atau [Session](/http/session)), ikuti instruksi untuk Express.

Adapter Node sengaja berbeda dari Express di beberapa hal:

- Route dicocokkan berdasarkan spesifisitas, seperti pada Fastify, bukan berdasarkan urutan pendaftarannya.
- Path dicocokkan secara peka huruf besar/kecil (case-sensitive), baik untuk route, middleware, maupun `exclude()`, seperti pada Fastify.
- String yang dikembalikan dari route handler dikirim sebagai `text/plain`, bukan `text/html`.
- `req.path` adalah path hasil decode yang dicocokkan oleh router, sehingga middleware yang memeriksanya melihat path yang sama seperti route.
- Adapter tidak menambahkan header `ETag`, dan request kondisional (`If-None-Match`, `If-Modified-Since`) mendapatkan response penuh daripada `304 Not Modified`, seperti pada Fastify, meskipun handler mengatur `ETag` atau `Last-Modified` sendiri. `res.sendFile()` dan `useStaticAssets()` tetap mengirimkan `ETag` dan merespons dengan `304`.
- Parameter route yang lebih panjang dari 100 karakter tidak akan cocok (lihat [Opsi Node adapter](/http/performance#opsi-node-adapter)).
- Body JSON dengan key `__proto__` atau `constructor.prototype` akan ditolak (lihat [Body parser](/http/performance#body-parser)).

Beberapa API Express tidak tersedia: `res.render()` (gunakan decorator [`@Render()`](/http/mvc) sebagai gantinya), `res.download()`, `res.format()`, `res.attachment()`, `res.contentType()` (gunakan `res.type()` sebagai gantinya), `res.jsonp()`, `res.links()`, `res.location()` (gunakan `res.set('Location', url)` sebagai gantinya), `res.vary()`, `req.accepts()` beserta variannya, `req.fresh` dan `req.stale`, `req.host`, `req.range()`, `req.subdomains`, `req.xhr`, me-mount aplikasi Express dengan `app.use()`, dan pengaturan Express, yang sebagai gantinya adapter ini menerima [opsi](/http/performance#opsi-node-adapter) (`trustProxy` untuk pengaturan `trust proxy`, misalnya).

##### Opsi Node adapter

Seperti halnya Fastify, parameter route dibatasi hingga 100 karakter. Request yang parameternya lebih panjang akan diteruskan ke route lain yang cocok, jika ada (route wildcard, misalnya), dan akan mendapatkan response `414 URI Too Long` jika tidak ada. Untuk mengubah batas tersebut, teruskan opsi `maxParamLength` ke konstruktor `NodeAdapter`:

```typescript
new NodeAdapter({ maxParamLength: 500 });
```

Di belakang reverse proxy atau load balancer, koneksi berasal dari proxy tersebut, sehingga `req.ip` adalah alamat proxy, dan `req.protocol` adalah `'http'` ketika proxy melakukan terminasi TLS. Untuk membaca alamat, protokol, dan host client dari header `X-Forwarded-For`, `X-Forwarded-Proto`, dan `X-Forwarded-Host` yang ditetapkan oleh proxy tepercaya, teruskan opsi `trustProxy`. Seperti halnya Fastify, opsi ini menerima `true` untuk mempercayai semua proxy, alamat atau subnet dari proxy Anda (seperti `'loopback'` atau `'10.0.0.0/8'`, dipisahkan koma atau dalam array), atau sebuah fungsi yang menerima alamat dan jumlah hop-nya serta mengembalikan apakah proxy tersebut harus dipercaya:

```typescript
new NodeAdapter({ trustProxy: 'loopback' });
```

`req.ip`, `req.ips`, `req.protocol`, `req.secure`, dan `req.hostname` kemudian bekerja seperti pada Express, begitu juga dengan [routing sub-domain](/controllers#routing-sub-domain). Tidak seperti pengaturan Express, opsi ini tidak menerima jumlah hop: seperti halnya Fastify, angka tidak mempercayai proxy mana pun, karena tidak dapat membedakan antara proxy dengan client yang mengirimkan header `X-Forwarded-For` sendiri.

> warning **Peringatan** Percayai hanya proxy yang berada di depan aplikasi Anda. Client yang dapat menjangkau aplikasi secara langsung dapat mengirimkan header `X-Forwarded-*` apa pun.

Secara default, query string di-parse menjadi key datar (flat), seperti pada Express dan Fastify: `?filter[where][name]=John` menghasilkan key `filter[where][name]`. Untuk mem-parse objek dan array bersarang (nested), teruskan opsi `querystringParser`, seperti pada Fastify. Fungsi ini dipanggil dengan query string, tanpa tanda `?` di awal (dan dengan string kosong ketika URL tidak memilikinya):

```typescript
import qs from 'qs';

new NodeAdapter({ querystringParser: (str) => qs.parse(str) });
```

##### Body parser

Adapter Node dilengkapi dengan body parser `json`, `urlencoded`, `text`, dan `raw` miliknya sendiri, sehingga tidak bergantung pada package `body-parser`. Parser tersebut menerima opsi yang sama seperti padanannya pada `body-parser`, seperti `limit`, `inflate`, `strict`, dan `type`. Seperti halnya Express, Nest mendaftarkan parser `json` dan `urlencoded` secara default, dan opsi `rawBody` serta method `useBodyParser()` bekerja seperti yang dijelaskan di [Raw body](/faq/raw-body).

Batas ukuran body default adalah `100kb`, seperti pada Express, sementara adapter Fastify mewarisi default Fastify sebesar 1 MiB. Body yang lebih besar akan ditolak dengan response `413 Payload Too Large`. Untuk menaikkan batasnya, lihat [Batas ukuran body parser](/faq/raw-body#batas-ukuran-body-parser).

Seperti Fastify, parser `json` menolak body yang mencoba menyuntikkan property prototype: body dengan key `__proto__` atau `constructor.prototype` akan mendapatkan response `400 Bad Request`. Untuk menghapus key tersebut sebagai gantinya, atau mempertahankannya (perilaku `body-parser`), atur opsi `onProtoPoisoning` dan `onConstructorPoisoning` ke `'remove'` atau `'ignore'`. Parser `urlencoded` menerima opsi yang sama.

```typescript
app.useBodyParser('json', { onProtoPoisoning: 'remove' });
```

##### Timeout server

Seperti halnya Express, adapter mempertahankan nilai bawaan dari `http.Server` milik Node: koneksi keep-alive yang idle akan ditutup setelah 5 detik (`keepAliveTimeout`), dan sebuah request harus diterima secara penuh dalam 300 detik (`requestTimeout`). Fastify mengatur nilai ini menjadi 72 detik dan tanpa batas. Di balik load balancer atau reverse proxy, jaga agar `keepAliveTimeout` lebih lama daripada idle timeout milik proxy, jika tidak proxy dapat menggunakan kembali koneksi yang sedang ditutup oleh server dan membalas dengan `502 Bad Gateway`. Atur timeout pada server sebelum memanggil `listen()`:

```typescript
const server = app.getHttpServer();
server.keepAliveTimeout = 72_000;
```

##### Aset statis dan view

`useStaticAssets()` menyajikan direktori dengan package [serve-static](https://www.npmjs.com/package/serve-static). Method ini menerima opsi dari package tersebut, ditambah sebuah `prefix`, seperti pada Express. `setViewEngine()` menerima nama sebuah engine, seperti pada Express (lihat [Model-View-Controller](/http/mvc)), atau objek opsi dari `@fastify/view`, beserta engine dan direktori `templates`.

##### Package lainnya

- **Unggah berkas:** impor `FileInterceptor()`, interceptor unggah lainnya, dan `MulterModule` dari `@nestjs/platform-node` alih-alih `@nestjs/platform-express`. Keduanya merupakan interceptor berbasis Multer yang sama, sehingga bagian lain dari bab [Unggah berkas](/http/file-upload) tetap berlaku tanpa perubahan.
- **Menyajikan single-page application:** package `@nestjs/serve-static` (v12.1.1 atau lebih baru) menyajikan berkas melalui adapter, sehingga tidak memerlukan package `express`. Fallback route-nya untuk path sisi klien memerlukan `@nestjs/platform-node` v12.3.1 atau lebih baru.
- **GraphQL:** gunakan driver `@nestjs/apollo` (v14.1.1 atau lebih baru), seperti pada Express. Driver `@nestjs/mercurius` memerlukan Fastify adapter.

#### Fastify adapter

[Fastify](https://github.com/fastify/fastify) adalah framework alternatif yang bagus untuk Nest karena menyelesaikan masalah desain dengan cara yang serupa dengan Express. Framework ini hadir dengan ekosistem plugin-nya sendiri. Untuk menggunakan Fastify, pilih `FastifyAdapter` bawaan, seperti yang ditunjukkan di bawah ini.

##### Instalasi

Pertama, instal package yang diperlukan:

```bash
$ npm i --save @nestjs/platform-fastify
```

##### Adapter

Setelah platform Fastify terinstal, Anda dapat menggunakan `FastifyAdapter`.

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter()
  );
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Secara bawaan, Fastify hanya mendengarkan pada interface `localhost` (lihat [panduan memulai Fastify](https://fastify.dev/docs/latest/Guides/Getting-Started/#your-first-server)). Untuk menerima koneksi pada host lain, tentukan `'0.0.0.0'` dalam pemanggilan `listen()`:

```typescript
async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );
  await app.listen(3000, '0.0.0.0');
}
```

##### Package khusus platform

Saat Anda menggunakan `FastifyAdapter`, Nest menggunakan Fastify sebagai **HTTP provider**. Artinya, resep yang bergantung pada Express mungkin tidak berfungsi. Gunakan package yang setara untuk Fastify sebagai gantinya.

##### Response redirect

Fastify menangani response redirect sedikit berbeda dibandingkan Express. Untuk melakukan redirect dengan Fastify, atur kode status dengan `status()`, lalu panggil `redirect()` dengan URL:

```typescript
@Get()
index(@Res() res) {
  res.status(302).redirect('/login');
}
```

##### Opsi Fastify

Anda dapat meneruskan opsi ke instance Fastify melalui constructor `FastifyAdapter`. Sebagai contoh:

```typescript
new FastifyAdapter({ logger: true });
```

##### Middleware

Fungsi middleware menerima objek `req` dan `res` mentah alih-alih wrapper milik Fastify. Begitulah cara kerja package `@fastify/middie`, yang digunakan Nest di balik layar. Lihat [dokumentasi middleware Fastify](https://fastify.dev/docs/latest/Reference/Middleware/) untuk informasi lebih lanjut.

```typescript
@@filename(logger.middleware)
import { Injectable, NestMiddleware } from '@nestjs/common';
import type { FastifyRequest, FastifyReply } from 'fastify';

@Injectable()
export class LoggerMiddleware implements NestMiddleware {
  use(req: FastifyRequest['raw'], res: FastifyReply['raw'], next: () => void) {
    console.log('Request...');
    next();
  }
}
@@switch
import { Injectable } from '@nestjs/common';

@Injectable()
export class LoggerMiddleware {
  use(req, res, next) {
    console.log('Request...');
    next();
  }
}
```

Hal ini berbeda dari Express dalam beberapa hal yang penting saat memindahkan middleware:

- Objek `res` mentah tidak memiliki helper Express seperti `res.status()` atau `res.json()`, sehingga memanggilnya akan melempar `TypeError` dan request gagal dengan response `500`. Untuk menolak sebuah request, lempar sebuah exception (misalnya, `throw new UnauthorizedException()`), dan [lapisan exception](/exception-filters) akan mengubahnya menjadi response yang sesuai.
- Middleware dijalankan sebelum Fastify mengurai body request, dan objek `req` mentah tidak membawa parameter route, sehingga `req.body` dan `req.params` bernilai `undefined` di dalamnya. Pemeriksaan yang bergantung pada keduanya, seperti memverifikasi body yang ditandatangani, sebaiknya ditempatkan di dalam [guard](/guards), yang dijalankan setelah keduanya tersedia.

> info **Petunjuk** Guard, interceptor, dan exception filter menerima wrapper `FastifyRequest` dan `FastifyReply` milik Fastify dari `switchToHttp()`, bukan objek mentah yang diterima oleh middleware. Gunakan `reply.status()` dan `reply.send()` di sana, atau `reply.raw` untuk response Node.js yang mendasarinya.

##### Route Config

Gunakan decorator `@RouteConfig()` untuk menerapkan fitur [route config](https://fastify.dev/docs/latest/Reference/Routes/#config) milik Fastify.

```typescript
@RouteConfig({ output: 'hello world' })
@Get()
index(@Req() req) {
  return req.routeOptions.config.output;
}
```

##### Route Constraints

Gunakan decorator `@RouteConstraints()` untuk menerapkan fitur [route constraints](https://fastify.dev/docs/latest/Reference/Routes/#constraints) milik Fastify.

```typescript
@RouteConstraints({ version: '1.2.x' })
newFeature() {
  return 'This works only for version >= 1.2.x';
}
```

> info **Petunjuk** `@RouteConfig()` dan `@RouteConstraints()` diimpor dari `@nestjs/platform-fastify`.

##### Contoh

Contoh yang berfungsi tersedia di [repositori nestjs/nest](https://github.com/nestjs/nest/tree/master/sample/10-fastify).

#### Express adapter

[Express](https://expressjs.com/) digunakan secara luas, dikenal baik, dan memiliki banyak sekali middleware yang kompatibel. Nest menggunakan `ExpressAdapter` dari package `@nestjs/platform-express` saat Anda tidak meneruskan adapter ke `NestFactory.create()`, sehingga tidak diperlukan pengaturan apa pun. Untuk mengakses method khusus Express dari objek aplikasi, teruskan tipe `NestExpressApplication`:

```typescript
const app = await NestFactory.create<NestExpressApplication>(AppModule);
```

Untuk tetap menggunakan Express pada aplikasi Anda setelah `NodeAdapter` menjadi bawaan, teruskan sebuah instance `ExpressAdapter` secara eksplisit:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import {
  ExpressAdapter,
  NestExpressApplication,
} from '@nestjs/platform-express';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
    new ExpressAdapter(),
  );
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```
