### Menerima pembayaran dengan webhook di Node.js

Terima pembayaran di Node.js dengan NestJS: webhook provider pembayaran seperti Stripe, pemeriksaan tanda tangan, idempotency key, dan event yang diterapkan tepat satu kali.

Tutorial ini menambahkan pembayaran ke backend e-commerce: API membuat pembayaran untuk setiap pesanan di provider pembayaran, dan pesanan menjadi lunas saat webhook bertanda tangan dari provider menyatakannya, bukan karena browser kembali dari halaman pembayaran. Tutorial ini melanjutkan [Membangun backend e-commerce](/tutorials/ecommerce-backend). Menarik uang adalah tugas provider. Tugas API adalah memintanya satu kali, hanya mempercayai apa yang ditandatangani provider, dan menerapkan setiap event provider tepat satu kali, dalam urutan apa pun event tersebut tiba dan seberapa sering pun.

Pada akhirnya, API akan:

- Membuat satu pembayaran per pesanan di provider, melalui client bertipe di [`@nestjs/http-client`](/application/http-client), dengan id pesanan sebagai idempotency key provider, sehingga percobaan ulang atau klik kedua tidak pernah membuat pembayaran kedua.
- Menerima webhook provider dengan [`@nestjs/webhooks`](/http/webhooks): diverifikasi pada raw body, dideduplikasi berdasarkan id event, dan dicatat dalam transaksi yang sama dengan perubahan yang dibuatnya.
- Memindahkan pesanan dari `placed` ke `paid` dengan satu pembaruan bersyarat, sehingga event yang diputar ulang, terlambat, atau tidak berurutan tidak mengubah apa pun, dan pembayaran tidak pernah menghidupkan kembali pesanan yang dibatalkan.
- Membatalkan pesanan dan mengembalikan stoknya saat pembayaran gagal, menggunakan logika pembatalan dari tutorial e-commerce.
- Mengumumkan `order.paid` hanya setelah transaksi pembayaran di-commit, melalui [transactional outbox](/reliability/outbox).
- Membuktikannya dalam pengujian yang menandatangani webhook sebagaimana cara provider melakukannya, terhadap PostgreSQL.

