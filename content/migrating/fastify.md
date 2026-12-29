### Bermigrasi dari Fastify

Aplikasi Fastify dapat dipindahkan ke Nest dan tetap menggunakan Fastify: plugin Anda tetap berfungsi, dan route dipindahkan satu per satu atau sekaligus.

Nest berjalan di atas Fastify melalui `FastifyAdapter`, jadi ini bukan pergantian server. Router, plugin, JSON schema, dan serialisasi tetap sama, termasuk cara pencocokan path, cara penguraian query string, dan seberapa besar body yang diizinkan. Yang Anda tambahkan adalah struktur di sekitarnya: module, dependency injection, serta guard dan pipe sebagai pengganti hook yang didaftarkan route demi route.

#### Pilih pendekatan

| Pertanyaan | Satu route pada satu waktu | Sekaligus |
| --- | --- | --- |
| Bagaimana cara kerjanya? | Nest berjalan pada instance Fastify Anda, dan route dipindahkan ke dalamnya satu per satu | Aplikasi Nest baru menggantikan aplikasi Fastify dalam satu rilis |
| Apa yang di-deploy? | Setiap route yang dipindahkan, secara terpisah | Semuanya, sekali |
| Apa yang terjadi pada pengerjaan fitur? | Tetap berlanjut, dan endpoint baru masuk ke Nest | Menunggu, atau ditulis dua kali, hingga peralihan |
| Bagaimana cara kembali? | Pulihkan satu route | Deploy rilis Fastify terakhir |
| Versi Fastify mana? | Fastify 5, jadi tingkatkan versinya terlebih dahulu | Versi apa pun, karena aplikasi Fastify tidak disentuh |
| Bagaimana dengan plugin yang ada? | Tetap berjalan, termasuk untuk route Nest | Anda mendaftarkannya kembali pada aplikasi Nest |
| Berapa lama ada dua gaya di dalam kode? | Hingga route terakhir dipindahkan | Tidak pernah |

Pindahkan satu route pada satu waktu jika aplikasi berukuran besar, jika beberapa orang mengerjakannya, atau jika tidak bisa menunggu. Pindahkan sekaligus jika cukup kecil untuk ditinjau sebagai satu perubahan dan Anda dapat memastikan perilakunya dengan pengujian. Pendekatan ini juga cocok untuk [coding agent](/migrating/fastify#serahkan-kepada-coding-agent).

#### Satu route pada satu waktu

Aplikasi Fastify mempertahankan route, plugin, dan error handler-nya, endpoint baru ditulis di Nest, dan endpoint yang ada dipindahkan saat Anda mengubahnya nanti. Keduanya menjawab pada port yang sama, sehingga klien tidak menyadarinya, dan setiap langkah dapat di-deploy secara terpisah.

##### Persyaratan

- **Fastify 5.** `FastifyAdapter` milik Nest mendaftarkan plugin yang memerlukannya, sehingga instance Fastify 4 akan gagal segera saat Nest dimulai. Tingkatkan versi aplikasi terlebih dahulu.
- **TypeScript.** Kode Nest di halaman ini adalah TypeScript. Jika aplikasi Fastify ditulis dalam JavaScript, berkas-berkasnya dapat dibiarkan sebagaimana adanya: opsi `allowJs` pada TypeScript akan mengompilasinya bersama berkas lainnya.

Pasang Nest berdampingan dengan Fastify:

```bash
$ npm i --save @nestjs/core @nestjs/common @nestjs/platform-fastify reflect-metadata rxjs
```

##### Jalankan Nest pada aplikasi Fastify

Nest biasanya membuat instance Fastify sendiri. Sebagai gantinya, berikan instance Anda. Hentikan aplikasi dari mendengarkan, dan buat sebuah fungsi untuk mengembalikannya. Nest menetapkan error handler dan not-found handler milik instance tersebut, sehingga dua hal harus diubah:

- Pindahkan `setErrorHandler()` ke dalam plugin yang menampung route Anda. Handler tersebut tetap menangani error-nya, dan Fastify tidak akan memperingatkan bahwa handler itu ditimpa.
- Hapus `setNotFoundHandler()`. Nest menolak untuk memulai dengan `Not found handler already set`, dan Nest menjawab sendiri route yang tidak dikenal.

```typescript
@@filename(legacy/app)
export async function buildLegacyApp() {
  const app = Fastify();
  await app.register(helmet);
  await app.register(auth); // decorates the instance and the request
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.headers['x-request-id'] ?? 'generated');
  });
  await app.register(async (legacy) => {
    legacy.setErrorHandler(errorHandler);
    await legacy.register(ordersRoutes, { prefix: '/api/orders' });
    await legacy.register(miscRoutes, { prefix: '/api' });
  });
  // await app.listen({ port: 3000 }); <- Nest listens from now on
  return app;
}
```

Kemudian teruskan ke `FastifyAdapter`, dan biarkan Nest yang mendengarkan:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { buildLegacyApp } from './legacy/app.js';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(await buildLegacyApp()),
  );
  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
