### Membangun microservices di Node.js dengan RabbitMQ

Bangun microservices di Node.js dan TypeScript dengan NestJS dan RabbitMQ: event, request-response, retry, dead letter, dan tanpa pesan yang hilang.

Aplikasi ini adalah toko daring kecil yang dibagi menjadi dua layanan. Layanan **orders** adalah API HTTP yang menerima pesanan dan menyimpannya di PostgreSQL. Layanan **fulfillment** adalah worker dengan basis datanya sendiri: layanan ini menyiapkan pengiriman untuk setiap pesanan. Kedua layanan berkomunikasi melalui [RabbitMQ](https://www.rabbitmq.com/), lewat transport RabbitMQ dari `@nestjs/microservices`. Mengirim pesan hanya membutuhkan satu pemanggilan. Tantangannya ada pada apa yang terjadi di sekitarnya: layanan yang mengalami crash di tengah pemrosesan pesan, pesan yang selalu gagal, pesan yang datang dua kali, broker yang sedang mati saat pesanan di-commit, dan layanan yang tidak merespons.

Pada akhir tutorial, kedua layanan ini akan:

- Berada dalam satu [monorepo Nest CLI](/cli/monorepo#monorepo-mode), dan berbagi kontrak pesannya sebagai schema Zod dari sebuah [library](/cli/libraries), yang divalidasi oleh pengirim maupun penerima.
- Mengumumkan setiap pesanan dengan **event** `order.placed`, yang dipublikasikan melalui [transactional outbox](/reliability/outbox): pesanan tidak akan pernah diumumkan kecuali telah di-commit, dan tidak akan pernah di-commit tanpa diumumkan, bahkan saat RabbitMQ sedang mati.
- Melakukan acknowledge pada setiap event hanya setelah selesai ditangani, sehingga worker yang mengalami crash atau melempar error tidak akan menghilangkan apa pun.
- Mengulang (retry) event yang gagal dalam jumlah terbatas, lalu memindahkannya ke dead-letter queue, dan langsung memindahkan pesan yang melanggar kontraknya ke sana.
- Menangani setiap event satu kali, meskipun RabbitMQ mengirimkannya setidaknya satu kali.
- Menanyakan lokasi pengiriman suatu pesanan ke layanan fulfillment dengan **request** yang memiliki batas waktu (timeout), dan membalas klien HTTP dengan status 503 jika tidak ada jawaban.
- Membagikan event ke beberapa instance worker, dan menyelesaikan event yang sedang diproses saat sebuah instance dimatikan.
- Membuktikan semuanya dalam pengujian terhadap RabbitMQ dan PostgreSQL sungguhan.

Layanan orders tidak memiliki fitur masuk (sign-in), agar tutorial ini tetap fokus pada komunikasi antar layanan. Untuk menambahkannya, ikuti [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt), karena konvensinya (validasi Zod, konfigurasi yang diperiksa saat startup, header keamanan, CORS, OpenAPI, log JSON, pemeriksaan kesehatan) diikuti oleh kedua layanan.

Berikut adalah endpoint dari layanan orders beserta bagian yang menambahkannya:

| Endpoint | Bagian |
| --- | --- |
| `POST /orders`, `GET /orders/:id`, `GET /health/live`, `GET /health/ready`, `GET /docs` | [Membangun API orders](/tutorials/microservices-rabbitmq#membangun-api-orders) |
| `GET /orders/:id/shipment` | [Bertanya ke layanan lain dengan request-response](/tutorials/microservices-rabbitmq#bertanya-ke-service-lain-dengan-request-response) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub pada [nestjs/example-microservices-rabbitmq](https://github.com/nestjs/example-microservices-rabbitmq), lengkap dengan pengujian dan alur kerja CI-nya.

Dan berikut adalah pesan di antara kedua layanan:

| Pesan | Gaya | Queue | Bagian |
| --- | --- | --- | --- |
| `order.placed` | Event, dari orders ke fulfillment | `fulfillment.events` | [Memublikasikan event dengan transactional outbox](/tutorials/microservices-rabbitmq#menerbitkan-event-dengan-transactional-outbox) |
| `shipment.find` | Request-response, dari orders ke fulfillment | `fulfillment.requests` | [Bertanya ke layanan lain dengan request-response](/tutorials/microservices-rabbitmq#bertanya-ke-service-lain-dengan-request-response) |

Anda memerlukan Node.js 22 atau lebih baru, serta Docker untuk menjalankan RabbitMQ dan PostgreSQL.

#### Membuat workspace

Buat proyek dengan [Nest CLI](/cli/overview), lalu tambahkan aplikasi kedua dan sebuah library ke dalamnya. Menambahkan proyek akan mengubah workspace menjadi [mode monorepo](/cli/monorepo#monorepo-mode): setiap aplikasi berpindah ke `apps/`, dan library ditempatkan di `libs/`, yang dapat diimpor dari keduanya sebagai `@app/contracts`:

```bash
$ npm i -g @nestjs/cli
$ nest new orders --directory shop
$ cd shop
$ nest generate app fulfillment
$ nest generate library contracts --prefix @app
```

`nest new` menginstal [NestJS Observe SDK](/observability/sdk), `@nestjs/observe`, di `package.json` milik workspace, dan menghubungkannya ke aplikasi orders yang dihasilkannya. `nest generate app` tetap menyimpan dependensi tersebut, tetapi tidak menghubungkan SDK ke aplikasi yang ditambahkan. Berkas milik layanan di bawah ini menghubungkannya ke keduanya, masing-masing dengan `serviceId` sendiri, sehingga setiap layanan melapor dengan namanya sendiri.

Kedua layanan dibangun (build) dan dijalankan dari root workspace, dengan dependensi dari satu `package.json`. Instal [Node adapter](/http/performance#node-adapter) dan package dari tutorial JWT, lalu `@nestjs/microservices` beserta dua package yang dibutuhkan oleh transport RabbitMQ-nya, serta `@nestjs/outbox`. Express adapter dan supertest yang diinstal oleh CLI tidak diperlukan:

```bash
$ npm uninstall @nestjs/platform-express @types/express supertest @types/supertest
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/swagger @nestjs/terminus
$ npm i --save @nestjs/microservices amqplib amqp-connection-manager @nestjs/outbox
$ npm i --save-dev drizzle-kit@rc @types/pg
```

CLI menghasilkan contoh controller, layanan, dan pengujian di setiap proyek. Hapus semuanya; setiap berkas yang dibutuhkan tutorial ini tercantum di bawah:

```bash
$ rm -r apps/orders/src apps/orders/test apps/fulfillment/src apps/fulfillment/test libs/contracts/src
```

Jalankan RabbitMQ beserta UI manajemennya, dan PostgreSQL. Setiap layanan memiliki datanya sendiri, sehingga masing-masing mendapatkan basis data sendiri, dan tidak ada yang membaca tabel milik layanan lain:

```bash
$ docker run -d --name rabbitmq -p 5672:5672 -p 15672:15672 rabbitmq:4-management
$ docker run -d --name shop-db -e POSTGRES_PASSWORD=shop -p 5432:5432 postgres:17
$ docker exec shop-db psql -U postgres -c "CREATE DATABASE orders" -c "CREATE DATABASE fulfillment"
```

UI manajemen tersedia di `http://localhost:15672`, dengan pengguna `guest` dan kata sandi `guest`. UI ini menampilkan queue, pesan di dalamnya, serta consumer dari masing-masing queue, yang merupakan cara tercepat untuk melihat apa yang dilakukan bagian-bagian berikutnya.

Setiap layanan membaca konfigurasinya dari berkas `.env` masing-masing. Milik layanan orders berada di `apps/orders/.env`:

```bash
DATABASE_URL=postgres://postgres:shop@localhost:5432/orders
RABBITMQ_URL=amqp://guest:guest@localhost:5672
```

Milik layanan fulfillment berada di `apps/fulfillment/.env`, dengan basis datanya sendiri:

```bash
DATABASE_URL=postgres://postgres:shop@localhost:5432/fulfillment
RABBITMQ_URL=amqp://guest:guest@localhost:5672
```

#### Berbagi kontrak pesan

Sebuah pesan adalah API di antara dua layanan yang di-deploy secara terpisah, sehingga bentuknya memerlukan perhatian yang sama seperti endpoint HTTP. Kontrak tersebut disimpan di dalam library sebagai schema Zod: layanan orders memeriksa setiap event terhadap kontrak tersebut sebelum mengirimnya, dan layanan fulfillment memeriksa setiap pesan yang diterimanya.

Event `order.placed`, beserta pembungkus (envelope) yang ditambahkan oleh outbox:

```typescript
@@filename(libs/contracts/src/orders.events)
import { z } from 'zod';

export const ORDER_PLACED = 'order.placed';

const item = z.object({
  sku: z.string().trim().min(1).max(64),
  quantity: z.number().int().min(1).max(100),
});

export const orderPlacedSchema = z.object({
  orderId: z.uuid(),
  customerEmail: z.email(),
  shippingAddress: z.string().trim().min(1).max(500),
  items: z.array(item).min(1).max(50),
  placedAt: z.iso.datetime(),
});
export type OrderPlaced = z.infer<typeof orderPlacedSchema>;

/**
 * What the outbox relay publishes: the message's id, which stays the same
 * when the message is published again, and the event itself as the payload.
 */
export const outboxEnvelope = <T extends z.ZodType>(payload: T) =>
  z.object({
    id: z.string().min(1),
    topic: z.string(),
    key: z.string().nullable(),
    headers: z.record(z.string(), z.string()),
    createdAt: z.number(),
    payload,
  });

export const orderPlacedEnvelopeSchema = outboxEnvelope(orderPlacedSchema);
export type OrderPlacedEnvelope = z.infer<typeof orderPlacedEnvelopeSchema>;
```

Request untuk sebuah pengiriman, beserta jawabannya:

```typescript
@@filename(libs/contracts/src/fulfillment.requests)
import { z } from 'zod';

export const FIND_SHIPMENT = 'shipment.find';

export const findShipmentSchema = z.object({ orderId: z.uuid() });
export type FindShipment = z.infer<typeof findShipmentSchema>;

export const shipmentSchema = z.object({
  orderId: z.uuid(),
  status: z.enum(['preparing', 'shipped']),
  items: z.array(z.object({ sku: z.string(), quantity: z.number() })),
  createdAt: z.iso.datetime(),
});
export type Shipment = z.infer<typeof shipmentSchema>;
```

Queue juga merupakan bagian dari kontrak. Transport RabbitMQ mendeklarasikan queue-nya di kedua sisi: consumer saat mulai mendengarkan, dan setiap producer saat terhubung, sehingga pesan yang dikirim sebelum consumer pernah berjalan tetap memiliki queue tujuan. RabbitMQ menolak deklarasi yang opsinya berbeda dari queue yang sudah ada (`PRECONDITION_FAILED`, dan channel akan ditutup), jadi kedua sisi mengambil opsinya dari sini:

```typescript
@@filename(libs/contracts/src/queues)
import type { RmqOptions } from '@nestjs/microservices';

type QueueOptions = NonNullable<RmqOptions['options']>['queueOptions'];

/** How long the orders service waits for an answer from the fulfillment service. */
export const REQUEST_TIMEOUT_MS = 3_000;

export const FULFILLMENT_EVENTS_QUEUE = 'fulfillment.events';
export const FULFILLMENT_EVENTS_DEAD_LETTER_QUEUE = 'fulfillment.events.dead';

/**
 * The consumer and every producer declare the queue, with the same options:
 * RabbitMQ refuses a declaration that differs from the queue's.
 */
export const fulfillmentEventsQueueOptions: QueueOptions = {
  durable: true,
  arguments: {
    // Replicated across the cluster's nodes, and counts deliveries.
    'x-queue-type': 'quorum',
    // An event whose consumer dies before acknowledging it, 5 times over,
    // is dead-lettered: it's probably what kills the consumer.
    'x-delivery-limit': 5,
  },
  deadLetterExchange: '',
  deadLetterRoutingKey: FULFILLMENT_EVENTS_DEAD_LETTER_QUEUE,
};

export const FULFILLMENT_REQUESTS_QUEUE = 'fulfillment.requests';

export const fulfillmentRequestsQueueOptions: QueueOptions = {
  durable: true,
  // A request nobody took within the caller's timeout is dropped: the caller gave up.
  messageTtl: REQUEST_TIMEOUT_MS,
};
```

- **Dua queue.** Event dan request masuk ke queue masing-masing. Request di dalam queue event harus menunggu di belakang setiap event di depannya, dan setelah lonjakan pesanan, request tersebut akan mengalami timeout.
- **Quorum queue untuk event.** Quorum queue direplikasi di seluruh node cluster RabbitMQ, dan menghitung jumlah pengiriman: setelah `x-delivery-limit` pengiriman ulang, broker memindahkan pesan ke dead-letter alih-alih mengirimkannya lagi. RabbitMQ 4 menghitung sebuah pengiriman ketika koneksi consumer terputus sebelum melakukan acknowledge terhadap pesan, bukan ketika consumer memasukkan kembali (requeue) pesan itu sendiri, sehingga batas ini menangkap event yang selalu mematikan consumer-nya. Retry dari event yang sekadar gagal dihitung oleh worker, pada bagian [Retry, lalu dead-letter](/tutorials/microservices-rabbitmq#coba-ulang-lalu-dead-letter).
- **Dead-letter queue.** `deadLetterExchange: ''` adalah default exchange yang merutekan berdasarkan nama queue, sehingga dead letter milik broker masuk ke `fulfillment.events.dead`, tempat worker juga memindahkan dead letter miliknya.
- **Time to live untuk request.** Request yang menunggu di queue lebih lama dari timeout pemanggil tidak akan diterima siapa pun, sehingga broker membuangnya.

Berkas entri library mengekspor ketiganya:

```typescript
@@filename(libs/contracts/src/index)
export * from './fulfillment.requests.js';
export * from './orders.events.js';
export * from './queues.js';
```

#### Membangun API orders

Layanan orders adalah sebuah API HTTP seperti pada tutorial JWT, pada adapter Node, dengan konfigurasi yang divalidasi saat startup. URL broker bergabung dengan URL basis data:

```typescript
@@filename(apps/orders/src/config)
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  // The browser origins allowed to call the API, comma-separated. None by default.
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
    .pipe(z.array(z.url())),
});

export type Env = z.infer<typeof envSchema>;
```

Sebuah order menyimpan item-itemnya sebagai JSON, sebagaimana event membawanya:

```typescript
@@filename(apps/orders/src/database/schema)
import { jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export interface OrderItem {
  sku: string;
  quantity: number;
}

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerEmail: text('customer_email').notNull(),
  shippingAddress: text('shipping_address').notNull(),
  items: jsonb('items').$type<OrderItem[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export type Order = typeof orders.$inferSelect;
```

Setiap layanan memiliki `drizzle.config.ts` dan folder migrasinya sendiri. drizzle-kit dijalankan dari root workspace, sehingga konfigurasi memuat `.env` layanan tersebut sendiri:

```typescript
@@filename(apps/orders/drizzle.config)
import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// Locally, the service's .env file; in CI and production, the environment.
if (existsSync('apps/orders/.env')) {
  process.loadEnvFile('apps/orders/.env');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './apps/orders/src/database/schema.ts',
  out: './apps/orders/drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
```

Hasilkan migrasi pertama dan terapkan (lihat [Migrasi](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --config apps/orders/drizzle.config.ts --name=orders
$ npx drizzle-kit migrate --config apps/orders/drizzle.config.ts
```

Body request adalah schema event tanpa field yang diatur oleh layanan, sehingga API tidak dapat menerima order yang akan ditolak oleh event:

```typescript
@@filename(apps/orders/src/orders/orders.schemas)
import { orderPlacedSchema } from '@app/contracts';
import type { z } from 'zod';

// The request body is the event without the fields the service sets.
export const placeOrderSchema = orderPlacedSchema.pick({ customerEmail: true, shippingAddress: true, items: true });
export type PlaceOrderDto = z.infer<typeof placeOrderSchema>;
```

Controller menempatkan dan membaca orders:

```typescript
@@filename(apps/orders/src/orders/orders.controller)
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { placeOrderSchema, type PlaceOrderDto } from './orders.schemas.js';
import { OrdersService } from './orders.service.js';

const orderId = { schema: z.uuid() };

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  place(@Body({ schema: placeOrderSchema }) dto: PlaceOrderDto) {
    return this.ordersService.place(dto);
  }

  @Get(':id')
  findOne(@Param('id', orderId) id: string) {
    return this.ordersService.findOne(id);
  }
}
```

Module orders mendaftarkannya dengan layanan, yang akan ditulis pada bagian berikutnya:

```typescript
@@filename(apps/orders/src/orders/orders.module)
import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
```

Pemeriksaan kesehatan (health check) sama seperti pada tutorial JWT, tanpa decorator autentikasi. Readiness memeriksa basis data. Ia tidak memeriksa RabbitMQ, secara sengaja: saat broker sedang down, layanan tetap menerima orders, sebagaimana ditunjukkan pada bagian berikutnya, sehingga mengeluarkannya dari load balancer hanya akan mengubah pengiriman yang tertunda menjadi order yang gagal:

```typescript
@@filename(apps/orders/src/health/database.health)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { HealthIndicatorService } from '@nestjs/terminus';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    @InjectDrizzle() private readonly db: NodePgDatabase,
  ) {}

  isHealthy(key: string) {
    return this.healthIndicatorService
      .check(key)
      .attempt(async () => {
        await this.db.execute(sql`select 1`);
      })
      .withTimeout('1s');
  }
}
```

Controller mengekspos liveness dan readiness:

```typescript
@@filename(apps/orders/src/health/health.controller)
import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { DatabaseHealthIndicator } from './database.health.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
  ) {}

  @Get('live')
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  // Not RabbitMQ: the transport reconnects by itself, and while the broker is
  // down, orders still commit, with their events kept in the outbox.
  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([() => this.database.isHealthy('database')]);
  }
}
```

Module health mengimpor Terminus:

```typescript
@@filename(apps/orders/src/health/health.module)
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { DatabaseHealthIndicator } from './database.health.js';
import { HealthController } from './health.controller.js';

@Module({
  imports: [TerminusModule],
  controllers: [HealthController],
  providers: [DatabaseHealthIndicator],
})
export class HealthModule {}
```

`main.ts` mengatur header keamanan, CORS dari `CORS_ORIGINS`, log JSON di produksi dan dokumen OpenAPI, seperti pada tutorial JWT (lihat [Mengatur header keamanan dan CORS](/tutorials/rest-api-jwt-authentication#menetapkan-header-keamanan-dan-cors)). Ia meneruskan `ObserveInstrument`, yang diekspor oleh root module dari [bagian berikutnya](/tutorials/microservices-rabbitmq#menerbitkan-event-dengan-transactional-outbox), dalam opsi aplikasi, argumen ketiga dengan sebuah adapter:

```typescript
@@filename(apps/orders/src/main)
import { ConsoleLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule, ObserveInstrument } from './app.module.js';
import type { Env } from './config.js';

const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
  instrument: ObserveInstrument,
  // One JSON object per line in production; readable text in development.
  logger: new ConsoleLogger({ json: process.env.NODE_ENV === 'production' }),
});
app.useSecurityHeaders();
// On SIGTERM, the outbox relay finishes its publishes before the RabbitMQ client closes.
app.enableShutdownHooks();

const config = app.get<ConfigService<Env, true>>(ConfigService);
app.enableCors({ origin: config.get('CORS_ORIGINS', { infer: true }) });

const document = new DocumentBuilder().setTitle('Orders API').setVersion('1.0').build();
SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, document));

await app.listen(config.get('PORT', { infer: true }));
```

Root module, dengan outbox yang dijelaskan pada bagian berikutnya, adalah file terakhir dari layanan orders.

#### Menerbitkan event dengan transactional outbox

Ketika sebuah order di-commit, layanan fulfillment harus mengetahuinya. Kode yang paling jelas menyimpan order, lalu memanggil `client.emit('order.placed', ...)`. Itu adalah dua penulisan ke dua sistem, dan tidak ada transaksi yang mencakup keduanya: jika proses mati atau RabbitMQ sedang down di antara keduanya, order ada tetapi tidak pernah ada pengiriman yang disiapkan. Melakukan emit terlebih dahulu tidak lebih baik: jika insert kemudian gagal, pengiriman disiapkan untuk order yang tidak ada.

[`@nestjs/outbox`](/reliability/outbox) mengubah event menjadi sebuah baris. `outbox.add()` memasukkannya dalam **transaksi yang sama** dengan order, sehingga keduanya di-commit atau tidak keduanya. Sebuah relay kemudian menerbitkan pesan yang telah di-commit, dan mencoba lagi sampai broker menerimanya. `ClientProxyTransport`-nya menerbitkan melalui `ClientProxy` dengan `emit()`, pemanggilan yang sama yang akan Anda lakukan tanpa outbox, dan `emit()` pada client RabbitMQ hanya selesai setelah broker mengonfirmasi pesan tersebut (publisher confirms), sehingga "diterbitkan" berarti RabbitMQ sudah memilikinya.

Layanan memasukkan order dan menambahkan event melalui `tx` yang sama:

```typescript
@@filename(apps/orders/src/orders/orders.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Outbox } from '@nestjs/outbox';
import { ORDER_PLACED, orderPlacedSchema } from '@app/contracts';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { orders, type Order } from '../database/schema.js';
import type { PlaceOrderDto } from './orders.schemas.js';

type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

@Injectable()
export class OrdersService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly outbox: Outbox<Transaction>,
  ) {}

  async place(dto: PlaceOrderDto): Promise<Order> {
    const order = await this.db.transaction(async (tx) => {
      const [order] = await tx.insert(orders).values(dto).returning();
      // Checked against the contract the consumer validates with: a payload it
      // would reject fails this request, and rolls the order back.
      const event = orderPlacedSchema.parse({
        orderId: order.id,
        customerEmail: order.customerEmail,
        shippingAddress: order.shippingAddress,
        items: order.items,
        placedAt: order.createdAt.toISOString(),
      });
      // Through tx: the message commits with the order, or not at all.
      await this.outbox.add(tx, { topic: ORDER_PLACED, key: order.id, payload: event });
      return order;
    });
    this.outbox.notify(); // publish now, instead of at the relay's next poll
    return order;
  }

  async findOne(id: string): Promise<Order> {
    const [order] = await this.db.select().from(orders).where(eq(orders.id, id));
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }
}
```

- **Event divalidasi di dalam transaksi.** `orderPlacedSchema.parse()` melempar exception pada event yang akan ditolak oleh layanan fulfillment, dan order di-rollback bersamanya. Sebuah bug pada producer menggagalkan satu request dengan status 500, alih-alih mengirim pesan yang tidak pernah bisa diproses.
- **Key adalah id order.** Pesan dengan key yang sama diterbitkan satu per satu, sesuai urutan transaksinya di-commit, sehingga event berikutnya mengenai order yang sama (pembatalan) tidak pernah mendahului event ini dalam perjalanannya ke broker.
- **`notify()` setelah commit** membangunkan relay, sehingga event segera dikirim alih-alih menunggu poll berikutnya.

Root module mendaftarkan outbox dengan store-nya, dan client RabbitMQ tempat ia menerbitkan:

```typescript
@@filename(apps/orders/src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { createObserveModule } from '@nestjs/observe';
import { ClientProxyTransport, OutboxModule, OutboxStorage } from '@nestjs/outbox';
import { fromDrizzle, PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { FULFILLMENT_EVENTS_QUEUE, fulfillmentEventsQueueOptions } from '@app/contracts';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { envSchema, type Env } from './config.js';
import { HealthModule } from './health/health.module.js';
import { OrdersModule } from './orders/orders.module.js';

export const FULFILLMENT_EVENTS = 'FULFILLMENT_EVENTS';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'orders',
    }),
    ConfigModule.forRoot({ isGlobal: true, envFilePath: 'apps/orders/.env', validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: config.get('DATABASE_URL', { infer: true }),
      }),
    }),
    OutboxModule.forRootAsync({
      imports: [
        ClientsModule.registerAsync([
          {
            name: FULFILLMENT_EVENTS,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>) => ({
              transport: Transport.RMQ,
              options: {
                urls: [config.get('RABBITMQ_URL', { infer: true })],
                queue: FULFILLMENT_EVENTS_QUEUE,
                queueOptions: fulfillmentEventsQueueOptions,
                // Written to disk by the broker, so a broker restart keeps them.
                persistent: true,
              },
            }),
          },
        ]),
      ],
      // Publishes with the client's emit(), which resolves once the broker confirmed the message.
      transports: { fulfillment: ClientProxyTransport(FULFILLMENT_EVENTS) },
      useFactory: () => ({
        relay: { pollInterval: '1s', publishTimeout: '10s' },
        // Retries for 30 to 60 minutes, through a broker outage, before dead-lettering.
        retry: { attempts: 70, backoff: { delay: '1s', maxDelay: '1m' } },
      }),
    }),
    OrdersModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    {
      // The outbox's messages, in this service's database (schema nest_outbox).
      provide: PostgresOutboxStore,
      inject: [getDrizzleToken(), OutboxStorage],
      useFactory: (db: NodePgDatabase, outboxStorage: OutboxStorage) =>
        new PostgresOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
    },
  ],
})
export class AppModule {}
```

- **`PostgresOutboxStore`** menyimpan pesan outbox di basis data orders, di dalam schema-nya sendiri, `nest_outbox`, yang dibuat dan dimigrasinya saat startup di pengembangan (lihat [Menyimpan pesan di basis data Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda)). Migrasi Anda tidak membuatnya.
- **Client menggunakan antrean bersama dan opsinya**, sehingga ia mendeklarasikan `fulfillment.events` persis seperti yang dilakukan worker. `persistent: true` meminta broker menyimpan setiap pesan di disk: default client adalah `false`.
- **`ClientsModule` berada di dalam `imports` outbox**, karena `ClientProxyTransport(FULFILLMENT_EVENTS)` adalah sebuah class yang diinstansiasi oleh Nest di dalam `OutboxModule`, tempat ia menginjeksi client berdasarkan namanya.
- **`retry`** menyimpan pesan selama 30 hingga 60 menit percobaan, cukup untuk restart broker atau gangguan singkat. Setelah itu, pesan dipindahkan ke dead letter milik outbox sendiri, tempat `OutboxDeadLetters` dapat memasukkannya kembali ke antrean (lihat [Percobaan ulang dan dead-letter queue](/reliability/outbox#percobaan-ulang-dan-dead-letter-queue)).
- **`ObserveModule` berada paling awal** di dalam `imports`, seperti pada [panduan cepat SDK](/observability/sdk#mulai-cepat): module dihentikan dalam urutan terbalik, sehingga ia berhenti paling akhir, dan mengirim apa yang dicatat oleh yang lain (lihat [Shutdown](/observability/sdk#shutdown)). `createObserveModule()` mengembalikannya bersama `ObserveInstrument`, yang diteruskan `main.ts` ke Nest.
- **Pasangan key kosong hingga Anda menautkan proyek.** Tanpanya, SDK tidak mengirim apa pun, dan memberi tahu hal tersebut saat startup. `npx @nestjs/observe link`, yang dijalankan di root workspace, menulis `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` ke `.env` root, dan menambahkan `--env-file .env` ke skrip `nest start`, sehingga keduanya ada di environment sebelum `AppModule` diimpor, saat SDK membacanya: `ConfigModule` memuat `apps/orders/.env` terlalu terlambat untuk itu (lihat [Menautkan dari terminal](/observability/sdk#menautkan-dari-terminal)). Key dibatasi pada sebuah proyek, sehingga layanan fulfillment, yang dijalankan oleh skrip yang sama, menggunakan pasangan yang sama (lihat [Proyek pertama](/observability/overview#proyek-pertama)).

Jalankan layanan orders. Ini adalah proyek default workspace, jadi `nest start` tanpa nama akan menjalankannya:

```bash
$ npm run start
```

Saat startup, outbox mencatat store-nya, yang telah membuat schema-nya:

```bash
LOG [OutboxModule] OutboxStorage: PostgresOutboxStore
LOG [OutboxModule] PostgresOutboxStore: migrated schema "nest_outbox" to version 1.
```

Buat sebuah order. Order tersebut di-commit, dan event-nya menunggu di `fulfillment.events` untuk sebuah worker, yang akan ditambahkan pada bagian berikutnya (UI manajemen menampilkan satu pesan siap di antrean tersebut):

```bash
$ curl localhost:3000/orders --json '{"customerEmail":"ada@example.com","shippingAddress":"1 Analytical Way, London","items":[{"sku":"KB-01","quantity":2}]}'
{"id":"0e32101b-33a4-483b-84fc-e2f438df69f9","customerEmail":"ada@example.com","shippingAddress":"1 Analytical Way, London","items":[{"sku":"KB-01","quantity":2}],"createdAt":"2026-11-23T19:41:15.833Z"}
```

#### Mengonsumsi event di worker fulfillment

Layanan fulfillment memiliki konfigurasinya sendiri, dengan satu pengaturan tambahan: berapa banyak event yang ditangani oleh satu instance secara bersamaan.

```typescript
@@filename(apps/fulfillment/src/config)
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3001),
  DATABASE_URL: z.url(),
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  // How many events one instance handles at the same time.
  PREFETCH_COUNT: z.coerce.number().int().min(1).max(100).default(10),
});