**Apa yang disimulasikan.** Tidak ada provider pembayaran nyata di sini, dan tidak ada apa pun di halaman ini yang menagih kartu. Provider yang digunakan bersifat fiktif: API-nya berbentuk seperti Stripe (`POST` dengan bearer key dan header `Idempotency-Key`), dan webhook-nya mengikuti [Standard Webhooks](https://www.standardwebhooks.com), skema yang digunakan banyak provider. Saat Anda mencoba API, skrip kecil bertindak sebagai pengganti provider, dan pengujian menandatangani sendiri request provider tersebut. [Beralih ke provider nyata](/tutorials/payments-webhooks#beralih-ke-provider-nyata) mencantumkan apa saja yang berubah untuk provider sesungguhnya.

Berikut adalah endpoint-endpointnya, dan bagian yang menambahkan masing-masing:

| Endpoint | Bagian |
| --- | --- |
| Milik tutorial e-commerce: `/auth/*`, `/me`, `/health/*`, `/products`, `/cart` dan `/orders` | [Mulai dari backend e-commerce](/tutorials/payments-webhooks#mulai-dari-backend-e-commerce) |
| `POST /orders/:id/payment` | [Membuat pembayaran](/tutorials/payments-webhooks#membuat-pembayaran) |
| `POST /webhooks/payments` | [Menerima webhook provider](/tutorials/payments-webhooks#menerima-webhook-provider) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-payments-webhooks](https://github.com/nestjs/example-payments-webhooks), lengkap dengan pengujian dan workflow CI-nya.

#### Mulai dari backend e-commerce

Mulailah dari aplikasi jadi [Membangun backend e-commerce](/tutorials/ecommerce-backend), semuanya: `src/`, `test/`, folder `drizzle/` beserta migrasinya, dan database-nya. Tutorial ini mengubah beberapa berkasnya dan menambahkan migrasi kedua. Instal ketiga package yang ditambahkannya:

```bash
$ npm i --save @nestjs/webhooks @nestjs/outbox @nestjs/http-client
```

- `@nestjs/webhooks` memverifikasi webhook provider dan melewati yang sudah pernah diproses.
- `@nestjs/outbox` menyimpan daftar webhook yang sudah diproses (**inbox**-nya), di database Anda, dan mengirim `order.paid` setelah commit. `@nestjs/webhooks` membutuhkannya untuk inbox bahkan pada aplikasi yang tidak mengirim webhook.
- `@nestjs/http-client` memanggil API provider.

Provider memberi Anda tiga hal: URL API-nya, API key, dan webhook signing secret, yang oleh Standard Webhooks ditulis sebagai `whsec_` diikuti base64. Provider palsu di [Mencobanya](/tutorials/payments-webhooks#coba-sekarang) menerima key apa pun, dan secret yang Anda buat sendiri. Tambahkan ketiganya ke `.env`:

```bash
PAYMENTS_API_URL=http://localhost:4000
PAYMENTS_API_KEY=sk_test_anything
# From the provider's dashboard. For the fake provider: echo "whsec_$(openssl rand -base64 32)"
PAYMENTS_WEBHOOK_SECRET=
```

Schema konfigurasi memeriksanya saat startup, sehingga secret yang hilang akan menghentikan aplikasi alih-alih menggagalkan setiap webhook:

```typescript
@@filename(src/config)
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
  // Signs the access tokens: at least 32 bytes.
  JWT_SECRET: z.string().min(32),
  // The browser origins allowed to call the API, comma-separated. None by default.
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
    .pipe(z.array(z.url())),
  // The payment provider's API, and the key it gave you.
  PAYMENTS_API_URL: z.url(),
  PAYMENTS_API_KEY: z.string().min(1),
  // Verifies the provider's webhooks: whsec_ and base64, from the provider's dashboard.
  PAYMENTS_WEBHOOK_SECRET: z.string().startsWith('whsec_'),
  // "off" in tests, which run the outbox relay themselves.
  OUTBOX_RELAY: z.enum(['on', 'off']).default('on'),
});

export type Env = z.infer<typeof envSchema>;
```

`OUTBOX_RELAY` memungkinkan pengujian menjalankan sendiri relay outbox, seperti yang dilakukan [Mengujinya](/tutorials/payments-webhooks#uji-coba).

#### Mencatat pembayaran pada pesanan

Sebuah pesanan mendapatkan status baru, `paid`, di antara `placed` dan `shipped`, serta id dari provider untuk pembayaran yang melunasinya. Di `src/database/schema.ts`, tabel `orders` menjadi:

```typescript
@@filename(src/database/schema)
// ...
export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    // placed, then paid and shipped, or cancelled.
    status: text('status', { enum: ['placed', 'paid', 'shipped', 'cancelled'] }).notNull(),
    total: integer('total').notNull(),
    // The provider's id for the payment, set when it succeeds.
    paymentId: text('payment_id'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [index('orders_user_id_created_at_idx').on(table.userId, table.createdAt)],
);
// ...
```

Status tersebut adalah kolom `text` yang nilainya diberi tipe oleh Drizzle, sehingga status baru tidak memerlukan perubahan di database. Buat migrasi yang menambahkan kolom `payment_id`, lalu terapkan:

```bash
$ npx drizzle-kit generate --name=payments
$ npx drizzle-kit migrate
```

Service di bawah ini saling meneruskan transaction Drizzle, jadi beri nama pada tipenya:

```typescript
@@filename(src/database/drizzle)
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/** What `db.transaction()` hands its callback. */
export type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];
```

#### Membuat pembayaran

API provider memiliki satu panggilan yang dibutuhkan toko ini: membuat pembayaran untuk sejumlah nominal, yang mengembalikan id pembayaran dan halaman pembayaran provider tempat pelanggan memasukkan kartu mereka. Toko tidak pernah melihat detail kartu tersebut. Tipe data dari apa yang dikirim oleh provider, baik dalam response API maupun webhook-nya:

```typescript
@@filename(src/payments/payment)
/** A payment, as the provider's API returns it. */
export interface Payment {
  id: string;
  /** In cents. */
  amount: number;
  currency: string;
  /** What the payment is for: the order's id. */
  reference: string;
  status: 'requires_payment' | 'succeeded' | 'failed';
  /** The provider's payment page, where the customer pays. */
  checkoutUrl: string;
}

/** The provider's webhook body: Standard Webhooks' `type`, `timestamp` and `data`. */
export interface PaymentEvent {
  type: 'payment.succeeded' | 'payment.failed';
  timestamp: string;
  data: Payment;
}
```

Client ini adalah class kecil yang membungkus [`HttpClient`](/application/http-client) miliknya sendiri, bernama `payments`:

```typescript
@@filename(src/payments/payments.client)
import { Injectable } from '@nestjs/common';
import { HttpClient, InjectHttpClient, toHttpException } from '@nestjs/http-client';
import type { Order } from '../database/schema.js';
import type { Payment } from './payment.js';

/** The payment provider's API: the one call this shop makes. */
@Injectable()
export class PaymentsClient {
  constructor(@InjectHttpClient('payments') private readonly http: HttpClient) {}

  /** The order's payment. Called again for the same order, it returns the same payment. */
  async createPayment(order: Pick<Order, 'id' | 'total'>): Promise<Payment> {
    try {
      const { data } = await this.http.post<Payment>('/v1/payments', {
        json: { amount: order.total, currency: 'usd', reference: order.id },
        // One key per order: a retry, or a second click, can't create a second payment.
        headers: { 'idempotency-key': order.id },
        // POST isn't retried by default; with the key, retrying is safe.
        retry: { methods: ['POST'] },
      });
      return data;
    } catch (error) {
      // 502 when the provider fails, 504 when it doesn't answer in time.
      throw toHttpException(error);
    }
  }
}
```

- **Idempotency key adalah id pesanan.** Timeout setelah provider membuat pembayaran terlihat seperti kegagalan, sehingga client melakukan percobaan ulang (retry), dan pelanggan mungkin mengeklik "Pay" dua kali. Dengan key yang sama, provider mengembalikan pembayaran yang sudah dibuat alih-alih membuat yang baru. Satu pesanan, satu pembayaran.
- **`POST` dicoba ulang (retried).** HTTP client tidak mencoba ulang `POST` secara default, karena mengulanginya dapat menagih dua kali (lihat [Mencoba ulang](/application/http-client#percobaan-ulang)). Key tersebut membuatnya aman, sehingga request ini mengaktifkannya.
- **Error menjadi 502 atau 504.** `toHttpException()` mengubah provider yang gagal menjadi `502 Bad Gateway` dan yang lambat menjadi `504 Gateway Timeout`, serta mencatatnya ke log, alih-alih `500` (lihat [Menangani error](/application/http-client#menangani-error)).
- **`data` tidak divalidasi.** Argumen tipe mendeskripsikan response; tidak ada yang memeriksanya saat runtime. Hal ini dapat diterima untuk API provider yang terdokumentasi, yang Anda panggil dengan key Anda sendiri.

Service memeriksa apakah pesanan tersebut milik pelanggan dan masih berstatus `placed`, lalu meminta ke provider:

```typescript
@@filename(src/payments/payments.service)
import { ConflictException, Injectable } from '@nestjs/common';
import { OrdersService } from '../orders/orders.service.js';
import { PaymentsClient } from './payments.client.js';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly paymentsClient: PaymentsClient,
  ) {}

  /** Starts paying for the user's order: where to send the customer to pay. */
  async start(userId: string, orderId: string) {
    const order = await this.ordersService.findOne(userId, orderId);
    if (order.status !== 'placed') {
      throw new ConflictException(`Order is ${order.status}`);
    }
    // Outside any transaction: no database connection waits on the provider.
    const payment = await this.paymentsClient.createPayment(order);
    return { paymentId: payment.id, checkoutUrl: payment.checkoutUrl };
  }
}
```

Panggilan ke provider terjadi di luar database transaction mana pun. Transaction yang menunggu API perusahaan lain akan menahan koneksi pool, beserta kunci barisnya (row locks), selama waktu yang dibutuhkan provider. Pembacaan dan panggilan tersebut tidak bersifat atomik: pelanggan dapat membatalkan pesanan di antara keduanya. Hal itu tidak berbahaya di sini, karena pembayaran hanya dapat mengubah pesanan melalui webhook, yang memeriksa status lagi di dalam pernyataan yang mengubahnya.

```typescript
@@filename(src/payments/payments.controller)
import { Controller, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { z } from 'zod';
import { PaymentsService } from './payments.service.js';

const orderId = { schema: z.uuid() };

@Controller('orders')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  // The same order always gets the same payment, so this answers 200, new or not.
  @Can.Anyone()
  @Post(':id/payment')
  @HttpCode(200)
  start(@CurrentUser('id') userId: string, @Param('id', orderId) id: string) {
    return this.paymentsService.start(userId, id);
  }
}
```

Module pembayaran mendaftarkan client tersebut, dengan URL API, key sebagai bearer token, dan timeout per percobaan. Module ini mengimpor `OrdersModule`, jadi tambahkan `exports: [OrdersService]` ke module tersebut (versi akhirnya ada di [Umumkan pesanan yang telah dibayar setelah commit](/tutorials/payments-webhooks#umumkan-pesanan-yang-sudah-dibayar-setelah-commit)):

```typescript
@@filename(src/payments/payments.module)
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpClientModule } from '@nestjs/http-client';
import type { Env } from '../config.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentWebhooksController } from './payment-webhooks.controller.js';
import { PaymentsClient } from './payments.client.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [
    OrdersModule,
    HttpClientModule.registerAsync({
      name: 'payments',
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        baseUrl: config.get('PAYMENTS_API_URL', { infer: true }),
        headers: { authorization: `Bearer ${config.get('PAYMENTS_API_KEY', { infer: true })}` },
        timeout: '10s',
      }),
    }),
  ],
  controllers: [PaymentsController, PaymentWebhooksController],
  providers: [PaymentsClient, PaymentsService],
})
export class PaymentsModule {}
```

Key dari provider membuat percobaan ulangnya aman. `POST /orders/:id/payment` milik Anda juga aman untuk dicoba ulang, karena panggilan kedua mengembalikan pembayaran yang sama. Route yang panggilan keduanya akan melakukan sesuatu lagi, seperti route yang langsung menagih kartu tersimpan, memerlukan idempotency key miliknya sendiri yang dikirim oleh client: [`@nestjs/idempotency`](/reliability/idempotency) menjalankan handler sekali per `Idempotency-Key` dan menjawab percobaan ulang dengan response yang tersimpan. Paket ini menyediakan kontrak untuk store-nya, bukan store itu sendiri, sehingga di lingkungan produksi Anda perlu menulisnya di database Anda, seperti yang ditunjukkan pada [Menyimpan key di PostgreSQL](/reliability/idempotency#simpan-key-di-postgresql).

#### Menerima webhook provider

Ketika pelanggan telah membayar, atau kartu ditolak, provider mengirimkan webhook: sebuah `POST` bertanda tangan ke URL yang Anda daftarkan di dasbornya, di sini `https://<your API>/webhooks/payments`. Tanda tangan tersebut adalah HMAC dari id event, timestamp, dan body, dengan shared secret. Memeriksanya membutuhkan body persis seperti saat ditandatangani, bukan objek yang dibuat oleh body parser darinya, jadi buat aplikasi dengan `rawBody: true` (lihat [Raw body](/faq/raw-body)):

```typescript
@@filename(src/main)
// ...
const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
  instrument: ObserveInstrument,
  // Webhooks are verified on the bytes the provider signed, not on a re-serialized body.
  rawBody: true,
  logger: new ConsoleLogger({
    // ...
  }),
});
// ...
```

Root module mendaftarkan outbox, store-nya, dan module webhook dengan provider sebagai **receiver**:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { createObserveModule } from '@nestjs/observe';
import { OutboxModule, OutboxStorage } from '@nestjs/outbox';
import { fromDrizzle, PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { WebhooksModule } from '@nestjs/webhooks';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { accountEmail } from './auth/account-email.js';
import { AuthModule } from './auth/auth.module.js';
import { envSchema, type Env } from './config.js';
import { CartModule } from './cart/cart.module.js';
import { HealthModule } from './health/health.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { ProductsModule } from './products/products.module.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'shop-api',
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: config.get('DATABASE_URL', { infer: true }),
      }),
    }),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: {
          key: config.get('JWT_SECRET', { infer: true }),
          issuer: 'shop-api',
          audience: 'shop-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    // After AuthenticationModule: its guard reads the user that authentication sets.
    AuthorizationModule.forRoot(),
    ThrottlerModule.forRoot([
      // Per IP address, on every route.
      { name: 'default', ttl: minutes(1), limit: 100 },
      // Per email and IP address, wherever the request body names an account.
      {
        name: 'account',
        ttl: minutes(15),
        limit: 5,
        skipIf: (context) => !accountEmail(context.switchToHttp().getRequest()),
        getTracker: (req) => `${accountEmail(req)}|${normalizeIp(req.ip)}`,
      },
    ]),
    // Runs order.paid after the commit, and keeps the inbox that deduplicates webhooks.
    OutboxModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        relay: { enabled: config.get('OUTBOX_RELAY', { infer: true }) === 'on', pollInterval: '1s' },
      }),
    }),
    // Receives webhooks only: this shop sends none, so it needs no webhook store.
    WebhooksModule.forRootAsync({
      outgoing: false,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        receivers: {
          // The provider follows Standard Webhooks: webhook-id, webhook-timestamp, webhook-signature.
          payments: { scheme: 'standard', secret: config.get('PAYMENTS_WEBHOOK_SECRET', { infer: true }) },
        },
      }),
    }),
    UsersModule,
    AuthModule,
    ProductsModule,
    CartModule,
    OrdersModule,
    PaymentsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    {
      // Outbox messages and the inbox, in the shop's database, in a schema of their own (nest_outbox).
      provide: PostgresOutboxStore,
      inject: [getDrizzleToken(), OutboxStorage],
      useFactory: (db: NodePgDatabase, outboxStorage: OutboxStorage) =>
        new PostgresOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
    },
  ],
})
export class AppModule {}
```

- **`outgoing: false`.** `@nestjs/webhooks` juga mengirimkan webhook, lengkap dengan endpoint, delivery, dan store untuk itu. Toko ini hanya menerimanya, jadi tidak memerlukan semua itu.
- **Nama receiver**, `payments`, adalah yang disebut oleh decorator route. `scheme: 'standard'` memeriksa tiga header `webhook-`, memeriksa tanda tangan dalam waktu konstan (constant time), dan memastikan timestamp yang ditandatangani berada dalam rentang lima menit dari waktu sekarang, yang mencegah request yang tertangkap diputar ulang (replayed) di kemudian hari.
- **`PostgresOutboxStore`** menyimpan inbox, dan pesan-pesan outbox, di database toko, di dalam schema miliknya sendiri, `nest_outbox`, yang dibuat dan dimigrasikannya sendiri saat aplikasi mulai berjalan di lingkungan development dan pengujian. Migrasi Anda tidak membuat tabel-tabelnya (lihat [Menyimpan pesan di database Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda)).

Controller:

```typescript
@@filename(src/payments/payment-webhooks.controller)
import { Controller, HttpCode, Logger, Post } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { ApiSecurity } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { IncomingWebhook, VerifyWebhook } from '@nestjs/webhooks';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { OrdersService } from '../orders/orders.service.js';
import type { PaymentEvent } from './payment.js';

const orderId = z.uuid();

// The signature authenticates the provider, not a token. And a provider
// delivers in bursts, from a few addresses: the per-IP limit would refuse them.
@Public()
@ApiSecurity({})
@SkipThrottle()
@Controller('webhooks/payments')
export class PaymentWebhooksController {
  private readonly logger = new Logger(PaymentWebhooksController.name);

  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly ordersService: OrdersService,
  ) {}

  @Post()
  @HttpCode(200)
  @VerifyWebhook('payments')
  async receive(@IncomingWebhook() webhook: IncomingWebhook<PaymentEvent>) {
    const { type, data: payment } = webhook.payload;
    if (!orderId.safeParse(payment.reference).success) {
      // Not a payment this shop created: answered 200, so the provider doesn't retry it.
      this.logger.warn(`Ignoring ${type} for ${payment.id}: its reference isn't an order id`);
      return;
    }
    // The event's id is recorded in the inbox in the same transaction as the order's
    // new status: a redelivery, even one racing this request, changes nothing.
    await this.db.transaction(async (tx) =>
      webhook.processInTransaction(tx, () => {
        switch (type) {
          case 'payment.succeeded':
            return this.ordersService.markPaid(tx, payment);
          case 'payment.failed':
            return this.ordersService.cancelUnpaid(tx, payment.reference);
          default:
            // Other types are recorded, and change nothing.
            return undefined;
        }
      }),
    );
  }
}
```

- **`@VerifyWebhook('payments')`** berjalan sebelum handler. Request yang tanda tangannya tidak cocok dengan yang dibuat menggunakan secret akan mendapatkan `401`, dan handler tidak pernah berjalan. Jawabannya tidak menyebutkan apa yang salah: pemalsu tidak belajar apa pun darinya.
- **`@Public()` dan `@SkipThrottle()`.** Global guard dari tutorial JWT akan meminta token kepada provider, dan batas per-IP-nya akan menolak lonjakan pengiriman (burst of deliveries). Tanda tangan tersebut adalah autentikasinya.
- **`processInTransaction()`** adalah deduplikasi berdasarkan id event. Method ini mencatat id webhook di inbox melalui `tx`, lalu menjalankan callback hanya jika id tersebut baru. Catatan dan perubahan pesanan di-commit bersama, atau di-rollback bersama. Pengiriman ulang, bahkan yang tiba di instance lain saat pengiriman pertama masih berjalan, akan menemukan id tersebut dan tidak mengubah apa pun; controller tetap menjawab `200`, sehingga provider berhenti mencoba ulang.
- **`@HttpCode(200)`.** Provider mencoba ulang apa pun selain `2xx`, selama berhari-hari. Handler yang melempar error akan me-rollback transaction beserta catatannya, dan percobaan ulang dari provider mendapatkan kesempatan lain.
- **Event yang bukan tentang pesanan juga dijawab.** Pembayaran yang `reference`-nya bukan id pesanan (misalnya aplikasi lain di akun provider yang sama) dicatat ke log dan dijawab `200`; jika diteruskan, itu akan menggagalkan perbandingan `uuid` dengan `500`, lalu dicoba ulang selama berhari-hari. Tipe event yang tidak dikenal oleh switch akan dicatat, dan tidak mengubah apa pun.

#### Menandai pesanan telah dibayar tepat satu kali

Inbox menangkap pengiriman ulang dari event yang sama. Inbox tidak dapat menangkap dua event berbeda tentang satu pesanan: `payment.succeeded` yang tiba setelah pelanggan membatalkan, `payment.failed` dari percobaan sebelumnya yang tiba setelah keberhasilan, atau provider yang mengirim event kedua untuk pembayaran yang sama. Jadi perubahan pesanan juga merupakan pembaruan bersyarat (conditional update), seperti setiap perubahan status di tutorial e-commerce. Di `OrdersService`, `cancel()` dan `ship()` berubah, `markPaid()`, `cancelUnpaid()`, `cancelPlaced()`, dan `explainUnpaid()` adalah baru, dan 409 dari `refuse()` sekarang menyebutkan status apa pun, seperti pada `Order is placed`; `checkout()`, `findMine()`, `findOne()`, dan `items()` tetap seperti semula:

```typescript
@@filename(src/orders/orders.service)
import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Outbox } from '@nestjs/outbox';
import { and, asc, desc, eq, gte, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Transaction } from '../database/drizzle.js';
import { cartItems, orderItems, orders, products, type Order, type OrderItem } from '../database/schema.js';
import type { Payment } from '../payments/payment.js';