```

Sekarang keduanya melayani request dari satu instance Fastify:

- Route Fastify menjawab seperti sebelumnya, dan error-nya sampai ke error handler miliknya sendiri.
- Plugin dan hook yang didaftarkan pada root instance juga berlaku untuk route Nest, sehingga `helmet` dan hook `onRequest` di atas berjalan untuknya, dan `request.jwtVerify()` berfungsi di dalam guard Nest.
- Hook yang didaftarkan di dalam plugin yang dienkapsulasi tetap berada di dalamnya, seperti biasanya, sehingga tidak berjalan untuk route Nest.
- Error pada route Nest melewati [exception filter](/exception-filters) miliknya, dan request untuk route yang tidak dimiliki keduanya akan mendapatkan response `404` dari Nest.

##### Pindahkan sebuah route

Tulis route di Nest, dan hapus dari Fastify dalam perubahan yang sama. Router Fastify menolak duplikat, jadi jika keduanya ada di dalam kode, aplikasi akan berhenti saat startup dengan `Method 'GET' already declared for route`. Plugin yang sudah Anda gunakan dapat mendukung sebuah [guard](/guards), dan `@RouteSchema()` menerima JSON schema yang sudah dimiliki route tersebut:

```typescript
@@filename(authenticated.guard)
@Injectable()
export class AuthenticatedGuard implements CanActivate {
  constructor(private readonly users: UsersRepository) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    try {
      const { sub } = await request.jwtVerify();
      request.user = await this.users.find(sub);
      return true;
    } catch {
      throw new UnauthorizedException();
    }
  }
}
```

```typescript
@@filename(me.controller)
@Controller('api')
export class MeController {
  @Get('me')
  @UseGuards(AuthenticatedGuard)
  @RouteSchema({
    response: {
      200: {
        type: 'object',
        properties: { id: { type: 'string' }, email: { type: 'string' } },
      },
    },
  })
  me(@Req() request: { user: User }) {
    return request.user;
  }
}
```

Baca [Pertahankan apa yang akan berubah tanpa error](/migrating/fastify#pertahankan-apa-yang-berubah-tanpa-error) sambil berjalan. Hal itu berlaku untuk setiap route yang dipindahkan, dan response schema di atas ada karena alasan tersebut.

##### Selesaikan migrasi

Ketika semua route Fastify sudah tidak ada, daftarkan plugin pada aplikasi Nest dengan `app.register()`, ubah error handler menjadi [exception filter](/exception-filters), hapus folder `legacy`, dan buat aplikasi dengan `new FastifyAdapter()`.

#### Sekaligus

Aplikasi Nest baru menggantikan aplikasi Fastify dalam satu rilis. Hingga saat itu, aplikasi Fastify tetap sebagaimana adanya, dan menjadi acuan untuk apa yang harus dilakukan aplikasi baru. Tetap gunakan `FastifyAdapter` selama migrasi, meskipun Anda berencana mengganti adapter nanti: itu menjaga router, penguraian query, batas body, dan sintaks path tetap sama, sehingga lebih sedikit hal yang berubah sekaligus.

##### Pastikan API dengan pengujian

Tulis pengujian yang hanya mengetahui URL, sehingga pengujian yang sama dapat dijalankan terhadap kedua aplikasi. Periksa setiap plugin dan route, dan cakup kode status, body, serta header penting setiap route, baik untuk kegagalan maupun keberhasilan. Pastikan field yang dihapus oleh response schema tetap terhapus:

```typescript
import assert from 'node:assert/strict';
import { test } from 'node:test';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';

