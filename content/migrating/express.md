### Migrasi dari Express

Aplikasi Express dapat pindah ke Nest satu route dalam satu waktu, dengan keduanya sama-sama melayani request, atau sekaligus dalam satu rilis. Halaman ini membahas keduanya.

#### Pilih pendekatan

| Pertanyaan | Satu route dalam satu waktu | Sekaligus |
| --- | --- | --- |
| Bagaimana cara kerjanya? | Nest berjalan di atas aplikasi Express Anda, dan route dipindahkan satu per satu | Aplikasi Nest baru menggantikan aplikasi Express dalam satu rilis |
| Apa yang di-deploy? | Setiap route yang dipindahkan, secara terpisah | Semuanya, sekaligus |
| Bagaimana dengan pengembangan fitur? | Tetap berjalan, dan endpoint baru masuk ke Nest | Menunggu, atau ditulis dua kali, hingga pergantian dilakukan |
| Bagaimana cara kembali? | Pulihkan satu route | Deploy rilis Express terakhir |
| Versi Express mana? | Express 5, jadi tingkatkan terlebih dahulu | Versi apa saja, karena aplikasi Express tidak disentuh |
| Bagaimana dengan middleware yang ada? | Tetap berjalan, untuk route Nest juga | Dipindahkan ke Nest bersama semua yang lain |
| Berapa lama ada dua gaya di dalam kode? | Hingga route terakhir dipindahkan | Tidak pernah |