export type Env = z.infer<typeof envSchema>;
```

Tabelnya menyimpan satu pengiriman per order. Id order adalah primary key, yang membuat pengiriman kedua dari event yang sama tidak berbahaya, sebagaimana ditunjukkan oleh [Menangani setiap event satu kali](/tutorials/microservices-rabbitmq#tangani-setiap-event-satu-kali):

```typescript
@@filename(apps/fulfillment/src/database/schema)
import { jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const shipments = pgTable('shipments', {
  // One shipment per order: the key that makes a second delivery a no-op.
  orderId: uuid('order_id').primaryKey(),
  status: text('status', { enum: ['preparing', 'shipped'] }).notNull().default('preparing'),
  customerEmail: text('customer_email').notNull(),
  shippingAddress: text('shipping_address').notNull(),
  items: jsonb('items').$type<{ sku: string; quantity: number }[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});
```

Konfigurasi drizzle-kit-nya sama dengan layanan orders, dengan path-nya sendiri:

```typescript
@@filename(apps/fulfillment/drizzle.config)
import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// Locally, the service's .env file; in CI and production, the environment.
if (existsSync('apps/fulfillment/.env')) {
  process.loadEnvFile('apps/fulfillment/.env');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './apps/fulfillment/src/database/schema.ts',
  out: './apps/fulfillment/drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
```

Hasilkan migrasinya, dan terapkan ke basis datanya sendiri:

```bash
$ npx drizzle-kit generate --config apps/fulfillment/drizzle.config.ts --name=shipments
$ npx drizzle-kit migrate --config apps/fulfillment/drizzle.config.ts
```

##### Melakukan acknowledge setelah pekerjaan selesai

Secara default, transport RabbitMQ tidak melakukan acknowledge pesan sama sekali (`noAck` bernilai `true`): broker menghapus pesan begitu menyerahkannya ke worker. Worker yang crash di tengah pemrosesan event akan kehilangannya. Dengan `noAck: false`, broker menyimpan setiap pesan sampai worker melakukan acknowledge dengan `channel.ack()`, dan mengirimkannya kembali, ke instance ini atau instance lain, jika koneksi worker terputus terlebih dahulu (lihat [Acknowledgement pesan](/microservices/rabbitmq#konfirmasi-pesan)).

Acknowledgement manual memiliki jebakan: ketika handler melempar error, Nest mencatat error tersebut dan tidak melakukan hal lain. Pesan tetap tidak di-acknowledge, tidak dicoba ulang maupun dimasukkan ke dead-letter, menahan salah satu slot prefetch milik instance hingga channel ditutup, dan kemudian pesan itu kembali lagi. Pesan yang gagal validasi di dalam pipe tidak pernah mencapai isi handler sama sekali, sehingga `try`/`catch` di sana juga tidak dapat menyelesaikannya. Sebuah [interceptor](/interceptors) melihat keduanya, karena pipe dan handler berjalan di dalam `next.handle()`-nya:

```typescript
@@filename(apps/fulfillment/src/messaging/rmq-ack.interceptor)
import { Injectable, Logger, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { RmqContext } from '@nestjs/microservices';
import { FULFILLMENT_EVENTS_DEAD_LETTER_QUEUE, FULFILLMENT_EVENTS_QUEUE } from '@app/contracts';
import type { ConfirmChannel, Message } from 'amqplib';
import { setTimeout } from 'node:timers/promises';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { InvalidMessageException } from './invalid-message.exception.js';

/** How many times an event is tried before it's dead-lettered. */
const MAX_ATTEMPTS = 5;

/** The wait before each retry: 1, 2, 4, then 8 seconds. */
const backoff = (attempt: number) => Math.min(1_000 * 2 ** (attempt - 1), 16_000);

/**
 * Acknowledges an event once its handler succeeded, and only then. A failed
 * event is retried, after a backoff, up to MAX_ATTEMPTS times, then moved to
 * the dead-letter queue with its error. An invalid message is moved there at once.
 */
@Injectable()
export class RmqAckInterceptor implements NestInterceptor {
  private readonly logger = new Logger(RmqAckInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<void> {
    const rmq = context.switchToRpc().getContext<RmqContext>();
    // The transport's channels confirm publishes (amqp-connection-manager's default).
    const channel = rmq.getChannelRef() as ConfirmChannel;
    const message = rmq.getMessage() as Message;
    const pattern = rmq.getPattern();
    // Counted here, in a header: RabbitMQ 4 doesn't count a nack() with requeue as an attempt.
    const attempt = Number(message.properties.headers?.['x-attempt'] ?? 1);

    /** Publishes a copy to `queue`, waits for the broker to confirm it, then acknowledges the original. */
    const moveTo = async (queue: string, headers: Record<string, unknown>) => {
      channel.sendToQueue(queue, message.content, {
        ...message.properties,
        headers: { ...message.properties.headers, ...headers },
      });
      await channel.waitForConfirms();
      channel.ack(message);
    };

    const settle = async () => {
      try {
        // Runs the pipes and the handler: a failed validation lands below too.
        await lastValueFrom(next.handle(), { defaultValue: undefined });
      } catch (error) {
        if (!(error instanceof InvalidMessageException) && attempt < MAX_ATTEMPTS) {
          const delay = backoff(attempt);
          this.logger.warn(`Attempt ${attempt} of ${pattern} failed, retrying in ${delay} ms: ${error}`);
          await setTimeout(delay);
          return moveTo(FULFILLMENT_EVENTS_QUEUE, { 'x-attempt': attempt + 1 });
        }
        const reason = error instanceof InvalidMessageException ? JSON.stringify(error.getError()) : String(error);
        this.logger.error(`Dead-lettered ${pattern} after ${attempt} attempt(s): ${reason}`);
        return moveTo(FULFILLMENT_EVENTS_DEAD_LETTER_QUEUE, { 'x-attempts': attempt, 'x-error': reason.slice(0, 1_000) });
      }
      channel.ack(message);
    };

    return from(
      settle().catch((error) => {
        // The channel closed meanwhile: the broker gives the event to another consumer.
        this.logger.warn(`Could not settle ${pattern}: ${error}`);
      }),
    );
  }
}
```

- **`ack()` hanya setelah handler berhasil (resolved).** Handler menulis ke basis data dan resolve setelah commit, sehingga event yang di-acknowledge selalu merupakan pengiriman yang sudah di-commit. Crash sebelum `ack()` meninggalkan event di dalam antrean.
- **Percobaan ulang adalah sebuah salinan.** Setelah kegagalan, interceptor menerbitkan pesan lagi, ke bagian belakang antrean, dengan nomor percobaannya di dalam header `x-attempt`, menunggu broker mengonfirmasi salinan tersebut, dan baru setelah itu melakukan acknowledge pada pesan asli. Mengembalikan pesan dengan `nack(message, false, true)` akan lebih singkat, tetapi RabbitMQ 4 tidak menghitung requeue semacam itu terhadap batas pengiriman, dan pesan tidak membawa nomor percobaan: pesan yang selalu gagal akan berputar tanpa henti. Crash di antara salinan dan `ack()` menyisakan dua salinan, yang dibuat tidak berbahaya oleh [Menangani setiap event satu kali](/tutorials/microservices-rabbitmq#tangani-setiap-event-satu-kali).
- **Percobaan terakhir masuk ke dead-letter queue**, dengan cara yang sama, dengan error di dalam header `x-error`, sehingga siapa pun yang membaca dead letter dapat melihat mengapa pesan tersebut gagal.
- **Backoff menahan pesan.** Menunggu sebelum percobaan ulang membuat salah satu slot prefetch milik instance tetap sibuk. Saat basis data sedang down, itulah yang Anda inginkan: worker melambat alih-alih menghabiskan semua percobaannya dalam hitungan milidetik. Sebuah delay queue (antrean dengan message TTL yang melakukan dead-letter kembali ke `fulfillment.events`) akan membebaskan slot sebagai gantinya, dengan konsekuensi lebih banyak antrean yang harus dideklarasikan.
- **Channel yang tertutup ditangkap.** Jika koneksi terputus saat handler sedang berjalan, `ack()` melempar error, dan broker sudah mengembalikan pesan tersebut untuk consumer lain.

> info **Petunjuk** Jika langsung memasukkan pesan yang gagal ke dead-letter tanpa percobaan ulang sudah cukup, transport dapat melakukannya untuk Anda: opsi `nackOnInternalError` pada `@nestjs/microservices` 12.6.1 dan versi lebih baru menolak pesan, tanpa requeue, ketika handler-nya gagal dengan error internal (lihat [Acknowledgement pesan](/microservices/rabbitmq#konfirmasi-pesan)). Layanan ini mencoba ulang event terlebih dahulu, sehingga ia menyelesaikan pesan sendiri.

Kegagalan validasi adalah jenis kegagalan yang berbeda: mencoba ulang pesan yang melanggar kontraknya tidak dapat memperbaikinya. Validation pipe melempar exception ini, yang segera dipindahkan oleh interceptor ke dead-letter queue:

```typescript
@@filename(apps/fulfillment/src/messaging/invalid-message.exception)
import { RpcException } from '@nestjs/microservices';

interface Issue {
  message: string;
  path?: readonly (PropertyKey | { key: PropertyKey })[];
}

/** A message that breaks its contract: no retry will make it valid. */
export class InvalidMessageException extends RpcException {
  constructor(issues: readonly Issue[]) {
    const path = (issue: Issue) =>
      issue.path?.map((segment) => String(typeof segment === 'object' ? segment.key : segment)).join('.');
    super({ message: 'Invalid message', issues: issues.map((issue) => `${path(issue)}: ${issue.message}`) });
  }
}
```

##### Coba ulang, lalu dead-letter

Pesan yang gagal setiap saat, yaitu poison message, tidak boleh terus berulang selamanya. Interceptor mencoba sebuah event sebanyak 5 kali (`MAX_ATTEMPTS`), dengan total backoff selama 15 detik, lalu memindahkannya ke `fulfillment.events.dead`. Pesan yang mematikan worker sebelum interceptor dapat menangkap apa pun, misalnya karena error out-of-memory, akan kembali setiap kali broker melihat koneksi worker terputus. Batas pengiriman (delivery limit) quorum queue akan memindahkan pesan tersebut ke dead-letter setelah 5 kali pengiriman ulang.

Transport hanya mendeklarasikan queue yang dikonsumsinya, dan RabbitMQ secara diam-diam membuang pesan yang dirutekan ke queue yang tidak ada, termasuk dead letter. Jadi worker mendeklarasikan dead-letter queue-nya sendiri saat startup, sebelum mengonsumsi apa pun:

```typescript
@@filename(apps/fulfillment/src/messaging/dead-letter-queue)
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FULFILLMENT_EVENTS_DEAD_LETTER_QUEUE } from '@app/contracts';
import { connect } from 'amqplib';
import type { Env } from '../config.js';

/**
 * The transport declares only the queue it consumes. RabbitMQ drops a dead
 * letter whose queue doesn't exist, so declare it before the first event.
 */
@Injectable()
export class DeadLetterQueue implements OnApplicationBootstrap {
  constructor(private readonly config: ConfigService<Env, true>) {}

  async onApplicationBootstrap() {
    const connection = await connect(this.config.get('RABBITMQ_URL', { infer: true }));
    try {
      const channel = await connection.createChannel();
      await channel.assertQueue(FULFILLMENT_EVENTS_DEAD_LETTER_QUEUE, {
        durable: true,
        arguments: { 'x-queue-type': 'quorum' },
      });
    } finally {
      await connection.close();
    }
  }
}
```

Jika RabbitMQ tidak dapat dijangkau saat worker dimulai, deklarasi ini gagal, begitu pula startup-nya: platform akan memulai ulang worker hingga broker merespons. Setelah worker berjalan, transport akan menyambungkan kembali secara otomatis setiap kali koneksinya terputus.

Dead letter tetap menyimpan body-nya. Pesan yang dipindahkan worker ke sana memiliki header `x-attempts` dan `x-error`; pesan yang dipindahkan broker setelah mencapai batas pengiriman memiliki header `x-death`, dengan alasan `delivery_limit`. Baca pesan tersebut di panel **Get messages** pada antarmuka manajemen `fulfillment.events.dead`, perbaiki penyebabnya, lalu pindahkan kembali pesan tersebut menggunakan [shovel](https://www.rabbitmq.com/docs/shovel) melalui **Move messages** di antarmuka manajemen, setelah plugin diaktifkan.

##### Tangani setiap event satu kali

RabbitMQ mengirimkan pesan setidaknya satu kali (at least once). Worker yang melakukan commit pengiriman lalu mati sebelum memanggil `ack()` akan menerima event yang sama lagi, begitu pula percobaan ulang outbox relay untuk publish yang konfirmasinya hilang. Consumer harus memastikan pengiriman kedua menjadi no-op.

Di sini, primary key pengiriman adalah id pesanan, dan operasi insert berupa satu pernyataan yang tidak melakukan apa pun jika terjadi konflik:

```typescript
@@filename(apps/fulfillment/src/shipments/shipments.service)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { OrderPlaced, Shipment } from '@app/contracts';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { shipments } from '../database/schema.js';

@Injectable()
export class ShipmentsService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** Creates the order's shipment. `false` when it exists: this delivery is a duplicate. */
  async createFor(event: OrderPlaced): Promise<boolean> {
    // One statement: two deliveries of the same event, on two instances at the
    // same moment, can't both insert. A SELECT before the INSERT could let both through.
    const created = await this.db
      .insert(shipments)
      .values({
        orderId: event.orderId,
        customerEmail: event.customerEmail,
        shippingAddress: event.shippingAddress,
        items: event.items,
      })
      .onConflictDoNothing({ target: shipments.orderId })
      .returning({ orderId: shipments.orderId });
    return created.length === 1;
  }

  async find(orderId: string): Promise<Shipment | null> {
    const [shipment] = await this.db.select().from(shipments).where(eq(shipments.orderId, orderId));
    if (!shipment) {
      return null;
    }
    const { status, items, createdAt } = shipment;
    return { orderId, status, items, createdAt: createdAt.toISOString() };
  }
}
```

`createFor()` menjawab apakah pengiriman ini membuat data pengiriman, berdasarkan hasil yang dikembalikan `INSERT`. Service yang terlebih dahulu memilih data pengiriman, lalu menyisipkannya jika tidak ada, memiliki celah di antara keduanya: dua salinan event yang berjalan bersamaan, baik pada dua instance maupun satu instance dengan prefetch count di atas satu, sama-sama tidak menemukan data apa pun, dan insert kedua akan gagal dengan pelanggaran unique constraint, yang kemudian dicoba ulang oleh interceptor. Bagian [pengujian](/tutorials/microservices-rabbitmq#ujilah) menangkap tepat masalah tersebut.

> info **Petunjuk** Ketika efek suatu event bukan berupa baris dengan natural key, misalnya pengiriman email, catat `id` pesan dari envelope ke dalam tabel pesan yang telah diproses dengan primary key pada kolom tersebut, dalam transaksi yang sama dengan efeknya. `OutboxInbox` dari `@nestjs/outbox` adalah contoh tabel semacam itu, seperti yang ditunjukkan pada [service analitik](/reliability/outbox#publikasikan-ke-microservice-analitik) di bab outbox.

Controller menangani event tersebut. Pipe memvalidasi envelope terhadap kontrak, dan interceptor mengonfirmasinya (acknowledge):

```typescript
@@filename(apps/fulfillment/src/shipments/shipments.controller)
import { Controller, Logger, StandardSchemaValidationPipe, UseInterceptors, UsePipes } from '@nestjs/common';
import { EventPattern, Payload } from '@nestjs/microservices';
import { ORDER_PLACED, orderPlacedEnvelopeSchema, type OrderPlacedEnvelope } from '@app/contracts';
import { InvalidMessageException } from '../messaging/invalid-message.exception.js';
import { RmqAckInterceptor } from '../messaging/rmq-ack.interceptor.js';
import { ShipmentsService } from './shipments.service.js';

@Controller()
@UsePipes(new StandardSchemaValidationPipe({ exceptionFactory: (issues) => new InvalidMessageException(issues) }))
export class ShipmentsController {
  private readonly logger = new Logger(ShipmentsController.name);

  constructor(private readonly shipmentsService: ShipmentsService) {}

  @EventPattern(ORDER_PLACED)
  @UseInterceptors(RmqAckInterceptor)
  async onOrderPlaced(@Payload({ schema: orderPlacedEnvelopeSchema }) envelope: OrderPlacedEnvelope) {
    const created = await this.shipmentsService.createFor(envelope.payload);
    if (created) {
      this.logger.log(`Shipment created for order ${envelope.payload.orderId}`);
    } else {
      this.logger.log(`Skipped duplicate ${envelope.topic} ${envelope.id}`);
    }
  }
}
```

Module shipments mendaftarkan controller dan service tersebut:

```typescript
@@filename(apps/fulfillment/src/shipments/shipments.module)
import { Module } from '@nestjs/common';
import { ShipmentsController } from './shipments.controller.js';
import { ShipmentsService } from './shipments.service.js';

@Module({
  controllers: [ShipmentsController],
  providers: [ShipmentsService],
})
export class ShipmentsModule {}
```

##### Jalankan worker

Worker mendengarkan dua queue: event, dengan konfirmasi manual, dan request, yang digunakan oleh [bagian berikutnya](/tutorials/microservices-rabbitmq#bertanya-ke-service-lain-dengan-request-response). Opsi untuk kedua server disimpan dalam satu berkas yang juga digunakan oleh pengujian:

```typescript
@@filename(apps/fulfillment/src/messaging/transport)
import { Transport, type RmqOptions } from '@nestjs/microservices';
import {
  FULFILLMENT_EVENTS_QUEUE,
  FULFILLMENT_REQUESTS_QUEUE,
  fulfillmentEventsQueueOptions,
  fulfillmentRequestsQueueOptions,
} from '@app/contracts';
import type { Env } from '../config.js';

type Config = Pick<Env, 'RABBITMQ_URL' | 'PREFETCH_COUNT'>;

/** Events: acknowledged once handled, so a crash or an error loses none of them. */
export const eventsServer = (config: Config): RmqOptions => ({
  transport: Transport.RMQ,
  options: {
    urls: [config.RABBITMQ_URL],
    queue: FULFILLMENT_EVENTS_QUEUE,
    queueOptions: fulfillmentEventsQueueOptions,
    noAck: false,
    // At most this many unacknowledged events on this instance at a time.
    prefetchCount: config.PREFETCH_COUNT,
    // On shutdown: stop taking events, then wait for the ones in flight.
    gracefulShutdown: true,
    gracePeriod: 20_000,
  },
});

/** Requests: their own queue, so they never wait behind a backlog of events. */
export const requestsServer = (config: Config): RmqOptions => ({
  transport: Transport.RMQ,
  options: {
    urls: [config.RABBITMQ_URL],
    queue: FULFILLMENT_REQUESTS_QUEUE,
    queueOptions: fulfillmentRequestsQueueOptions,
    gracefulShutdown: true,
    gracePeriod: 5_000,
  },
});
```

- **`prefetchCount`** menentukan berapa banyak event yang belum dikonfirmasi yang dikirim broker ke satu instance sekaligus, sehingga menentukan berapa banyak event yang ditangani pada satu waktu. Nilai default transport adalah `0` (tanpa batas): instance pertama yang terhubung akan mengambil seluruh pesan di queue, sementara instance lain menganggur.
- **`gracefulShutdown`** membuat penutupan server membatalkan consumer-nya terlebih dahulu, lalu menunggu hingga `gracePeriod` agar event yang sedang ditangani selesai, sebelum menutup channel. Lihat [Menjalankan beberapa worker](/tutorials/microservices-rabbitmq#jalankan-beberapa-worker).
- **Request dikonfirmasi secara otomatis** (`noAck` tetap menggunakan nilai default-nya). Request yang hilang akibat crash tidak menimbulkan masalah: pemanggilnya akan mengalami timeout dan dapat mengirim ulang. Sebaliknya, event yang hilang akibat crash berarti pengiriman barang tidak pernah terjadi.

Root module milik worker mendaftarkan `ObserveModule`-nya sendiri, basis datanya, serta dead-letter queue. Folder `health/` miliknya merupakan salinan dari milik service orders, karena keduanya memeriksa basis datanya masing-masing:

```bash
$ cp -r apps/orders/src/health apps/fulfillment/src/health
```

Root module-nya:

```typescript
@@filename(apps/fulfillment/src/app.module)
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DrizzleModule } from '@nestjs/drizzle';
import { createObserveModule } from '@nestjs/observe';
import { drizzle } from 'drizzle-orm/node-postgres';
import { envSchema, type Env } from './config.js';
import { HealthModule } from './health/health.module.js';
import { DeadLetterQueue } from './messaging/dead-letter-queue.js';
import { ShipmentsModule } from './shipments/shipments.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'fulfillment',
    }),
    ConfigModule.forRoot({ isGlobal: true, envFilePath: 'apps/fulfillment/.env', validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: config.get('DATABASE_URL', { infer: true }),
      }),
    }),
    ShipmentsModule,
    HealthModule,
  ],
  providers: [DeadLetterQueue],
})
export class AppModule {}
```

Worker adalah [aplikasi hibrida](/faq/hybrid-application): sebuah server HTTP untuk health check platform, dan dua server RabbitMQ. `listen()` dipanggil sebelum `startAllMicroservices()`, sehingga setiap module telah selesai diinisialisasi dan dead-letter queue sudah ada sebelum pesan pertama tiba. `instrument` ditempatkan pada opsi `NestFactory.create()`, yaitu pemanggilan yang membuat aplikasi, yang kemudian ditambahkan server RabbitMQ oleh `connectMicroservice()`:

```typescript
@@filename(apps/fulfillment/src/main)
import { ConsoleLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { AppModule, ObserveInstrument } from './app.module.js';
import type { Env } from './config.js';
import { eventsServer, requestsServer } from './messaging/transport.js';

const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
  instrument: ObserveInstrument,
  logger: new ConsoleLogger({ json: process.env.NODE_ENV === 'production' }),
});
// On SIGTERM: stop consuming, finish the messages in flight, then close the pool.
app.enableShutdownHooks();