test('the response schema hides internal fields', async () => {
  const res = await fetch(`${BASE}/api/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.deepEqual(await res.json(), { id: 'u2', email: 'bob@example.com' });
});

test('authentication comes before validation', async () => {
  const res = await fetch(`${BASE}/api/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ total: -1 }),
  });
  assert.equal(res.status, 401);
});
```

Jalankan pengujian tersebut terhadap aplikasi Fastify hingga semuanya lulus, sebelum menulis kode Nest apa pun:

```bash
$ BASE_URL=http://localhost:3000 node --test test/contract.test.mjs
```

##### Terjemahkan aplikasi

Buat aplikasi Nest dengan `nest new` berdampingan dengan aplikasi Fastify, [alihkan ke `FastifyAdapter`](/http/performance#fastify-adapter), dan pindahkan setiap plugin route ke sebuah controller:

| Fastify | Nest |
| --- | --- |
| `app.register(routes, {{ '{' }} prefix {{ '}' }})` | Sebuah [controller](/controllers), `@Controller('api/orders')`, di dalam sebuah [module](/modules) |
| `app.get('/:id', handler)` | `@Get(':id')` pada sebuah method |
| `request.params`, `request.query`, `request.body` | `@Param()`, `@Query()`, `@Body()` |
| `schema: {{ '{' }} querystring, body, response {{ '}' }}` | `@RouteSchema()` dari `@nestjs/platform-fastify`, dengan JSON schema yang sama |
| `onRequest: app.authenticate` | Sebuah [guard](/guards) |
| `preHandler: app.requireRole('admin')` | Metadata pada route, dibaca oleh sebuah guard |
| Decorator seperti `request.jwtVerify()` | Pemanggilan yang sama pada `@Req()`, dengan plugin terdaftar |
| `reply.code(201).send(x)` | `return x`, dengan `@HttpCode()` saat statusnya bukan default |
| `reply.code(204).send()` | `@HttpCode(204)`, dan tidak mengembalikan apa pun |
| `reply.redirect(url, 301)` | `@Redirect(url, 301)` |
| `reply.setCookie()` | `@Res({{ '{' }} passthrough: true {{ '}' }}) reply`, lalu `reply.setCookie()` dan `return` seperti biasa |
| `reply.type('application/json')` | `@Header('content-type', 'application/json')` |
| `reply.send(stream)` | `new StreamableFile(stream, {{ '{' }} type {{ '}' }})` |
| `await request.file()` | Pemanggilan yang sama pada `@Req()`, dengan `@fastify/multipart` terdaftar |
| `app.register(plugin, options)` | `app.register(plugin, options)` |
| `app.addHook('onRequest', fn)` | `app.getHttpAdapter().getInstance().addHook('onRequest', fn)` |
| `setErrorHandler()` dan `setNotFoundHandler()` | Satu [exception filter](/exception-filters) global |
| Plugin yang mendekorasi instance dengan database pool | Sebuah [provider](/fundamentals/custom-providers#value-providers-usevalue) |

Path route tetap sebagaimana adanya, karena router yang sama membacanya: `search/:term?`, `items/:id(^\\d+$)`, dan `assets/*`, dengan `@Param('*')`.

##### Pertahankan apa yang berubah tanpa error

Dua di antaranya mengekspos data tanpa error sama sekali, jadi periksa terlebih dahulu:

| Di Fastify | Di aplikasi Nest | Untuk mempertahankan perilaku lama |
| --- | --- | --- |
| Response schema menghapus setiap field yang tidak tercantum, sehingga handler dapat mengembalikan seluruh record | Tanpa schema, setiap field dikirim, termasuk `passwordHash` | `@RouteSchema({{ '{' }} response {{ '}' }})` pada setiap route yang memilikinya |
| `POST` menjawab `200`, dan `response: {{ '{' }} 200: schema {{ '}' }}` berlaku | `POST` menjawab `201`, sehingga schema yang dikunci pada `200` tidak lagi berlaku, dan field-nya ikut terkirim | `@HttpCode(200)`, atau kunci schema pada `201` |
| Autentikasi di `onRequest` berjalan sebelum validasi, sehingga request tidak valid tanpa token mendapat `401` | `@RouteSchema({{ '{' }} body {{ '}' }})` memvalidasi sebelum guard mana pun, sehingga request tersebut mendapat error validasi | Validasi dengan [pipe](/application/validation#validasi-berbasis-schema), `@Body({{ '{' }} schema {{ '}' }})`, yang berjalan setelah guard, pada route yang membutuhkannya |
| Error memiliki bentuk yang diberikan oleh handler Anda | `{{ '{' }} statusCode, message, error {{ '}' }}` | Exception filter global |
| Error validasi mencapai handler Anda dengan `err.validation` | Error tersebut mencapai filter dengan cara yang sama, dengan `exception.validation` | Filter yang sama |
| Route yang tidak dikenal mendapat handler not-found Anda | `NotFoundException`, dengan body milik Nest | Filter yang sama |

Filter tersebut harus mempertahankan bentuk error Anda untuk setiap error, termasuk yang dilemparkan oleh Nest dan Fastify sendiri. Error body seperti JSON yang rusak dan body yang melebihi batas tiba sebagai `HttpException`:

```typescript
@@filename(common/api-exception.filter)
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: any, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const send = (status: number, code: string, message: string) =>
      reply.code(status).send({ error: { code, message } });

    if (exception instanceof ApiError) {
      return send(exception.status, exception.code, exception.message);
    }
    if (exception instanceof NotFoundException) {
      return send(404, 'NOT_FOUND', `No route for ${request.method} ${request.url}`);
    }
    if (exception?.validation) {
      return send(422, 'INVALID_INPUT', exception.message);
    }
    const status =
      exception instanceof HttpException ? exception.getStatus() : exception?.statusCode;
    if (status === 400) {
      return send(400, 'BAD_REQUEST', 'Malformed request');
    }
    if (status && status < 500) {
      return send(status, exception.code ?? 'ERROR', exception.message);
    }
    return send(500, 'INTERNAL', 'Something went wrong');
  }
}
```

```typescript
@@filename(main)
async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );
  await app.register(helmet);
  await app.register(cors, { origin: 'https://shop.example.com', credentials: true });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 1024 * 1024 } });
  await app.register(fastifyStatic, {
    root: join(import.meta.dirname, '..', 'public'),
    prefix: '/static/',
  });
  await app.register(jwt, { secret: process.env.JWT_SECRET });
  app.getHttpAdapter().getInstance().addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('x-request-id', request.headers['x-request-id'] ?? 'generated');
  });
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

Setelah lulus, deploy untuk menggantikan aplikasi Fastify, dan pertahankan rilis Fastify terakhir agar tetap dapat di-deploy hingga aplikasi baru melayani traffic nyata.

#### Serahkan kepada coding agent

Kedua pendekatan berfungsi dengan coding agent, dan memigrasikan sekaligus lebih cocok ketika aplikasi cukup kecil untuk ditinjau dalam satu perubahan. Arahkan agent ke halaman ini dan pastikan agent berpegang pada pengujian, sehingga tidak dapat menyatakan berhasil hanya karena kode berhasil dikompilasi:

```bash
Migrate this Fastify application to NestJS all at once, on the FastifyAdapter,
following https://docs.nestjs.com/migrating/fastify.md.

1. Before changing anything, write black-box HTTP tests that cover every
   route: status codes, bodies and important headers, failures included.
   Assert that fields a response schema removes stay removed.
   Run them against the Fastify app until they all pass.
2. Build the Nest application next to it, using the page's translation table.
3. Check every row of "Keep what would change without an error".
4. Run the same tests against the Nest application. Don't edit a test to
   make it pass. If behavior has to change, stop and tell me.
```
