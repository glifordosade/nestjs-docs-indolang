### Rate Limiting

Teknik umum untuk melindungi aplikasi dari serangan brute-force adalah **rate limiting**. Untuk memulai, instal package `@nestjs/throttler`.

```bash
$ npm i --save @nestjs/throttler
```

Setelah instalasi selesai, konfigurasikan `ThrottlerModule` seperti package Nest lainnya, dengan method `forRoot()` atau `forRootAsync()`.

```typescript
@@filename(app.module)
@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [
        {
          ttl: 60000,
          limit: 10,
        },
      ],
    }),
  ],
})
export class AppModule {}
```

Ini mengatur opsi global untuk route yang dilindungi guard pada aplikasi Anda: `ttl`, waktu hidup (time to live) dalam milidetik, dan `limit`, jumlah maksimum request dalam `ttl`.

Setelah module diimpor, pilih cara mengikat `ThrottlerGuard`. Segala jenis pengikatan yang dijelaskan pada bab [guard](/guards#mengikat-guard) dapat digunakan. Misalnya, untuk mengikat guard secara global, tambahkan provider ini ke module mana pun:

```typescript
{
  provide: APP_GUARD,
  useClass: ThrottlerGuard
}
```

#### Beberapa Definisi Throttler

Terkadang Anda menginginkan beberapa definisi throttling, seperti tidak lebih dari 3 panggilan per detik, 20 panggilan per 10 detik, dan 100 panggilan per menit. Untuk melakukannya, definisikan semuanya di dalam array dengan opsi bernama. Anda dapat merujuk nama-nama tersebut nanti di dalam decorator `@SkipThrottle()` dan `@Throttle()` untuk mengubah opsi per route atau controller.

```typescript
@@filename(app.module)
@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        name: 'short',
        ttl: 1000,
        limit: 3,
      },
      {
        name: 'medium',
        ttl: 10000,
        limit: 20
      },
      {
        name: 'long',
        ttl: 60000,
        limit: 100
      }
    ]),
  ],
})
export class AppModule {}
```

#### Kustomisasi

Anda mungkin ingin mengikat guard ke sebuah controller atau secara global, tetapi menonaktifkan rate limiting untuk satu atau beberapa endpoint. Untuk itu, gunakan decorator `@SkipThrottle()` untuk menonaktifkan throttler pada seluruh class atau satu route saja. Decorator `@SkipThrottle()` juga menerima objek dengan key bertipe string (nama throttler) dan nilai boolean. Ini berguna ketika Anda ingin mengecualikan _sebagian besar_ controller, tetapi tidak semua route, serta untuk mengonfigurasi pelewatan per set throttler jika Anda memiliki lebih dari satu. Jika Anda tidak meneruskan objek, nilai bawaannya adalah `{{ '{' }} default: true {{ '}' }}`.

```typescript
@SkipThrottle()
@Controller('users')
export class UsersController {}
```

Decorator `@SkipThrottle()` dapat melewati sebuah route atau class, atau meniadakan pelewatan pada sebuah route di dalam class yang dilewati.

```typescript
@SkipThrottle()
@Controller('users')
export class UsersController {
  // Rate limiting is applied to this route.
  @SkipThrottle({ default: false })
  dontSkip() {
    return 'List users work with Rate limiting.';
  }
  // This route will skip rate limiting.
  doSkip() {
    return 'List users work without Rate limiting.';
  }
}
```

Decorator `@Throttle()` menimpa `limit` dan `ttl` yang diatur pada root module, untuk memberikan opsi keamanan yang lebih ketat atau lebih longgar. Anda dapat menerapkannya pada class atau method. Sejak versi 5, decorator ini menerima objek yang key-nya berupa nama set throttler dan nilainya berupa objek dengan key `limit` dan `ttl` (serta, secara opsional, `blockDuration`), serupa dengan opsi yang diteruskan ke root module. Jika Anda tidak mengatur nama pada opsi root, gunakan key `default`:

```typescript
// Override default configuration for Rate limiting and duration.
@Throttle({ default: { limit: 3, ttl: 60000 } })
@Get()
findAll() {
  return "List users works with custom rate limiting.";
}
```

#### Proxy

Jika aplikasi Anda berjalan di belakang server proxy, konfigurasikan HTTP adapter untuk mempercayai proxy tersebut. Lihat opsi `trust proxy` pada [Express](http://expressjs.com/en/guide/behind-proxies.html), [Fastify](https://www.fastify.io/docs/latest/Reference/Server/#trustproxy), dan [Node adapter](/http/performance#opsi-node-adapter).

Contoh berikut mengaktifkan `trust proxy` untuk adapter Express:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set('trust proxy', 'loopback'); // Trust requests from the loopback address
  await app.listen(3000);
}

await bootstrap();
@@switch
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.set('trust proxy', 'loopback'); // Trust requests from the loopback address
  await app.listen(3000);
}