const config = app.get<ConfigService<Env, true>>(ConfigService);
const rabbitmq = {
  RABBITMQ_URL: config.get('RABBITMQ_URL', { infer: true }),
  PREFETCH_COUNT: config.get('PREFETCH_COUNT', { infer: true }),
};
app.connectMicroservice(eventsServer(rabbitmq));
app.connectMicroservice(requestsServer(rabbitmq));

// The HTTP server (health checks) first: every module is initialized before a message arrives.
await app.listen(config.get('PORT', { infer: true }));
await app.startAllMicroservices();
```

Jalankan worker dari terminal lain pada port 3001:

```bash
$ npm run start -- fulfillment
```

Worker akan mengambil pesanan yang menunggu di queue:

```bash
LOG [NestApplication] Nest application successfully started
LOG [NestMicroservice] Nest microservice successfully started
LOG [NestMicroservice] Nest microservice successfully started
LOG [ShipmentsController] Shipment created for order 0e32101b-33a4-483b-84fc-e2f438df69f9
```

#### Bertanya ke service lain dengan request-response

Event adalah pendekatan default antar-service: service orders tidak menunggu service fulfillment, tidak perlu service tersebut aktif, dan tidak mengetahui siapa lagi yang mendengarkan. Namun, beberapa pertanyaan membutuhkan jawaban segera karena klien HTTP sedang menunggunya. `GET /orders/:id/shipment` menanyakan status pengiriman pesanan kepada service fulfillment menggunakan `send()` dan `@MessagePattern()`, yaitu pola request-response melalui RabbitMQ.

Worker menjawab dari basis datanya. Tambahkan handler berikut ke controller-nya:

```typescript
@@filename(apps/fulfillment/src/shipments/shipments.controller)
import { Controller, Logger, StandardSchemaValidationPipe, UseInterceptors, UsePipes } from '@nestjs/common';
import { EventPattern, MessagePattern, Payload } from '@nestjs/microservices';
import {
  FIND_SHIPMENT,
  ORDER_PLACED,
  findShipmentSchema,
  orderPlacedEnvelopeSchema,
  type FindShipment,
  type OrderPlacedEnvelope,
} from '@app/contracts';
import { InvalidMessageException } from '../messaging/invalid-message.exception.js';
import { RmqAckInterceptor } from '../messaging/rmq-ack.interceptor.js';
import { ShipmentsService } from './shipments.service.js';