export type OrderWithItems = Order & { items: Omit<OrderItem, 'orderId'>[] };

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly outbox: Outbox<Transaction>,
  ) {}

  // ...

  /** The owner cancels an order that isn't paid yet, and its stock goes back. */
  cancel(userId: string, id: string): Promise<Order> {
    return this.db.transaction(async (tx) => {
      const order = await this.cancelPlaced(tx, and(eq(orders.id, id), eq(orders.userId, userId)));
      return order ?? this.refuse(tx, id, userId);
    });
  }

  /** The provider confirmed the payment. Runs in the webhook's transaction. */
  async markPaid(tx: Transaction, payment: Payment): Promise<Order | undefined> {
    // Conditional: only a placed order, for the amount it totals, becomes paid.
    // A replayed event, or one for a cancelled order, changes nothing.
    const [order] = await tx
      .update(orders)
      .set({ status: 'paid', paymentId: payment.id })
      .where(and(eq(orders.id, payment.reference), eq(orders.status, 'placed'), eq(orders.total, payment.amount)))
      .returning();
    if (!order) {
      await this.explainUnpaid(tx, payment);
      return undefined;
    }
    // Commits with the new status, or not at all: nothing hears of a payment that rolled back.
    await this.outbox.add(tx, {
      topic: 'order.paid',
      key: order.id,
      payload: { orderId: order.id, userId: order.userId, total: order.total, paymentId: payment.id },
    });
    return order;
  }

  /** The provider says the payment failed: the order is cancelled and its stock goes back. */
  cancelUnpaid(tx: Transaction, orderId: string): Promise<Order | undefined> {
    return this.cancelPlaced(tx, eq(orders.id, orderId));
  }

  /** Staff ship a paid order. */
  async ship(id: string): Promise<Order> {
    const [order] = await this.db
      .update(orders)
      .set({ status: 'shipped' })
      .where(and(eq(orders.id, id), eq(orders.status, 'paid')))
      .returning();
    return order ?? this.refuse(this.db, id);
  }

  /** Cancels the order if it's still placed, and puts its stock back, in the caller's transaction. */
  private async cancelPlaced(tx: Transaction, where: SQL | undefined): Promise<Order | undefined> {
    // Conditional: of a cancel and a payment racing for the same order, one wins.
    const [order] = await tx
      .update(orders)
      .set({ status: 'cancelled' })
      .where(and(where, eq(orders.status, 'placed')))
      .returning();
    if (!order) {
      return undefined;
    }
    for (const { productId, quantity } of await this.items(tx, order.id)) {
      await tx
        .update(products)
        .set({ stock: sql`${products.stock} + ${quantity}` })
        .where(eq(products.id, productId));
    }
    return order;
  }

  /** Logs why a payment changed nothing, unless it's a second event for the same payment. */
  private async explainUnpaid(tx: Transaction, payment: Payment): Promise<void> {
    const [order] = await tx
      .select({ status: orders.status, total: orders.total, paymentId: orders.paymentId })
      .from(orders)
      .where(eq(orders.id, payment.reference));
    if (order?.paymentId === payment.id) {
      return;
    }
    // A payment for a cancelled order, or for the wrong amount: the money has to go back.
    this.logger.warn(
      `Payment ${payment.id} of ${payment.amount} for order ${payment.reference} changed nothing ` +
        `(order ${order ? `${order.status}, total ${order.total}` : 'not found'}): refund it`,
    );
  }

  // ...

  /** Why a conditional update changed nothing: 404 if the order isn't there (or isn't theirs), 409 otherwise. */
  private async refuse(db: Pick<NodePgDatabase, 'select'>, id: string, userId?: string): Promise<never> {
    const [order] = await db
      .select({ status: orders.status })
      .from(orders)
      .where(and(eq(orders.id, id), userId ? eq(orders.userId, userId) : undefined));
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    throw new ConflictException(`Order is ${order.status}`);
  }
}
```

- **`markPaid()` adalah satu `UPDATE`**, yang klausa `WHERE`-nya mengharuskan pesanan berstatus `placed` dan pembayaran sesuai dengan totalnya. Pesanan yang dibatalkan tetap dibatalkan, yang sudah dibayar tetap dibayar, dan pembayaran dengan jumlah yang salah tidak membayar apa pun. Tidak ada pembacaan sebelumnya, sehingga tidak ada celah waktu di mana pembatalan dapat menyelinap di antara pemeriksaan dan penulisan.
- **Pembatalan pelanggan dan pembayaran provider berlomba pada baris yang sama**, keduanya bersyarat pada `placed`. PostgreSQL mengunci baris untuk `UPDATE` pertama; yang kedua menunggu, lalu menemukan pesanan tidak lagi berstatus `placed`, dan tidak mengubah apa pun. Tepat satu yang menang, dan stok dikembalikan hanya jika pembatalan yang menang.
- **Pembayaran yang tidak mengubah apa pun bukanlah sebuah error.** Handler kembali secara normal, event dicatat, dan provider mendapatkan `200`-nya. `409` akan membuat provider mencoba ulang selama berhari-hari untuk event yang tidak akan pernah bisa diterapkan. Meskipun begitu, uang tetap berpindah: `explainUnpaid()` mencatat peringatan untuk mengembalikannya (refund), kecuali pesanan sudah dibayar oleh pembayaran yang sama ini.
- **`payment.failed` membatalkan pesanan** dengan logika pembatalan dari tutorial e-commerce, yang sekarang ada di `cancelPlaced()`, yang dijalankan baik oleh pembatalan pelanggan maupun webhook di dalam transaction masing-masing: pesanan dibatalkan hanya selama masih `placed`, dan stoknya dikembalikan dalam transaction yang sama. Keranjang pelanggan sudah kosong sejak checkout, jadi mereka harus melakukan checkout lagi untuk mencoba ulang.
- **Pelanggan hanya membatalkan pesanan yang belum dibayar.** Membatalkan pesanan yang sudah dibayar berarti melakukan pengembalian dana melalui provider, yang tidak dibahas dalam tutorial ini. Dan staf sekarang hanya mengirim pesanan berstatus `paid`: mengirim pesanan `placed` akan menghasilkan 409, `Order is placed`.

#### Umumkan pesanan yang sudah dibayar setelah commit

Bagian lain dari toko bereaksi terhadap pembayaran: email konfirmasi, gudang, akuntansi. Mengirimkannya dari handler webhook memiliki masalah yang dijelaskan pada [bab outbox](/reliability/outbox): jika dikirim sebelum commit, pesan tersebut mengumumkan pembayaran yang transaksinya mungkin masih di-rollback; jika dikirim setelahnya, pesan tersebut hilang saat proses mati di tengah jalan. `markPaid()` menambahkan pesan `order.paid` ke outbox melalui `tx`, sehingga pesan di-commit bersama status baru pesanan, dan relay mengirimkannya setelah commit, dengan retry. Handler untuk pesan tersebut, sebagai pengganti sementara email konfirmasi:

```typescript
@@filename(src/orders/order-paid.handler)
import { Injectable, Logger } from '@nestjs/common';
import { OnOutboxMessage } from '@nestjs/outbox';