await bootstrap();
```

Untuk adapter Fastify, teruskan opsi `trustProxy` sebagai gantinya:

```typescript
@@filename(main)
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter({ trustProxy: 'loopback' }), // Trust requests from the loopback address
);
@@switch
const app = await NestFactory.create(
  AppModule,
  new FastifyAdapter({ trustProxy: 'loopback' }), // Trust requests from the loopback address
);
```

> warning **Peringatan** Pada Fastify v5.12.1 dan versi lebih baru, yang diinstal oleh `@nestjs/platform-fastify` v12, angka yang diteruskan sebagai `trustProxy` (jumlah hop seperti `1`) membuat Fastify tidak mempercayai proxy sama sekali. `request.ip` kemudian menjadi alamat proxy, dan throttler menghitung setiap klien di belakang proxy sebagai satu klien. Sebagai gantinya, teruskan alamat atau rentang alamat proxy Anda, seperti pada contoh di atas.

Untuk Node adapter, teruskan opsi `trustProxy` miliknya, yang menerima nilai yang sama seperti Fastify (angka juga membuat adapter tidak mempercayai proxy sama sekali):

```typescript
@@filename(main)
const app = await NestFactory.create<NestNodeApplication>(
  AppModule,
  new NodeAdapter({ trustProxy: 'loopback' }), // Trust requests from the loopback address
);
@@switch
const app = await NestFactory.create(
  AppModule,
  new NodeAdapter({ trustProxy: 'loopback' }), // Trust requests from the loopback address
);
```

Mengaktifkan `trust proxy` memungkinkan Anda mengambil alamat IP asli dari header `X-Forwarded-For`. Anda juga dapat menimpa method `getTracker()` untuk mengekstrak alamat IP dari header ini alih-alih mengandalkan `req.ip`. Contoh berikut berlaku untuk Express dan Node adapter, yang mengurutkan `req.ips` dengan cara yang sama:

```typescript
@@filename(throttler-behind-proxy.guard)
import { ThrottlerGuard } from '@nestjs/throttler';
import { Injectable } from '@nestjs/common';

@Injectable()
export class ThrottlerBehindProxyGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    return req.ips.length ? req.ips[0] : req.ip; // individualize IP extraction to meet your own needs
  }
}
```

> info **Petunjuk** Pada Fastify, `request.ips` diurutkan dari alamat terdekat hingga terjauh, sehingga entri pertamanya adalah alamat proxy, dan guard ini akan menghitung setiap klien di belakang proxy sebagai satu klien. Pertahankan tracker bawaan di sana, yang menggunakan `request.ip`. Lihat API objek request untuk [Express](https://expressjs.com/en/api.html#req.ips) dan [Fastify](https://www.fastify.io/docs/latest/Reference/Request/).

#### WebSockets

Module ini dapat bekerja dengan WebSockets, tetapi mengharuskan Anda memperluas class `ThrottlerGuard` dan menimpa method `handleRequest()`, seperti berikut:

```typescript
@Injectable()
export class WsThrottlerGuard extends ThrottlerGuard {
  async handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    const { context, limit, ttl, throttler, blockDuration, generateKey } =
      requestProps;