@Controller()
@UsePipes(new StandardSchemaValidationPipe({ exceptionFactory: (issues) => new InvalidMessageException(issues) }))
export class ShipmentsController {
  private readonly logger = new Logger(ShipmentsController.name);

  constructor(private readonly shipmentsService: ShipmentsService) {}

  @EventPattern(ORDER_PLACED)
  @UseInterceptors(RmqAckInterceptor)
  async onOrderPlaced(@Payload({ schema: orderPlacedEnvelopeSchema }) envelope: OrderPlacedEnvelope) {
    const created = await this.shipmentsService.createFor(envelope.payload);
    if (created) {
      this.logger.log(`Shipment created for order ${envelope.payload.orderId}`);
    } else {
      this.logger.log(`Skipped duplicate ${envelope.topic} ${envelope.id}`);
    }
  }

  @MessagePattern(FIND_SHIPMENT)
  find(@Payload({ schema: findShipmentSchema }) { orderId }: FindShipment) {
    return this.shipmentsService.find(orderId);
  }
}
```

Request divalidasi oleh pipe yang sama. Request yang tidak valid akan menerima balasan error alih-alih masuk ke dead letter, karena request tidak menggunakan konfirmasi manual.

Di sisi orders, sebuah client kecil mengirimkan request tersebut dan menunggu jawabannya maksimal selama `REQUEST_TIMEOUT_MS`:

```typescript
@@filename(apps/orders/src/orders/fulfillment.client)
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { FIND_SHIPMENT, REQUEST_TIMEOUT_MS, shipmentSchema, type Shipment } from '@app/contracts';
import { firstValueFrom, timeout } from 'rxjs';