Pindahkan satu route dalam satu waktu ketika aplikasi berukuran besar, ketika beberapa orang mengerjakannya, atau ketika migrasi tidak bisa menunggu. Pindahkan sekaligus ketika aplikasi cukup kecil untuk ditinjau sebagai satu perubahan dan Anda dapat mengunci perilakunya dengan pengujian. Pendekatan itu juga cocok untuk [agen pemrograman](/migrating/express#serahkan-ke-coding-agent), yang dapat menerjemahkan seluruh aplikasi sekaligus, tetapi tidak dapat mengetahui sendiri apa yang harus tetap sama.

#### Satu route dalam satu waktu

Aplikasi Express tetap mempertahankan route, middleware, dan error handler miliknya, endpoint baru ditulis di Nest, dan endpoint yang ada dipindahkan saat Anda mengubahnya nanti. Keduanya menjawab pada port yang sama, di balik middleware yang sama, sehingga klien, sesi, dan autentikasi tidak menyadarinya, dan setiap langkah dapat di-deploy secara terpisah.

##### Persyaratan

- **Express 5.** Express adapter Nest menggerakkan aplikasi Express 5, dan aplikasi Express 4 akan gagal segera setelah Nest dijalankan. Tingkatkan aplikasi terlebih dahulu dengan [panduan migrasi](https://expressjs.com/en/guide/migrating-5.html) Express dan codemod-nya, `npx @expressjs/codemod upgrade`.
- **TypeScript.** Kode Nest di halaman ini menggunakan TypeScript. Jika aplikasi Express ditulis dalam JavaScript, berkas-berkasnya dapat dibiarkan apa adanya: opsi `allowJs` TypeScript mengompilasinya bersama berkas lainnya.

Aplikasi CommonJS dapat tetap menggunakan CommonJS. Package Nest adalah ESM, yang dapat dimuat oleh aplikasi CommonJS pada versi Node.js yang tercantum di [panduan migrasi](/migration-guide#esm-packages).

Pasang Nest berdampingan dengan Express:

```bash
$ npm i --save @nestjs/core @nestjs/common @nestjs/platform-express reflect-metadata rxjs
```

##### Jalankan Nest pada aplikasi Express

Nest biasanya membuat aplikasi Express-nya sendiri. Sebagai gantinya, berikan aplikasi Anda kepadanya. Hentikan aplikasi Express agar tidak mendengarkan port, dan ekspor sebuah fungsi yang membangunnya, sehingga pengujian dapat membangun instance-nya sendiri:

```typescript
@@filename(legacy/app)
import express from 'express';
import { authenticate } from './auth.js';
import { errorHandler } from './errors.js';
import { ordersRouter } from './orders.router.js';

export function createLegacyApp() {
  const app = express();
  app.use(express.json());
  app.use(authenticate); // sets req.user
  app.use('/orders', ordersRouter);
  app.use(errorHandler);
  // app.listen(3000); <- Nest listens from now on
  return app;
}
```

Kemudian teruskan ke `ExpressAdapter`, dan biarkan Nest mendengarkan port:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { createLegacyApp } from './legacy/app.js';

async function bootstrap() {
  const app = await NestFactory.create(
    AppModule,
    new ExpressAdapter(createLegacyApp()),
  );
  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
```

Express menjalankan middleware dan route-nya sesuai urutan saat ditambahkan. Semua yang ditambahkan oleh aplikasi Express berjalan terlebih dahulu. Nest menambahkan route-nya saat aplikasi dimulai, di dalam `listen()` atau `init()`, lalu sebuah handler yang menjawab request yang tidak cocok dengan route mana pun menggunakan `404`. Jadi:

- Route Express menjawab seperti sebelumnya.
- Route Nest menjawab request yang tidak ditangani oleh route Express.
- Route Nest melihat apa yang ditempatkan oleh middleware Express pada request, seperti `req.user`, serta body yang dibaca oleh parser-nya.
- Request untuk route yang tidak dimiliki keduanya akan mendapatkan response `404` dari Nest.

> warning **Peringatan** Hapus handler `404` catch-all, seperti `app.use((req, res) => res.status(404).send())`, dari aplikasi Express. Handler tersebut berada sebelum route Nest, sehingga akan menjawab request untuk route Nest juga, dan handler Nest akan menggantikannya untuk menjawab route yang tidak dikenal. Pertahankan error handler: error handler Express hanya menerima error dari middleware dan route yang ditambahkan sebelumnya, sehingga ia tetap menangani error dari route Express, sementara [exception filter](/exception-filters) Nest menangani error dari route Nest.

Bagian aplikasi mana yang berjalan untuk route mana:

| Bagian | Route Express | Route Nest |
| --- | --- | --- |
| Middleware yang ditambahkan ke aplikasi Express (body parser, sesi, autentikasi) | Ya | Ya |
| Error handler aplikasi Express | Ya | Tidak |
| Middleware yang ditambahkan melalui Nest: [`MiddlewareConsumer`](/middleware), `app.use()`, `app.enableCors()` | Tidak | Ya |
| [Guard](/guards), [interceptor](/interceptors), [pipe](/pipes), dan [exception filter](/exception-filters) | Tidak | Ya |

Middleware yang sudah dijalankan oleh aplikasi Express juga berada di depan route Nest, sehingga sebuah [guard](/guards) dapat memeriksa pengguna yang ditempatkan oleh middleware autentikasi yang ada pada request:

```typescript
@@filename(authenticated.guard)
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';

@Injectable()
export class AuthenticatedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    return Boolean(request.user);
  }
}
```

> info **Petunjuk** Dengan [global prefix](/faq/global-prefix), handler `404` Nest hanya menjawab path di bawah prefix tersebut. Path di luar prefix yang tidak cocok dengan route Express mana pun akan mendapatkan halaman `404` bawaan Express.

##### Pindahkan sebuah route

Tulis endpoint baru di Nest. Untuk memindahkan endpoint yang sudah ada, tulis sebagai route Nest dan hapus dari router Express. Karena route Express berada lebih dulu, route Nest dengan method dan path yang sama tidak akan menjawab hingga route Express dihapus, sehingga keduanya dapat ada di dalam kode sampai Anda siap beralih:

```typescript
@@filename(orders/orders.controller)
import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { AuthenticatedGuard } from '../authenticated.guard.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
@UseGuards(AuthenticatedGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.ordersService.findOne(id);
  }
}
```

```typescript
@@filename(legacy/orders.router)
import express from 'express';
import { getOrder, listOrders } from './orders.handlers.js';

export const ordersRouter = express.Router();

ordersRouter.get('/', listOrders);
// ordersRouter.get('/:id', getOrder); <- deleted: Nest answers GET /orders/:id
```

`GET /orders` masih dijawab oleh Express, dan `GET /orders/:id` diteruskan melewati router Express ke Nest.

[Pengujian end-to-end](/fundamentals/testing#end-to-end-testing) mencakup kedua jenis route ketika aplikasi pengujian juga dibangun di atas aplikasi Express. Teruskan adapter ke `createNestApplication()`, dan pengujian yang sama akan memeriksa sebuah route sebelum dan sesudah dipindahkan:

```typescript
@@filename(test/orders.e2e-spec)
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ExpressAdapter } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { createLegacyApp } from '../src/legacy/app.js';