export interface OrderPaid {
  orderId: string;
  userId: string;
  total: number;
  paymentId: string;
}

/** Runs after the payment's transaction commits: a stand-in for the confirmation email. */
@Injectable()
export class OrderPaidHandler {
  private readonly logger = new Logger(OrderPaidHandler.name);

  // The consumer's inbox skips a message it has already handled.
  @OnOutboxMessage('order.paid', { consumer: 'order-paid-confirmation' })
  confirm({ orderId, total }: OrderPaid) {
    this.logger.log(`Order ${orderId} paid (${total} cents): sending the confirmation`);
  }
}
```

`consumer` miliknya memiliki inbox sendiri, sehingga pesan yang dikirimkan dua kali oleh relay hanya ditangani sekali (lihat [Tangani order.placed secara in-process](/reliability/outbox#tangani-orderplaced-di-dalam-proses)). Handler ditemukan pada provider, sehingga `OrdersModule` mendaftarkannya, dan mengekspor `OrdersService` untuk module pembayaran:

```typescript
@@filename(src/orders/orders.module)
import { Module } from '@nestjs/common';
import { OrderPaidHandler } from './order-paid.handler.js';
import { OrderPolicy } from './order.policy.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService, OrderPolicy, OrderPaidHandler],
  exports: [OrdersService],
})
export class OrdersModule {}
```

#### Coba sekarang

Provider tiruan adalah sebuah skrip, `scripts/fake-payments-provider.ts`. Skrip ini membuat pembayaran, satu kali per idempotency key, menyimpannya di memori, dan berperan sebagai halaman pembayaran provider: `POST` ke `checkoutUrl` pembayaran mewakili pelanggan yang membayar, dan `?outcome=failed` mewakili kartu yang ditolak. Kemudian skrip menandatangani event sesuai spesifikasi Standard Webhooks, dengan secret yang sama, dan mengirimkannya ke toko. Skrip ini juga dapat mengirimkan kembali event dengan id yang sama, sebagaimana dilakukan provider saat tidak menerima `2xx` tepat waktu:

```typescript
@@filename(scripts/fake-payments-provider)
/**
 * A stand-in for the payment provider, for trying the shop on your machine. It is not a
 * provider: it charges nothing, and it keeps its payments in memory.
 *
 *   POST /v1/payments                          creates a payment, once per Idempotency-Key
 *   POST /checkout/:paymentId?outcome=failed   the customer pays (or the card is declined)
 *   POST /events/:eventId/resend               delivers an event again, with the same id
 *
 * Its webhooks are signed the way Standard Webhooks specifies, with PAYMENTS_WEBHOOK_SECRET,
 * and posted to WEBHOOK_URL (default http://localhost:3000/webhooks/payments).
 */