export const FULFILLMENT_REQUESTS = 'FULFILLMENT_REQUESTS';

/** Asks the fulfillment service, and waits for its answer. */
@Injectable()
export class FulfillmentClient {
  private readonly logger = new Logger(FulfillmentClient.name);

  constructor(@Inject(FULFILLMENT_REQUESTS) private readonly client: ClientProxy) {}

  async findShipment(orderId: string): Promise<Shipment | null> {
    let reply: unknown;
    try {
      reply = await firstValueFrom(
        // A request waits in the queue until a worker takes it: no answer is
        // an answer too, after the timeout.
        this.client.send(FIND_SHIPMENT, { orderId }).pipe(timeout(REQUEST_TIMEOUT_MS)),
      );
    } catch (error) {
      this.logger.warn('The fulfillment service did not answer', { orderId, error: String(error) });
      throw new ServiceUnavailableException('The fulfillment service is unavailable, try again later');
    }
    return shipmentSchema.nullable().parse(reply);
  }
}
```

- **Timeout wajib ada.** Melalui RabbitMQ, `send()` tidak gagal ketika service fulfillment sedang down: request menunggu consumer di `fulfillment.requests`, dan `send()` tidak memiliki timeout bawaan, sehingga HTTP request akan menggantung. Operator `timeout()` dari RxJS mengakhiri penantian tersebut (lihat [Menangani timeout](/microservices/basics#menangani-timeout)).
- **Tidak ada jawaban berarti 503.** Jika tidak dipetakan, `TimeoutError` akan sampai ke klien sebagai error 500, yang menandakan service orders rusak. `503 Service Unavailable` menunjukkan bahwa dependensi yang bermasalah, dan request yang sama mungkin berhasil di lain waktu.
- **Request tidak bertahan lebih lama dari pemanggilnya.** TTL pesan pada queue memiliki durasi yang sama dengan timeout tersebut, sehingga request yang tidak sempat diambil akan dibuang, alih-alih dijawab kepada klien yang sudah menyerah saat worker kembali aktif.
- **Jawabannya juga divalidasi**, menggunakan `shipmentSchema` dari kontrak, sehingga jika service fulfillment mengubah format jawabannya, error akan terdeteksi dengan jelas di sini.
- **Jangan pernah memanggil `send()` di dalam transaksi basis data.** Hal itu akan menahan transaksi beserta koneksinya tetap terbuka selama service lain memproses jawaban.

Controller mengembalikan data pengiriman, atau 404 jika worker belum menyiapkannya:

```typescript
@@filename(apps/orders/src/orders/orders.controller)
import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { FulfillmentClient } from './fulfillment.client.js';
import { placeOrderSchema, type PlaceOrderDto } from './orders.schemas.js';
import { OrdersService } from './orders.service.js';