describe('Orders', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication(new ExpressAdapter(createLegacyApp()));
    await app.init();
  });

  it('lists orders (Express)', () => {
    return request(app.getHttpServer()).get('/orders').expect(200);
  });

  it('returns one order (Nest)', () => {
    return request(app.getHttpServer())
      .get('/orders/ord_1001')
      .set('Authorization', 'Bearer test-token')
      .expect(200);
  });

  afterAll(async () => {
    await app.close();
  });
});
```

##### Berbagi kode di antara keduanya

Aplikasi Express sudah memiliki objek yang dibutuhkan oleh kode Nest, seperti database pool, repository, atau mailer. Daftarkan objek-objek tersebut sebagai [value provider](/fundamentals/custom-providers#value-providers-usevalue), sehingga Nest menyuntikkan instance yang sama dengan yang digunakan oleh kode Express:

```typescript
@@filename(legacy/legacy.module)
import { Global, Module } from '@nestjs/common';
import { OrdersRepository, ordersRepository } from './orders.repository.js';

@Global()
@Module({
  providers: [{ provide: OrdersRepository, useValue: ordersRepository }],
  exports: [OrdersRepository],
})
export class LegacyModule {}
```

Impor `LegacyModule` sekali di dalam `AppModule`, dan provider mana pun dapat menyuntikkan `OrdersRepository` berdasarkan class-nya.

Ini juga berlaku sebaliknya. Setelah `NestFactory.create()` mengembalikan nilai, `app.get()` mengembalikan provider apa pun, sehingga route yang tetap berada di Express dapat memanggil logika yang sudah dipindahkan ke service Nest. Tambahkan route sebelum `listen()`, dan route tersebut akan berada sebelum route Nest seperti bagian lain dari aplikasi Express:

```typescript
@@filename(main)
const legacyApp = createLegacyApp();
const app = await NestFactory.create(AppModule, new ExpressAdapter(legacyApp));
legacyApp.use('/reports', reportsRouter(app.get(ReportsService)));
await app.listen(process.env.PORT ?? 3000);
```

##### Selesaikan migrasi

Ketika router Express sudah kosong, pindahkan sisa dari aplikasi Express ke dalam Nest: middleware ke dalam [middleware Nest](/middleware) atau `app.use()`, dan error handler ke dalam [exception filter](/exception-filters). Kemudian hapus folder `legacy`, dan buat aplikasi tanpa argumen adapter:

```typescript
const app = await NestFactory.create(AppModule);
```

#### Sekaligus

Aplikasi Nest baru menggantikan aplikasi Express dalam satu rilis. Hingga saat itu, aplikasi Express tetap apa adanya, pada versi Express mana pun yang dijalankan, dan menjadi referensi bagi apa yang harus dilakukan oleh aplikasi baru.

Sebagian besar risikonya bukan terletak pada proses penerjemahan, karena terjemahan yang salah biasanya langsung gagal dengan jelas. Risikonya terletak pada apa yang berubah tanpa memunculkan error: kode status, bentuk response error, cara query string diurai. Jadi, migrasi dimulai dengan pengujian yang mendeteksi perubahan-perubahan tersebut.

##### Kunci API dengan pengujian

Tulis pengujian yang hanya mengetahui URL, sehingga pengujian yang sama dapat dijalankan pada kedua aplikasi. Periksa setiap router dan pemanggilan `app.use()`, lalu cakup kode status, body, dan header penting setiap route, baik untuk kegagalan maupun keberhasilan:

```typescript
import assert from 'node:assert/strict';
import { test } from 'node:test';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';