import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

const port = Number(process.env.PROVIDER_PORT ?? 4000);
const webhookUrl = process.env.WEBHOOK_URL ?? 'http://localhost:3000/webhooks/payments';
const secret = process.env.PAYMENTS_WEBHOOK_SECRET ?? '';
if (!secret.startsWith('whsec_')) {
  throw new Error('Set PAYMENTS_WEBHOOK_SECRET to the secret the shop was started with');
}
// The key is the base64 after the whsec_ prefix.
const key = Buffer.from(secret.slice('whsec_'.length), 'base64');

const payments = new Map<string, Record<string, unknown>>(); // by idempotency key
const events = new Map<string, string>(); // event id to body

/** Signs and posts an event, as the provider would: HMAC-SHA256 of `id.timestamp.body`. */
async function deliver(id: string, body: string): Promise<number> {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': `v1,${signature}`,
    },
    body,
  });
  return response.status;
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<[number, unknown]> {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  const [, first, id, action] = url.pathname.split('/');

  if (req.method === 'POST' && url.pathname === '/v1/payments') {
    const idempotencyKey = req.headers['idempotency-key'];
    if (typeof idempotencyKey !== 'string' || !req.headers.authorization?.startsWith('Bearer ')) {
      return [400, { error: 'An API key and an Idempotency-Key are required' }];
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    // The same key returns the payment it created the first time.
    if (!payments.has(idempotencyKey)) {
      const paymentId = `pay_${randomUUID().slice(0, 8)}`;
      const checkoutUrl = `http://localhost:${port}/checkout/${paymentId}`;
      payments.set(idempotencyKey, { id: paymentId, ...JSON.parse(body), status: 'requires_payment', checkoutUrl });
    }
    return [200, payments.get(idempotencyKey)];
  }

  if (req.method === 'POST' && first === 'checkout') {
    const payment = [...payments.values()].find((p) => p.id === id);
    if (!payment) {
      return [404, { error: 'No such payment' }];
    }
    payment.status = url.searchParams.get('outcome') === 'failed' ? 'failed' : 'succeeded';
    const eventId = `evt_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const body = JSON.stringify({ type: `payment.${payment.status}`, timestamp: new Date().toISOString(), data: payment });
    events.set(eventId, body);
    return [200, { event: eventId, type: `payment.${payment.status}`, delivered: await deliver(eventId, body) }];
  }

  if (req.method === 'POST' && first === 'events' && action === 'resend') {
    const body = events.get(id);
    return body ? [200, { event: id, delivered: await deliver(id, body) }] : [404, { error: 'No such event' }];
  }
  return [404, { error: 'Not found' }];
}

createServer((req, res) => {
  handle(req, res).then(
    ([status, body]) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body)),
    (error) => res.writeHead(500).end(String(error)),
  );
}).listen(port, () => console.log(`Fake payment provider on http://localhost:${port}`));
```

Node.js menjalankan berkas TypeScript secara langsung (22.18 atau lebih baru). `--env-file` memberikan secret toko ke skrip tersebut. Skrip berada di luar `src/`, sehingga `nest build` tidak menyertakannya:

```bash
$ node --env-file=.env scripts/fake-payments-provider.ts
Fake payment provider on http://localhost:4000
```

Jalankan toko di terminal lain, dengan `npm run start`. Saat startup, store outbox membuat schema miliknya:

```bash
LOG [OutboxModule] OutboxStorage: PostgresOutboxStore
LOG [OutboxModule] PostgresOutboxStore: migrated schema "nest_outbox" to version 1.
```

Seperti dalam tutorial e-commerce, masuk sebagai Ada dan Sam (Sam adalah staf), tambahkan keyboard ke katalog, lalu checkout dua buah (token dan body dipersingkat di sini dan selanjutnya):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"...","expiresIn":900}
$ ADA="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ SAM="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ curl localhost:3000/products -H "$SAM" --json '{"name":"Mechanical keyboard","description":"Hot-swappable switches","price":12900,"stock":5}'
{"id":"dd947855-c8cd-4321-bec7-eb66d8f5f9c2","name":"Mechanical keyboard",...,"stock":5,...}
$ curl -X PUT localhost:3000/cart/items/dd947855-c8cd-4321-bec7-eb66d8f5f9c2 -H "$ADA" --json '{"quantity":2}'
$ curl -X POST localhost:3000/orders -H "$ADA"
{"id":"2145ea60-1156-47f1-b304-ffaa33582c34","userId":"884ebd52-aec8-4eec-b7db-6a3bb7623f36","status":"placed","total":25800,"paymentId":null,"createdAt":"2026-11-19T22:38:15.908Z","items":[...]}
```

Minta pembayaran. Pemanggilan kedua, seperti retry setelah timeout, akan mendapatkan pembayaran yang sama, karena provider menerima idempotency key yang sama. Staf belum dapat mengirimkan pesanan tersebut, karena belum dibayar:

```bash
$ curl -X POST localhost:3000/orders/2145ea60-1156-47f1-b304-ffaa33582c34/payment -H "$ADA"
{"paymentId":"pay_27a152e7","checkoutUrl":"http://localhost:4000/checkout/pay_27a152e7"}
$ curl -X POST localhost:3000/orders/2145ea60-1156-47f1-b304-ffaa33582c34/payment -H "$ADA"
{"paymentId":"pay_27a152e7","checkoutUrl":"http://localhost:4000/checkout/pay_27a152e7"}
$ curl -X POST localhost:3000/orders/2145ea60-1156-47f1-b304-ffaa33582c34/ship -H "$SAM"
{"message":"Order is placed","error":"Conflict","statusCode":409}
```

Pelanggan membayar di halaman provider. Provider tiruan membalas dengan event yang dikirimnya, dan status yang diberikan toko sebagai balasannya. Pesanan sudah dibayar, sehingga staf dapat mengirimkannya, dan konfirmasi dikirim setelah commit:

```bash
$ curl -X POST localhost:4000/checkout/pay_27a152e7
{"event":"evt_a194bac0079a448a","type":"payment.succeeded","delivered":200}
$ curl localhost:3000/orders/2145ea60-1156-47f1-b304-ffaa33582c34 -H "$ADA"
{"id":"2145ea60-1156-47f1-b304-ffaa33582c34",...,"status":"paid","total":25800,"paymentId":"pay_27a152e7",...}
$ curl -X POST localhost:3000/orders/2145ea60-1156-47f1-b304-ffaa33582c34/ship -H "$SAM"
{"id":"2145ea60-1156-47f1-b304-ffaa33582c34",...,"status":"shipped","total":25800,"paymentId":"pay_27a152e7",...}
```

Log aplikasi menunjukkan konfirmasi telah dikirim:

```bash
LOG [OrderPaidHandler] Order 2145ea60-1156-47f1-b304-ffaa33582c34 paid (25800 cents): sending the confirmation
```

Provider mengirimkan kembali event tersebut: toko menjawab `200`, dan tidak ada yang berubah. Request yang ditandatangani dengan selain secret tersebut akan menghasilkan `401`:

```bash
$ curl -X POST localhost:4000/events/evt_a194bac0079a448a/resend
{"event":"evt_a194bac0079a448a","delivered":200}
$ curl localhost:3000/orders/2145ea60-1156-47f1-b304-ffaa33582c34 -H "$ADA"
{"id":"2145ea60-1156-47f1-b304-ffaa33582c34",...,"status":"shipped",...}
$ curl -i localhost:3000/webhooks/payments -H 'webhook-id: evt_forged' -H "webhook-timestamp: $(date +%s)" -H 'webhook-signature: v1,Zm9yZ2Vk' \
    --json '{"type":"payment.succeeded","timestamp":"2026-11-19T22:30:00.000Z","data":{"id":"pay_forged","amount":25800,...}}'
HTTP/1.1 401 Unauthorized
{"message":"Webhook signature verification failed","error":"Unauthorized","statusCode":401}
```

Kartu yang ditolak membatalkan pesanan dan mengembalikan stoknya: tersisa tiga keyboard setelah pesanan pertama, pesanan kedua mengambil satu, dan penolakan mengembalikannya. Jika pelanggan kemudian mencoba lagi di halaman provider dan pembayaran berhasil, `payment.succeeded` yang terlambat tidak akan menghidupkan kembali pesanan, dan toko mencatat pengembalian dana yang harus dibayarkan:

```bash
$ curl -X PUT localhost:3000/cart/items/dd947855-c8cd-4321-bec7-eb66d8f5f9c2 -H "$ADA" --json '{"quantity":1}'
$ curl -X POST localhost:3000/orders -H "$ADA"
{"id":"20b90e94-af9e-4d41-8bca-e3449dc13deb",...,"status":"placed","total":12900,...}
$ curl -X POST localhost:3000/orders/20b90e94-af9e-4d41-8bca-e3449dc13deb/payment -H "$ADA"
{"paymentId":"pay_07c5a5e9","checkoutUrl":"http://localhost:4000/checkout/pay_07c5a5e9"}
$ curl -X POST "localhost:4000/checkout/pay_07c5a5e9?outcome=failed"
{"event":"evt_464c1af968bd4fc8","type":"payment.failed","delivered":200}
$ curl localhost:3000/orders/20b90e94-af9e-4d41-8bca-e3449dc13deb -H "$ADA"
{"id":"20b90e94-af9e-4d41-8bca-e3449dc13deb",...,"status":"cancelled","total":12900,"paymentId":null,...}
$ curl localhost:3000/products/dd947855-c8cd-4321-bec7-eb66d8f5f9c2
{"id":"dd947855-c8cd-4321-bec7-eb66d8f5f9c2","name":"Mechanical keyboard",...,"stock":3,...}
$ curl -X POST localhost:4000/checkout/pay_07c5a5e9
{"event":"evt_95f96f70f1e1419c","type":"payment.succeeded","delivered":200}
$ curl localhost:3000/orders/20b90e94-af9e-4d41-8bca-e3449dc13deb -H "$ADA"
{"id":"20b90e94-af9e-4d41-8bca-e3449dc13deb",...,"status":"cancelled","total":12900,"paymentId":null,...}
```

Log menandai keberhasilan yang terlambat tersebut untuk pengembalian dana, dan pesanan tetap dibatalkan:

```bash
WARN [OrdersService] Payment pay_07c5a5e9 of 12900 for order 20b90e94-af9e-4d41-8bca-e3449dc13deb changed nothing (order cancelled, total 12900): refund it
```

Hentikan provider tiruan, dan meminta pembayaran akan mendapatkan `502` setelah tiga percobaan client gagal, dengan alasan tercatat di log, bukan di response:

```bash
$ curl -X PUT localhost:3000/cart/items/dd947855-c8cd-4321-bec7-eb66d8f5f9c2 -H "$ADA" --json '{"quantity":1}'
$ curl -X POST localhost:3000/orders -H "$ADA"
{"id":"f43ba16e-fd3e-4f4e-ba12-bcff19c3c3bb",...,"status":"placed","total":12900,...}
$ curl -X POST localhost:3000/orders/f43ba16e-fd3e-4f4e-ba12-bcff19c3c3bb/payment -H "$ADA"
{"message":"Bad Gateway","statusCode":502}
```

Log memuat alasan mengapa client berhenti mencoba:

```bash
ERROR [HttpClient] POST http://localhost:4000/v1/payments failed: ECONNREFUSED; answering 502 Bad Gateway
```

#### Uji coba

Pengujian berperan sebagai provider: setiap webhook ditandatangani dengan `signWebhook()` dari `@nestjs/webhooks/testing`, yang menghasilkan body dan header layaknya pengirim Standard Webhooks, dengan secret yang dimiliki aplikasi. API provider berupa `fetch` yang di-stub, sehingga pengujian memeriksa apa yang dikirimkan toko kepadanya, dan toko tidak pernah mengakses jaringan. Seperti dalam tutorial e-commerce, pengujian dijalankan pada server PostgreSQL nyata melalui pool, karena dua salinan event dan pembatalan pelanggan hanya benar-benar mengalami race condition di sana. Tambahkan pengaturan pembayaran ke environment tempat pengujian dijalankan:

```typescript
@@filename(vitest.config.e2e)
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    env: {
      DATABASE_URL: 'postgres://unused-in-tests',
      JWT_SECRET: 'test-only-jwt-secret-of-at-least-32-bytes',
      // Never called: the tests stub fetch.
      PAYMENTS_API_URL: 'https://payments.invalid',
      PAYMENTS_API_KEY: 'test-only-key',
      PAYMENTS_WEBHOOK_SECRET: 'whsec_dGVzdC1vbmx5LXdlYmhvb2stc2VjcmV0LTMyLWJ5dGVz',
      // The tests run the outbox relay themselves.
      OUTBOX_RELAY: 'off',
    },
  },
});
```

Pengujian mencakup idempotency key, provider yang sedang down, webhook yang ditandatangani dan yang dipalsukan, duplikat pada dua instance, jumlah yang salah, serta pembayaran yang berpacu dengan pembatalan:

```typescript
@@filename(test/payments.e2e-spec)
import { fileURLToPath } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { OutboxRelay } from '@nestjs/outbox';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { signWebhook } from '@nestjs/webhooks/testing';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { orders, products, users } from '../src/database/schema.js';
import { OrderPaidHandler } from '../src/orders/order-paid.handler.js';
import { OrdersService } from '../src/orders/orders.service.js';
import type { PaymentEvent } from '../src/payments/payment.js';

// A real PostgreSQL with a pool, so a redelivery and a cancel really race.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Payments (e2e)', () => {
  const db = drizzle({ client: new Pool({ connectionString: url, max: 20 }) });
  // The provider's API: every call the shop makes to it lands here.
  const fetch = vi.fn<typeof globalThis.fetch>();
  let app: NestNodeApplication;
  let other: NestNodeApplication; // a second instance of the API, on a pool of its own
  let relay: OutboxRelay;

  async function createApp(database: NodePgDatabase) {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(database) // the outbox's store runs on it too
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    return moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter(), { rawBody: true }).init();
  }

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    await db.execute(sql`TRUNCATE users, products, refresh_tokens CASCADE`);
    vi.stubGlobal('fetch', fetch);
    app = await createApp(db);
    other = await createApp(drizzle({ client: new Pool({ connectionString: url, max: 10 }) }));
    relay = app.get(OutboxRelay);
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await other.close();
    await app.close(); // closes the pools too
  });

  let clients = 0;

  async function signUp(email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email, password: 'correct horse battery' },
      remoteAddress: `10.0.1.${++clients}`,
    });
    return { authorization: `Bearer ${res.json<{ accessToken: string }>().accessToken}` };
  }

  /** A placed order for 2 of a product with 5 in stock. */
  async function placeOrder() {
    const [product] = await db.insert(products).values({ name: 'Keycaps', description: '', price: 9900, stock: 5 }).returning();
    const headers = await signUp(`buyer-${crypto.randomUUID()}@example.com`);
    await app.inject({ method: 'PUT', url: `/cart/items/${product.id}`, headers, payload: { quantity: 2 } });
    const order = (await app.inject({ method: 'POST', url: '/orders', headers })).json<{ id: string; total: number }>();
    return { ...order, productId: product.id, headers };
  }

  /** The request the provider sends: Standard Webhooks, signed with the shared secret. */
  function event(type: PaymentEvent['type'], order: { id: string; total: number }, secret = process.env.PAYMENTS_WEBHOOK_SECRET!) {
    const data = {
      id: `pay_${order.id.slice(0, 8)}`,
      amount: order.total,
      currency: 'usd',
      reference: order.id,
      status: type === 'payment.succeeded' ? 'succeeded' : 'failed',
      checkoutUrl: 'https://payments.invalid/checkout',
    };
    return signWebhook({ scheme: 'standard', secret, payload: { type, timestamp: new Date().toISOString(), data } });
  }

  const deliver = ({ headers, body }: { headers: Record<string, string>; body: string }, to = app) =>
    to.inject({ method: 'POST', url: '/webhooks/payments', headers, payload: body });

  const statusOf = async (id: string) =>
    (await db.select({ status: orders.status }).from(orders).where(eq(orders.id, id)))[0].status;
  const stockOf = async (id: string) =>
    (await db.select({ stock: products.stock }).from(products).where(eq(products.id, id)))[0].stock;

  it('creates the payment with the order id as the idempotency key, retries included', async () => {
    const order = await placeOrder();
    const payment = { id: 'pay_1', checkoutUrl: 'https://payments.invalid/checkout/pay_1' };
    fetch
      .mockReset()
      .mockResolvedValueOnce(new Response(null, { status: 503 })) // the provider hiccups: retried
      .mockResolvedValueOnce(Response.json(payment))
      .mockResolvedValueOnce(Response.json(payment));

    const first = await app.inject({ method: 'POST', url: `/orders/${order.id}/payment`, headers: order.headers });
    const second = await app.inject({ method: 'POST', url: `/orders/${order.id}/payment`, headers: order.headers });

    expect(first.json()).toEqual({ paymentId: 'pay_1', checkoutUrl: payment.checkoutUrl });
    expect(second.json()).toEqual(first.json());
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const [input, init] of fetch.mock.calls) {
      expect(String(input)).toBe('https://payments.invalid/v1/payments');
      expect(new Headers(init?.headers).get('idempotency-key')).toBe(order.id);
      expect(JSON.parse(String(init?.body))).toEqual({ amount: order.total, currency: 'usd', reference: order.id });
    }
  });

  it('answers 502 when the provider is down', async () => {
    const order = await placeOrder();
    fetch.mockReset().mockRejectedValue(new TypeError('fetch failed'));

    const res = await app.inject({ method: 'POST', url: `/orders/${order.id}/payment`, headers: order.headers });

    expect(res.statusCode).toBe(502);
  });

  it('marks the order paid when a signed payment.succeeded arrives', async () => {
    const order = await placeOrder();
    const confirm = vi.spyOn(app.get(OrderPaidHandler), 'confirm');

    const res = await deliver(event('payment.succeeded', order));

    expect(res.statusCode).toBe(200);
    expect(await statusOf(order.id)).toBe('paid');
    await relay.runOnce(); // order.paid goes out after the commit
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ orderId: order.id }), expect.anything());
  });

  it('rejects a webhook that the provider did not sign', async () => {
    const order = await placeOrder();

    const res = await deliver(event('payment.succeeded', order, 'whsec_c29tZW9uZS1lbHNlcy1zZWNyZXQtb2YtMzItYnl0ZXM='));

    expect(res.statusCode).toBe(401);
    expect(await statusOf(order.id)).toBe('placed');
  });

  it('processes an event once, even when two instances receive it at the same time', async () => {
    const order = await placeOrder();
    const confirm = vi.spyOn(app.get(OrderPaidHandler), 'confirm').mockClear();
    const markPaid = [app, other].map((instance) => vi.spyOn(instance.get(OrdersService), 'markPaid'));
    const paid = event('payment.succeeded', order);

    const results = await Promise.all([deliver(paid, app), deliver(paid, other)]);

    expect(results.map((res) => res.statusCode)).toEqual([200, 200]);
    expect(await statusOf(order.id)).toBe('paid');
    // The inbox record, in the order's transaction, stopped the other copy.
    expect(markPaid[0].mock.calls.length + markPaid[1].mock.calls.length).toBe(1);
    await relay.runOnce();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('pays nothing for the wrong amount, or for a payment that is not for an order', async () => {
    const order = await placeOrder();

    const wrongAmount = await deliver(event('payment.succeeded', { ...order, total: order.total - 1 }));
    const notAnOrder = await deliver(event('payment.succeeded', { ...order, id: 'invoice-2041' }));

    expect([wrongAmount.statusCode, notAnOrder.statusCode]).toEqual([200, 200]);
    expect(await statusOf(order.id)).toBe('placed');
  });

  it('never brings a cancelled order back', async () => {
    const order = await placeOrder();
    await app.inject({ method: 'POST', url: `/orders/${order.id}/cancel`, headers: order.headers });

    const res = await deliver(event('payment.succeeded', order));

    expect(res.statusCode).toBe(200); // a retry couldn't change anything: no point in one
    expect(await statusOf(order.id)).toBe('cancelled');
    expect(await stockOf(order.productId)).toBe(5);
  });

  it('cancels the order and puts its stock back when the payment fails', async () => {
    const order = await placeOrder();
    expect(await stockOf(order.productId)).toBe(3);

    await deliver(event('payment.failed', order));

    expect(await statusOf(order.id)).toBe('cancelled');
    expect(await stockOf(order.productId)).toBe(5);
  });

  it('lets a payment or a cancel win, never both', async () => {
    const order = await placeOrder();

    await Promise.all([
      deliver(event('payment.succeeded', order)),
      app.inject({ method: 'POST', url: `/orders/${order.id}/cancel`, headers: order.headers }),
    ]);

    const status = await statusOf(order.id);
    expect(['paid', 'cancelled']).toContain(status);
    expect(await stockOf(order.productId)).toBe(status === 'paid' ? 3 : 5);
  });
});
```

- **Setiap event mendapatkan id baru.** `signWebhook()` membuat satu id per pemanggilan. Inbox berada di `nest_outbox`, yang tidak dikosongkan oleh `TRUNCATE` pada tabel-tabel toko, sehingga id yang tetap akan lolos pada pengujian pertama, lalu dilewati sebagai duplikat pada setiap pengujian berikutnya.
- **Status 401 berasal dari pemeriksaan tanda tangan.** Request yang sama dengan secret yang benar mendapatkan `200` pada pengujian sebelumnya, sehingga route tidak menolak karena tidak adanya token.
- **Relay berjalan saat pengujian memerintahkannya.** Dengan `OUTBOX_RELAY=off`, `relay.runOnce()` mengirimkan pesan `order.paid` yang sudah di-commit, dan spy menghitung jumlah pemanggilan handler.
- **Dua instance API** menerima request bertanda tangan yang sama pada saat yang bersamaan, masing-masing pada pool miliknya sendiri, seperti dua pod di belakang load balancer. Satu instance mencatat id dan membayar pesanan; penyisipan inbox pada instance lainnya menunggu transaksi tersebut, lalu menemukan id tersebut, dan `markPaid()` hanya berjalan satu kali secara keseluruhan.
- **API provider menjawab 503 satu kali.** Client melakukan retry `POST`, dengan idempotency key yang sama, dan pelanggan mendapatkan pembayaran: tiga pemanggilan ke provider untuk dua request, masing-masing dengan id pesanan sebagai key-nya.

Jalankan bersama pengujian tutorial e-commerce, satu berkas demi satu berkas, karena keduanya melakukan truncate pada tabel yang sama:

```bash
$ TEST_DATABASE_URL=postgres://postgres:shop@localhost:5432/shop_test npm run test:e2e -- --no-file-parallelism

 Test Files  3 passed (3)
      Tests  18 passed (18)
```

Hapus `eq(orders.status, 'placed')` dari `markPaid()`, maka pengujian "never brings a cancelled order back" dan "lets a payment or a cancel win, never both" akan gagal: pembayaran yang terlambat menghidupkan kembali pesanan yang sudah dibatalkan, sementara stoknya sudah dikembalikan. Panggil `markPaid()` secara langsung alih-alih melalui `processInTransaction()`, maka pengujian dua instance akan gagal: kedua instance menjalankannya.

#### Beralih ke provider nyata

Hal yang disimulasikan oleh tutorial ini, dan apa yang berubah pada provider nyata:

- **API.** Ganti `PaymentsClient.createPayment()` dengan pemanggilan pembuatan pembayaran milik provider Anda (atau SDK-nya), dan pertahankan id pesanan sebagai idempotency key. Provider menyimpan key untuk waktu terbatas, dan beberapa menolak key yang digunakan kembali dengan parameter berbeda: periksa ketentuan provider Anda. Jalankan pada mode uji provider menggunakan test key, sebelum menggunakan live key.
- **Webhook.** Untuk provider yang mengikuti Standard Webhooks, penerima tetap seperti adanya: hanya secret, tipe payload, dan nama event-nya yang berubah. Stripe menandatangani dengan skemanya sendiri, yang diverifikasi oleh module yang sama dengan `scheme: 'stripe'` dan tanpa `header`; id event kemudian menjadi `id` pada payload (lihat [Terima webhook bergaya Stripe dari kurir](/http/webhooks#menerima-webhook-bergaya-stripe-dari-kurir)). Petakan event provider ke `markPaid()` dan `cancelUnpaid()` di dalam controller.
- **URL.** Daftarkan `https://<your API>/webhooks/payments` di dasbor provider. Di komputer Anda, alat command-line milik provider atau sebuah tunnel akan meneruskan webhook-nya ke `localhost`.

#### Daftar periksa produksi

Semua yang ada pada [daftar periksa](/tutorials/ecommerce-backend#daftar-periksa-produksi) tutorial e-commerce berlaku. Khusus untuk pembayaran:

- **Percayai hanya webhook.** Peramban yang kembali dari halaman provider tidak membuktikan apa pun: siapa pun dapat membuka URL tersebut. Pesanan dianggap dibayar saat `payment.succeeded` yang bertanda tangan tiba, dan halaman sukses membaca status pesanan.
- **Pertahankan `rawBody: true`, dan simpan secret di secret store platform Anda.** Saat provider merotasi secret, berikan keduanya ke penerima sebagai array pada opsi `secret`: setiap secret akan dicoba.
- **Kembalikan dana untuk yang tidak mengubah apa pun.** Pembayaran untuk pesanan yang sudah dibatalkan dicatat di log dengan `refund it`. Buat peringatan untuk log tersebut, atau lakukan pengembalian dana dari handler melalui API provider dengan id pembayaran sebagai key.
- **Kedaluwarsakan pesanan yang belum dibayar.** Pesanan yang sudah dibuat menahan stoknya sampai dibayar atau dibatalkan. Batalkan pesanan yang dibiarkan belum dibayar selama, misalnya, satu jam, dari sebuah [cron job](/application/task-scheduling#cron-job-deklaratif) yang menjalankan `cancelUnpaid()` untuk masing-masing pesanan, di bawah sebuah [lock](/reliability/locks) agar hanya satu instance yang menjalankannya.
- **Terapkan migrasi outbox sebelum deploy**, dengan `npx @nestjs/outbox migrate`, berdampingan dengan `npx drizzle-kit migrate`. Dengan `NODE_ENV=production`, store tidak melakukan migrasi saat startup.
- **Pangkas inbox** dengan `OutboxInbox.prune()` dari sebuah cron job, pada jendela waktu yang lebih lama dari jadwal retry provider (Stripe melakukan retry selama tiga hari). Pengiriman ulang yang tiba setelah id-nya dipangkas akan menjalankan handler kembali, dan hanya pembaruan bersyarat yang menghentikannya.
- **Jaga agar handler tetap singkat.** Provider menunggu balasan, dan akan timeout. Apa pun yang lambat seharusnya berada di dalam handler outbox, setelah commit.
- **Berikan pasangan key Observe tersendiri untuk produksi**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di environment platform: `start:prod` tidak memuat `.env`. Kemudian lihat provider di trace Anda: [NestJS Observe](/observability/overview) mencatat setiap request dengan trace dari span-nya, dan pemanggilan ke API provider muncul di dalamnya sebagai request keluar di bawah method yang memanggilnya, sehingga provider yang lambat akan terlihat pada trace `POST /orders/:id/payment` (lihat [Query, panggilan keluar, dan request yang ditangkap](/observability/dashboard#query-panggilan-keluar-dan-request-yang-ditangkap)).

#### Langkah selanjutnya

- Kembalikan dana pesanan yang sudah dibayar, dan batalkan dengan pengembalian dana: pemanggilan lain di `PaymentsClient`, dengan id pembayaran di dalam idempotency key-nya, dan event `payment.refunded` di dalam controller.
- Kirim email konfirmasi yang sebenarnya, dari handler `order.paid`: [Mail](/application/mail).
- Beri tahu mitra saat pesanan dibayar, dengan webhook bertanda tangan milik Anda sendiri: [Webhooks](/http/webhooks#kirim-ordershipped-dan-ordercancelled-setelah-commit).
- Buat endpoint lain aman untuk di-retry dengan idempotency key: [Idempotency key](/reliability/idempotency).
- Pantau alur pembayaran di produksi, request demi request: [Observability](/observability/overview).