const orderId = { schema: z.uuid() };

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly fulfillmentClient: FulfillmentClient,
  ) {}

  @Post()
  place(@Body({ schema: placeOrderSchema }) dto: PlaceOrderDto) {
    return this.ordersService.place(dto);
  }

  @Get(':id')
  findOne(@Param('id', orderId) id: string) {
    return this.ordersService.findOne(id);
  }

  @Get(':id/shipment')
  async findShipment(@Param('id', orderId) id: string) {
    const order = await this.ordersService.findOne(id);
    const shipment = await this.fulfillmentClient.findShipment(order.id);
    if (!shipment) {
      throw new NotFoundException('No shipment yet');
    }
    return shipment;
  }
}
```

Module orders mendaftarkan request client pada queue request dengan opsi bersama:

```typescript
@@filename(apps/orders/src/orders/orders.module)
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { FULFILLMENT_REQUESTS_QUEUE, fulfillmentRequestsQueueOptions } from '@app/contracts';
import type { Env } from '../config.js';
import { FULFILLMENT_REQUESTS, FulfillmentClient } from './fulfillment.client.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [
    ClientsModule.registerAsync([
      {
        name: FULFILLMENT_REQUESTS,
        inject: [ConfigService],
        useFactory: (config: ConfigService<Env, true>) => ({
          transport: Transport.RMQ,
          options: {
            urls: [config.get('RABBITMQ_URL', { infer: true })],
            queue: FULFILLMENT_REQUESTS_QUEUE,
            queueOptions: fulfillmentRequestsQueueOptions,
          },
        }),
      },
    ]),
  ],
  controllers: [OrdersController],
  providers: [OrdersService, FulfillmentClient],
})
export class OrdersModule {}
```

Client membalas melalui direct reply-to milik RabbitMQ (`amq.rabbitmq.reply-to`), yaitu `replyQueue` default-nya: tidak ada reply queue yang perlu dideklarasikan atau dibersihkan.

#### Jalankan beberapa worker

Jalankan instance kedua dari worker pada port yang berbeda. RabbitMQ menyerahkan setiap event ke salah satu consumer di queue tersebut, sehingga semua instance berbagi pekerjaan dengan pola **competing consumers**, tanpa koordinasi di antara mereka:

```bash
$ PORT=3002 npm run start -- fulfillment
```

Setiap instance memegang maksimal `PREFETCH_COUNT` event yang belum dikonfirmasi, sehingga instance yang lambat tidak menimbun pesan yang sebenarnya dapat ditangani oleh instance yang menganggur. Naikkan nilainya untuk meningkatkan throughput selama handler lebih banyak menunggu basis data, dan jaga agar tetap sama dengan atau di bawah ukuran connection pool, karena setiap event yang sedang diproses menahan satu koneksi saat menulis.

Event untuk pesanan yang berbeda kini dapat ditangani secara bersamaan, pada instance yang berbeda, dan dalam urutan apa pun. Hal ini tidak masalah untuk `order.placed`, yang merupakan satu-satunya event dari pesanannya. Setelah sebuah pesanan memiliki lebih banyak event, pembatalan bisa saja ditangani sebelum pembuatan pesanan yang dibatalkannya: tulis setiap handler agar tidak bergantung pada urutan kedatangan (pembatalan yang tidak menemukan pengiriman akan mencatat status dibatalkan, lalu `INSERT ... ON CONFLICT DO NOTHING` dari event pembuatan pesanan akan membiarkannya demikian), atau arahkan event pesanan tersebut ke satu consumer.

##### Shutdown tanpa kehilangan event

Sebuah deploy mengirimkan `SIGTERM`. Dengan `enableShutdownHooks()`, worker menutup server-servernya. Dengan `gracefulShutdown`, setiap server pertama-tama membatalkan consumer-nya sehingga broker tidak lagi mengirim pesan ke instance ini, lalu menunggu handler yang sedang berjalan hingga batas `gracePeriod`, dan baru menutup channel-nya setelah itu. Event yang sedang berjalan selesai diproses dan di-acknowledge. Event yang handler-nya melampaui grace period masih belum di-acknowledge saat channel ditutup, sehingga broker menyerahkannya ke instance lain: event tersebut ditangani dua kali, yang menjadi aman berkat operasi insert tersebut. Berikan timeout shutdown platform (`terminationGracePeriodSeconds` pada Kubernetes) lebih besar dari `gracePeriod`, agar proses tidak dihentikan paksa saat sedang menunggu.

Layanan orders juga melakukan drain. Pada `SIGTERM`, outbox relay berhenti mengklaim pesan, menyelesaikan publikasi yang sedang berjalan, dan melepaskan sisanya untuk instance lain sebelum client RabbitMQ ditutup. Pesan yang publikasinya terpotong tetap berada di outbox dan akan dikirim oleh instance berikutnya.

#### Cobalah

Dengan kedua layanan dan dua instance worker yang sedang berjalan, buat pesanan dan minta pengirimannya:

```bash
$ curl localhost:3000/orders --json '{"customerEmail":"grace@example.com","shippingAddress":"7 Compiler Street, Arlington","items":[{"sku":"KB-01","quantity":1},{"sku":"MS-02","quantity":1}]}'
{"id":"c384ae0e-0577-42b1-9e88-32f106eb55dc","customerEmail":"grace@example.com","shippingAddress":"7 Compiler Street, Arlington","items":[{"sku":"KB-01","quantity":1},{"sku":"MS-02","quantity":1}],"createdAt":"2026-11-23T19:42:23.739Z"}
$ curl localhost:3000/orders/c384ae0e-0577-42b1-9e88-32f106eb55dc/shipment
{"orderId":"c384ae0e-0577-42b1-9e88-32f106eb55dc","status":"preparing","items":[{"sku":"KB-01","quantity":1},{"sku":"MS-02","quantity":1}],"createdAt":"2026-11-23T19:42:23.768Z"}
```

Salah satu dari kedua worker mencatatnya. Buat beberapa pesanan lagi, dan log kedua worker akan menampilkan sebagian di antaranya:

```bash
LOG [ShipmentsController] Shipment created for order c384ae0e-0577-42b1-9e88-32f106eb55dc
```

Hentikan RabbitMQ, lalu buat pesanan. Layanan orders tetap menerimanya dalam beberapa milidetik: pesanan dan event-nya di-commit bersama-sama, dan relay terus mencoba:

```bash
$ docker stop rabbitmq
$ curl -i localhost:3000/orders --json '{"customerEmail":"ada@example.com","shippingAddress":"1 Analytical Way, London","items":[{"sku":"KB-01","quantity":1}]}'
HTTP/1.1 201 Created
...
{"id":"4b41b558-e7d9-42dc-bfa8-6b2932396d13","customerEmail":"ada@example.com","shippingAddress":"1 Analytical Way, London","items":[{"sku":"KB-01","quantity":1}],"createdAt":"2026-11-23T19:42:39.505Z"}
```

Layanan orders mencatat setiap percobaan dengan jeda waktu yang makin lama:

```bash
ERROR [ClientProxy] Disconnected from RMQ. Trying to reconnect.
WARN [OutboxRelay] Retrying order.placed 01a209ee-9195-7167-9b4f-2048f3cc3e6e in 885ms (attempt 1 of 70 failed): Error: Connection lost. Trying to reconnect...
WARN [OutboxRelay] Retrying order.placed 01a209ee-9195-7167-9b4f-2048f3cc3e6e in 1572ms (attempt 2 of 70 failed): Error: Connection lost. Trying to reconnect...
WARN [OutboxRelay] Retrying order.placed 01a209ee-9195-7167-9b4f-2048f3cc3e6e in 3403ms (attempt 3 of 70 failed): Error: Connection lost. Trying to reconnect...
WARN [OutboxRelay] Retrying order.placed 01a209ee-9195-7167-9b4f-2048f3cc3e6e in 5309ms (attempt 4 of 70 failed): Error: Connection lost. Trying to reconnect...
WARN [OutboxRelay] Retrying order.placed 01a209ee-9195-7167-9b4f-2048f3cc3e6e in 15601ms (attempt 5 of 70 failed): Error: Connection lost. Trying to reconnect...
WARN [OutboxRelay] Retrying order.placed 01a209ee-9195-7167-9b4f-2048f3cc3e6e in 19064ms (attempt 6 of 70 failed): Error: Connection lost. Trying to reconnect...
```

Jalankan kembali RabbitMQ. Client terhubung ulang, percobaan relay berikutnya memublikasikan event tersebut, dan sebuah worker menyiapkan pengirimannya:

```bash
$ docker start rabbitmq
LOG [ClientProxy] Successfully connected to RMQ broker
LOG [ShipmentsController] Shipment created for order 4b41b558-e7d9-42dc-bfa8-6b2932396d13
```

Sekarang hentikan kedua worker, lalu minta pengiriman. Request menunggu di antreannya hingga timeout, dan tiga detik kemudian client menerima 503:

```bash
$ curl -i localhost:3000/orders/4b41b558-e7d9-42dc-bfa8-6b2932396d13/shipment
HTTP/1.1 503 Service Unavailable
...
{"message":"The fulfillment service is unavailable, try again later","error":"Service Unavailable","statusCode":503}
```

Terakhir, jalankan kembali satu worker, dan publikasikan pesan yang melanggar kontrak, seperti yang akan dilakukan producer yang bermasalah. Management API memublikasikannya ke default exchange, yang merutekannya ke `fulfillment.events`:

```bash
$ curl -u guest:guest localhost:15672/api/exchanges/%2F/amq.default/publish --json '{"routing_key":"fulfillment.events","properties":{},"payload":"{\"pattern\":\"order.placed\",\"data\":{\"id\":\"x\",\"payload\":{\"orderId\":\"not-a-uuid\"}}}","payload_encoding":"string"}'
{"routed":true}
```

Worker langsung memindahkannya ke dead-letter queue tanpa retry:

```bash
ERROR [RmqAckInterceptor] Dead-lettered order.placed after 1 attempt(s): {"message":"Invalid message","issues":["topic: Invalid input: expected string, received undefined",...,"payload.orderId: Invalid UUID",...]}
```

`fulfillment.events.dead` kini menyimpannya, dengan `x-attempts: 1` dan masalah validasi di `x-error`.

#### Ujilah

Jaminan di halaman ini berkaitan dengan crash, pengiriman ulang, timeout, dan gangguan layanan, yang tidak dapat direproduksi oleh mock broker. Pengujian dijalankan terhadap RabbitMQ dan PostgreSQL sungguhan, dengan satu virtual host dan dua database sendiri, karena pengujian mengosongkan antrean dan memotong (truncate) tabel. Pengujian menjalankan layanan di dalam proses pengujian dan mengirim request HTTP dengan `app.inject()`, yang disediakan oleh adapter Node.

Tambahkan pengaturan pengujian ke `vitest.config.e2e.ts` yang dihasilkan oleh CLI. Pengujian mengambil broker dan database dari variabel `TEST_*`:

```typescript
@@filename(vitest.config.e2e)
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // The test files share one broker and its queues.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 30_000,
    env: {
      DATABASE_URL: 'postgres://unused-in-tests',
      RABBITMQ_URL: process.env.TEST_RABBITMQ_URL ?? 'amqp://unused-in-tests',
    },
  },
});
```

Helper memulai instance worker, membaca dead-letter queue, dan menjalankan proxy TCP di depan broker. Menutup proxy memutus setiap koneksi yang melewatinya, seperti halnya crash atau gangguan jaringan, tanpa menghentikan broker bagi koneksi lain:

```typescript
@@filename(apps/fulfillment/test/support)
import { createServer, connect as connectTcp, type Server, type Socket } from 'node:net';
import { fileURLToPath } from 'node:url';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import {
  FULFILLMENT_EVENTS_DEAD_LETTER_QUEUE,
  FULFILLMENT_EVENTS_QUEUE,
  FULFILLMENT_REQUESTS_QUEUE,
  fulfillmentEventsQueueOptions,
  fulfillmentRequestsQueueOptions,
} from '@app/contracts';
import { connect } from 'amqplib';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { eventsServer, requestsServer } from '../src/messaging/transport.js';