    const client = context.switchToWs().getClient();
    const tracker = client._socket.remoteAddress;
    const key = generateKey(context, tracker, throttler.name);
    const { totalHits, timeToExpire, isBlocked, timeToBlockExpire } =
      await this.storageService.increment(
        key,
        ttl,
        limit,
        blockDuration,
        throttler.name,
      );

    // Throw an error when the user reached their limit.
    if (isBlocked) {
      await this.throwThrottlingException(context, {
        limit,
        ttl,
        key,
        tracker,
        totalHits,
        timeToExpire,
        isBlocked,
        timeToBlockExpire,
      });
    }

    return true;
  }
}
```

> info **Petunjuk** Contoh di atas membaca alamat klien dari `client._socket`, yang berfungsi dengan package `@nestjs/platform-ws`. Jika Anda menggunakan `@nestjs/platform-socket.io`, ganti `client._socket` dengan `client.conn`.

Perhatikan hal-hal berikut saat bekerja dengan WebSockets:

- Jangan daftarkan guard ini dengan `APP_GUARD` atau `app.useGlobalGuards()`. Guard global juga berjalan untuk route HTTP, sedangkan guard ini hanya menangani konteks WebSocket.
- Saat batas tercapai, Nest memancarkan event `exception`, jadi pastikan sebuah listener sudah siap untuk menanganinya.

> info **Petunjuk** Saat Anda mengonfigurasi [beberapa definisi throttler](/security/rate-limiting#beberapa-definisi-throttler), `handleRequest()` berjalan satu kali untuk setiap set throttler. Teruskan `throttler.name` dari `ThrottlerRequest` saat membuat key penyimpanan dan saat memanggil `storageService.increment()`, seperti yang ditunjukkan di atas, sehingga setiap throttler bernama melacak batasnya sendiri.

#### GraphQL

`ThrottlerGuard` juga berfungsi dengan request GraphQL. Sekali lagi, perluas guard tersebut, tetapi kali ini timpa method `getRequestResponse()`:

```typescript
@Injectable()
export class GqlThrottlerGuard extends ThrottlerGuard {
  getRequestResponse(context: ExecutionContext) {
    const gqlCtx = GqlExecutionContext.create(context);
    const ctx = gqlCtx.getContext();
    return { req: ctx.req, res: ctx.res };
  }
}
```

Guard membaca `req` dan `res` dari konteks GraphQL, sehingga opsi `context` harus menempatkan keduanya di sana, seperti yang ditunjukkan pada [Mengakses objek request dan response](/graphql/quick-start#mengakses-objek-request-dan-response). Dengan Fastify, opsi tersebut menerima request dan reply: `context: (request, reply) => ({{ '{' }} req: request, res: reply {{ '}' }})`. Tanpa `res`, setiap request akan gagal dengan `Cannot read properties of undefined (reading 'header')`, kecuali `setHeaders` bernilai `false`.

Subscription tidak memiliki request dan response HTTP, sehingga guard akan gagal padanya dengan cara yang sama. Untuk mengecualikannya dari rate limiting, timpa juga method `shouldSkip()`:

```typescript
@Injectable()
export class GqlThrottlerGuard extends ThrottlerGuard {
  getRequestResponse(context: ExecutionContext) {
    const gqlCtx = GqlExecutionContext.create(context);
    const ctx = gqlCtx.getContext();
    return { req: ctx.req, res: ctx.res };
  }

  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    const info = GqlExecutionContext.create(context).getInfo();
    return info?.operation.operation === 'subscription';
  }
}
```

Anda juga dapat menempatkan `@SkipThrottle()` pada setiap resolver subscription sebagai gantinya. Ini akan melewati throttler `default`, jadi dengan [throttler bernama](/security/rate-limiting#beberapa-definisi-throttler), teruskan nama-namanya: `@SkipThrottle({{ '{' }} short: true, long: true {{ '}' }})`.

#### Konfigurasi

Opsi berikut valid untuk setiap objek di dalam array yang diteruskan ke `ThrottlerModule`:

<table>
  <tr>
    <td><code>name</code></td>
    <td>nama yang digunakan secara internal untuk melacak set throttler mana yang sedang digunakan. Bawaannya adalah <code>default</code> jika tidak diteruskan. Untuk throttler bernama, nama tersebut juga ditambahkan ke header response rate limit (misalnya, <code>X-RateLimit-Remaining-long</code>)</td>
  </tr>
  <tr>
    <td><code>ttl</code></td>
    <td>jumlah milidetik setiap request disimpan dalam penyimpanan</td>
  </tr>
  <tr>
    <td><code>limit</code></td>
    <td>jumlah maksimum request dalam TTL</td>
  </tr>
  <tr>
    <td><code>blockDuration</code></td>
    <td>jumlah milidetik request diblokir setelah batas tercapai. Bawaannya adalah nilai <code>ttl</code></td>
  </tr>
  <tr>
    <td><code>ignoreUserAgents</code></td>
    <td>array regular expression yang mencocokkan user agent untuk diabaikan saat melakukan throttling request</td>
  </tr>
  <tr>
    <td><code>skipIf</code></td>
    <td>fungsi yang menerima <code>ExecutionContext</code> dan mengembalikan <code>boolean</code> untuk memutus (short-circuit) logika throttler. Seperti <code>@SkipThrottle()</code>, tetapi berdasarkan request</td>
  </tr>
  <tr>
    <td><code>getTracker</code></td>
    <td>fungsi yang menimpa logika tracker bawaan untuk set throttler ini (lihat tabel di bawah)</td>
  </tr>
  <tr>
    <td><code>generateKey</code></td>
    <td>fungsi yang menimpa logika pembuatan key bawaan untuk set throttler ini (lihat tabel di bawah)</td>
  </tr>
  <tr>
    <td><code>setHeaders</code></td>
    <td>apakah akan menambahkan header rate limit ke response. Bawaannya adalah <code>true</code></td>
  </tr>
</table>

Untuk mengatur penyimpanan kustom, atau menerapkan sebagian opsi di atas secara global ke setiap set throttler, teruskan objek opsi alih-alih array. Definisikan set throttler pada property `throttlers` miliknya, dan gunakan opsi pada tabel berikut:

<table>
  <tr>
    <td><code>storage</code></td>
    <td>service penyimpanan kustom yang melacak proses throttling. Lihat <a href="/security/rate-limiting#storages">Penyimpanan</a></td>
  </tr>
  <tr>
    <td><code>ignoreUserAgents</code></td>
    <td>array regular expression yang mencocokkan user agent untuk diabaikan saat melakukan throttling request</td>
  </tr>
  <tr>
    <td><code>skipIf</code></td>
    <td>fungsi yang menerima <code>ExecutionContext</code> dan mengembalikan <code>boolean</code> untuk memutus (short-circuit) logika throttler. Seperti <code>@SkipThrottle()</code>, tetapi berdasarkan request</td>
  </tr>
  <tr>
    <td><code>throttlers</code></td>
    <td>array set throttler, yang didefinisikan menggunakan tabel di atas</td>
  </tr>
  <tr>
    <td><code>errorMessage</code></td>
    <td>sebuah <code>string</code>, atau fungsi yang menerima <code>ExecutionContext</code> dan <code>ThrottlerLimitDetail</code> dan mengembalikan <code>string</code>, yang menimpa pesan error bawaan throttler</td>
  </tr>
  <tr>
    <td><code>getTracker</code></td>
    <td>fungsi yang menerima request dan <code>ExecutionContext</code> dan mengembalikan <code>string</code> (atau <code>Promise</code> darinya), menimpa logika bawaan method <code>getTracker()</code></td>
  </tr>
  <tr>
    <td><code>generateKey</code></td>
    <td>fungsi yang menerima <code>ExecutionContext</code>, tracker <code>string</code>, dan nama throttler sebagai <code>string</code>, lalu mengembalikan <code>string</code> yang digunakan sebagai key penyimpanan untuk nilai rate limit. Ini menimpa logika bawaan method <code>generateKey()</code></td>
  </tr>
  <tr>
    <td><code>setHeaders</code></td>
    <td>apakah akan menambahkan header rate limit ke response. Bawaannya adalah <code>true</code></td>
  </tr>
  <tr>
    <td><code>ipv6SubnetPrefix</code></td>
    <td>panjang prefix yang digunakan untuk mengelompokkan alamat IPv6 ke dalam satu tracker, sehingga klien tidak dapat menghindari batas dengan berpindah-pindah antar alamat pada subnet-nya. Hanya berlaku untuk tracker bawaan (bukan untuk <code>getTracker</code> kustom). Bawaannya adalah <code>64</code></td>
  </tr>
</table>

#### Konfigurasi Async

Anda mungkin ingin memuat konfigurasi rate limiting secara asynchronous. Gunakan method `forRootAsync()`, yang mendukung dependency injection dan method `async`.

Salah satu pendekatannya adalah menggunakan fungsi factory:

```typescript
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.get('THROTTLE_TTL'),
          limit: config.get('THROTTLE_LIMIT'),
        },
      ],
    }),
  ],
})
export class AppModule {}
```

Anda juga dapat menggunakan sintaks `useClass`:

```typescript
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      useClass: ThrottlerConfigService,
    }),
  ],
})
export class AppModule {}
```

Ini berfungsi selama `ThrottlerConfigService` mengimplementasikan interface `ThrottlerOptionsFactory`.

#### Penyimpanan

Penyimpanan bawaan adalah cache dalam memori yang melacak request hingga TTL-nya berakhir. Anda dapat meneruskan penyimpanan sendiri ke opsi `storage` pada `ThrottlerModule`, selama class tersebut mengimplementasikan interface `ThrottlerStorage`.

Untuk server terdistribusi, Anda dapat menggunakan provider penyimpanan komunitas untuk [Redis](https://github.com/jmcdo29/nest-lab/tree/main/packages/throttler-storage-redis) agar memiliki satu sumber kebenaran.

> info **Catatan** `ThrottlerStorage` dapat diimpor dari `@nestjs/throttler`.

#### Helper Waktu

`@nestjs/throttler` mengekspor lima fungsi helper yang membuat pengaturan waktu lebih mudah dibaca daripada nilai milidetik mentah: `seconds`, `minutes`, `hours`, `days`, dan `weeks`. Masing-masing mengembalikan jumlah milidetik yang setara. Sebagai contoh, `seconds(5)` mengembalikan `5000`.

#### Panduan Migrasi

Saat bermigrasi ke versi 5 atau lebih baru, membungkus opsi Anda di dalam sebuah array sudah cukup untuk sebagian besar aplikasi.

Jika Anda menggunakan penyimpanan kustom, bungkus `ttl` dan `limit` Anda di dalam sebuah array lalu tetapkan ke property `throttlers` dari objek opsi.

Decorator `@SkipThrottle()` sekarang menerima objek opsional dengan kunci string (nama-nama throttler) dan nilai boolean, yang defaultnya adalah `{{ '{' }} default: true {{ '}' }}`.

Decorator `@Throttle()` sekarang menerima objek dengan kunci string, yaitu nama dari set throttler (sekali lagi, `'default'` jika tidak ada nama yang ditetapkan), dan nilai berupa objek dengan kunci `limit` dan `ttl`.

> warning **Peringatan** Nilai `ttl` sekarang dalam **milidetik**. Untuk menjaga `ttl` Anda dalam detik agar mudah dibaca, gunakan helper `seconds` dari package ini, yang mengalikan nilainya dengan 1000.

Untuk informasi lebih lanjut, lihat [entri changelog 5.0](https://github.com/nestjs/throttler/blob/master/CHANGELOG.md#501).