test('creating an order answers 200', async () => {
  const res = await fetch(`${BASE}/api/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ total: 10 }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'pending');
});

test('errors keep their shape', async () => {
  const res = await fetch(`${BASE}/api/orders/nope`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), {
    error: { code: 'ORDER_NOT_FOUND', message: 'Order nope not found' },
  });
});
```

Jalankan pengujian tersebut terhadap aplikasi Express hingga semuanya lolos, sebelum menulis kode Nest apa pun:

```bash
$ BASE_URL=http://localhost:3000 node --test test/contract.test.mjs
```

##### Terjemahkan aplikasi

Buat aplikasi Nest dengan `nest new` berdampingan dengan aplikasi Express, dan pindahkan setiap router ke sebuah controller:

| Express | Nest |
| --- | --- |
| `express.Router()` untuk sebuah resource | Sebuah [controller](/controllers) di dalam [module](/modules) (`nest generate resource`) |
| `router.get('/:id', handler)` | `@Get(':id')` pada sebuah method |
| `req.params`, `req.query`, `req.body` | `@Param()`, `@Query()`, `@Body()` |
| Memvalidasi `req.body` secara manual | Sebuah [schema atau DTO](/application/validation), atau pertahankan pemeriksaan tersebut jika pengujian mengunci status dan pesannya |
| Middleware autentikasi yang menetapkan `req.user` | Sebuah [guard](/guards) yang menetapkannya, dan [custom decorator](/custom-decorators) yang membacanya |
| `requireRole('admin')` | Metadata pada route, dibaca oleh sebuah guard |
| `router.param('id', load)` | Sebuah [pipe](/pipes): `@Param('id', OrderByIdPipe)`. Guard berjalan sebelum pipe, jadi autentikasi tetap dijalankan lebih dulu |
| `res.json(x)` | `return x`, dengan `@HttpCode()` ketika statusnya bukan nilai bawaan |
| `res.status(204).end()` | `@HttpCode(204)`, dan tidak mengembalikan apa pun |
| `res.redirect(301, url)` | `@Redirect(url, 301)` |
| `res.cookie()` | `@Res({{ '{' }} passthrough: true {{ '}' }}) res`, lalu `res.cookie()` dan `return` seperti biasa |
| `res.type()`, `res.attachment()` | `@Header()` |
| `res.write()` | `@Res() res`, lalu tulis ke dalamnya seperti di Express |
| `next(err)` | `throw err`, ditangani oleh sebuah [exception filter](/exception-filters) |
| Error handler dan catch-all `404` | Satu exception filter global |
| `app.use(helmet())` | `app.use(helmet())` |
| `app.use(cors(options))` | `app.enableCors(options)` |
| `express.static(dir)` | `app.useStaticAssets(dir, {{ '{' }} prefix {{ '}' }})` |
| `multer(options).single('file')` | `@UseInterceptors(FileInterceptor('file', options))` dan `@UploadedFile()` |
| Module yang menyimpan database pool atau mailer | [Value provider](/fundamentals/custom-providers#value-providers-usevalue), pada awalnya, lalu service |

Sebuah router dengan autentikasi, pemeriksaan peran, dan handler parameter menjadi:

```typescript
@@filename(orders/orders.controller)
@Controller('api/orders')
@UseGuards(AuthGuard, RoleGuard)
export class OrdersController {
  @Post()
  @HttpCode(200) // Express answered 200, and a client depends on it
  create(@CurrentUser() user: User, @Body() body?: CreateOrderBody) {
    const { total, tags } = body ?? {};
    if (typeof total !== 'number' || total <= 0) {
      throw new ApiError(422, 'INVALID_TOTAL', 'total must be a positive number');
    }
    return createOrder(user.id, total, tags);
  }

  @Get('summary') // Declared before ':orderId', which would match it too
  @Role('admin')
  summary() {
    return { total: orders.size };
  }

  @Get(':orderId')
  findOne(@CurrentUser() user: User, @Param('orderId', OrderByIdPipe) order: Order) {
    if (user.role !== 'admin' && order.userId !== user.id) {
      throw new ApiError(403, 'FORBIDDEN', 'Not your order');
    }
    return order;
  }
}
```

##### Pertahankan hal yang berubah tanpa error

Berikut adalah perbedaan yang dapat dikompilasi, dijalankan, dan terlihat benar, sehingga harus dideteksi oleh pengujian Anda:

| Di Express | Di aplikasi Nest | Untuk mempertahankan perilaku lama |
| --- | --- | --- |
| `res.json()` menjawab `200`, juga pada `POST` | Handler `POST` menjawab `201` | `@HttpCode(200)` |
| Error memiliki bentuk yang diberikan handler Anda | `{{ '{' }} statusCode, message, error {{ '}' }}` | Global exception filter |
| Route yang tidak dikenal mendapat `404` Anda | `NotFoundException`, dengan body milik Nest | Filter yang sama |
| JSON yang tidak valid mencapai handler Anda sebagai `entity.parse.failed` | `BadRequestException`, yang juga dilempar oleh URL tidak valid seperti `/orders/%FF` | Filter yang sama |
| Body JSON di atas 100 kB mencapai handler Anda sebagai `entity.too.large` | `HttpException` dengan status `413` | Filter yang sama |
| Error multer mencapai handler Anda sebagai `MulterError` | `FileInterceptor` melempar `PayloadTooLargeException` untuk error ukuran, dan `400` untuk sebagian besar error lainnya | Filter yang sama, atau jalankan multer sendiri |
| Hanya format body yang Anda tambahkan parser-nya yang dibaca | Body JSON dan URL-encoded keduanya dibaca | `bodyParser: false` di `NestFactory.create()`, lalu `app.use(express.json())` |
| `router.use(authenticate)` juga menjawab untuk path tanpa route di bawahnya | Guard hanya berjalan pada route yang ada, sehingga path tersebut mendapat `404` | Pertahankan sebagai middleware, dengan `consumer.apply(authenticate).forRoutes('api/orders/{{ '{' }}*path{{ '}' }}')`, jika klien dapat membedakannya |
| `router.param()` berjalan sebelum middleware route itu sendiri, sehingga record yang tidak ditemukan adalah `404` bagi siapa pun | Setiap guard berjalan sebelum pipe mana pun, sehingga `requireRole` menjawab lebih dulu dengan `403` | Periksa role di dalam handler, setelah pipe, jika klien dapat membedakannya |
| Di Express 4, `?min[total]=10` adalah `{{ '{' }} min: {{ '{' }} total: '10' {{ '}' }} {{ '}' }}` | Parser Express 5 menghasilkan `{{ '{' }} 'min[total]': '10' {{ '}' }}` | `app.set('query parser', 'extended')` |
| Di Express 4, request tanpa body memiliki `req.body` sebagai `{{ '{' }}{{ '}' }}` | `@Body()` bernilai `undefined`, sehingga melakukan destructuring terhadapnya akan melempar error | `body ?? {{ '{' }}{{ '}' }}` |
| `res.json('1.2.3')` mengirim string JSON | Mengembalikan string mengirim `text/html` | `@Res() res`, lalu `res.json('1.2.3')` |

Path route juga harus berubah, tetapi perubahan tersebut gagal dengan jelas: `/search/:term?` menghentikan aplikasi saat startup, dan membutuhkan `search{{ '{' }}/:term{{ '}' }}`. Wildcard membutuhkan nama, `assets/*path`, dan `@Param('path')` memberikan segmennya sebagai array. `assets/*path` tidak cocok dengan `/assets/` tanpa apa pun setelahnya, jadi gunakan `assets/{{ '{' }}*path{{ '}' }}` jika Express 4 menjawab path tersebut.

Beralih dari Express 4 juga membawa perubahan kecil bawaan Express 5, yang akan ditemukan oleh pengujian yang membandingkan byte secara persis: `charset=utf-8` di mana file statis sebelumnya menyebut `UTF-8`, dan body yang berbeda pada redirect. Tidak ada klien yang seharusnya bergantung pada hal tersebut, jadi terima saja alih-alih menyematkan versi lama library Express untuk mereproduksinya.

Filter dan `main.ts` menangani sebagian besar hal tersebut. Keduanya harus mempertahankan bentuk error Anda untuk setiap error, termasuk error yang dilempar sendiri oleh Nest, jadi periksa mana saja yang diharapkan oleh pengujian Anda. Filter ini, misalnya, melaporkan setiap `BadRequestException` sebagai JSON yang tidak valid:

```typescript
@@filename(common/api-exception.filter)
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const send = (status: number, code: string, message: string) =>
      response.status(status).json({ error: { code, message } });

    if (exception instanceof ApiError) {
      return send(exception.status, exception.code, exception.message);
    }
    if (exception instanceof NotFoundException) {
      return send(404, 'NOT_FOUND', `No route for ${request.method} ${request.path}`);
    }
    if (exception instanceof BadRequestException) {
      return send(400, 'BAD_JSON', 'Malformed JSON');
    }
    if (exception instanceof PayloadTooLargeException) {
      return send(413, 'FILE_TOO_LARGE', 'File too large');
    }
    if (exception instanceof HttpException) {
      return send(exception.getStatus(), 'ERROR', exception.message);
    }
    console.error(exception);
    return send(500, 'INTERNAL', 'Something went wrong');
  }
}
```

```typescript
@@filename(main)
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set('query parser', 'extended');
  app.use(helmet());
  app.enableCors({ origin: 'https://shop.example.com', credentials: true });
  app.useStaticAssets(join(import.meta.dirname, '..', 'public'), { prefix: '/static' });
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
```

##### Beralih

Jalankan pengujian yang sama terhadap aplikasi Nest, dan perbaiki aplikasinya alih-alih pengujiannya:

```bash
$ BASE_URL=http://localhost:3001 node --test test/contract.test.mjs
```

Saat semua lulus, deploy untuk menggantikan aplikasi Express, dan pertahankan rilis Express terakhir tetap dapat di-deploy hingga aplikasi baru melayani traffic sungguhan.

#### Serahkan ke coding agent

Kedua pendekatan bekerja dengan coding agent, dan melakukannya sekaligus lebih cocok ketika aplikasi cukup kecil untuk ditinjau dalam satu perubahan. Arahkan agent ke halaman ini dan pastikan ia berpatokan pada pengujian, sehingga tidak dapat menyatakan berhasil pada kode yang sekadar berhasil dikompilasi:

```bash
Migrate this Express application to NestJS all at once, following
https://docs.nestjs.com/migrating/express.md.

1. Before changing anything, write black-box HTTP tests that cover every
   route: status codes, bodies and important headers, failures included.
   Run them against the Express app until they all pass.
2. Build the Nest application next to it, using the page's translation table.
3. Check every row of "Keep what would change without an error".
4. Run the same tests against the Nest application. Don't edit a test to
   make it pass. If behavior has to change, stop and tell me.
```