export const rabbitmqUrl = process.env.TEST_RABBITMQ_URL!;
export const fulfillmentDatabaseUrl = process.env.TEST_FULFILLMENT_DATABASE_URL!;

/** The fulfillment database, migrated. */
export async function fulfillmentDatabase() {
  const db = drizzle({ client: new Pool({ connectionString: fulfillmentDatabaseUrl }) });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  return db;
}

/** Empties the fulfillment queues, so a test sees only its own messages. */
export async function purgeQueues() {
  const connection = await connect(rabbitmqUrl);
  const channel = await connection.createChannel();
  const queues = [
    [FULFILLMENT_EVENTS_QUEUE, fulfillmentEventsQueueOptions],
    [FULFILLMENT_EVENTS_DEAD_LETTER_QUEUE, { durable: true, arguments: { 'x-queue-type': 'quorum' } }],
    [FULFILLMENT_REQUESTS_QUEUE, fulfillmentRequestsQueueOptions],
  ] as const;
  for (const [queue, options] of queues) {
    await channel.assertQueue(queue, options);
    await channel.purgeQueue(queue);
  }
  await connection.close();
}

/** The messages in the dead-letter queue, taken out of it. */
export async function takeDeadLetters() {
  const connection = await connect(rabbitmqUrl);
  const channel = await connection.createChannel();
  const letters = [];
  for (let message; (message = await channel.get(FULFILLMENT_EVENTS_DEAD_LETTER_QUEUE, { noAck: true })); ) {
    letters.push({ body: JSON.parse(message.content.toString()), headers: message.properties.headers ?? {} });
  }
  await connection.close();
  return letters;
}

/** Starts an instance of the fulfillment worker, with a pool of its own. */
export async function startWorker(options: { rabbitmqUrl?: string; prefetchCount?: number; gracePeriod?: number } = {}) {
  const db = drizzle({ client: new Pool({ connectionString: fulfillmentDatabaseUrl }) });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getDrizzleToken())
    .useValue(db)
    .compile();
  const app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter(), { logger: process.env.TEST_LOGS ? undefined : false });
  const config = { RABBITMQ_URL: options.rabbitmqUrl ?? rabbitmqUrl, PREFETCH_COUNT: options.prefetchCount ?? 10 };
  const events = eventsServer(config);
  if (options.gracePeriod !== undefined) {
    events.options!.gracePeriod = options.gracePeriod;
  }
  app.connectMicroservice(events);
  app.connectMicroservice(requestsServer(config));
  await app.init();
  await app.startAllMicroservices();
  return app;
}

/** A TCP proxy to the broker: closing it cuts every connection through it, as a crash or an outage would. */
export async function brokerProxy() {
  const target = new URL(rabbitmqUrl);
  const sockets = new Set<Socket>();
  let server: Server | undefined;
  let port = 0;
  const open = async () => {
    server = createServer((client) => {
      const upstream = connectTcp(Number(target.port || 5672), target.hostname);
      for (const socket of [client, upstream]) {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        socket.on('error', () => {
          client.destroy();
          upstream.destroy();
        });
      }
      client.pipe(upstream).pipe(client);
    });
    await new Promise<void>((resolve) => server!.listen(port, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;
  };
  await open();
  const url = new URL(rabbitmqUrl);
  url.hostname = '127.0.0.1';
  url.port = String(port);
  return {
    url: url.toString(),
    open,
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise((resolve) => server?.close(resolve));
    },
  };
}

/** Polls `check` until it returns a truthy value. */
export async function eventually<T>(check: () => Promise<T>, timeout = 20_000): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for the condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
```

Pengujian worker memublikasikan event seperti yang dilakukan layanan orders, dan mencakup jaminan consumer. `vi.mock()` memperpendek backoff interceptor sehingga lima percobaan hanya memakan waktu beberapa milidetik:

```typescript
@@filename(apps/fulfillment/test/shipments.e2e-spec)
import { randomUUID } from 'node:crypto';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { ClientProxyFactory, Transport, type ClientProxy } from '@nestjs/microservices';
import {
  FULFILLMENT_EVENTS_QUEUE,
  ORDER_PLACED,
  fulfillmentEventsQueueOptions,
  type OrderPlacedEnvelope,
} from '@app/contracts';
import { eq, sql } from 'drizzle-orm';
import { lastValueFrom } from 'rxjs';
import { shipments } from '../src/database/schema.js';
import { ShipmentsService } from '../src/shipments/shipments.service.js';
import {
  brokerProxy,
  eventually,
  fulfillmentDatabase,
  fulfillmentDatabaseUrl,
  purgeQueues,
  rabbitmqUrl,
  startWorker,
  takeDeadLetters,
} from './support.js';

// The retry backoff, shortened: the broker's delivery limit is what's under test.
vi.mock('node:timers/promises', async (importOriginal) => {
  const timers = await importOriginal<typeof import('node:timers/promises')>();
  return { ...timers, setTimeout: (ms: number) => timers.setTimeout(Math.min(ms, 20)) };
});

describe.skipIf(!rabbitmqUrl || !fulfillmentDatabaseUrl)('Fulfillment worker (e2e)', () => {
  let db: Awaited<ReturnType<typeof fulfillmentDatabase>>;
  let producer: ClientProxy;
  const workers: NestNodeApplication[] = [];

  beforeAll(async () => {
    db = await fulfillmentDatabase();
    // Publishes the way the orders service does: to the events queue, persistent, confirmed.
    producer = ClientProxyFactory.create({
      transport: Transport.RMQ,
      options: {
        urls: [rabbitmqUrl],
        queue: FULFILLMENT_EVENTS_QUEUE,
        queueOptions: fulfillmentEventsQueueOptions,
        persistent: true,
      },
    });
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE shipments`);
    await purgeQueues();
  });

  afterEach(async () => {
    await Promise.all(workers.splice(0).map((worker) => worker.close()));
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await producer.close();
    await db.$client.end();
  });

  async function worker(options?: Parameters<typeof startWorker>[0]) {
    const app = await startWorker(options);
    workers.push(app);
    return { app, createFor: vi.spyOn(app.get(ShipmentsService), 'createFor') };
  }

  function orderPlaced(): OrderPlacedEnvelope {
    const orderId = randomUUID();
    return {
      id: randomUUID(),
      topic: ORDER_PLACED,
      key: orderId,
      headers: {},
      createdAt: Date.now(),
      payload: {
        orderId,
        customerEmail: 'ada@example.com',
        shippingAddress: '1 Analytical Way, London',
        items: [{ sku: 'KB-01', quantity: 1 }],
        placedAt: new Date().toISOString(),
      },
    };
  }

  const publish = (data: unknown) => lastValueFrom(producer.emit(ORDER_PLACED, data), { defaultValue: undefined });
  const shipmentCount = async () => (await db.select({ orderId: shipments.orderId }).from(shipments)).length;

  it('creates one shipment per order, and acknowledges a redelivered copy as a duplicate', async () => {
    const { app, createFor } = await worker();
    const service = app.get(ShipmentsService);
    // Both copies reach the database at the same time, as they can on two instances.
    let release!: () => void;
    const bothArrived = new Promise<void>((resolve) => (release = resolve));
    createFor.mockImplementation(async (event) => {
      if (createFor.mock.calls.length === 2) {
        release();
      }
      await bothArrived;
      return ShipmentsService.prototype.createFor.call(service, event);
    });
    const event = orderPlaced();

    await publish(event);
    await publish(event); // the outbox republishes a message whose confirmation it missed

    await eventually(async () => createFor.mock.calls.length === 2);
    const created = await Promise.all(createFor.mock.results.map((result) => result.value));
    expect(created.sort()).toEqual([false, true]); // one of them created the shipment
    expect(await shipmentCount()).toBe(1);
    expect(await takeDeadLetters()).toEqual([]);
  });

  it('dead-letters a message that breaks the contract, without retrying it', async () => {
    const { createFor } = await worker();

    await publish({ id: randomUUID(), payload: { orderId: 'not-a-uuid' } });

    const letter = await eventually(async () => (await takeDeadLetters()).at(0));
    expect(letter.body.data.payload).toEqual({ orderId: 'not-a-uuid' });
    expect(letter.headers).toMatchObject({ 'x-attempts': 1, 'x-error': expect.stringContaining('Invalid UUID') });
    expect(createFor).not.toHaveBeenCalled();
  });

  it('retries a failed event, and creates the shipment once it succeeds', async () => {
    const { createFor } = await worker();
    createFor.mockRejectedValueOnce(new Error('Connection terminated unexpectedly'));
    const event = orderPlaced();

    await publish(event);

    await eventually(async () => (await shipmentCount()) === 1);
    expect(createFor).toHaveBeenCalledTimes(2);
  });

  it('dead-letters an event that keeps failing, with its error, after its last attempt', async () => {
    const { createFor } = await worker();
    createFor.mockRejectedValue(new Error('Bug: column "items" does not exist'));
    const event = orderPlaced();

    await publish(event);

    const letter = await eventually(async () => (await takeDeadLetters()).at(0));
    expect(letter.body.data.id).toBe(event.id);
    expect(letter.headers).toMatchObject({ 'x-attempts': 5, 'x-error': 'Error: Bug: column "items" does not exist' });
    expect(createFor).toHaveBeenCalledTimes(5); // MAX_ATTEMPTS
  });

  it('delivers an event again when the worker handling it crashes before acknowledging it', async () => {
    const proxy = await brokerProxy();
    const crashing = await worker({ rabbitmqUrl: proxy.url, gracePeriod: 200 });
    crashing.createFor.mockReturnValue(new Promise(() => {})); // never finishes
    const event = orderPlaced();

    await publish(event);
    await eventually(async () => crashing.createFor.mock.calls.length === 1);
    const survivor = await worker();
    await proxy.close(); // the crashing worker's connection drops, with the event unacknowledged

    await eventually(async () => (await shipmentCount()) === 1);
    expect(survivor.createFor).toHaveBeenCalledTimes(1);
  });

  it('shares events between workers, each handled once', async () => {
    const first = await worker({ prefetchCount: 1 });
    const second = await worker({ prefetchCount: 1 });
    const events = Array.from({ length: 20 }, orderPlaced);

    await Promise.all(events.map(publish));

    await eventually(async () => (await shipmentCount()) === 20);
    expect(first.createFor.mock.calls.length).toBeGreaterThan(0);
    expect(second.createFor.mock.calls.length).toBeGreaterThan(0);
    expect(first.createFor.mock.calls.length + second.createFor.mock.calls.length).toBe(20);
  });

  it('finishes the event in flight when it shuts down', async () => {
    const stopping = await worker();
    const service = stopping.app.get(ShipmentsService);
    stopping.createFor.mockImplementation(async (event) => {
      await new Promise((resolve) => setTimeout(resolve, 1_000)); // a slow handler
      return ShipmentsService.prototype.createFor.call(service, event);
    });
    const event = orderPlaced();

    await publish(event);
    await eventually(async () => stopping.createFor.mock.calls.length === 1);
    await stopping.app.close(); // waits for the handler, which commits and acknowledges
    workers.splice(workers.indexOf(stopping.app), 1);

    const [shipment] = await db.select().from(shipments).where(eq(shipments.orderId, event.payload.orderId));
    expect(shipment).toBeDefined();
    const next = await worker();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(next.createFor).not.toHaveBeenCalled(); // nothing was requeued
  });

  it('requeues the event in flight when the grace period runs out', async () => {
    const stopping = await worker({ gracePeriod: 200 });
    stopping.createFor.mockReturnValue(new Promise(() => {})); // outlives the grace period
    const event = orderPlaced();

    await publish(event);
    await eventually(async () => stopping.createFor.mock.calls.length === 1);
    await stopping.app.close();
    workers.splice(workers.indexOf(stopping.app), 1);
    const next = await worker();

    await eventually(async () => (await shipmentCount()) === 1);
    expect(next.createFor).toHaveBeenCalledTimes(1);
  });
});
```

- **Pengujian crash** memblokir handler worker pertama sehingga event sedang diproses dan belum di-acknowledge, lalu memutus koneksinya. Broker menyerahkan event ke worker kedua, yang membuat pengiriman.
- **Pengujian shutdown** menutup worker saat sebuah event sedang diproses: di dalam grace period, handler selesai dan tidak ada pengiriman ulang; jika melampauinya, event beralih ke worker berikutnya.

Pengujian end-to-end menjalankan kedua layanan. Layanan orders menjangkau broker melalui proxy, sehingga pengujian dapat memutus RabbitMQ dari layanan tersebut saja:

```typescript
@@filename(apps/orders/test/orders.e2e-spec)
import { fileURLToPath } from 'node:url';
import { getDrizzleToken } from '@nestjs/drizzle';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import { Outbox, OutboxRelay } from '@nestjs/outbox';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { FULFILLMENT_EVENTS_QUEUE, fulfillmentEventsQueueOptions } from '@app/contracts';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { shipments } from '../../fulfillment/src/database/schema.js';
import {
  brokerProxy,
  eventually,
  fulfillmentDatabase,
  purgeQueues,
  rabbitmqUrl,
  startWorker,
} from '../../fulfillment/test/support.js';
import { AppModule, FULFILLMENT_EVENTS } from '../src/app.module.js';
import { orders } from '../src/database/schema.js';

const ordersDatabaseUrl = process.env.TEST_ORDERS_DATABASE_URL;

describe.skipIf(!rabbitmqUrl || !ordersDatabaseUrl)('Orders to fulfillment (e2e)', () => {
  const ordersDb = drizzle({ client: new Pool({ connectionString: ordersDatabaseUrl }) });
  let fulfillmentDb: Awaited<ReturnType<typeof fulfillmentDatabase>>;
  let proxy: Awaited<ReturnType<typeof brokerProxy>>;
  let app: NestNodeApplication;
  let worker: NestNodeApplication | undefined;

  beforeAll(async () => {
    await migrate(ordersDb, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    fulfillmentDb = await fulfillmentDatabase();
    await purgeQueues();
    await ordersDb.execute(sql`TRUNCATE orders`);
    await fulfillmentDb.execute(sql`TRUNCATE shipments`);
    // The orders service reaches the broker through a proxy the tests can cut.
    proxy = await brokerProxy();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(ordersDb) // the outbox's store runs on it too
      .overrideProvider(FULFILLMENT_EVENTS)
      .useValue(
        ClientProxyFactory.create({
          transport: Transport.RMQ,
          options: {
            urls: [proxy.url],
            queue: FULFILLMENT_EVENTS_QUEUE,
            queueOptions: fulfillmentEventsQueueOptions,
            persistent: true,
          },
        }),
      )
      .compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter(), { logger: process.env.TEST_LOGS ? undefined : false });
    await app.init();
    worker = await startWorker();
  });

  afterAll(async () => {
    await worker?.close();
    await app.close(); // closes the orders pool too
    await proxy.close();
    await fulfillmentDb.$client.end();
  });

  const placeOrder = () =>
    app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        customerEmail: 'ada@example.com',
        shippingAddress: '1 Analytical Way, London',
        items: [{ sku: 'KB-01', quantity: 2 }],
      },
    });
  const shipmentCount = async () => (await fulfillmentDb.select({ orderId: shipments.orderId }).from(shipments)).length;

  it('places an order, and the fulfillment service ships it', async () => {
    const placed = await placeOrder();
    expect(placed.statusCode).toBe(201);
    const { id } = placed.json<{ id: string }>();

    const shipment = await eventually(async () => {
      const res = await app.inject({ method: 'GET', url: `/orders/${id}/shipment` });
      return res.statusCode === 200 && res.json();
    });
    expect(shipment).toMatchObject({ orderId: id, status: 'preparing', items: [{ sku: 'KB-01', quantity: 2 }] });
  });

  it('publishes nothing when the order rolls back', async () => {
    const before = await shipmentCount();
    const outbox = app.get(Outbox);
    const add = outbox.add.bind(outbox);
    vi.spyOn(outbox, 'add').mockImplementationOnce(async (tx, messages) => {
      await add(tx, messages); // the message is written...
      throw new Error('Connection terminated unexpectedly'); // ...then the transaction fails
    });

    expect((await placeOrder()).statusCode).toBe(500);
    expect(await app.get(OutboxRelay).stats()).toMatchObject({ pending: 0 });

    // The next order goes out alone: the rolled-back one never existed.
    expect((await placeOrder()).statusCode).toBe(201);
    await eventually(async () => (await shipmentCount()) === before + 1);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(await shipmentCount()).toBe(before + 1);
    expect(await ordersDb.$count(orders)).toBe(before + 1);
  });

  it('accepts orders while the broker is down, and publishes them once it is back', async () => {
    const before = await shipmentCount();
    await proxy.close();

    const placed = await placeOrder();
    expect(placed.statusCode).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await shipmentCount()).toBe(before);
    expect(await app.get(OutboxRelay).stats()).toMatchObject({ pending: 1 });

    await proxy.open();
    await eventually(async () => (await shipmentCount()) === before + 1, 40_000);
    expect(await app.get(OutboxRelay).stats()).toMatchObject({ pending: 0, deadLetters: 0 });
  });

  it('answers 503 when the fulfillment service does not answer in time', async () => {
    const { id } = (await placeOrder()).json<{ id: string }>();
    await worker!.close();
    worker = undefined;

    const started = Date.now();
    const res = await app.inject({ method: 'GET', url: `/orders/${id}/shipment` });

    expect(res.statusCode).toBe(503);
    expect(Date.now() - started).toBeGreaterThanOrEqual(2_900); // the request's timeout
  });
});
```

Pengujian rollback membiarkan `outbox.add()` menulis event, lalu menggagalkan transaksi seperti yang terjadi saat koneksi database terputus: pesanan dan event-nya menghilang bersama-sama, dan hanya pesanan berikutnya yang dikirim. Pengujian gangguan layanan membuat pesanan saat broker tidak dapat dijangkau, memeriksa bahwa tidak ada yang dikirim selama event menunggu di outbox, dan memastikan pesanan dikirim begitu broker kembali aktif.

Buat database pengujian dan virtual host sekali, lalu jalankan kedua berkas:

```bash
$ docker exec shop-db psql -U postgres -c "CREATE DATABASE orders_test" -c "CREATE DATABASE fulfillment_test"
$ docker exec rabbitmq rabbitmqctl add_vhost test
$ docker exec rabbitmq rabbitmqctl set_permissions -p test guest ".*" ".*" ".*"
$ export TEST_RABBITMQ_URL=amqp://guest:guest@localhost:5672/test
$ export TEST_ORDERS_DATABASE_URL=postgres://postgres:shop@localhost:5432/orders_test
$ export TEST_FULFILLMENT_DATABASE_URL=postgres://postgres:shop@localhost:5432/fulfillment_test
$ npm run test:e2e

 Test Files  2 passed (2)
      Tests  12 passed (12)
```

Ganti operasi insert di `createFor()` dengan `SELECT` diikuti `INSERT`, dan pengujian pertama akan gagal: pengujian menahan kedua salinan event hingga keduanya tiba, seperti yang dijalankan oleh dua instance, dan insert kedua akan menabrak primary key. Hapus `@UseInterceptors(RmqAckInterceptor)`, dan pesan yang tidak valid tidak pernah masuk ke dead-letter queue: pesan tetap tidak di-acknowledge di worker hingga worker berhenti.

#### Daftar periksa produksi

[Daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) pada tutorial JWT berlaku untuk layanan orders. Untuk layanan dan broker:

- **Jalankan migrasi sebagai langkah rilis**, untuk setiap layanan terhadap database masing-masing, dan migrasi outbox dengan `npx @nestjs/outbox migrate` di database layanan orders: dengan `NODE_ENV=production`, store outbox tidak melakukan migrasi saat startup.
- **Jalankan RabbitMQ sebagai cluster tiga node.** Quorum queue mereplikasi pesannya ke mayoritas node dan tetap berjalan meskipun satu node mati. Berikan URL setiap node di `urls` kepada layanan agar terhubung ke node lain ketika satu node tidak tersedia.
- **Berikan setiap layanan pengguna broker sendiri.** Pengguna `guest` bawaan image memiliki kata sandi yang diketahui semua orang. Buat satu pengguna per layanan, dengan izin hanya pada antrean yang digunakannya, dan hubungkan dengan `amqps://` di lintas jaringan.
- **Pasang peringatan (alert) pada dead-letter queue.** Pesan di `fulfillment.events.dead` adalah pesanan tanpa pengiriman. Pasang peringatan pada panjangnya, baca header `x-error` dan `x-death`, lalu pindahkan kembali pesan setelah penyebabnya diperbaiki.
- **Pantau kedalaman antrean dan lag outbox.** `fulfillment.events` yang terus bertambah berarti worker tidak mampu mengejar beban: tambahkan instance. `lagMs` yang terus meningkat dari `OutboxRelay.stats()` berarti layanan orders tidak dapat memublikasikan (lihat [Jalankan beberapa instance](/reliability/outbox#menjalankan-beberapa-instance)).
- **Berikan versi pada kontrak.** Saat rolling deploy, versi lama dan baru dari kedua layanan saling bertukar pesan. Tambahkan field sebagai opsional, hapus hanya setelah tidak ada producer yang mengirimkannya, dan berikan topik baru untuk perubahan yang memutus kompatibilitas, seperti `order.placed.v2`.
- **Atur `gracePeriod` di bawah timeout shutdown platform**, dan jaga agar handler selesai jauh sebelum batas tersebut.
- **Berikan pasangan kunci Observe tersendiri untuk produksi**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di environment setiap layanan pada platform: `start:prod` tidak memuat `.env`. Dengan [NestJS Observe](/observability/overview) di kedua layanan, transport RabbitMQ membawa trace id di header setiap pesan, sehingga `GET /orders/:id/shipment` dan jawaban layanan fulfillment tampil sebagai satu trace (lihat [Distributed tracing](/observability/distributed-tracing#tcp-redis-nats-dan-transport-microservice-lainnya)).

#### Langkah berikutnya

- Tambahkan login, dan tampilkan kepada pelanggan hanya pesanan mereka sendiri: [Bangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt).
- Tangani stok dan pembayaran di layanan orders: [Bangun backend e-commerce](/tutorials/ecommerce-backend) dan [Terima pembayaran dengan webhook](/tutorials/payments-webhooks).
- Rutekan event ke beberapa layanan dengan exchange dan `wildcards`, atau atur opsi pesan dengan `RmqRecordBuilder`: [RabbitMQ](/microservices/rabbitmq).
- Tangani event secara in-process juga, dengan retry dan dead letter di database Anda sendiri: [Outbox](/reliability/outbox#tangani-orderplaced-di-dalam-proses).
- Validasi payload, lindungi handler, dan petakan error di microservice: [Pipes](/microservices/pipes), [Guards](/microservices/guards) dan [Exception filters](/microservices/exception-filters).
