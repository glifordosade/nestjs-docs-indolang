### Workflow yang tahan lama

`@nestjs/workflows` menjalankan proses yang memakan waktu berhari-hari, seperti memenuhi pesanan, sebagai satu method `async` yang langkah-langkahnya disimpan di database Anda dan bertahan melewati restart.

Beberapa proses bisnis memakan waktu berhari-hari dan melibatkan beberapa sistem. Di toko daring makanan dan perlengkapan kucing, memenuhi pesanan berarti:

1. Menagih kartu pelanggan melalui payment provider.
2. Memesan barang di gudang.
3. Menunggu hingga 3 hari untuk webhook `shipment.delivered` dari kurir.
4. Jika tidak pernah tiba, atau kurir mengembalikan paketnya, kembalikan dana tagihan dan lepaskan stok. Jika tiba, tunggu 7 hari dan minta ulasan kepada pelanggan.

Proses ini harus bertahan melewati deploy dan crash, menagih tepat satu kali, membatalkan pekerjaannya saat gagal, dan memberi tahu tim dukungan di mana posisi setiap pesanan. Dengan `@nestjs/workflows` Anda menulisnya sebagai satu method `async` pada class yang dapat diinjeksi. Setiap efek samping berjalan di dalam **langkah** yang dijurnalkan. Setelah restart, method berjalan kembali dari awal, dan langkah-langkah yang telah selesai mengembalikan hasil yang tercatat alih-alih dijalankan dua kali. Penantian dan sleep memarkir instance di database Anda sendiri, tempat proses mana pun di host mana pun dapat mengambilnya saat waktunya tiba. Tidak ada server workflow yang perlu dijalankan.

#### Workflow, queue, atau saga?

Nest sudah memiliki dua alat untuk pekerjaan yang dilakukan nanti, dan masing-masing tetap menjadi pilihan yang tepat untuk tugasnya:

- **[BullMQ](/application/queues#instalasi-bullmq)** menjalankan satu unit pekerjaan latar belakang pada satu waktu, seperti mengirim email atau melakukan transcode video, dengan batas konkurensi, batas laju (rate limit), prioritas, serta job yang tertunda atau berulang. Proses dengan satu tindakan tertunda ("batalkan pesanan jika tidak dibayar dalam satu jam") adalah job tertunda ditambah satu kolom status.
- **[CQRS saga](/recipes/cqrs#saga)** mengubah event menjadi command di dalam satu proses. Ini cocok untuk reaksi di mana kehilangan state yang sedang berjalan saat restart dapat diterima. Jika tidak dapat diterima, event yang sama dapat memulai dan memberi sinyal ke workflow: lihat [Dengan CQRS](/reliability/workflows#dengan-cqrs).
- **Workflow** cocok untuk proses dengan beberapa langkah yang menunggu berjam-jam atau berhari-hari untuk timer atau event eksternal, harus bertahan melewati restart dan deploy, dan harus membatalkan langkah-langkah yang telah selesai saat gagal atau dibatalkan. Workflow memiliki batas konkurensi, batas laju, prioritas, dan jadwal tersendiri, dan sebuah langkah tetap dapat menyerahkan pekerjaan berat ke queue BullMQ.

Sebuah instance workflow adalah satu baris di database aplikasi Anda, sehingga memulainya dapat menjadi bagian dari transaksi yang menyimpan pesanan: teruskan transaksi tersebut ke `start()` sebagai opsi `transaction`. Pesanan dan pemenuhannya di-commit bersama-sama atau tidak sama sekali. Job queue menulis melalui koneksinya sendiri (Redis, atau pool PostgreSQL milik BullMQ sendiri), sehingga menyimpan pesanan dan memasukkan job-nya ke antrean adalah dua penulisan terpisah, dan crash di antara keduanya akan menghilangkan salah satunya. Hal yang sama berlaku untuk sinyal: webhook dapat memperbarui pesanan dan membangunkan workflow-nya dalam satu transaksi.

Tutorial di bawah ini menunjukkan di mana queue dan saga tidak lagi memadai: kode yang berlanjut setelah penantian yang tahan lama ([Sleep selama seminggu, lalu minta ulasan](/reliability/workflows#tidur-selama-seminggu-lalu-minta-ulasan)), event yang berlomba dengan tenggat waktu ([Tunggu webhook pengiriman](/reliability/workflows#menunggu-webhook-pengiriman)), dan kompensasi yang bertahan melewati crash ([Biarkan dukungan pelanggan membatalkan pesanan](/reliability/workflows#membiarkan-dukungan-pelanggan-membatalkan-pesanan)).

#### Instalasi

Untuk memulai, instal dependensi yang diperlukan:

```bash
$ npm i --save @nestjs/workflows
```

Tutorial ini menyimpan workflow-nya di PostgreSQL, dengan store bawaan package tersebut, dan menggunakan Drizzle yang didaftarkan melalui [`@nestjs/drizzle`](/data/drizzle). [Simpan workflow di database Anda](/reliability/workflows#simpan-workflow-di-database-anda) juga menunjukkan store tersebut dengan TypeORM, serta store MySQL bawaan package. Pengujian di halaman ini menggunakan [PGlite](https://pglite.dev), sehingga tidak memerlukan server.

Pesanan berada di tabel milik aplikasi contoh sendiri, yaitu `orders`. Tutorial ini menggunakan pengganti in-memory untuk SDK penyedia pembayaran (`PaymentProviderClient`), tabel stok (`InventoryService`), dan penyedia email (`MailService`). Seperti sistem aslinya, mereka melakukan deduplikasi request berdasarkan idempotency key. Pesanan memiliki bentuk sebagai berikut:

```typescript
@@filename(orders/order)
export interface OrderItem {
  productId: string;
  quantity: number;
  /** Unit price in cents. */
  price: number;
}

/** How the carrier ships it. Express orders are fulfilled first. */
export type Shipping = 'standard' | 'express';

export type OrderStatus = 'placed' | 'delivered' | 'returned' | 'cancelled';

export interface Order {
  id: string;
  userId: string;
  items: OrderItem[];
  shipping: Shipping;
  /** In cents. */
  total: number;
  status: OrderStatus;
}

export class PlaceOrderDto {
  userId: string;
  items: OrderItem[];
  /** Default 'standard'. */
  shipping?: Shipping;
}

export interface FulfilmentResult {
  chargeId: string;
  trackingNumber: string;
}
```

##### Daftarkan module

Impor `WorkflowsModule` satu kali di root module, di samping [`DrizzleModule`](/data/drizzle), yang mendaftarkan database Drizzle yang diinjeksi oleh `@InjectDrizzle()`. Class workflow adalah provider biasa, sehingga diletakkan di `providers` di samping service yang diinjeksinya. Ini adalah module yang sudah selesai: workflow dan controller yang dicantumkannya ditulis pada bagian-bagian berikutnya, dan provider pertama adalah store PostgreSQL bawaan package, yang dijelaskan di [Simpan workflow di database Anda](/reliability/workflows#simpan-workflow-di-database-anda).

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { WorkflowsModule, WorkflowStorage } from '@nestjs/workflows';
import { fromDrizzle, PostgresWorkflowStore } from '@nestjs/workflows/postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Database } from './database/drizzle.js';
import * as schema from './database/schema.js';
import { InventoryService } from './inventory/inventory.service.js';
import { InvoiceBatchWorkflow } from './invoices/invoice-batch.workflow.js';
import { InvoicesController } from './invoices/invoices.controller.js';
import { InvoicesService } from './invoices/invoices.service.js';
import { MailService } from './mail/mail.service.js';
import { OrderFulfilmentWorkflow } from './orders/order-fulfilment.workflow.js';
import { OrdersController } from './orders/orders.controller.js';
import { OrdersService } from './orders/orders.service.js';
import { PaymentProviderClient } from './payments/payment-provider.client.js';
import { PaymentsService } from './payments/payments.service.js';
import { CarrierWebhookController } from './shipping/carrier-webhook.controller.js';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      // Drizzle on PostgreSQL: a pg pool on DATABASE_URL, closed after the worker handed its instances back
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL!, schema }),
    }),
    WorkflowsModule.forRoot({
      worker: {
        concurrency: 10, // instances this process executes at once
        leaseDuration: '30s', // how long a crashed process keeps its instances
        shutdownTimeout: '10s', // how long a deploy waits for running steps
      },
    }),
  ],
  controllers: [OrdersController, CarrierWebhookController, InvoicesController],
  providers: [
    {
      // Instances and journals in your database, in a schema of their own (nest_workflows)
      provide: PostgresWorkflowStore,
      inject: [getDrizzleToken(), WorkflowStorage],
      useFactory: (db: Database, workflowStorage: WorkflowStorage) =>
        new PostgresWorkflowStore({ executor: fromDrizzle(db) }, workflowStorage),
    },
    OrdersService,
    PaymentProviderClient,
    PaymentsService,
    InventoryService,
    MailService,
    InvoicesService,
    OrderFulfilmentWorkflow,
    InvoiceBatchWorkflow,
  ],
})
export class AppModule {}
```

> info **Petunjuk** Tutorial ini membaca `process.env` secara langsung agar tetap ringkas. Dalam sebuah aplikasi, muat environment melalui [`@nestjs/config`](/application/configuration) dengan schema validasi, sehingga `DATABASE_URL` yang hilang akan menghentikan aplikasi saat startup, lalu baca nilainya dari `ConfigService` di dalam factory.

Setiap opsi bersifat opsional: `WorkflowsModule.forRoot()` dapat langsung berfungsi sebagaimana adanya. Untuk membacanya dari `ConfigService`, gunakan `forRootAsync()` dengan factory, atau dengan class `useClass` yang mengimplementasikan `WorkflowsOptionsFactory` dan method `createWorkflowsOptions()` miliknya.

`worker` berjalan di dalam proses aplikasi Anda. Ia memeriksa instance yang jatuh tempo setiap detik, dan pemanggilan `start()` atau `signal()` lokal akan segera membangunkannya. Ia mengklaim instance yang jatuh tempo dengan mekanisme lease dan memperbarui lease tersebut setiap sepertiga dari `leaseDuration`. Jika proses mati, instance-nya dapat diklaim kembali setelah lease kedaluwarsa. Set `worker: false` pada proses yang hanya boleh memulai, mengirim signal, dan memeriksa workflow, seperti pod API. Secara default, sebuah step mendapatkan 3 kali percobaan, dengan backoff yang dimulai dari 1 detik dan berlipat ganda hingga 5 menit. Opsi `retry` di sini mengubah nilai default tersebut.

Di `main.ts`, aktifkan shutdown hook. Saat menerima `SIGTERM`, worker berhenti mengklaim, membatalkan `signal` dari step yang sedang berjalan, menunggu hingga `shutdownTimeout`, dan menyerahkan kembali instance yang dihentikannya ke store. Proses lain kemudian dapat langsung mengambilnya alih-alih menunggu lease berakhir.

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // On SIGTERM, stop claiming work and hand running instances back.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

##### Simpan workflow di database Anda

Instance workflow, jurnalnya, signal yang ditunggunya, dan signal yang dikirim semuanya berada di dalam sebuah **store**. Hingga Anda mendaftarkannya, module akan menyimpannya di memori: cukup baik untuk percobaan pertama, tetapi restart akan menghapus setiap pesanan yang sedang berjalan, dan dua proses tidak akan membagikannya.

> warning **Peringatan** Dengan `NODE_ENV=production` dan tanpa store yang terdaftar, startup akan gagal, kecuali Anda mengatur `allowInMemoryStorage: true`.

Pada PostgreSQL, daftarkan store bawaan package, yaitu `PostgresWorkflowStore` dari `@nestjs/workflows/postgres`. Ia menjalankan SQL-nya melalui database client yang sudah dimiliki aplikasi Anda, sehingga dapat ikut serta dalam transaksi Anda. Ini adalah provider biasa yang didaftarkan satu kali di root module, di samping `WorkflowsModule`: keduanya berlaku untuk seluruh aplikasi. Pada `AppModule` di atas, ia adalah provider pertama: sebuah factory yang menginjeksi database Drizzle dan registry `WorkflowStorage`, tempat store tersebut mendaftarkan dirinya.

`fromDrizzle(db)` adalah **executor** dari store tersebut: ia menjalankan pernyataan store melalui database Drizzle Anda, apa pun driver yang digunakannya, seperti `pg` atau PGlite. `fromPg(pool)`, `fromTypeOrm(dataSource)`, `fromPrisma(prisma)`, dan `fromKysely(db)` melakukan hal yang sama untuk pool node-postgres, TypeORM, Prisma, dan Kysely. Saat startup, module mencatat log `WorkflowStorage: PostgresWorkflowStore`.

**Schema.** Tidak ada yang perlu dibuat untuk workflow: tidak ada tabel, entity, atau model Prisma. Store menyimpan tabel-tabelnya dalam schema tersendiri, yaitu `nest_workflows` (opsi `schema` menentukan nama lain), serta membuat dan memigrasikannya sendiri. Pada MySQL yang tidak memiliki schema, semuanya berupa tabel di dalam database koneksi tersebut dengan nama schema sebagai awalan: `nest_workflows_instances` dan seterusnya.

| Tabel | Isi |
| --- | --- |
| `nest_workflows.instances` | Setiap instance workflow: input, status, output atau error, waktu jatuh tempo, dan lease-nya |
| `nest_workflows.journal` | Step, sleep, wait, dan kompensasi yang tercatat dari setiap instance beserta hasilnya |
| `nest_workflows.waits` | Signal yang ditunggu oleh instance yang ditangguhkan |
| `nest_workflows.signals` | Signal yang telah dikirim, hingga `purge()` menghapus signal yang tidak lagi dapat diambil oleh instance mana pun |
| `nest_workflows.schedules` | Jadwal beserta spesifikasi, state, dan waktu eksekusi berikutnya |
| `nest_workflows.rate_limits` | Jendela rate-limit untuk setiap workflow dan key |
| `nest_workflows.migrations` | Versi schema store yang telah diterapkan |

Semuanya adalah milik store: migrasi Anda tidak membuatnya, dan tabel Anda sendiri tidak akan bertabrakan dengannya.

**Migrasi.** Package ini menyertakan schema dalam bentuk migrasi berversi, dan store menerapkannya sendiri. Dengan opsi `migrate`, store menerapkan migrasi yang belum dimiliki schema saat startup, sebelum worker berjalan, dalam satu transaksi yang memegang advisory lock: dari beberapa proses yang dijalankan bersamaan, satu proses akan melakukan migrasi, dan proses lainnya tidak menemukan apa pun yang tersisa untuk dikerjakan. Nilai default `migrate` adalah `true`, kecuali saat `NODE_ENV=production`. Jadi di lingkungan development dan pengujian, store membuat schema-nya pada startup pertama, dan migrasi Anda hanya membuat tabel Anda sendiri, dalam hal ini `orders`.

Di produksi, terapkan migrasi sebelum versi baru aplikasi Anda dimulai, seperti saat Anda menerapkan migrasi sendiri, sehingga tidak ada proses yang mengubah schema saat sedang boot: di tengah rolling deploy, hal itu dapat mengunci tabel yang sibuk, dan pengguna database dengan hak akses minimum (least-privilege) juga tidak dapat melakukannya. Command line bawaan package melakukannya dari langkah deploy Anda, di samping `npx drizzle-kit migrate`. Ia membaca database dari `DATABASE_URL` atau dari `--url`, dan memerlukan `pg` yang sudah terinstal:

```bash
$ npx @nestjs/workflows status
Schema "nest_workflows" is at version 0; this version of @nestjs/workflows needs version 1.
$ npx @nestjs/workflows migrate
Migrated schema "nest_workflows" to version 1 (applied 1).
```

`status` keluar dengan kode 1 selama schema masih tertinggal, sehingga cocok dijadikan pemeriksaan untuk CI. Sebagai gantinya, untuk menerapkan migrasi dengan alat migrasi Anda sendiri, ambil SQL-nya dari `npx @nestjs/workflows sql`, atau dari `PostgresWorkflowStore.migrationSql()` di dalam kode: pernyataan dari setiap migrasi, satu per paragraf, beserta pencatatan yang merekam versinya. Jalankan semuanya dalam satu transaksi, seperti yang dilakukan migrator TypeORM dan Drizzle. Dengan TypeORM, itu adalah migrasi milik Anda sendiri, di samping migrasi yang dihasilkannya untuk entity Anda:

```typescript
@@filename(typeorm/migrations/1790801342207-WorkflowStore)
import { PostgresWorkflowStore } from '@nestjs/workflows/postgres';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class WorkflowStore1790801342207 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(PostgresWorkflowStore.migrationSql());
  }

  async down(): Promise<void> {
    throw new Error('The workflow store has no down migrations.');
  }
}
```

Dengan drizzle-kit, buat migrasi kustom, lalu isi file yang dibuat dengan SQL tersebut, dengan baris `--> statement-breakpoint` di antara pernyataan: migrator Drizzle kemudian akan menjalankannya satu per satu, yang dibutuhkan oleh PGlite. Di dalam kode, `migrationSql()` dengan `statementBreakpoints: true` mengembalikan hasil yang sama.

```bash
$ npx drizzle-kit generate --custom --name=workflows
$ npx @nestjs/workflows sql --statement-breakpoints > drizzle/20261103120000_workflows/migration.sql
```

Pada MySQL, `MySqlWorkflowStore.migrationStatements()` mengembalikan pernyataan satu per string, dan migrasi TypeORM menjalankannya satu per pemanggilan:

```typescript
@@filename(typeorm/mysql-migrations/1790801342207-WorkflowStore)
for (const statement of MySqlWorkflowStore.migrationStatements()) {
  await queryRunner.query(statement);
}
```

Dengan `migrate` dimatikan, store yang schema-nya tertinggal akan menggagalkan startup dengan `WorkflowSchemaError` yang menyebutkan ketiga cara tersebut, dan menggagalkan setiap pemanggilan dengan cara yang sama hingga schema diperbarui, yang akan terdeteksi tanpa perlu restart. Migrasi hanya menambahkan tabel, kolom, dan indeks, sehingga selama rolling deploy, versi sebelumnya dari aplikasi Anda tetap berjalan di atas schema yang sudah dimigrasi. Tidak ada down migration.

**Transaksi.** `start()` dan `signal()` menerima transaksi Anda sebagai opsi `transaction`: dengan Drizzle, yaitu `tx` yang diberikan oleh `db.transaction()` ke callback-nya, seperti yang ditunjukkan di [Mulai bersama pesanan](/reliability/workflows#mulai-bersama-pesanan). Store menjalankan pernyataannya pada transaksi tersebut, sehingga ikut di-commit atau di-rollback bersama penulisan Anda. Ia menolak objek database itu sendiri, yang pernyataannya akan di-commit sendiri, dengan `TypeError` yang menjelaskan apa yang harus diteruskan. Dengan executor lainnya, teruskan client node-postgres setelah `BEGIN` (bukan pool), `EntityManager` milik TypeORM dari `dataSource.transaction()`, client transaksi interaktif Prisma, atau transaksi Kysely.

**Isolasi.** Store ini mengandalkan READ COMMITTED, yaitu level isolasi default PostgreSQL: pernyataannya saling bersaing (race), dan di bawah level yang lebih ketat akan gagal dengan error serialisasi. Saat startup, ia memeriksa `default_transaction_isolation` database, dan akan gagal jika lebih ketat. `signal()` di dalam transaksi Anda juga memerlukan transaksi READ COMMITTED, atau wake-up-nya dapat melewatkan wait yang di-commit setelah snapshot transaksi: jika tidak, ia akan ditolak dengan `TypeError`.

**Dengan TypeORM.** `TypeOrmModule` menggantikan `DrizzleModule` di `AppModule`, dan store berjalan pada `DataSource` yang disediakannya melalui `fromTypeOrm()`:

```typescript
@@filename(typeorm/app.module)
{
  // Instances and journals in your database, in a schema of their own (nest_workflows)
  provide: PostgresWorkflowStore,
  inject: [DataSource, WorkflowStorage],
  useFactory: (dataSource: DataSource, workflowStorage: WorkflowStorage) =>
    new PostgresWorkflowStore({ executor: fromTypeOrm(dataSource) }, workflowStorage),
},
```

Di mana pun tutorial meneruskan `tx` Drizzle ke `start()` dan `signal()`, teruskan `EntityManager` yang diberikan oleh `dataSource.transaction()` ke callback-nya. Store menolak `dataSource.manager`, yang penulisannya akan di-commit sendiri. Ini adalah method `place()` milik order service dari [Mulai bersama pesanan](/reliability/workflows#mulai-bersama-pesanan) dengan TypeORM:

```typescript
@@filename(typeorm/orders.service)
return this.dataSource.transaction(async (manager) => {
  await manager.insert(OrderEntity, order);
  // Same transaction: the fulfilment exists if and only if the order does.
  const fulfilment = await this.workflowClient.start(OrderFulfilmentWorkflow, order, {
    id: fulfilmentId(order.id),
    transaction: manager,
  });
  return { ...order, fulfilment };
});
```

> info **Petunjuk** Dengan Prisma, teruskan client ke `fromPrisma()`, dan sebagai `transaction`, teruskan client transaksi yang diberikan oleh `prisma.$transaction()` ke callback-nya. Transaksi milik store sendiri menunggu hingga 10 detik untuk koneksi dan berjalan hingga satu menit, lebih lama dari nilai default Prisma: argumen kedua `fromPrisma()` mengubah hal tersebut melalui `maxWait` dan `timeout`. Jika aplikasi Anda mengirim signal secara beruntun (burst), berikan `maxWait` yang lebih lama juga pada transaksinya sendiri karena signal saling mengantre.

**Dengan MySQL.** Package ini juga memiliki store untuk MySQL 8.4 LTS dan 9.x, yaitu `MySqlWorkflowStore` dari `@nestjs/workflows/mysql`, dengan executor yang bernama sama. MariaDB belum didukung: store akan menolaknya saat startup. Provider-nya sama, dengan class dan executor store MySQL. Ini adalah `AppModule` dengan Drizzle pada pool mysql2, di mana `mode: 'default'` adalah pengaturan Drizzle untuk schema pada MySQL:

```typescript
@@filename(mysql/app.module)
import { fromDrizzle, MySqlWorkflowStore } from '@nestjs/workflows/mysql';
import { drizzle } from 'drizzle-orm/mysql2';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      // Drizzle on MySQL: a mysql2 pool on DATABASE_URL (mysql://...), whose path names the database
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL!, schema, mode: 'default' as const }),
    }),
    // ...
  ],
  providers: [
    {
      // Instances and journals in your database, in tables of their own (nest_workflows_*)
      provide: MySqlWorkflowStore,
      inject: [getDrizzleToken(), WorkflowStorage],
      useFactory: (db: Database, workflowStorage: WorkflowStorage) =>
        new MySqlWorkflowStore({ executor: fromDrizzle(db) }, workflowStorage),
    },
    // ...
  ],
})
export class AppModule {}
```

`fromMysql2(pool)`, `fromTypeOrm(dataSource)`, `fromPrisma(prisma)`, dan `fromKysely(db)` melakukan hal yang sama untuk pool mysql2, TypeORM, Prisma (melalui `@prisma/adapter-mariadb`), dan Kysely. `start()` dan `signal()` menerima objek transaksi yang sama seperti pada PostgreSQL, dan dengan mysql2, sebuah koneksi setelah `beginTransaction()`. Yang berbeda dari PostgreSQL:

- **Tabel.** MySQL tidak memiliki schema di dalam database, sehingga store menyimpan tabel-tabelnya di database koneksi, yaitu database yang dinamai oleh path URL, dan opsi `schema` adalah prefix dari nama-namanya: `nest_workflows_instances`, `nest_workflows_signals` dan seterusnya, di samping `nest_workflows_migrations` dan `nest_workflows_locks`, yang menyimpan versi dan lock-nya.
- **Key terbatas.** Id, nama, dan key adalah kolom terindeks dengan panjang terbatas. Id instance, nama workflow atau signal, `key` dan `id` milik signal, serta key concurrency atau rate-limit menampung 255 karakter, id schedule 230, dan nama step, sleep, atau wait 512. `start()` dan `signal()` menolak nilai yang lebih panjang dengan `RangeError` sebelum apa pun ditulis. Key tetap dibandingkan secara persis, seperti pada PostgreSQL.
- **Transaksi Anda.** `start()` dan `signal()` dengan opsi `transaction` bekerja pada REPEATABLE READ, default MySQL, dan pada READ COMMITTED: mekanisme wake-up membaca wait dengan locking read, yang juga melihat yang telah di-commit setelah snapshot transaksi Anda. Hindari SERIALIZABLE, di mana MySQL mengubah pembacaan biasa menjadi locking read: `start()` dalam transaksi seperti itu akan menahan setiap signal hingga transaksi berakhir.
- **Deadlock.** MySQL memutus deadlock dengan melakukan rollback pada salah satu transaksi, dengan error 1213 (`ER_LOCK_DEADLOCK`). Store menjalankan ulang transaksinya sendiri. Di transaksi Anda, rollback juga membatalkan penulisan Anda, sehingga error sampai ke kode Anda: jalankan ulang transaksi tersebut. Transaksi yang menulis pesanan lalu mengirim signal, sementara transaksi lain mengirim signal lalu menulis pesanan yang sama, akan mengalami deadlock dengan cara itu.
- **Migrasi.** MySQL melakukan commit pada setiap pernyataan DDL secara terpisah, sehingga migrasi tidak dapat berjalan dalam satu transaksi. Store dan `npx @nestjs/workflows migrate` menerapkannya satu pernyataan dalam satu waktu, di bawah sebuah lock (`GET_LOCK()`), sehingga proses yang dimulai bersamaan tetap melakukan migrasi sekali, dan eksekusi yang berhenti di tengah jalan akan dilanjutkan di tempat ia berhenti. Baris perintah menerima URL `mysql://` dan memerlukan `mysql2`, serta `npx @nestjs/workflows sql --dialect mysql` mencetak SQL-nya. Dengan tool Anda sendiri, terapkan pernyataan secara berurutan, masing-masing sekali, satu per pemanggilan, seperti yang dilakukan migrasi TypeORM di atas: untuk drizzle-kit, yang migrator MySQL-nya mengirim satu pernyataan per breakpoint, tambahkan `--statement-breakpoints`.

Untuk database lain, tulis store Anda sendiri: [Kontrak store](/reliability/workflows#kontrak-store) menjelaskan apa yang harus dilakukannya.

#### Tulis workflow

Setiap efek samping memerlukan idempotency key. Sebuah step berjalan **setidaknya sekali**: jika proses mati setelah provider pembayaran menagih kartu tetapi sebelum hasilnya sampai ke journal, step akan berjalan lagi. Engine memberikan setiap step sebuah `idempotencyKey` yang tetap sama di seluruh percobaan dan proses (`<instance id>:<step name>`). Teruskan ke sistem yang Anda panggil, dan efeknya terjadi sekali:

```typescript
@@filename(payments/payments.service)
import { Injectable } from '@nestjs/common';
import { NonRetryableStepError } from '@nestjs/workflows';
import type { Order } from '../orders/order.js';
import { PaymentProviderClient } from './payment-provider.client.js';

export interface Charge {
  chargeId: string;
  amount: number;
}

@Injectable()
export class PaymentsService {
  constructor(private readonly paymentProviderClient: PaymentProviderClient) {}

  async charge(order: Order, idempotencyKey: string): Promise<Charge> {
    // The payment provider answers a repeated Idempotency-Key with the first response,
    // so a retried step never charges the card twice.
    const charge = await this.paymentProviderClient.createCharge(
      { amount: order.total, currency: 'USD', reference: order.id },
      { idempotencyKey },
    );
    if (charge.status === 'declined') {
      // Retrying won't help. Fail the step now.
      throw new NonRetryableStepError(`The payment provider declined the card for order ${order.id}.`);
    }
    return { chargeId: charge.id, amount: charge.amount };
  }

  async refund(chargeId: string, idempotencyKey: string): Promise<void> {
    await this.paymentProviderClient.createRefund({ chargeId }, { idempotencyKey });
  }
}
```

`InventoryService.reserve()` mengikuti ide yang sama tanpa API eksternal: ia menggunakan key sebagai primary key reservasi, sehingga retry akan menemukan reservasi yang sudah dibuatnya. Ia melempar `NonRetryableStepError` ketika sebuah produk habis. `MailService` meneruskan key tersebut ke provider email sebagai message id.

Sekarang workflow-nya. Beri decorator `@Workflow()` pada sebuah class, beri nama, dan implementasikan `run()`:

```typescript
@@filename(orders/order-fulfilment.workflow)
import { Workflow, type WorkflowContext, type WorkflowRunner } from '@nestjs/workflows';
import { InventoryService } from '../inventory/inventory.service.js';
import { MailService } from '../mail/mail.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { shipmentDelivered } from '../shipping/carrier-event.js';
import type { FulfilmentResult, Order } from './order.js';

/** One fulfilment per order: the order id is the workflow instance id. */
export const fulfilmentId = (orderId: string) => `order-${orderId}`;

@Workflow('order-fulfilment')
export class OrderFulfilmentWorkflow implements WorkflowRunner<Order, FulfilmentResult> {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly inventoryService: InventoryService,
    private readonly mailService: MailService,
  ) {}

  async run(ctx: WorkflowContext, order: Order): Promise<FulfilmentResult> {
    const charge = await ctx.step(
      'charge-payment',
      ({ idempotencyKey }) => this.paymentsService.charge(order, idempotencyKey),
      {
        retry: { attempts: 5, backoff: { delay: '2s' } },
        compensate: (charge, { idempotencyKey }) => this.paymentsService.refund(charge.chargeId, idempotencyKey),
      },
    );

    await ctx.step(
      'reserve-stock',
      ({ idempotencyKey }) => this.inventoryService.reserve(order.items, idempotencyKey),
      { compensate: ({ reservationId }) => this.inventoryService.release(reservationId) },
    );

    // ...the delivery wait and the review request continue here
  }
}
```

`ctx.step()` menjalankan fungsi tersebut sekali dan menulis hasilnya ke journal. Setiap kali instance berjalan lagi (setelah wait, sleep, atau crash), `run()` dimulai dari atas dan `charge-payment` mengembalikan tagihan yang tercatat di journal tanpa memanggil provider pembayaran. Hasilnya harus dapat di-serialize ke JSON, dan dikembalikan dalam bentuk JSON, pada eksekusi pertama juga: sebuah `Date` menjadi string. Tipe kembaliannya menyatakannya (`Journaled<Charge>`), sehingga TypeScript menandai kode yang memperlakukan nilai journal sebagai objek live.

- **`retry`**: `attempts` menghitung percobaan pertama juga, dan `backoff` menetapkan waktu tunggu sebelum setiap retry: `delay`, `factor` pertumbuhan, batas `maxDelay`, dan `jitter` opsional. Sebuah angka adalah bentuk singkat untuk attempts, dan `false` berarti satu percobaan saja. Percobaan yang gagal memarkir instance hingga backoff berlalu, sehingga retry juga bertahan melewati restart. `NonRetryableStepError`, seperti kartu yang ditolak, langsung menggagalkan step.
- **`compensate`**: didaftarkan saat step selesai. Jika workflow kemudian gagal atau dibatalkan, kompensasi dari step yang sudah selesai berjalan dalam urutan terbalik. Masing-masing dicatat di journal dan di-retry seperti sebuah step, dengan idempotency key-nya sendiri. Jika `reserve-stock` gagal karena suatu item habis, tagihan dikembalikan. [Tidur selama seminggu, lalu minta ulasan](/reliability/workflows#tidur-selama-seminggu-lalu-minta-ulasan) menunjukkan cara mengakhiri ini setelah pesanan terkirim.

Step juga dapat berjalan secara paralel. Untuk mereservasi setiap item secara terpisah, mulai satu step per item dan tunggu semuanya bersama-sama. Setiap step memiliki namanya sendiri, dengan indeks item di dalamnya, sehingga memiliki idempotency key dan kompensasinya sendiri:

```typescript
@@filename(orders/order-fulfilment.workflow)
// One step per item, all at once: each reserves its item under its own key, and
// releases it if the order is undone.
await Promise.all(
  order.items.map((item, i) =>
    ctx.step(
      `reserve-item-${i}`,
      ({ idempotencyKey }) => this.inventoryService.reserve([item], idempotencyKey),
      { compensate: ({ reservationId }) => this.inventoryService.release(reservationId) },
    ),
  ),
);
```

Jika satu item habis, step-nya gagal, yang lain selesai, dan kompensasi dari yang telah selesai berjalan: reservasi dilepaskan, lalu tagihan dikembalikan. Kompensasi berjalan dalam urutan terbalik dari pemanggilan `ctx.step()`, mana pun step yang selesai lebih dulu. Sisa tutorial ini mempertahankan satu step `reserve-stock`.

Class tersebut adalah singleton yang dibagikan oleh setiap pesanan yang berjalan, dan constructor injection bekerja seperti biasa. Simpan state per pesanan dalam variabel lokal, jangan pernah di `this`.

#### Mulai workflow

##### Mulai bersama pesanan

Pesanan dan pemenuhannya (fulfilment) saling terkait: pesanan yang tidak ada yang memenuhinya sama buruknya dengan pemenuhan yang menagih pesanan yang tidak pernah disimpan. Jadi `OrdersService` menyimpan pesanan dan memulai workflow dalam satu transaksi Drizzle. `WorkflowClient` memulai instance; teruskan `tx` milik transaksi kepadanya:

```typescript
@@filename(orders/orders.service)
import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { WorkflowClient } from '@nestjs/workflows';
import { eq } from 'drizzle-orm';
import type { Database } from '../database/drizzle.js';
import { orders } from '../database/schema.js';
import { fulfilmentId, OrderFulfilmentWorkflow } from './order-fulfilment.workflow.js';
import type { Order, PlaceOrderDto } from './order.js';

@Injectable()
export class OrdersService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly workflowClient: WorkflowClient,
  ) {}

  async place(dto: PlaceOrderDto) {
    const total = dto.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const order: Order = {
      id: randomUUID().slice(0, 8),
      userId: dto.userId,
      items: dto.items,
      shipping: dto.shipping ?? 'standard',
      total,
      status: 'placed',
    };

    return this.db.transaction(async (tx) => {
      await tx.insert(orders).values(order);
      // Same transaction: the fulfilment exists if and only if the order does.
      const fulfilment = await this.workflowClient.start(OrderFulfilmentWorkflow, order, {
        id: fulfilmentId(order.id),
        transaction: tx,
      });
      return { ...order, fulfilment };
    });
  }

  async findOne(id: string): Promise<Order> {
    const [order] = await this.db.select().from(orders).where(eq(orders.id, id));
    if (!order) {
      throw new NotFoundException(`Order ${id} not found.`);
    }
    return order;
  }

  // ...markDelivered() is added in the next section
}
```

Dengan `transaction`, store membuat instance melalui transaksi yang diberikan ORM Anda ke callback, sehingga ia di-commit bersama pesanan, atau di-rollback bersamanya jika ada sesuatu di bagian selanjutnya dari callback yang gagal. Worker hanya pernah melihat instance yang sudah di-commit: ia mengambil instance ini pada poll berikutnya setelah commit. Teruskan transaksinya, bukan database-nya, yang ditolak oleh store: `start()` tanpa opsi tersebut menulis secara terpisah, yang merupakan dual write yang dihapus oleh opsi ini. Dengan TypeORM, teruskan `EntityManager` milik transaksi, dan dengan Prisma, client transaksi, seperti yang ditunjukkan pada [Simpan workflow di database Anda](/reliability/workflows#simpan-workflow-di-database-anda).

Id instance berasal dari id pesanan, yang membuat `start()` bersifat idempoten. Memulai id yang sama dengan input yang sama mengembalikan instance yang ada dengan `created: false`, dan input yang berbeda melempar `WorkflowIdConflictError`. Job rekonsiliasi dapat memanggilnya lagi untuk sebuah pesanan tanpa menagih dua kali.

##### Laporkan statusnya

Controller menempatkan pesanan dan melaporkan di mana status pemenuhannya berada:

```typescript
@@filename(orders/orders.controller)
import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { WorkflowClient } from '@nestjs/workflows';
import { fulfilmentId } from './order-fulfilment.workflow.js';
import { PlaceOrderDto } from './order.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly workflowClient: WorkflowClient,
  ) {}

  @Post()
  place(@Body() dto: PlaceOrderDto) {
    return this.ordersService.place(dto);
  }

  @Get(':id/fulfilment')
  async fulfilment(@Param('id') id: string) {
    const instance = await this.workflowClient.getStatus(fulfilmentId(id), { journal: true });
    if (!instance) {
      throw new NotFoundException(`Order ${id} not found.`);
    }
    return {
      status: instance.status,
      stage: instance.customStatus,
      waitingFor: instance.waits.map((wait) => wait.signal),
      wakeAt: instance.wakeAt === null ? null : new Date(instance.wakeAt).toISOString(),
      steps: Object.fromEntries(instance.journal.map((entry) => [entry.name, entry.status])),
      error: instance.error?.message ?? null,
    };
  }

  // ...cancel() is added for customer support, below
}
```

`getStatus()` mengembalikan instance: `status`, `wakeAt`, signal yang ditunggu (`waits`), `error` atau `output`-nya, dan, dengan opsi `journal`, setiap step. Status-status tersebut adalah `pending`, `running`, `suspended`, `compensating`, `completed`, `failed`, `cancelled`, dan `compensation_failed`; [Arti setiap status](/reliability/workflows#arti-setiap-status) menjelaskan arti masing-masing dan apa yang harus dilakukan terhadapnya. Endpoint memetakan instance ke tampilan kecil. Jangan kembalikan instance mentah ke pelanggan, karena mencakup detail input dan lease.

`stage` berasal dari workflow. `ctx.setStatus()` menetapkan **status kustom** instance, sebuah nilai JSON hingga 16 KiB yang dikembalikan `getStatus()` dan `list()` sebagai `customStatus`: di sini, sebuah kata untuk posisi pesanan saat ini. Tetapkan di `run()` seiring pesanan berlanjut, dan menjadi `delivered` setelah kurir mengirimkannya (dalam [Tidur selama seminggu, lalu minta ulasan](/reliability/workflows#tidur-selama-seminggu-lalu-minta-ulasan)):

```typescript
@@filename(orders/order-fulfilment.workflow)
const charge = await ctx.step(
  'charge-payment',
  // ...the charge, as above
);
ctx.setStatus('paid');

await ctx.step(
  'reserve-stock',
  // ...the reservation, as above
);
ctx.setStatus('awaiting-delivery');
```

Status tersebut tidak dicatat di journal. Setiap eksekusi memutar ulang `run()`, dan bersamanya pemanggilan `setStatus()`, sehingga setiap eksekusi menetapkan status kembali saat melewatinya, dan status yang ditetapkan dalam loop tidak memperbesar journal. Workflow tidak pernah membacanya kembali, sehingga tidak ada keputusannya yang bergantung padanya. Status ini ditulis bersama penulisan instance berikutnya: ketika step berikutnya dimulai, ketika instance diparkir, atau ketika berakhir. Jadi endpoint menampilkan `paid` sementara `reserve-stock` menunggu retry, dan `awaiting-delivery` setelah instance diparkir untuk kurir. Status yang tidak lagi diubah oleh workflow tetap bertahan, seperti `awaiting-delivery` pada pesanan yang dibatalkan: `status` memberi tahu apa yang terjadi. Nilai yang bukan JSON, atau berukuran lebih dari 16 KiB sebagai JSON, menggagalkan instance dengan `TypeError`, dan `undefined` menghapus status tersebut. Setiap perubahan yang ditulis dipancarkan sebagai event `custom-status`.

#### Menunggu signal dan timer

##### Menunggu webhook pengiriman

Selanjutnya, workflow menunggu kurir. Webhook dan workflow berbagi sebuah signal: sebuah nama dan tipe dari payload-nya, yang didefinisikan sekali, sehingga tidak ada pihak yang bisa salah mengeja nama atau mengirim bentuk data yang salah:

```typescript
@@filename(shipping/carrier-event)
import { WorkflowSignal } from '@nestjs/workflows';

/** The body the carrier POSTs to our webhook. */
export interface CarrierEvent {
  type: 'shipment.in_transit' | 'shipment.delivered' | 'shipment.returned';
  /** The store's order id. */
  reference: string;
  trackingNumber: string;
  occurredAt: string;
}

/** Sent by the webhook, awaited by the fulfilment workflow. The order id is its key. */
export const shipmentDelivered = new WorkflowSignal<CarrierEvent>('shipment.delivered');
```

Tambahkan ini ke `run()`, setelah `reserve-stock`:

```typescript
@@filename(orders/order-fulfilment.workflow)
const delivery = await ctx.waitForSignal('await-delivery', shipmentDelivered, {
  key: order.id,
  timeout: '3d',
});
if (!delivery) {
  ctx.fail(`Order ${order.id} was not delivered within 3 days.`);
}
```

`waitForSignal()` mencatat penantian dan memarkir instance: statusnya menjadi `suspended` dan `wakeAt` adalah tenggat waktunya. Tidak ada memori, timer, atau worker yang ditahan selama 3 hari tersebut. Fungsi ini resolve dengan payload signal, bertipe `CarrierEvent`, atau dengan `null` setelah timeout terlewati. `ctx.fail()` kemudian menggagalkan instance, dan kompensasi dijalankan secara terbalik: stok dilepas, lalu pembayaran dikembalikan. Opsi `match` memfilter signal lebih lanjut berdasarkan payload, seperti `match: (event) => event.trackingNumber !== ''`; fungsi ini dijalankan ulang pada setiap replay, sehingga harus berupa pure function dari payload.

Webhook menandai pesanan sebagai terkirim dan mengirim signal. Keduanya terjadi dalam method `OrdersService.markDelivered()` baru, dalam satu transaksi, sehingga status pesanan dan signal di-commit bersamaan. Tambahkan method tersebut beserta impor signal-nya:

```typescript
@@filename(orders/orders.service)
import { shipmentDelivered, type CarrierEvent } from '../shipping/carrier-event.js';

async markDelivered(event: CarrierEvent): Promise<void> {
  await this.db.transaction(async (tx) => {
    const updated = await tx
      .update(orders)
      .set({ status: 'delivered' })
      .where(eq(orders.id, event.reference))
      .returning({ id: orders.id });
    if (updated.length === 0) {
      throw new NotFoundException(`Order ${event.reference} not found.`);
    }
    // The order's new status and the signal commit together.
    await this.workflowClient.signal(shipmentDelivered, event, { key: event.reference, transaction: tx });
  });
}
```

Controller memverifikasi callback dan meneruskannya:

```typescript
@@filename(shipping/carrier-webhook.controller)
import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { OrdersService } from '../orders/orders.service.js';
import type { CarrierEvent } from './carrier-event.js';

@Controller('webhooks/carrier')
export class CarrierWebhookController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @HttpCode(200)
  async handle(@Body() event: CarrierEvent) {
    // Verify the carrier's signature header before trusting the body.
    if (event.type === 'shipment.delivered') {
      await this.ordersService.markDelivered(event);
    }
    return { received: true };
  }
}
```

`signal()` menyimpan signal dengan `key` korelasi dan membangunkan instance yang menunggu signal dan key tersebut. Key harus cocok persis, sehingga id pesanan mencegah pengiriman satu pesanan membangunkan pesanan lain, dan penantian tanpa key hanya menerima signal yang dikirim tanpa key. Signal bersifat tahan lama (durable). Webhook yang tiba sebelum workflow mencapai penantian tetap dihitung, dan setiap signal dikonsumsi paling banyak sekali per instance, sehingga percobaan ulang (retry) dari kurir tidak berbahaya. Percobaan ulang tetap menyimpan satu signal masing-masing, kecuali Anda meneruskan `id`, seperti nomor pelacakan (tracking number): signal dengan nama dan `id` yang sama disimpan sekali, dan pengulangan mengembalikan `signalId` dari yang pertama dengan `created: false`. Pengiriman yang tercatat setelah tenggat waktu kalah dari timeout, meskipun tidak ada worker yang berjalan saat tenggat waktu terlewati.

Controller menjawab `200` hanya setelah transaksi di-commit. Pengiriman untuk pesanan yang tidak dikenal oleh store akan di-rollback dengan `404`, tanpa meninggalkan signal, dan jika basis data gagal, kurir mendapatkan error dan mengirim ulang webhook. Signal yang dikirim dalam satu transaksi mengantre satu sama lain sampai transaksi berakhir, jadi buat transaksi tersebut singkat. Di PostgreSQL, transaksi harus menggunakan isolasi default READ COMMITTED; store menolak isolasi yang lebih ketat, yang dapat melewatkan penantian yang didaftarkan saat transaksi berjalan. Di MySQL, default REPEATABLE READ juga berfungsi.

##### Menunggu mana pun yang datang lebih dulu

Kurir tidak selalu berhasil mengirim. Ketika gagal, kurir membawa paket kembali ke gudang dan melaporkan `shipment.returned`. Deklarasikan signal kedua, di sebelah signal pertama:

```typescript
@@filename(shipping/carrier-event)
/** Sent by the webhook when the carrier brings the parcel back to the warehouse. The order id is its key. */
export const shipmentReturned = new WorkflowSignal<CarrierEvent>('shipment.returned');
```

Webhook mengirimkannya sama seperti mengirim pengiriman. Method `OrdersService.markReturned()` baru menetapkan status pesanan menjadi `returned` dan mengirim signal, dalam satu transaksi, seperti `markDelivered()`:

```typescript
@@filename(shipping/carrier-webhook.controller)
if (event.type === 'shipment.returned') {
  await this.ordersService.markReturned(event);
}
```

Workflow sekarang menunggu pengiriman, pengembalian, atau 3 hari, mana pun yang datang lebih dulu. Ganti pemanggilan `waitForSignal()` dengan `ctx.waitForAny()`:

```typescript
@@filename(orders/order-fulfilment.workflow)
const outcome = await ctx.waitForAny('await-delivery', {
  delivered: ctx.signalWait(shipmentDelivered, { key: order.id }),
  returned: ctx.signalWait(shipmentReturned, { key: order.id }),
  timedOut: ctx.timer('3d'),
});
if (outcome.key === 'returned') {
  ctx.fail(`The carrier returned order ${order.id} to the warehouse.`);
}
if (outcome.key === 'timedOut') {
  ctx.fail(`Order ${order.id} was not delivered within 3 days.`);
}
const delivery = outcome.value;
```

`ctx.signalWait()` dan `ctx.timer()` hanya mendeskripsikan kondisi, dan `waitForAny()` menunggu semuanya secara bersamaan. Fungsi ini memarkir instance sekali, dengan setiap signal yang ditunggunya dan tenggat waktu paling awal, lalu resolve dengan `key` dari kondisi yang terjadi lebih dulu dan `value`-nya: payload signal, atau `null` untuk timer. Memeriksa `key` mempersempit tipe `value`, sehingga setelah kedua pemeriksaan tersebut `delivery` adalah `CarrierEvent`. Paket yang dikembalikan menggagalkan instance, dan kompensasi melepas stok yang sudah kembali ke gudang serta mengembalikan pembayaran. Endpoint status menampilkan kedua signal pada `waitingFor` selama instance menunggu.

Hasilnya dicatat dalam jurnal sebagai satu entri di bawah nama penantian, sehingga setiap eksekusi berikutnya mendapatkan pemenang yang sama. Ketika beberapa kondisi siap sekaligus, signal yang tercatat lebih dulu yang menang, kondisi mana pun yang cocok. Signal yang dikirim setelah tenggat waktu timer tidak dihitung, sama seperti `timeout` pada `waitForSignal()`, dan timer dihitung sejak penantian pertama kali dicapai. Hanya signal pemenang yang diambil: pengembalian yang dilaporkan setelah pengiriman akan tetap ada untuk penantian berikutnya pada instance yang sama. Untuk menunggu semua signal sekaligus, gunakan `Promise.all()` pada beberapa pemanggilan `waitForSignal()`: masing-masing dicatat dalam jurnal sendiri, dan instance diparkir sekali untuk semuanya. Sebuah child workflow juga bisa menjadi kondisi, seperti yang ditunjukkan oleh [Memulai child workflow](/reliability/workflows#memulai-child-workflow).

##### Tidur selama seminggu, lalu minta ulasan

Selesaikan `run()` dengan titik yang tidak bisa dikembalikan (point of no return), sebuah timer tahan lama (durable), dan langkah terakhir:

```typescript
@@filename(orders/order-fulfilment.workflow)
// Point of no return: the parcel arrived, so nothing from here on refunds
// the charge or releases the stock, not a failure and not a cancel.
ctx.commit('delivered');
ctx.setStatus('delivered');

await ctx.sleep('before-review-request', '7d');
await ctx.step('send-review-request', ({ idempotencyKey }) =>
  this.mailService.sendReviewRequest(order, idempotencyKey),
);

return { chargeId: charge.chargeId, trackingNumber: delivery.trackingNumber };
```

`ctx.sleep()` menyimpan waktu bangun dan memarkir instance, seperti penantian. Setelah 7 hari, worker mana pun melanjutkannya: tidak pernah lebih awal, dan biasanya dalam satu interval polling dari tenggat waktu. Saat dilanjutkan, `run()` melakukan replay dari atas: `charge-payment` dan `await-delivery` mengembalikan nilai yang tercatat di jurnal, sehingga `charge` dan `delivery` tetap berada dalam scope seminggu kemudian. Pekerjaan tertunda (delayed job) tidak bisa memberi Anda kelanjutan seperti itu. Untuk tidur hingga titik waktu tertentu, teruskan objek dengan `until`, berupa `Date` atau epoch milidetik, yang dihitung dari nilai yang tercatat di jurnal seperti `ctx.now()`.

`ctx.commit()` menandai titik yang tidak bisa dikembalikan. Setelah paket terkirim, mengembalikan pembayaran adalah tindakan yang salah, apa pun yang terjadi selanjutnya. `commit()` membuang kompensasi yang telah didaftarkan sejauh ini. Jika email ulasan kemudian gagal secara permanen, instance berakhir sebagai `failed` dengan error langkah tersebut, dan tidak ada yang dikembalikan atau dilepas. Pembatalan setelah titik ini juga tidak membatalkan apa pun. Hanya langkah setelah `commit()` yang mendaftarkan kompensasi yang masih dapat dijalankan. Titik commit dicatat dalam jurnal di bawah namanya, sehingga di-replay seperti sebuah langkah, dan endpoint status mencantumkannya sebagai `delivered`.

##### Memberikan timeout pada seluruh workflow

`timeout` pada penantian membatasi satu penantian, dan `timeout` pada langkah membatasi satu percobaan. Untuk membatasi seluruh instance, berikan run timeout pada workflow:

```typescript
@Workflow('order-fulfilment', { timeout: '30d' })
```

Tenggat waktunya adalah waktu mulai instance ditambah timeout, yang disimpan bersama instance sebagai `deadline`, sehingga tetap berlaku melewati restart dan deploy, dan instance yang diparkir akan bangun untuk itu meskipun waktu tidur atau penantiannya berakhir lebih lambat. Setelah tenggat waktu terlewati, instance berhenti pada pemanggilan `ctx` berikutnya (langkah yang sedang berjalan diselesaikan terlebih dahulu), kompensasinya dijalankan, dan instance berakhir sebagai `failed` dengan `WorkflowTimeoutError`. Kompensasi tidak dibatasi oleh tenggat waktu. Di sini penantian menyerah setelah 3 hari dan tidur memakan waktu 7 hari, jadi 30 hari adalah jaring pengaman. `start()` juga menerima opsi `timeout`, yang menimpa timeout decorator untuk instance tersebut.

#### Membatalkan dan mengoperasikan workflow

##### Membiarkan dukungan pelanggan membatalkan pesanan

Tambahkan route `cancel()` ke `OrdersController`, dan tambahkan `ConflictException` serta `HttpCode` ke impor `@nestjs/common`-nya. `OrdersService.markCancelled()` menetapkan status pesanan:

```typescript
@@filename(orders/orders.controller)
// Customer support only: protect it with your staff guard.
@Post(':id/cancel')
@HttpCode(202)
async cancel(@Param('id') id: string, @Body('reason') reason: string) {
  const order = await this.ordersService.findOne(id);
  if (order.status === 'delivered') {
    throw new ConflictException(`Order ${id} was delivered. Start a return instead.`);
  }
  // accepted is false if the fulfilment already ended or was already cancelled.
  const { accepted } = await this.workflowClient.cancel(fulfilmentId(id), reason);
  if (accepted) {
    await this.ordersService.markCancelled(id);
  }
  return { accepted };
}
```

`cancel()` menyetel sebuah flag. Instance yang diparkir langsung bangun. Instance yang sedang berjalan membiarkan langkah saat ini selesai dan berhenti pada pemanggilan `ctx` berikutnya. (Instance yang sedang berjalan di proses lain menyadari flag tersebut pada pembaruan lease berikutnya, dalam sepertiga dari `leaseDuration`.) Bagaimanapun caranya, kompensasi dari langkah-langkah yang telah selesai dijalankan secara terbalik, dan instance berakhir sebagai `cancelled` dengan alasan sebagai pesan error-nya. `cancel()` mengembalikan instance dengan flag `accepted`. Nilainya `false` ketika instance sudah selesai atau gagal, ketika sudah sedang mengompensasi kegagalan, atau ketika pembatalan atau penghentian sudah diminta. Pembatalan kedua tidak mengubah apa pun, dan alasan pertama tetap dipertahankan.

Setelah kurir melaporkan pengiriman, route menjawab `409`, karena dukungan pelanggan seharusnya memulai proses pengembalian barang sebagai gantinya. Workflow tidak bergantung pada pemeriksaan tersebut. Pembatalan yang mencapainya setelah `ctx.commit('delivered')` menghentikan permintaan ulasan dan tidak mengembalikan dana apa pun. Pembatalan yang terlihat sebelum mengonsumsi event pengiriman tetap mengembalikan dana, karena belum mencapai titik yang tidak bisa dikembalikan.

##### Arti setiap status

`status` dari sebuah instance menunjukkan apa yang sedang dilakukannya, dan apakah ia memerlukan Anda:

| Status | Artinya | Yang harus dilakukan |
| --- | --- | --- |
| `pending` | Telah dimulai, dan belum diklaim oleh worker. Instance yang tetap `pending` sedang menunggu slot konkurensi atau ruang dalam jendela rate-limit, atau berasal dari versi yang tidak didaftarkan oleh worker yang berjalan | Tidak perlu melakukan apa pun selama batasan menahannya. Jika tidak, deploy worker dengan versi tersebut, atau hapus instance |
| `running` | Seorang worker memegang lease-nya dan mengeksekusinya | Tidak perlu melakukan apa pun. `cancel()` menghentikannya pada pemanggilan `ctx` berikutnya, dan `terminate()` tanpa melakukan kompensasi |
| `suspended` | Diparkir pada tidur, penantian, atau backoff percobaan ulang, hingga `wakeAt` atau sebuah signal | Tidak perlu melakukan apa pun. Sebuah signal atau `cancel()` akan membangunkannya |
| `compensating` | Membatalkan langkah-langkah yang telah selesai setelah kegagalan atau pembatalan | Tidak perlu melakukan apa pun: ini berakhir sebagai `failed`, `cancelled`, atau `compensation_failed`. `terminate()` menghentikan pembatalan tersebut |
| `completed` | Selesai, dengan hasil `run()` sebagai `output`-nya | Tidak perlu melakukan apa pun, hingga masa retensi menghapusnya |
| `cancelled` | Dibatalkan, setelah kompensasinya dijalankan, atau dihentikan tanpa kompensasi (`error.name` adalah `WorkflowTerminatedError`). `error.message` adalah alasannya | Tidak perlu melakukan apa pun, hingga masa retensi menghapusnya |
| `failed` | Sebuah langkah menyerah, `ctx.fail()` dipanggil, run timeout terlewati, atau jurnal mencapai batasnya, lalu kompensasinya dijalankan. Atau terjadi error definisi, seperti deploy yang merusak replay, yang menggagalkannya tanpa kompensasi | Jika tidak ada kompensasi yang berjalan, perbaiki penyebabnya dan ulangi. Jika tidak, ini sudah selesai: langkah-langkah yang telah selesai telah dibatalkan |
| `compensation_failed` | Sebuah kompensasi gagal di tengah jalan. `error` adalah kegagalan asli, dengan error kompensasi itu sendiri sebagai `error.compensation` | Perbaiki penyebabnya, seperti API gudang yang sedang down, dan ulangi. Atau selesaikan kompensasi secara manual dan hapus instance |

##### Ulangi, hapus, atau hentikan

`WorkflowClient` memiliki tindakan untuk kolom terakhir tabel. Panggil dari route khusus staf atau sebuah skrip:

```typescript
await this.workflowClient.retry(fulfilmentId(orderId));
await this.workflowClient.delete(fulfilmentId(orderId));
await this.workflowClient.terminate(fulfilmentId(orderId), 'Refunded by hand after a chargeback.');
```

- **`retry()`** menjalankan instance yang `failed` lagi dari jurnalnya: langkah yang telah selesai mengembalikan hasilnya, langkah yang menyerah mendapatkan kembali jatah percobaannya, dan tidur serta penantian yang ditinggalkan instance dimulai ulang. Deploy yang merusak replay diulangi setelah kode yang telah diperbaiki berjalan. Fungsi ini menolak instance yang kompensasinya telah berjalan, karena melanjutkan berarti membangun di atas pekerjaan yang sudah dibatalkan: mulai instance baru sebagai gantinya. Instance yang melewati run timeout memerlukan timeout baru, sebagai opsi `timeout` (dihitung dari sekarang), atau `false` untuk tanpa timeout. Instance `compensation_failed` menjalankan kembali kompensasi yang belum selesai, masing-masing dengan jatah percobaannya kembali, dan berakhir sebagaimana seharusnya: `failed` atau `cancelled`.
- **`delete()`** menghapus instance yang telah selesai beserta jurnalnya. Instance yang belum selesai memerlukan opsi `force`, dan dihapus tanpa menjalankan kompensasinya: gunakan ini untuk instance yang tidak dapat lagi dijalankan oleh worker mana pun, seperti instance dari versi yang tidak lagi Anda deploy.
- **`cancel()`**, seperti di atas, menghentikan instance yang masih berjalan, dan menjalankan kompensasinya.
- **`terminate()`** menghentikan instance tanpa menjalankan kompensasinya, untuk instance yang kompensasinya tidak boleh atau tidak dapat dijalankan, seperti pesanan yang sudah dikembalikan dananya secara manual oleh dukungan pelanggan. Instance yang diparkir langsung berhenti, yang sedang berjalan berhenti pada pemanggilan `ctx` berikutnya, dan yang sedang mengompensasi berhenti setelah kompensasi yang sedang berjalan selesai. Instance berakhir sebagai `cancelled`, dengan `WorkflowTerminatedError` yang pesannya adalah alasan tersebut (`Terminated.` jika tanpa alasan). Ini juga diterima setelah `cancel()`, yang kemudian digantikannya, dan `cancel()` setelahnya akan ditolak. Child-nya mendapatkan `parentClose`, seperti pada setiap akhir lainnya.

`retry()` dan `delete()` melempar `WorkflowStateError`, yang `status`-nya adalah `409`, untuk status di mana tindakan tersebut tidak masuk akal, dan ketika perubahan lain pada instance terjadi bersamaan (race condition). Percobaan ulang dicatat dalam jurnal sebagai `$retry:1`, `$retry:2`, dan seterusnya, dengan status dan error yang diulangi, dan kedua tindakan dipancarkan sebagai `workflow-retried` dan `workflow-deleted`.

##### Hapus permanen instance yang telah selesai

Instance yang telah selesai tetap tersimpan, beserta journal-nya, hingga Anda menghapusnya secara permanen. `purge()` menghapus instance yang selesai lebih lama dari opsi `olderThan`, satu batch setiap kali, serta signal yang tidak lagi dapat diterima oleh instance mana pun. Suatu instance hanya menerima signal yang dikirim setelah ia dimulai, sehingga setelah setiap instance yang belum selesai dimulai setelah suatu signal, dan signal tersebut lebih lama dari `olderThan`, signal itu akan dihapus; signal terbaru selalu dipertahankan. Instance `compensation_failed` menunggu tindakan manusia, sehingga hanya dihapus jika Anda mencantumkannya di opsi `status`. Jalankan setiap malam, pada satu instance aplikasi Anda, dengan `@Cron()` dari `@nestjs/schedule` dan `@OnOneInstance()` dari [`@nestjs/locks`](/reliability/locks):

```typescript
@Injectable()
export class WorkflowRetentionJob {
  constructor(private readonly workflowClient: WorkflowClient) {}

  @Cron('30 3 * * *')
  @OnOneInstance({ key: 'workflows:purge' })
  async purge() {
    return this.workflowClient.purge({ olderThan: '30d' });
  }
}
```

`purge()` menghasilkan jumlah `instances` dan `signals` yang dihapus, serta jendela rate-limit yang berakhir (`rateLimits`). `id` suatu signal melakukan deduplikasi selama signal tersebut disimpan, jadi jaga agar `olderThan` lebih lama daripada jendela pengiriman ulang pengirim mana pun, seperti percobaan ulang webhook kurir Anda.

#### Batasan, child, dan pekerjaan batch

##### Batasi jumlah yang berjalan bersamaan

Worker menjalankan setiap instance yang jatuh tempo sesuai ruang yang tersedia. Tiga opsi menentukan apa yang berjalan, dan dalam urutan apa, di seluruh worker: batas concurrency, batas rate, dan prioritas. Proses pemenuhan pesanan menetapkan dua yang pertama di `@Workflow()`:

```typescript
@@filename(orders/order-fulfilment.workflow)
@Workflow('order-fulfilment', {
  // One execution per customer at a time, so two of their orders never charge their card at once.
  concurrency: { limit: 1, key: (order: Order) => order.userId },
  // Each execution sends the payment provider one request at most: a charge, or a refund.
  rateLimit: { max: 10, duration: '1s' },
})
```

**Concurrency.** `concurrency` membatasi berapa banyak instance yang berjalan bersamaan: sebuah `limit` untuk workflow, atau `limit` per key dengan fungsi `key`, di sini id pelanggan. Array menerima masing-masing satu. Suatu instance hanya memegang slot saat eksekusi menjalankannya, termasuk kompensasi, bukan saat tidur atau menunggu: batasan melindungi apa yang dipanggil oleh step, dan pesanan yang diparkir selama berhari-hari tidak menghambat siapa pun. Proses yang mengalami crash membebaskan slotnya setelah lease-nya kedaluwarsa. Instance yang melewati batas tetap jatuh tempo dan menunggu slot, yang paling terlambat terlebih dahulu, dan key yang penuh dilewati, sehingga satu pelanggan yang sibuk tidak pernah menghambat pesanan pelanggan lain. Key dihitung dari input saat instance dimulai, dan opsi `concurrencyKey` milik `start()` menetapkan key lain, untuk workflow yang batasannya memiliki key.

**Rate limit.** `rateLimit` membatasi berapa banyak eksekusi yang dimulai per jendela: `max` per `duration` untuk workflow, atau per key dengan fungsi `key`, yang ditimpa oleh opsi `rateLimitKey` milik `start()`. Setiap eksekusi dihitung, baik yang pertama maupun setiap kelanjutan setelah tidur, signal, backoff percobaan ulang, atau pembatalan, karena masing-masing dapat memanggil apa yang dilindungi batas tersebut. Proses pemenuhan pesanan paling banyak mengirim satu request ke provider pembayaran per eksekusi, jadi ini membatasi request-nya, dan juga eksekusi yang tidak mengirim apa pun. Sebuah jendela dibuka pada eksekusi pertama setelah jendela sebelumnya berakhir, dan menerima `max` eksekusi hingga ditutup, sehingga dua jendela yang berurutan dapat menerima dua kali `max` dalam satu `duration`. Katakanlah provider pembayaran mengizinkan 20 request per detik: izinkan 10.

**Prioritas.** Opsi `priority` milik `start()` menentukan apa yang diklaim terlebih dahulu: prioritas terendah, lalu yang paling terlambat. Nilainya adalah bilangan bulat dari 1 hingga 2.097.151, dan instance yang dimulai tanpa prioritas didahulukan sebelum setiap instance yang diprioritaskan. Pesanan ekspres didahulukan:

```typescript
@@filename(orders/orders.service)
const fulfilment = await this.workflowClient.start(OrderFulfilmentWorkflow, order, {
  id: fulfilmentId(order.id),
  transaction: tx,
  // Lower runs first: express orders before standard ones.
  priority: order.shipping === 'express' ? 1 : 2,
});
```

Karena instance tanpa prioritas didahulukan, setelah pesanan memiliki prioritas, pekerjaan lain memerlukannya agar berjalan setelahnya: jadwal batch faktur memberinya 10, di [Jalankan workflow sesuai jadwal](/reliability/workflows#menjalankan-workflow-sesuai-jadwal). Sebuah instance mempertahankan prioritasnya untuk setiap eksekusi, dan child mewarisi prioritas induknya. Prioritas bersifat ketat: aliran pesanan ekspres yang terus-menerus akan menahan pesanan standar. `@StartOn()` menerima opsi yang sama, seperti yang ditunjukkan oleh [Dengan CQRS](/reliability/workflows#dengan-cqrs).

Batasan berasal dari versi terdaftar tertinggi dari workflow dan berlaku untuk semua versinya, dan setiap proses menerapkan batasan dari kode yang dijalankannya, jadi deploy perubahan ke semua tempat. Klaim tidak pernah menerima lebih dari yang diizinkan batasan, tetapi dapat menerima lebih sedikit untuk sesaat: worker yang melakukan polling bersamaan mungkin memerlukan beberapa kali polling untuk mengisi jendela yang pendek, dan dengan concurrency key maupun rate-limit key, kandidat yang dilewati oleh salah satu jenis key akan menunggu klaim berikutnya. Klaim juga mengurutkan instance yang jatuh tempo berdasarkan prioritas, yang tidak disediakan oleh indeks pada `wake_at`: murah saat hanya sedikit instance yang jatuh tempo, namun terasa saat backlog besar. `drain()` berhenti ketika tidak ada lagi yang dapat dimulai.

##### Memulai child workflow

Pengiriman berkembang: pesan penjemputan kurir, batalkan jika pesanan dibatalkan, lalu tunggu pengantaran atau pengembalian. Ini adalah proses tersendiri, dengan step, percobaan ulang, dan statusnya sendiri, jadi berikan workflow tersendiri, dan jalankan sebagai **child** dari proses pemenuhan pesanan:

```typescript
@@filename(shipping/shipment.workflow)
import { Workflow, type WorkflowContext, type WorkflowRunner } from '@nestjs/workflows';
import type { Order } from '../orders/order.js';
import { shipmentDelivered, shipmentReturned, type CarrierEvent } from './carrier-event.js';
import { CarrierClient } from './carrier.client.js';

/** Books the carrier's pickup, and waits for the delivery: a child of the order's fulfilment. */
@Workflow('shipment')
export class ShipmentWorkflow implements WorkflowRunner<Order, CarrierEvent> {
  constructor(private readonly carrierClient: CarrierClient) {}

  async run(ctx: WorkflowContext, order: Order): Promise<CarrierEvent> {
    await ctx.step(
      'book-pickup',
      ({ idempotencyKey }) => this.carrierClient.bookPickup(order, idempotencyKey),
      { compensate: ({ pickupId }) => this.carrierClient.cancelPickup(pickupId) },
    );

    const outcome = await ctx.waitForAny('await-delivery', {
      delivered: ctx.signalWait(shipmentDelivered, { key: order.id }),
      returned: ctx.signalWait(shipmentReturned, { key: order.id }),
      timedOut: ctx.timer('3d'),
    });
    if (outcome.key === 'returned') {
      ctx.fail(`The carrier returned order ${order.id} to the warehouse.`);
    }
    if (outcome.key === 'timedOut') {
      ctx.fail(`Order ${order.id} was not delivered within 3 days.`);
    }
    return outcome.value;
  }
}
```

`CarrierClient` adalah pengganti untuk API pemesanan kurir, yang, seperti provider pembayaran, menjawab idempotency key yang berulang dengan pemesanan pertama. Dalam proses pemenuhan pesanan, child menggantikan penantian tersebut:

```typescript
@@filename(orders/order-fulfilment.workflow)
// Starts the shipment, and waits for it to end: its delivery, or a ChildWorkflowFailedError.
const delivery = await ctx.executeChild(ShipmentWorkflow, order);
```

Daftarkan `ShipmentWorkflow` dan `CarrierClient` sebagai provider, di sebelah proses pemenuhan pesanan. Webhook kurir tidak berubah: ia mengirim signal ke id pesanan, dan pengiriman kini menjadi instance yang menunggunya.

- **`ctx.executeChild()`** memulai child dan menunggu hingga selesai. Keduanya dicatat di journal, sebagai `$child:<id>` dan `$result:<id>`, sehingga replay mendapatkan kembali child yang sama alih-alih memulai yang lain, dan proses pemenuhan pesanan diparkir sementara waktu. `ctx.startChild()` hanya memulainya, dan mengembalikan handle: `result()` miliknya menunggu child, dan handle tersebut adalah kondisi dari `waitForAny()`, untuk membandingkan kecepatan child terhadap timer atau signal.
- **Id.** Id child secara default adalah id induknya, nama workflow, dan hitungan child dari workflow tersebut dalam eksekusi ini, seperti `order-71e1973d/shipment#1`. Berikan child yang dimulai dari cabang paralel sebuah opsi `id` yang diturunkan dari data Anda, sehingga replay, yang dapat mencapainya dalam urutan berbeda, dapat menemukan masing-masingnya.
- **Kegagalan.** Jika child gagal, dibatalkan, atau dihentikan, `executeChild()` melempar `ChildWorkflowFailedError`, dengan `status`-nya dan error-nya sebagai `cause`. Jika tidak ditangkap, ia menggagalkan proses pemenuhan pesanan seperti error lainnya: paket yang dikembalikan menggagalkan pengiriman, yang kompensasinya membatalkan pemesanannya, dan kemudian proses pemenuhan pesanan, yang kompensasinya mengembalikan dana dan melepaskan stok. Tangkap error tersebut untuk mencoba hal lain, seperti kurir lain.
- **`parentClose`** menentukan apa yang terjadi pada child yang masih berjalan ketika induknya berakhir atau mulai melakukan kompensasi: `'cancel'`, nilai default, membatalkannya, dan kompensasinya berjalan; `'terminate'` menghentikannya tanpa kompensasi; `'abandon'` membiarkannya tetap berjalan. Saat dukungan pelanggan membatalkan pesanan, pengiriman ikut dibatalkan bersamanya, dan penjemputan dibatalkan bersama pengiriman.
- Sebuah child mewarisi prioritas induknya, kecuali `startChild()` menerima prioritas, dan menerima opsi `concurrencyKey` serta `rateLimitKey` seperti halnya `start()`. `getStatus()` dengan opsi `children` mencantumkan child dari sebuah instance, masing-masing dengan `parentId`-nya, dan `list()` melakukan paginasi berdasarkan `parentId`.

##### Step yang berjalan lama

Sebuah step dapat berjalan selama berjam-jam. Saat berjalan, worker terus memperbarui lease di latar belakang. Untuk pekerjaan batch yang panjang, lakukan checkpoint kemajuan agar crash tidak memulai ulang pekerjaan dari nol. Di sini, batch bulanan merender faktur satu halaman demi satu halaman:

```typescript
@@filename(invoices/invoice-batch.workflow)
import { Workflow, type WorkflowContext, type WorkflowRunner, type WorkflowStepContext } from '@nestjs/workflows';
import { InvoicesService } from './invoices.service.js';

interface Checkpoint {
  cursor: number | null;
  rendered: number;
}

@Workflow('invoice-batch')
export class InvoiceBatchWorkflow implements WorkflowRunner<{ month: string }, { rendered: number }> {
  constructor(private readonly invoicesService: InvoicesService) {}

  async run(ctx: WorkflowContext, { month }: { month: string }) {
    return ctx.step(
      'render-invoices',
      async ({ progress, heartbeat, signal }: WorkflowStepContext<Checkpoint>) => {
        // After a crash, the next attempt starts from the last checkpoint.
        let { cursor, rendered } = progress ?? { cursor: 0, rendered: 0 };
        while (cursor !== null) {
          const page = await this.invoicesService.renderPage(month, cursor, signal);
          cursor = page.nextCursor;
          rendered += page.rendered;
          await heartbeat({ cursor, rendered });
        }
        return { rendered };
      },
      { heartbeatTimeout: '2m' },
    );
  }
}
```

- `heartbeat(progress)` menulis checkpoint ke journal. Jika percobaan gagal, percobaan berikutnya menerimanya sebagai `progress`. Menganotasikan parameter sebagai `WorkflowStepContext<Checkpoint>` memberikan tipe untuk keduanya. Halaman yang sedang diproses akan dirender ulang, jadi `renderPage()` harus menimpa alih-alih menambahkan.
- `heartbeatTimeout` menggagalkan percobaan yang berhenti memanggil `heartbeat()`, seperti yang tersangkut pada socket yang menggantung, saat proses masih hidup. Opsi `timeout` membatasi total durasi percobaan.
- `signal` dibatalkan saat shutdown, saat lease hilang, dan saat timeout tersebut terjadi. Teruskan ke I/O Anda.

Jadwal di bawah ini memulai batch setiap bulan. Ketika pekerjaan seharusnya berada di prosesnya sendiri, seperti kumpulan renderer PDF, serahkan ke queue [BullMQ](/application/queues) dari sebuah step, dan tunggu pekerjaan tersebut melapor kembali dengan sebuah signal. Id pekerjaan adalah `idempotencyKey` milik step, sehingga step yang dicoba ulang tidak memasukkannya ke antrean dua kali:

```typescript
await ctx.step('enqueue-render', async ({ idempotencyKey }) => {
  await this.invoicesQueue.add('render', { month }, { jobId: idempotencyKey });
});
const rendered = await ctx.waitForSignal('await-render', invoicesRendered, { key: month, timeout: '6h' });
```

Processor queue melapor kembali saat pekerjaan selesai:

```typescript
await this.workflowClient.signal(invoicesRendered, result, { key: job.data.month, id: job.id });
```

`id` menyimpan signal sekali saat BullMQ menjalankan ulang pekerjaan tersebut, dan pekerjaan yang selesai sebelum workflow mencapai penantian tetap dihitung, karena signal bersifat tahan lama.

##### Menjalankan workflow sesuai jadwal

Faktur jatuh tempo pada tanggal 1 setiap bulan. Alih-alih cron job yang memulai batch tersebut, deklarasikan jadwal pada workflow:

```typescript
@@filename(invoices/invoice-batch.workflow)
import { Workflow, type WorkflowContext, type WorkflowRunner, type WorkflowStepContext } from '@nestjs/workflows';

/** The month before the one `at` falls in, in UTC ('2026-09' in October 2026): 02:00 on the 1st in New York is the 1st in UTC too. */
const lastMonth = (at: number) => new Date(new Date(at).setUTCDate(0)).toISOString().slice(0, 7);

@Workflow('invoice-batch', {
  schedules: [
    {
      id: 'monthly-invoices',
      // At 02:00 on the 1st of every month, in the store's time zone: last month's invoices.
      cron: '0 2 1 * *',
      tz: 'America/New_York',
      // A deploy or an outage at 02:00 delays the batch instead of skipping a month.
      missed: 'once',
      // After the orders (express 1, standard 2): without a priority, it would go before them.
      priority: 10,
      input: ({ at }) => ({ month: lastMonth(at) }),
    },
  ],
})
export class InvoiceBatchWorkflow implements WorkflowRunner<{ month: string }, { rendered: number }> {
  // ...as before
}
```

Setiap worker yang kodenya mendeklarasikan jadwal tersebut memulai kemunculannya, dan setiap kemunculan memulai satu instance, berapa pun jumlah worker yang ada: id-nya adalah id jadwal dan waktu kemunculannya, seperti `monthly-invoices@2026-10-01T06:00:00.000Z`. Fungsi `input` menerima kemunculan tersebut, `id` jadwalnya, dan waktunya `at`, demikian juga instance tersebut, sebagai `ctx.schedule`, yang bernilai `null` untuk instance yang dimulai dengan cara lain.

- **Kapan.** `cron` menerima 5 field, atau 6 dengan detik di awal, `every` menerima interval tetap, dan `rrule` menerima aturan pengulangan RFC 5545. Waktu adalah waktu jam dinding dalam `tz`, secara default UTC, sehingga batch dimulai pukul 02.00 di New York sebelum dan sesudah pergantian jam. Saat jam dimundurkan, waktu lokal yang muncul dua kali dijalankan sekali, pada kali pertama, sehingga jadwal per jam melewati putaran kedua dari jam yang berulang. Saat jam dimajukan, waktu yang tidak ada tetap dijalankan, bergeser sejauh lompatan jam: 02.30 dijalankan pukul 03.30. `every` tidak menerima `tz`: ini mengulang interval tetap apa pun zona waktunya. `startAt`, `endAt`, dan `limit` membatasi sebuah jadwal.
- **`missed`** menyatakan apa yang terjadi pada kemunculan yang tidak sempat dimulai oleh worker mana pun, selama deploy atau gangguan. `'skip'`, yang merupakan default, hanya memulai satu jika worker menemukannya dalam satu menit dari waktunya; `'once'` memulai yang paling akhir di antaranya; `'all'` memulai semuanya, maksimal 100 yang paling akhir, dan memerlukan `overlap: 'allow'`. Kemunculan yang dilewati dilaporkan dalam event `schedule-skipped`.
- **`overlap`** menyatakan apa yang dilakukan suatu kemunculan sementara instance yang dimulai oleh jadwal tersebut belum selesai: `'skip'`, yang merupakan default, melewatinya dengan event `schedule-skipped`; `'allow'` tetap memulainya; `'cancel-previous'` membatalkan yang sedang berjalan; `'buffer-one'` memulainya segera setelah yang sedang berjalan berakhir.

Jadwal yang dideklarasikan adalah milik kode, termasuk saat rolling deploy menjalankan kode lama dan kode baru secara berdampingan. Setiap proses menyimpan jadwal yang dideklarasikan oleh workflow-nya saat mulai berjalan, dan mengonfirmasinya setiap menit selama worker-nya aktif. Suatu proses membiarkan jadwal apa adanya selama proses lain mengonfirmasinya, apabila kodenya sendiri tidak mendeklarasikannya atau versi workflow yang lebih baru mendeklarasikannya secara berbeda. Setelah tidak ada proses yang mengonfirmasinya selama lima menit, suatu proses menghapus jadwal yang tidak dideklarasikan oleh kodenya, terlepas dari apakah proses itu menjalankan workflow jadwal tersebut atau tidak, dan mengganti deklarasi lain dengan miliknya sendiri. Jadi pod lama yang dimulai ulang di tengah rollout membiarkan jadwal yang ditambahkan kode baru atau diubah versi baru; jadwal yang dihapus oleh deploy akan hilang sekitar lima menit setelah proses terakhir dari kode lama berhenti, termasuk saat deploy menghapus workflow-nya; dan rollback akan mengembalikan deklarasi lama.

Proses dari kode lain pada database yang sama, seperti worker dari workflow lain, juga menghapus jadwal ketika tidak ada worker yang kodenya mendeklarasikan jadwal tersebut yang berjalan selama lima menit, misalnya saat worker tersebut di-scale ke nol. Proses berikutnya yang kodenya mendeklarasikannya menyimpannya kembali saat mulai, dan jadwal tersebut dimulai dari awal: dari kemunculan berikutnya, dalam keadaan tidak dijeda, dengan jumlah eksekusinya dihitung dari nol.

`WorkflowClient.schedules`, yang juga dapat diinjeksi sebagai `WorkflowSchedules`, menangani jadwal pada runtime. `trigger('monthly-invoices')` memulai kemunculan sekarang, apa pun nilai `overlap` dan bahkan saat jadwal sedang dijeda, dengan waktunya saat itu sebagai `at`. `pause()` menghentikan kemunculan hingga `resume()`, yang memulai kembali dari kemunculan pertama setelah sekarang. `preview()` mengembalikan kemunculan berikutnya dalam milidetik epoch, sedangkan `get()` dan `list()` membaca jadwal. Jadwal yang tidak ada di dalam kode, seperti satu jadwal per pelanggan, disimpan dengan `upsert()`, dan `remove()` menghapusnya sambil membiarkan instance yang telah dimulainya tetap berjalan:

```typescript
await this.workflowClient.schedules.upsert(`reorder-reminder-${user.id}`, {
  workflow: ReorderReminderWorkflow,
  // Every 4 weeks, on Saturdays at 09:00 in the customer's time zone
  rrule: 'FREQ=WEEKLY;INTERVAL=4;BYDAY=SA;BYHOUR=9;BYMINUTE=0',
  tz: user.timeZone,
  input: { userId: user.id },
});
```

`upsert()` dan `remove()` menolak jadwal yang dideklarasikan, yang perubahannya dilakukan di dalam kode.

##### Menunggu hasil

Sebagian besar pemanggil memulai workflow lalu melanjutkan prosesnya. Beberapa memerlukan hasilnya: seorang akuntan yang menginginkan faktur bulan ini sekarang, sebelum jadwal merendernya, memanggil sebuah route yang merendernya dan menjawab dengan jumlahnya. `startAndWait()` memulai instance dan menunggunya hingga selesai:

```typescript
@@filename(invoices/invoices.controller)
import { Controller, HttpCode, Param, Post, Res } from '@nestjs/common';
import { WorkflowClient, WorkflowResultTimeoutError } from '@nestjs/workflows';
import type { Response } from 'express';
import { InvoiceBatchWorkflow } from './invoice-batch.workflow.js';

@Controller('invoices')
export class InvoicesController {
  constructor(private readonly workflowClient: WorkflowClient) {}

  // Accounting only: protect it with your staff guard.
  @Post(':month')
  @HttpCode(200)
  async render(@Param('month') month: string, @Res({ passthrough: true }) response: Response) {
    try {
      // One batch per month: calling again, while it runs or after it ended, waits for the same one.
      return await this.workflowClient.startAndWait(InvoiceBatchWorkflow, { month }, { id: `invoices-${month}` }, { timeout: '30s' });
    } catch (error) {
      if (!(error instanceof WorkflowResultTimeoutError)) {
        throw error;
      }
      // The batch keeps running: answer now, and let the accountant call again later.
      response.status(202);
      return { rendering: true };
    }
  }
}
```

- `startAndWait()` adalah `start()`, lalu `result()`, yang menunggu suatu instance berakhir dan me-resolve dengan output-nya. Untuk id yang sudah memiliki instance, method ini menunggu instance tersebut, sehingga akuntan yang memanggil route lagi—saat batch berjalan atau setelah berakhir—mendapatkan batch yang sama. Opsi untuk menunggu adalah argumen keempat: `timeout` pada argumen ketiga tetap menjadi batas waktu eksekusi instance tersebut.
- Melewati `timeout` waktu tunggu—dalam waktu jam dinding, bukan clock milik module—method ini me-reject dengan `WorkflowResultTimeoutError`, dan instance tetap berjalan: route menjawab dengan `202`. Opsi `signal` menghentikan penungguan saat di-abort, seperti ketika pemanggil terputus.
- Saat shutdown, penungguan berlangsung selama worker menyelesaikan step yang sedang berjalan, hingga `shutdownTimeout`, sehingga instance yang berakhir sementara itu tetap menjawab dengan hasilnya. Kemudian penungguan me-reject dengan `Error`, sebelum Nest menutup server HTTP, dan route langsung menjawab—di sini dengan `500`—alih-alih menahan shutdown hingga `timeout` waktu tunggunya habis.
- Instance yang gagal, dibatalkan, atau dihentikan akan me-reject dengan `WorkflowFailedError`, yang `status`-nya menyatakan bagaimana instance berakhir dan `cause`-nya adalah error-nya. Di sini, itu menghasilkan `500`.
- `result()` menunggu sebuah instance berdasarkan id-nya, seperti yang dimulai oleh `trigger()`, terlepas dari proses mana yang menjalankannya. `startAndWait()` menolak opsi `transaction`, karena instance baru ada setelah transaksi Anda di-commit: panggil `start()` di dalam transaksi, dan `result()` setelah commit.

#### Deploy perubahan dengan aman

Journal menggunakan nama sebagai key, sehingga nama step, sleep, dan wait adalah kontrak dengan setiap instance yang masih berjalan. Nama tersebut juga merupakan bagian dari idempotency key.

Misalkan Anda mengubah nama `charge-payment` menjadi `charge-card` lalu melakukan deploy. Pesanan yang sedang menunggu kurir akan dilanjutkan, tidak menemukan entri `charge-card` dalam journal-nya, dan akan menagih kartu lagi dengan key yang belum pernah dilihat penyedia pembayaran. Sebelum step baru pertama dalam suatu eksekusi dijalankan, engine memeriksa apakah kode mencapai setiap step dalam journal. Di sini tidak, sehingga instance gagal tanpa melakukan penagihan:

```text
Instance "order-6d0f8c06" of workflow "order-fulfilment@1" does not match its journal:
"charge-payment", "reserve-stock", "await-delivery" were recorded by an earlier run but not
reached before the new step "charge-card". A deployed change renamed, removed or reordered steps.
Ship such changes as a new version (@Workflow(name, { version })) and keep the old class
registered until its instances finish.
```

Kompensasinya juga tidak dijalankan, karena kompensasi didefinisikan oleh kode yang sudah tidak lagi cocok. Instance tersebut ditinggalkan untuk ditangani oleh manusia. Pemeriksaan ini tidak mendeteksi step yang namanya tetap sama tetapi isi fungsinya kini melakukan hal berbeda.

Beberapa perubahan tidak memerlukan versi baru:

- mengubah isi step tanpa mengubah maknanya,
- menambahkan step setelah step, sleep, atau wait terakhir yang telah dicapai oleh instance mana pun yang sedang berjalan,
- mengubah opsi retry dan timeout.

Perubahan selain itu dirilis sebagai versi baru. Katakanlah tim pemasaran menginginkan konfirmasi pesanan tepat setelah pembayaran. Menyisipkan step sebelum `reserve-stock` mengubah apa yang dilihat saat replay, jadi salin class tersebut dan naikkan versinya:

```typescript
@@filename(orders/order-fulfilment-v2.workflow)
@Workflow('order-fulfilment', {
  version: 2,
  // The limits of the highest registered version apply to every version: keep them.
  concurrency: { limit: 1, key: (order: Order) => order.userId },
  rateLimit: { max: 10, duration: '1s' },
})
export class OrderFulfilmentWorkflowV2 implements WorkflowRunner<Order, FulfilmentResult> {
  // ...same constructor as version 1

  async run(ctx: WorkflowContext, order: Order): Promise<FulfilmentResult> {
    const charge = await ctx.step(
      'charge-payment',
      // ...unchanged
    );
    ctx.setStatus('paid');

    await ctx.step('send-order-confirmation', ({ idempotencyKey }) =>
      this.mailService.sendOrderConfirmation(order, idempotencyKey),
    );

    // ...the rest is unchanged from version 1
  }
}
```

Daftarkan kedua class tersebut. Setiap instance mempertahankan versi tempat ia dimulai, dan worker hanya mengklaim versi yang telah didaftarkannya, sehingga pod lama dan baru dapat berjalan berdampingan selama rolling deploy. Instance baru dimulai pada versi tertinggi yang terdaftar, bahkan ketika controller masih meneruskan `OrderFulfilmentWorkflow`, karena class hanya mengidentifikasi nama workflow. Untuk menyematkan versi tertentu, tambahkan `version: 1` pada opsi `start()`. Hapus versi 1 setelah `list()` dengan nama workflow tersebut, `version: 1`, dan status yang belum selesai (`pending`, `running`, `suspended`, dan `compensating`) mengembalikan hasil kosong.

##### Aturan untuk kode workflow

`run()` dieksekusi ulang dari atas setiap kali sebuah instance dilanjutkan. Kode di antara step dijalankan pada setiap eksekusi, sehingga harus mengambil keputusan yang sama setiap kali:

- Letakkan apa pun yang menyentuh atau membaca dunia luar di dalam sebuah step: panggilan HTTP, pembacaan dan penulisan database, feature flag.
- Di luar step, gunakan `ctx.now()`, `ctx.random()`, dan `ctx.uuid()` alih-alih `Date.now()`, `Math.random()`, dan `randomUUID()`. Semuanya dicatat dalam journal.
- Di dalam `run()`, hanya `await` operasi `ctx` dan komputasi murni. Jangan pernah menunggu timer sungguhan.
- Nama step, sleep, dan wait harus unik dalam satu eksekusi. Di dalam loop, tambahkan indeks ke namanya, seperti `remind-1` dan `remind-2`. Berikan `id` tersendiri untuk child yang dimulai dari cabang paralel.
- Jangan memanggil method `ctx` di dalam fungsi sebuah step. Fungsi tersebut hanya berjalan sekali dan replay hanya melihat hasilnya, sehingga engine menggagalkan instance ketika sebuah step memanggil `ctx`. Lempar `NonRetryableStepError` dari sebuah step alih-alih memanggil `ctx.fail()` di sana.
- Jika Anda menangkap error di dalam `run()`, lempar ulang (rethrow) error yang tidak Anda tangani. `isWorkflowInterrupt()` mengidentifikasi alur kontrol milik engine. Engine tidak bergantung padanya: setelah interrupt yang tertelan tidak ada step yang berjalan, `commit()` melempar ulang, dan pembatalan tetap membatalkan. Namun blok `finally` berjalan pada setiap penangguhan, jadi jauhkan efek samping darinya.
- `Promise.all()` pada beberapa step diperbolehkan, dan step di dalam `Promise.all()` yang sama dengan sleep atau wait akan dimulai setelahnya. `Promise.race()` dan `Promise.any()` tidak aman untuk replay.
- Input, hasil step, dan payload signal harus dapat diserialisasi sebagai JSON. Sebuah `Date` kembali sebagai string, pada eksekusi pertama maupun pada setiap replay, dan tipe `Journaled` untuk hasil serta payload menyatakan hal tersebut.
- Jangan menyimpan state per eksekusi pada `this`: satu instance class melayani setiap pesanan.

#### Coba dan uji

##### Coba

Buat database, terapkan migrasi Anda, dan jalankan aplikasi dengan `DATABASE_URL` yang mengarah ke database tersebut:

```bash
$ npm run start:dev
...
[Nest] 33662  - 09/30/2026, 1:28:30 PM     LOG [WorkflowsModule] WorkflowStorage: PostgresWorkflowStore
[Nest] 33662  - 09/30/2026, 1:28:30 PM     LOG [WorkflowsModule] PostgresWorkflowStore: migrated schema "nest_workflows" to version 1.
[Nest] 33662  - 09/30/2026, 1:28:30 PM     LOG [NestApplication] Nest application successfully started +8ms
```

Log akan menyebut store yang digunakan, bukan default dalam memori, dan menyatakan bahwa store telah membuat schema-nya: migrasi Anda membuat `orders`, dan store membuat tabelnya sendiri. Buat pesanan, lalu tanyakan keberadaannya:

```bash
$ curl -X POST http://localhost:3000/orders -H "Content-Type: application/json" \
    -d '{"userId": "u_42", "items": [{"productId": "salmon-kibble-2kg", "quantity": 1, "price": 2499}]}'
{"id":"f7e1e1eb","userId":"u_42","items":[{"productId":"salmon-kibble-2kg","quantity":1,"price":2499}],"shipping":"standard","total":2499,"status":"placed","fulfilment":{"id":"order-f7e1e1eb","workflow":"order-fulfilment","version":1,"created":true,"status":"pending"}}

$ curl http://localhost:3000/orders/f7e1e1eb/fulfilment
{"status":"suspended","stage":"awaiting-delivery","waitingFor":["shipment.delivered","shipment.returned"],"wakeAt":"2026-10-03T11:28:42.251Z","steps":{"charge-payment":"completed","reserve-stock":"completed","await-delivery":"pending"},"error":null}
```

Pesanan dan proses pemenuhannya di-commit bersama, worker mengambil instance tersebut, kartu ditagih, kibble dicadangkan, dan instance diparkir hingga kurir melaporkan pengiriman atau pengembalian, atau batas waktu 3 hari dalam `wakeAt` terlewati.

Sekarang berperanlah sebagai kurir dan laporkan pengiriman:

```bash
$ curl -X POST http://localhost:3000/webhooks/carrier -H "Content-Type: application/json" \
    -d '{"type": "shipment.delivered", "reference": "f7e1e1eb", "trackingNumber": "TRK123456789", "occurredAt": "2026-09-30T14:05:00Z"}'
{"received":true}

$ curl http://localhost:3000/orders/f7e1e1eb/fulfilment
{"status":"suspended","stage":"delivered","waitingFor":[],"wakeAt":"2026-10-07T11:28:58.885Z","steps":{"charge-payment":"completed","reserve-stock":"completed","await-delivery":"completed","delivered":"completed","before-review-request":"pending"},"error":null}
```

Instance telah melewati titik tanpa kembali dan sedang tidur hingga permintaan ulasan jatuh tempo dalam 7 hari. Dukungan tidak dapat lagi membatalkan pesanan, dan pengiriman untuk pesanan yang tidak dikenal oleh store akan ditolak:

```bash
$ curl -X POST http://localhost:3000/orders/f7e1e1eb/cancel -H "Content-Type: application/json" -d '{"reason": "Changed my mind."}'
{"message":"Order f7e1e1eb was delivered. Start a return instead.","error":"Conflict","statusCode":409}

$ curl -X POST http://localhost:3000/webhooks/carrier -H "Content-Type: application/json" \
    -d '{"type": "shipment.delivered", "reference": "nope", "trackingNumber": "TRK1", "occurredAt": "2026-09-30T14:05:00Z"}'
{"message":"Order nope not found.","error":"Not Found","statusCode":404}
```

Buat pesanan kedua (di sini mendapatkan id `58b424f5`) dan batalkan saat sedang menunggu kurir:

```bash
$ curl -X POST http://localhost:3000/orders/58b424f5/cancel -H "Content-Type: application/json" \
    -d '{"reason": "Customer ordered the wrong size."}'
{"accepted":true}

$ curl http://localhost:3000/orders/58b424f5/fulfilment
{"status":"cancelled","stage":"awaiting-delivery","waitingFor":[],"wakeAt":null,"steps":{"charge-payment":"completed","reserve-stock":"completed","await-delivery":"cancelled","$compensate:reserve-stock":"completed","$compensate:charge-payment":"completed"},"error":"Customer ordered the wrong size."}
```

Journal menampilkan kedua kompensasi: stok dilepaskan terlebih dahulu, lalu tagihan dikembalikan. Wait tidak pernah selesai, sehingga ditandai `cancelled`, dan stage tetap berada di tempat terakhir yang ditetapkan oleh workflow.

Instance tersebut adalah baris di dalam database Anda, pada schema milik store, tepat di sebelah pesanan:

```bash
$ psql "$DATABASE_URL" -c "SELECT o.id, o.status, w.status AS fulfilment, w.runs FROM orders o JOIN nest_workflows.instances w ON w.id = 'order-' || o.id ORDER BY w.created_at"
    id    |  status   | fulfilment | runs
----------+-----------+------------+------
 f7e1e1eb | delivered | suspended  |    2
 58b424f5 | cancelled | cancelled  |    2
(2 rows)
```

Terakhir, mulai ulang aplikasi dan tanyakan pesanan pertama lagi. Statusnya tidak berubah, dan store tidak menemukan apa pun untuk dimigrasi. Jalankan proses kedua pada port lain terhadap database yang sama, dan keduanya akan berbagi pekerjaan: setiap instance berjalan pada salah satu di antaranya pada satu waktu. Untuk melihat timeout 3 hari tanpa menunggu 3 hari, gunakan test clock, seperti yang dilakukan pengujian di bawah ini.

##### Pengujian dengan clock manual

Dua hal membuat pengujian workflow menjadi cepat dan deterministik:

- Setiap timestamp yang digunakan engine (tenggat waktu, waktu percobaan ulang, kedaluwarsa lease, dan `ctx.now()`) berasal dari `clock` milik module. `ManualWorkflowClock` hanya bergerak saat Anda memanggil `advance()`.
- Dengan worker yang dinonaktifkan, tidak ada yang berjalan di latar belakang. `WorkflowWorker.drain()` menjalankan setiap instance yang sudah jatuh tempo hingga tidak ada lagi yang dapat dimulai, dan memulai kemunculan jadwal yang telah dilewati oleh clock. Clock dimulai pada 1 Januari 2026 pukul 00:00 UTC, sehingga pengujian yang memajukannya beberapa hari juga memulai kemunculan pertama batch faktur, pada pukul 07:00 UTC.

Jalankan pengujian pada PGlite, dengan migrasi asli Anda. Timpa database yang didaftarkan `DrizzleModule` (`getDrizzleToken()` mengembalikan token-nya) dengan database pada PGlite: store workflow mengikuti, karena factory-nya menyuntikkannya, dan membuat schema-nya di sana saat aplikasi dimulai. Timpa `WORKFLOWS_MODULE_OPTIONS` dengan `ManualWorkflowClock` dan worker yang dinonaktifkan. Bagikan database dan pengganti untuk API eksternal di antara aplikasi, karena keduanya tetap hidup melebihi satu proses:

```typescript
@@filename(test/support)
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import { ManualWorkflowClock, WORKFLOWS_MODULE_OPTIONS, WorkflowClient, WorkflowWorker } from '@nestjs/workflows';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
// ...AppModule, getDrizzleToken and the stand-in services

/**
 * PostgreSQL in-process (PGlite), with the app's migrations applied: the orders
 * table. The workflow store creates its own tables when the application starts.
 */
export async function createDatabase() {
  const client = new PGlite();
  const db = drizzle({ client });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  return { db, close: () => client.close() };
}

/** Your database and the external APIs. They outlive a process, so every "process" in a test shares them. */
export async function createWorld() {
  const database = await createDatabase();
  return {
    db: database.db,
    paymentProvider: new PaymentProviderClient(),
    inventory: new InventoryService(),
    mail: new MailService(),
    invoices: new InvoicesService(database.db as unknown as Database),
    close: database.close,
  };
}

export type World = Awaited<ReturnType<typeof createWorld>>;

export async function bootApp(clock: ManualWorkflowClock, world: World) {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getDrizzleToken())
    .useValue(world.db)
    .overrideProvider(WORKFLOWS_MODULE_OPTIONS)
    .useValue({ clock, worker: { enabled: false, shutdownTimeout: 50 } })
    .overrideProvider(PaymentProviderClient)
    .useValue(world.paymentProvider)
    .overrideProvider(InventoryService)
    .useValue(world.inventory)
    .overrideProvider(MailService)
    .useValue(world.mail)
    .overrideProvider(InvoicesService)
    .useValue(world.invoices)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  return {
    app,
    url: await app.getUrl(),
    orders: app.get(OrdersService),
    workflows: app.get(WorkflowClient),
    worker: app.get(WorkflowWorker),
    close: () => app.close(),
  };
}

export type App = Awaited<ReturnType<typeof bootApp>>;
```

Dengan clock manual, timeout 3 hari cukup dilakukan dengan satu panggilan `advance()`:

```typescript
@@filename(test/order-fulfilment.spec)
describe('order fulfilment', () => {
  let clock: ManualWorkflowClock;
  let world: World;
  let node: App;

  beforeEach(async () => {
    clock = new ManualWorkflowClock();
    world = await createWorld();
    node = await bootApp(clock, world);
  });

  afterEach(async () => {
    await node.close();
    await world.close();
  });

  // ...

  it('refunds and releases the stock when the carrier never confirms delivery', async () => {
    const order = await node.orders.place({ userId: 'u_42', items: [{ productId: KIBBLE, quantity: 1, price: 2499 }] });
    await node.worker.drain(); // charge, reserve, then park for up to 3 days

    clock.advance('3d');
    await node.worker.drain(); // the wait times out and the compensations run

    const fulfilment = await node.workflows.getStatus(fulfilmentId(order.id), { journal: true });
    expect(fulfilment).toMatchObject({
      status: 'failed',
      error: { message: `Order ${order.id} was not delivered within 3 days.` },
    });
    // Compensations run in reverse: release the stock, then refund.
    expect(fulfilment!.journal.filter((entry) => entry.kind === 'compensation').map((entry) => entry.name)).toEqual([
      '$compensate:reserve-stock',
      '$compensate:charge-payment',
    ]);
    expect(world.paymentProvider.refunds).toHaveLength(1);
    expect(world.inventory.stock.get(KIBBLE)).toBe(25);
  });

  // ...

  it('saves the order and starts its fulfilment together, or neither', async () => {
    // The transaction fails after start(): say, the next statement hits a constraint.
    const original = node.workflows.start.bind(node.workflows);
    vi.spyOn(node.workflows, 'start').mockImplementationOnce(async (...args) => {
      await original(...args); // the instance is created in the transaction...
      throw new Error('insert or update on table "order_lines" violates foreign key constraint');
    });
    await expect(place()).rejects.toThrow('violates foreign key constraint');

    // ...and rolled back with it: no order, no fulfilment for the worker to charge.
    expect(await world.db.select().from(orders)).toEqual([]);
    expect(await node.workflows.list()).toEqual([]);
    expect(await node.worker.drain()).toBe(0);
    expect(world.paymentProvider.requests).toBe(0);
  });
});
```

##### Pengujian pemulihan dari crash

`createWorld()` membuat database baru per pengujian. Keamanan terhadap crash memerlukan dua aplikasi pada database yang sama. Menutup aplikasi saat suatu langkah tertahan menyimulasikan crash: timeout penonaktifan habis, dan lease milik proses yang mati tetap berada di database hingga kedaluwarsa. Aplikasi kedua mengambil alih setelah itu:

```typescript
@@filename(test/crash-recovery.spec)
it('survives a crash in the middle of an order', async () => {
  const first = await bootApp(clock, world);
  const order = await first.orders.place({ userId: 'u_42', items: [{ productId: KIBBLE, quantity: 1, price: 2499 }] });

  // The process dies while reserving stock, after the payment provider charged the card.
  const reserve = vi.spyOn(world.inventory, 'reserve').mockImplementationOnce(() => new Promise<never>(() => {}));
  void first.worker.drain();
  await vi.waitFor(() => expect(reserve).toHaveBeenCalled());
  await first.close();

  // Another process on the same database takes over once the dead one's lease expires.
  const second = await bootApp(clock, world);
  clock.advance('31s');
  await second.worker.drain();

  expect(await second.workflows.getStatus(fulfilmentId(order.id))).toMatchObject({
    status: 'suspended',
    waits: [
      { signal: 'shipment.delivered', key: order.id },
      { signal: 'shipment.returned', key: order.id },
    ],
  });
  expect(world.paymentProvider.charges).toHaveLength(1); // journaled: not charged again
  expect(reserve.mock.calls.map(([, key]) => key)).toEqual([
    `order-${order.id}:reserve-stock`, // the attempt that died
    `order-${order.id}:reserve-stock`, // the retry, with the same key
  ]);
  await second.close();
});
```

Pengaturan yang sama mencakup crash di tengah kompensasi: proses berikutnya memutar ulang jurnal untuk membangun kembali daftar kompensasi, melewati yang sudah selesai, dan melanjutkan sisanya. PGlite adalah koneksi tunggal, sehingga tidak dapat menunjukkan dua worker yang berlomba untuk instance yang sama; pengujian tutorial untuk store menjalankan kondisi balapan kontrak tersebut pada server PostgreSQL, bersama tiga aplikasi yang berbagi 30 pesanan.

Untuk memberi pengujian store miliknya sendiri tanpa menimpa provider, panggil `registerSource()` pada `moduleRef.get(WorkflowStorage)` sebelum `init()`, dengan `replace: true`: tanpanya, pendaftaran kedua akan melempar error. Opsi `clock` menerima `WorkflowClock` apa pun, yaitu objek yang `now()`-nya mengembalikan milidetik epoch, sehingga pengujian dapat menggerakkan engine dari clock yang sudah dimilikinya.

#### Dengan CQRS

Jika aplikasi Anda mengikuti [resep CQRS](/recipes/cqrs), command handler menerbitkan event, dan event handler serta saga bereaksi terhadapnya. Mereka bereaksi di dalam memori: event yang diterbitkan tepat sebelum proses berhenti tidak pernah sampai kepada mereka, dan saga yang menunggu event kedua akan melupakan event pertama saat dimulai ulang. Entry point `@nestjs/workflows/cqrs` memungkinkan event itu sendiri memulai dan mengirim sinyal ke workflow secara tahan lama (durable), sementara kode Anda tetap mengeksekusi command dan menerbitkan event. Ini bekerja dengan `@nestjs/cqrs` 11 dan yang lebih baru, didaftarkan dengan `CqrsModule.forRoot()` seperti pada resep tersebut.

##### Petakan event ke workflow

Di sini pemenuhan pesanan dimulai saat pesanan ditempatkan dan aktif kembali saat kurir melaporkan pengiriman, seperti sebelumnya, tetapi panggilan client workflow telah dihapus dari kode aplikasi. Impor `WorkflowsCqrsModule` di samping `CqrsModule` dan `WorkflowsModule`:

```typescript
@@filename(app.module)
import { CqrsModule } from '@nestjs/cqrs';
import { WorkflowsModule, WorkflowStorage } from '@nestjs/workflows';
import { WorkflowsCqrsModule } from '@nestjs/workflows/cqrs';

@Module({
  imports: [
    // ...DrizzleModule, as before
    CqrsModule.forRoot(),
    WorkflowsModule.forRoot(),
    WorkflowsCqrsModule, // mapped events start and signal workflows
  ],
  controllers: [OrdersController, CarrierWebhookController],
  providers: [
    // ...the store and the services, as before
    PlaceOrderHandler,
    MarkDeliveredHandler,
    ChargePaymentHandler,
    OrderFulfilmentWorkflow,
  ],
})
export class AppModule {}
```

Kemudian petakan event pada class workflow. `@StartOn()` memulai workflow saat sebuah event diterbitkan, dan `@SignalOn()` mengirimkan salah satu sinyalnya:

```typescript
@@filename(orders/order-fulfilment.workflow)
import { SignalOn, StartOn } from '@nestjs/workflows/cqrs';
import { OrderDeliveredEvent } from './order-delivered.event.js';
import { OrderPlacedEvent } from './order-placed.event.js';

@Workflow('order-fulfilment')
@StartOn(OrderPlacedEvent, {
  id: (event) => fulfilmentId(event.order.id),
  input: (event) => event.order,
  // Lower runs first: express orders before standard ones.
  priority: (event) => (event.order.shipping === 'express' ? 1 : 2),
})
@SignalOn(OrderDeliveredEvent, {
  signal: shipmentDelivered,
  key: (event) => event.delivery.reference,
  id: (event) => event.delivery.trackingNumber,
  payload: (event) => event.delivery,
})
export class OrderFulfilmentWorkflow implements WorkflowRunner<Order, FulfilmentResult> {
  // ...the constructor, which now injects CommandBus too, and run()
}
```

`id` milik `@StartOn()` bersifat wajib. Properti ini menurunkan id instance dari business key, seperti halnya `start()`, sehingga event yang diterbitkan dua kali menemukan instance yang dimulai oleh event pertama. Properti ini juga menerima `priority`, `concurrencyKey`, dan `rateLimitKey` milik `start()`, masing-masing sebagai nilai atau fungsi dari event: di sini, pesanan ekspres didahulukan, seperti sebelumnya. `id` milik `@SignalOn()` bersifat opsional, dan menjadi `id` sinyal: event pengiriman yang diterbitkan lagi, misalnya akibat webhook kurir yang dicoba ulang, tidak menyimpan sinyal kedua. `input` secara default adalah event itu sendiri, dan begitu juga `payload` sinyal. TypeScript memeriksa input terhadap `run()` dan payload terhadap tipe sinyal. Event adalah class biasa, seperti `OrderPlacedEvent` dengan parameter konstruktor `readonly order: Order`.

Command handler menyimpan pesanan dan menerbitkan event dalam satu transaksi:

```typescript
@@filename(orders/place-order.handler)
import { randomUUID } from 'node:crypto';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '../database/drizzle.js';
import { orders } from '../database/schema.js';
import type { Order } from './order.js';
import { OrderPlacedEvent } from './order-placed.event.js';
import { PlaceOrderCommand } from './place-order.command.js';

@CommandHandler(PlaceOrderCommand)
export class PlaceOrderHandler implements ICommandHandler<PlaceOrderCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly eventBus: EventBus,
  ) {}

  async execute({ dto }: PlaceOrderCommand): Promise<Order> {
    const total = dto.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const order: Order = {
      id: randomUUID().slice(0, 8),
      userId: dto.userId,
      items: dto.items,
      shipping: dto.shipping ?? 'standard',
      total,
      status: 'placed',
    };

    return this.db.transaction(async (tx) => {
      await tx.insert(orders).values(order);
      // The transaction rides along as the dispatcher context: the fulfilment
      // this event starts commits with the order, or rolls back with it.
      await this.eventBus.publish(new OrderPlacedEvent(order), { transaction: tx });
      return order;
    });
  }
}
```

Argumen kedua dari `publish()` dan `publishAll()` adalah dispatcher context milik CQRS. `WorkflowsCqrsModule` membaca property `transaction`-nya dan meneruskannya ke `start()` dan `signal()`, sehingga instance dibuat melalui transaksi Anda, persis seperti opsi `transaction`. Dengan TypeORM, dispatcher context membawa `EntityManager` yang diberikan `dataSource.transaction()` ke callback-nya, di bawah property `transaction` yang sama. `publish()` selesai setelah workflow dimulai dan diberi sinyal, dan baru setelah itu event mencapai event handler dan saga Anda. Event yang tidak dipetakan oleh workflow mana pun langsung diteruskan tanpa perubahan. Controller mengeksekusi command: `POST /orders` mengeksekusi `PlaceOrderCommand`, dan webhook kurir mengeksekusi `MarkDeliveredCommand`, yang `MarkDeliveredHandler`-nya melakukan hal yang sama untuk pengiriman: memperbarui status pesanan dan menerbitkan `OrderDeliveredEvent` dalam satu transaksi, sehingga status dan sinyal di-commit bersama-sama.

Module ini membungkus publisher apa pun yang dimiliki event bus, sehingga publisher yang Anda atur dengan opsi `eventPublisher` milik `CqrsModule.forRoot()` (misalnya message broker) tetap menerima setiap event, setelah workflow. Mengganti `EventBus.publisher` setelah startup akan melewati workflow, sehingga startup akan gagal jika ada sesuatu yang melakukannya. Startup juga gagal ketika sebuah workflow memetakan event tetapi `WorkflowsCqrsModule` tidak diimpor, ketika satu class memetakan event yang sama dua kali, atau ketika `@StartOn()` memberikan key ke workflow tanpa batas per key. Ketika dua versi dari sebuah workflow didaftarkan, `@StartOn()` dari versi tertinggi yang menentukan apa yang dimulai, dan sebuah signal menjangkau instance yang sedang menunggu dari setiap versi, dikirim satu kali, sehingga deklarasi `@SignalOn()` mereka harus sepakat mengenai payload dan `id`-nya: `publish()` akan reject jika tidak sepakat.

Pemetaan tersebut berada di class workflow, sehingga setiap proses yang memublikasikan event yang dipetakan harus mendaftarkannya, termasuk proses yang tidak menjalankan workflow, seperti API yang hanya membuat pesanan. Daftarkan class dan store di sana seperti biasa, dan teruskan `worker: false` ke `WorkflowsModule.forRoot()`: proses tersebut akan memulai dan memberi signal ke workflow, sedangkan proses worker yang mengeksekusinya. Sebuah proses yang mengimpor `WorkflowsCqrsModule` tetapi tidak mendaftarkan workflow yang memetakan event tidak akan memulai maupun memberi signal apa pun, dan mencatat peringatan saat startup yang menyatakan hal tersebut.

##### Menjalankan command dari step

Sebuah step dapat menjalankan command. Teruskan idempotency key milik step bersamaan dengan command tersebut, dan minta handler meneruskannya ke sistem yang dipanggilnya:

```typescript
@@filename(orders/order-fulfilment.workflow)
const charge = await ctx.step(
  'charge-payment',
  ({ idempotencyKey }) => this.commandBus.execute(new ChargePaymentCommand(order, idempotencyKey)),
  {
    retry: { attempts: 5, backoff: { delay: '2s' } },
    compensate: (charge, { idempotencyKey }) => this.paymentsService.refund(charge.chargeId, idempotencyKey),
  },
);
```

`ChargePaymentHandler` memanggil `PaymentsService.charge()` dengan key tersebut, sehingga step yang diulang tidak pernah menagih dua kali, dan hasil command dicatat di jurnal seperti step lainnya. Sebuah step juga dapat memublikasikan event dan mengirim signal. Step berjalan setidaknya satu kali, sehingga event yang dipublikasikan dari sebuah step mungkin dipublikasikan lagi. Start yang dipetakan akan menemukan instance-nya, begitu pula `start()` tanpa `id` di dalam sebuah step: ia mendapatkan id yang diturunkan dari `idempotencyKey` milik step, nama workflow, dan urutannya di antara start workflow tersebut di step itu, serta pengulangan akan mengembalikan instance seperti saat pertama kali dimulai, termasuk input-nya. Signal yang dikirim dari dalam sebuah step, secara langsung atau melalui event yang dipetakan, disimpan satu kali: tanpa `id` sendiri, ia mendapatkan id yang diturunkan dari `idempotencyKey` milik step dan urutannya di antara signal step dengan nama dan key yang sama. Kirim signal tersebut dalam urutan tetap. Sebuah step yang mengirim beberapa signal dengan satu nama dan key secara bersamaan harus memberikan `id` tersendiri untuk masing-masing signal.

##### Jaminan setiap cara publikasi

Jaminannya bergantung pada bagaimana, dan kapan, event dipublikasikan:

| Cara event dipublikasikan | Start atau signal workflow | Jika proses mati atau penulisan gagal |
| --- | --- | --- |
| Di dalam transaksi Anda, dengan transaksi di dispatcher context | Commit bersamaan dengan penulisan Anda, atau tidak sama sekali | Tidak ada yang setengah jadi. Start atau signal yang gagal me-reject `publish()`, dan transaksi Anda di-rollback |
| Event milik aggregate, dari `commit()` dengan transaksi di dispatcher context (`@nestjs/cqrs` 12.1 atau lebih baru), atau dengan `publishAll()` di dalam transaksi Anda, seperti ditunjukkan di bawah | Commit bersamaan dengan penulisan Anda, atau tidak sama sekali | Seperti di atas: start atau signal yang gagal me-reject `commit()` atau `publishAll()`, dan transaksi Anda di-rollback |
| Setelah transaksi Anda commit | Ditulis sebelum `publish()` resolve | Crash di antara commit Anda dan publikasi akan menghilangkannya. Publikasikan lagi dari job rekonsiliasi: `id` milik start membuat hal itu aman, begitu pula milik signal jika `@SignalOn()` mengaturnya |
| Dari `commit()` tanpa transaksi, dari aggregate yang digabungkan dengan `EventPublisher` | Ditulis di luar transaksi Anda, di latar belakang kecuali Anda menunggu (await) `commit()` (12.1 atau lebih baru) | Hilang saat crash selagi tidak ada yang menunggunya, dan tertinggal ketika transaksi Anda di-rollback. Kegagalan dikirim ke `UnhandledExceptionBus` dan log, dan module mencatat peringatan satu kali per class event |
| Dari `commit()` tanpa transaksi, dari aggregate `@Publishable()` | Ditulis di luar transaksi Anda, di latar belakang kecuali Anda menunggu (await) `commit()` (12.1 atau lebih baru) | Hilang saat crash selagi tidak ada yang menunggunya, dan tertinggal ketika transaksi Anda di-rollback. Tanpa await, kegagalan menjadi unhandled promise rejection, yang menghentikan Node.js secara default. Tidak ada yang membedakannya dari `publish()` biasa, sehingga tidak ada peringatan |
| Dari sebuah workflow step | Satu kali, sesering apa pun step berjalan | Step yang diulang tidak memulai apa pun yang baru, dan tidak menyimpan signal kedua |

Sebuah aggregate yang digabungkan dengan `EventPublisher.mergeObjectContext()` atau `mergeClassContext()`, atau didekorasi dengan `@Publishable()`, memublikasikan event-nya dari `commit()`. Dengan `@nestjs/cqrs` 12.1 atau lebih baru, `commit()` menerima dispatcher context, seperti `publish()`, dan mengembalikan apa yang dikembalikan oleh event bus. Teruskan transaksi Anda ke sana dan await di dalam transaksi command handler: event milik aggregate tersebut kemudian memulai dan memberi signal ke workflow di dalam transaksi itu, dan `commit()` akan reject ketika start atau signal gagal, yang me-rollback transaksi tersebut:

```typescript
await order.commit({ transaction: tx });
```

`commit()` menghapus event milik aggregate saat menyerahkannya, sebelum workflow ditulis, sehingga setelah kegagalan, jalankan kembali command tersebut dengan aggregate yang baru dimuat.

Tanpa dispatcher context, `commit()` memublikasikan di luar transaksi Anda: workflow tetap dimulai, tetapi rollback akan meninggalkannya, dan crash sebelum ditulis akan menghilangkannya. Jangan biarkan ia memublikasikan event yang memulai atau memberi signal ke workflow. Dengan `@nestjs/cqrs` 12.0 atau lebih awal, `commit()` tidak menerima context dan tidak mengembalikan apa pun untuk ditunggu, sehingga publikasikan sendiri event milik aggregate, di dalam transaksi command handler, lalu bersihkan:

```typescript
await this.eventBus.publishAll(order.getUncommittedEvents(), { transaction: tx });
order.uncommit();
```

Module ini memberi tahu Anda ketika event yang dipetakan tiba dari `commit()` milik aggregate yang digabungkan tanpa transaksi: pertama kalinya, ia mencatat peringatan yang menyebutkan nama class event tersebut. Event milik aggregate `@Publishable()` tiba tanpa dispatcher context apa pun, seperti pemanggilan `publish()` biasa, sehingga tidak mendapatkan peringatan.

Event handler dan saga Anda tetap menerima setiap event, di memori, setelah workflow. Di dalam transaksi, keduanya berjalan sebelum transaksi di-commit, seperti sebelumnya, sehingga dapat bereaksi terhadap event yang transaksinya kemudian di-rollback. Saga yang mengubah satu event menjadi satu command dapat tetap menjadi saga. Saga yang mengingat event, seperti yang menunggu pembayaran setelah pesanan dibuat dan berhenti setelah satu jam, sebenarnya adalah workflow yang terselubung: mulai workflow dari event pertama, petakan event lainnya ke signal, dan biarkan `waitForSignal()` dengan `timeout` yang menangani penungguan secara durable.

#### Persiapan untuk produksi

##### Jaga jurnal tetap pendek

Setiap eksekusi memuat seluruh jurnal instance dan memutar ulang `run()` dari awal. Proses dengan jumlah langkah tetap menjaga jurnalnya tetap kecil, tetapi loop dengan satu langkah atau sleep di setiap putaran akan terus menambahkan entri selama berjalan, sehingga setiap eksekusi menjadi semakin lambat. Module ini memberikan peringatan ketika jurnal mencapai 1.000 entri atau 1 MB: sekali per instance, saat melewati batas tersebut, di log dan sebagai event `journal-large`. Setelah menyimpan 10.000 entri atau 10 MB, instance akan gagal sebelum mencatat entri berikutnya: kompensasinya berjalan, yang mungkin masih mencatat entrinya sendiri, dan berakhir sebagai `failed` dengan `WorkflowJournalLimitError`. Opsi `journal` pada module menggeser kedua batas tersebut. Sesuaikan ukurannya dengan workflow reguler terpanjang Anda dengan ruang cadangan, dan atur batas ke `Infinity` untuk menonaktifkannya:

```typescript
WorkflowsModule.forRoot({
  journal: { warnEntries: 500, maxEntries: 5_000 },
});
```

Proses yang berlangsung terus-menerus, seperti langganan pasir kucing bulanan, sebaiknya dilanjutkan di instance baru. Setelah satu tahun pengiriman, langkah terakhirnya memulai instance untuk tahun berikutnya, dan instance saat ini selesai:

```typescript
async run(ctx: WorkflowContext, subscription: Subscription) {
  for (let month = 1; month <= 12; month++) {
    await ctx.step(`ship-${month}`, ({ idempotencyKey }) => this.subscriptionsService.ship(subscription, idempotencyKey));
    await ctx.sleep(`wait-${month}`, '30d');
  }

  const next = { ...subscription, year: subscription.year + 1 };
  return ctx.step('continue', async () => {
    const { id } = await this.workflowClient.start(LitterSubscriptionWorkflow, next, {
      id: `subscription-${subscription.id}-${next.year}`,
    });
    return id;
  });
}
```

Langkah tersebut memulai instance berikutnya satu kali: langkah yang dicoba ulang akan menemukan instance yang sudah dimulainya. Instance baru memiliki jurnal baru dan id sendiri, sehingga tahun yang sudah selesai tetap dapat dibaca hingga retensi menghapusnya. Melanjutkan dengan id yang sama akan mengharuskan setiap store mengganti jurnal secara langsung di tempatnya, di bawah lease worker; id baru tidak memerlukan perubahan apa pun dari store. Ketika setiap putaran berdiri sendiri, jadwal (schedule) jauh lebih sederhana: jadwal memulai satu instance per kemunculan, masing-masing dengan jurnalnya sendiri, seperti yang ditunjukkan pada [Jalankan workflow sesuai jadwal](/reliability/workflows#menjalankan-workflow-sesuai-jadwal).

##### Enkripsi data yang disimpan workflow

Store menyimpan data yang ditangani workflow Anda: pesanan, tagihan, pengiriman. Agar data tersebut tidak dapat dibaca oleh siapa pun yang membaca database atau backup-nya, berikan module sebuah **payload codec**. `AesGcmPayloadCodec` mengenkripsi dengan AES-256-GCM, menggunakan kunci dari secret manager Anda. Buat di dalam factory module, yang dijalankan saat startup:

```typescript
@@filename(app.module)
import { AesGcmPayloadCodec, WorkflowsModule, WorkflowStorage } from '@nestjs/workflows';

WorkflowsModule.forRootAsync({
  useFactory: () => ({
    worker: {
      // ...as before
    },
    // Encrypts what the store keeps. The key comes from your secret manager, through the environment.
    codec: new AesGcmPayloadCodec({
      keys: { '2026-09': process.env.WORKFLOWS_KEY_2026_09! },
      current: '2026-09',
    }),
  }),
}),
```

Sebuah kunci terdiri dari 32 byte acak dalam format base64 (`openssl rand -base64 32`), dengan id pilihan Anda. Kunci yang hilang (variabel environment yang belum disetel), bukan base64, atau bukan 32 byte akan menggagalkan startup, dengan error yang menyebutkan namanya.

- **Apa yang dienkripsi**: semua yang menyimpan data Anda. Input dan output, hasil langkah dan checkpoint, payload signal, status kustom, alasan pembatalan, input jadwal, serta pesan dan stack error. Setiap payload dienkripsi menggunakan kunci yang diturunkan khusus untuknya, dengan lokasi penyimpanannya sebagai authenticated data, sehingga payload yang diubah, atau dipindahkan ke instance atau field lain, akan gagal didekripsi alih-alih dibaca. Payload sebesar 1 KiB atau lebih dikompresi terlebih dahulu. Jika payload mencampur rahasia dengan data yang dipilih penyerang, dan penyerang dapat melihat ukuran penyimpanan, nonaktifkan ini dengan `compress: false`.
- **Apa yang tetap dapat dibaca**, karena store mencocokkan, memfilter, mengurutkan, atau menghitung berdasarkan data tersebut: id, nama dan versi workflow, status, nama dan key signal, concurrency key dan rate-limit key, prioritas, tautan ke parent dan jadwal, nama entri jurnal, dan semua waktu. Error mempertahankan namanya, seperti `StepFailedError`. Jadi pilihlah id dan key yang tidak mengandung informasi sensitif: `order-71e1973d`, bukan alamat email. Di sini concurrency key adalah id pelanggan, yang dapat dibaca di `concurrency_key`.
- **Bentuk penyimpanan**: `$wf1:aes-256-gcm:2026-09.` diikuti oleh ciphertext, sebuah string di kolom JSON yang sama, sehingga store tidak memerlukan perubahan.

**Merotasi kunci.** Tambahkan sebuah kunci, dan jadikan sebagai `current`. Sebuah payload didekripsi dengan kunci yang mengenkripsinya, dan semua yang ditulis sejak saat itu menggunakan kunci saat ini. Tidak ada yang dienkripsi ulang secara massal: payload ditulis ulang seiring berjalannya instance, dan yang lama akan terhapus saat purge. Jadi tetap cantumkan sebuah kunci selama apa pun yang dienkripsinya masih mungkin dibaca: instance yang belum selesai, signal yang belum di-purge, dan jadwal yang disimpan dengannya. Input jadwal yang dideklarasikan disimpan ulang dengan kunci saat ini saat startup dan setiap menit, tetapi input jadwal yang di-upsert hanya diperbarui oleh `upsert()` berikutnya: `pause()` dan `resume()` mempertahankannya seperti yang tersimpan.

```typescript
codec: new AesGcmPayloadCodec({
  keys: {
    '2027-03': process.env.WORKFLOWS_KEY_2027_03!,
    '2026-09': process.env.WORKFLOWS_KEY_2026_09!,
  },
  current: '2027-03',
}),
```

Instance yang payload-nya memerlukan kunci yang tidak tercantum tidak dapat dibaca: `getStatus()` melempar error yang menyebutkan nama kunci tersebut, `list()` menampilkan instance tanpa payload-nya, dan worker akan membiarkannya sampai kunci tersebut kembali, lalu menjalankannya.

Menambahkan codec tidak merusak instance yang sedang berjalan: payload yang disimpan sebelumnya dibaca apa adanya, dan penulisan baru akan dienkripsi. Di situlah juga batas perlindungannya. Seseorang yang dapat menulis ke database dapat mengganti payload terenkripsi dengan payload biasa, dan membuatnya dibaca: codec melindungi apa yang dienkodenya dari pembacaan dan perusakan, bukan melindungi database dari pihak yang memiliki akses tulis.

Codec buatan Anda sendiri mengimplementasikan `WorkflowPayloadCodec`: sebuah `id`, yang disimpan bersama setiap payload, serta `encode()` dan `decode()`, yang menerima nilai dan lokasi penyimpanannya. Berikan class-nya ke `codec` agar Nest membuatnya, bersama dependensinya dari global module, seperti klien KMS. Untuk mengganti codec, cantumkan yang baru terlebih dahulu dan yang lama setelahnya: yang pertama mengenkode, dan setiap payload didekode oleh codec yang id-nya dibawa.

##### Checklist produksi

- Berikan `idempotencyKey` ke setiap side effect, termasuk kompensasi. Langkah dijalankan setidaknya sekali.
- Berikan `id` pada signal ketika pengirimnya dapat berjalan dua kali, seperti webhook yang dicoba ulang oleh pengirim atau message consumer. Signal yang dikirim dari sebuah langkah mendapatkannya secara otomatis.
- Panggil `enableShutdownHooks()`, dan jaga `shutdownTimeout` di bawah grace period platform Anda (default 30 detik di Kubernetes).
- Pilih `leaseDuration` dengan sengaja. Nilai ini menentukan berapa lama instance dari proses yang crash menunggu sebelum proses lain mengambil alih, dan proses yang event loop-nya terhenti lebih lama akan kehilangan instance-nya. Kedaluwarsa lease membandingkan timestamp yang ditulis oleh host yang berbeda, jadi jaga agar jam mereka tetap sinkron (NTP) dan `leaseDuration` jauh di atas selisih waktu di antara mereka.
- Daftarkan store di database Anda: `PostgresWorkflowStore`, `MySqlWorkflowStore`, atau buatan Anda sendiri. Di memori, atau di dalam file pada disk container, state akan hilang bersama instance: default in-memory kehilangan setiap pesanan yang berjalan saat restart, dan startup menolaknya di produksi. Jalankan contract suite terhadap store buatan Anda di CI, pada database-nya, dengan `concurrent: true`.
- Terapkan migrasi store sebelum versi baru dimulai, dengan `npx @nestjs/workflows migrate` atau tool migrasi Anda, dan periksa di CI dengan `npx @nestjs/workflows status`. Dengan `NODE_ENV=production`, store tidak melakukan migrasi saat startup: schema yang tertinggal justru akan menggagalkannya.
- Jalankan worker sebanyak yang Anda perlukan, di host sebanyak yang Anda inginkan. Sesuaikan ukuran connection pool untuk mereka: setiap instance yang berjalan memperbarui lease dan menulis jurnalnya melalui pool, dan setiap poll menahan satu koneksi untuk klaimnya.
- Mulai workflow di dalam transaksi yang menulis baris bisnisnya (`transaction: tx`, atau `EntityManager` dengan TypeORM), sehingga crash di antara keduanya tidak meninggalkan pesanan yang tidak ada yang memenuhi. Berikan transaksi tersebut, jangan pernah root database. Dengan CQRS, publikasikan event di dalam transaksi tersebut, dengan transaksi berada di dalam konteks dispatcher.
- Jaga transaksi yang mengirim signal tetap singkat: signal dan penangguhan yang mendaftarkan penungguan akan mengantre di belakangnya. Di PostgreSQL, gunakan READ COMMITTED, begitu juga isolasi default database: store menolak tingkat isolasi yang lebih ketat. Di MySQL, gunakan REPEATABLE READ atau READ COMMITTED, dan jalankan ulang transaksi ketika gagal karena deadlock (error 1213).
- Verifikasi tanda tangan webhook, dan kembalikan `2xx` hanya setelah transaksi yang berisi signal telah di-commit.
- Beri peringatan pada instance yang memerlukan penanganan manusia. `compensation_failed` berarti proses pembatalan menyerah di tengah jalan, dan instance `failed` dengan `WorkflowNonDeterminismError` berarti deploy merusak replay. `WorkflowClient.list()` menemukannya, dan [Arti setiap status](/reliability/workflows#arti-setiap-status) menjelaskan apa yang harus dilakukan pada masing-masing: `retry()` setelah penyebabnya diperbaiki, atau `delete()`. Untuk log dan metrik, berlangganan ke `WorkflowEvents.events$`, atau ke diagnostics channel `nestjs:workflows:*` yang dibaca oleh tool tracing tanpa Nest; [Event](/reliability/workflows#event) memetakannya ke dalam trace.
- Tandai titik tidak dapat kembali Anda dengan `ctx.commit()`. Sebelum titik itu, setiap kegagalan dan pembatalan akan membatalkan langkah-langkah yang telah selesai.
- Bersihkan (purge) instance yang telah selesai setiap malam dengan `purge()`, pada satu instance aplikasi, seperti yang ditunjukkan pada [Bersihkan instance yang telah selesai](/reliability/workflows#hapus-permanen-instance-yang-telah-selesai). Jaga agar `olderThan` lebih lama dari jendela pengiriman ulang pengirim mana pun: `id` sebuah signal hanya melakukan deduplikasi selama signal tersebut masih tersimpan.
- Jaga jurnal tetap pendek: batasi loop, dan lanjutkan loop yang tidak pernah berakhir di instance baru ([Jaga jurnal tetap pendek](/reliability/workflows#jaga-jurnal-tetap-pendek)). Berikan run timeout pada proses yang harus berhenti pada titik tertentu ([Beri batas waktu seluruh workflow](/reliability/workflows#memberikan-timeout-pada-seluruh-workflow)).
- Sesuaikan concurrency dan rate limit dengan apa yang dipanggil oleh langkah-langkah tersebut, dan deploy perubahannya ke setiap proses: masing-masing menerapkan batas dari kode yang dijalankannya. Begitu beberapa instance memiliki prioritas, berikan juga prioritas pada sisanya, karena instance tanpa prioritas akan dijalankan lebih dulu.
- Deploy jadwal yang dideklarasikan ke setiap proses yang mendaftarkan workflow-nya: hanya worker yang kodenya mendeklarasikan jadwal tersebut yang akan memulai kemunculannya. Jadwal yang dihapus oleh deploy, atau yang workflow-nya dihapus, tetap berjalan pada proses dengan kode lama, dan berhenti sekitar lima menit setelah proses terakhir tersebut dihentikan. Atur `missed` untuk pekerjaan yang tidak boleh dilewati ketika tidak ada worker yang aktif pada waktunya. Jika proses dengan kode lain berbagi database yang sama, jangan biarkan jadwal tanpa worker yang kodenya mendeklarasikannya selama lima menit: proses tersebut akan menghapusnya, dan jadwal akan dimulai ulang begitu ada worker yang berjalan.
- Enkripsi data yang disimpan store dengan sebuah codec, menggunakan kunci dari secret manager Anda ([Enkripsi data yang disimpan workflow](/reliability/workflows#enkripsi-data-yang-disimpan-workflow)). Tetap cantumkan kunci lama selama apa pun yang dienkripsinya masih mungkin dibaca, dan pilih id serta key yang tidak mengandung informasi sensitif: keduanya tetap dapat dibaca.

#### Referensi

##### Opsi module

`WorkflowsModule.forRoot()` menerima opsi-opsi berikut; `forRootAsync()` menerimanya dari `useFactory`, `useClass`, atau `useExisting` (sebuah class yang mengimplementasikan `WorkflowsOptionsFactory`). Token opsinya adalah `WORKFLOWS_MODULE_OPTIONS`. Store bukan merupakan opsi: daftarkan dengan `WorkflowStorage`, seperti pada [Simpan workflow di database Anda](/reliability/workflows#simpan-workflow-di-database-anda).

| Opsi | Default | Arti |
| --- | --- | --- |
| `worker.enabled` | `true` | Menjalankan loop polling. `worker: false` adalah singkatan untuk `enabled: false`: proses berjalan, mengirim sinyal, dan memeriksa workflow, serta `WorkflowWorker.drain()` menjalankan instance yang sudah jatuh tempo sesuai permintaan |
| `worker.id` | `hostname:pid:random` | Nama worker, ditampilkan sebagai `leaseOwner` milik instance |
| `worker.concurrency` | `10` | Jumlah instance yang dieksekusi proses ini secara bersamaan |
| `worker.pollInterval` | `'1s'` | Seberapa sering mencari instance yang sudah jatuh tempo. `start()` atau `signal()` lokal akan langsung membangunkan loop |
| `worker.leaseDuration` | `'30s'` | Berapa lama klaim tetap berlaku tanpa perpanjangan, sehingga menentukan berapa lama proses yang crash tetap menahan instance-nya |
| `worker.heartbeatInterval` | Sepertiga dari `leaseDuration` | Seberapa sering instance yang sedang berjalan memperpanjang lease-nya |
| `worker.shutdownTimeout` | `'10s'` | Berapa lama proses shutdown menunggu eksekusi yang sedang berjalan sebelum mengembalikannya |
| `retry` | 3 percobaan, `'1s'` berlipat ganda hingga `'5m'`, tanpa jitter | Nilai default untuk setiap step. Lihat field retry di bawah |
| `journal.warnEntries`, `journal.warnBytes` | `1000`, `1000000` | Pada salah satu batas tersebut, catat peringatan dan pancarkan `journal-large`, satu kali per instance ([Jaga journal tetap singkat](/reliability/workflows#jaga-jurnal-tetap-pendek)) |
| `journal.maxEntries`, `journal.maxBytes` | `10000`, `10000000` | Pada salah satu batas tersebut, gagalkan instance dengan `WorkflowJournalLimitError` sebelum mencatat entri lainnya. `Infinity` menonaktifkan pemeriksaan |
| `clock` | Clock sistem | Sebuah `WorkflowClock`. Pengujian meneruskan `ManualWorkflowClock` ([Uji dengan clock manual](/reliability/workflows#pengujian-dengan-clock-manual)) |
| `allowInMemoryStorage` | `false` | Dengan `NODE_ENV=production` dan tanpa store yang terdaftar, startup akan gagal; `true` tetap berjalan pada store in-memory |
| `codec` | Tidak ada | Sebuah `WorkflowPayloadCodec`, class-nya, atau daftar dari keduanya: yang pertama melakukan encode, dan masing-masing melakukan decode pada payload yang di-encode-nya ([Enkripsi apa yang disimpan workflow](/reliability/workflows#enkripsi-data-yang-disimpan-workflow)) |
| `isGlobal` | `true` | Mendaftarkan module secara global. Level teratas dari `forRoot()` dan `forRootAsync()` |

Opsi `retry` (milik module, `retry` milik step, atau `compensateRetry`-nya) berupa jumlah percobaan, `false` untuk satu percobaan saja, atau objek dengan field-field berikut. `retry` milik step digabungkan di atas milik module field demi field.

| Field | Default | Arti |
| --- | --- | --- |
| `attempts` | `3` | Total percobaan, termasuk yang pertama |
| `backoff.delay` | `'1s'` | Waktu tunggu sebelum retry pertama |
| `backoff.factor` | `2` | Pertumbuhan per retry; `1` menjaga waktu tunggu tetap konstan |
| `backoff.maxDelay` | `'5m'` | Batas maksimum untuk satu waktu tunggu |
| `backoff.jitter` | `'none'` | `'full'` (nol hingga waktu tunggu), `'equal'` (setengah hingga seluruhnya), atau `'none'` |
| `retryIf` | Setiap error | `(error, attempt) => boolean`: `false` langsung menggagalkan step |

`backoff` juga dapat berupa fungsi, `(attempt, error) => duration`. `NonRetryableStepError` tidak pernah di-retry.

##### Store PostgreSQL

`new PostgresWorkflowStore(options, workflowStorage)`, dari `@nestjs/workflows/postgres`, menerima opsi-opsi berikut:

| Opsi | Default | Arti |
| --- | --- | --- |
| `executor` | Wajib | Cara store mengakses database: `fromDrizzle(db)`, `fromTypeOrm(dataSource)`, `fromPg(pool)`, `fromPrisma(prisma, options)`, atau `fromKysely(db)` |
| `schema` | `'nest_workflows'` | Schema untuk tabel-tabelnya, yang dibuat oleh migrasi pertamanya. Huruf, angka, dan garis bawah, tidak diawali angka, maksimal 63 karakter |
| `migrate` | `true`, kecuali dengan `NODE_ENV=production` | Menerapkan migrasi yang tertunda saat aplikasi dimulai. Dengan `false`, startup gagal dengan `WorkflowSchemaError` selama schema masih tertinggal |

Setiap executor menerima client database Anda, dan jenis objek transaksi miliknya sendiri, yang kemudian diterima oleh `start()` dan `signal()` sebagai `transaction`:

| Executor | Menerima | Objek transaksi |
| --- | --- | --- |
| `fromDrizzle(db)` | Database PostgreSQL Drizzle, apa pun driver-nya | `tx` yang diberikan `db.transaction()` ke callback-nya |
| `fromTypeOrm(dataSource)` | `DataSource` bertipe `postgres`, atau `manager`-nya | `EntityManager` yang diberikan `dataSource.transaction()` ke callback-nya, atau `QueryRunner` setelah `startTransaction()` |
| `fromPg(pool)` | `Pool` node-postgres, atau `Client` yang terhubung | Sebuah client, seperti dari `pool.connect()`, setelah `BEGIN` |
| `fromPrisma(prisma, options)` | Client Prisma pada PostgreSQL, melalui driver adapter seperti `@prisma/adapter-pg` atau engine Prisma. `maxWait` (default `'10s'`) dan `timeout` (default `'1m'`) membatasi transaksi milik store sendiri | Client transaksi yang diberikan `prisma.$transaction()` ke callback-nya |
| `fromKysely(db)` | Instance `Kysely` dengan dialek PostgreSQL. Statement store melewati plugin-nya | Transaksi yang diberikan `db.transaction().execute()` ke callback-nya, atau transaksi terkontrol |

Method `migrate()` milik store langsung menerapkan migrasi yang tertunda, apa pun nilai opsi `migrate`, dan me-resolve dengan versi yang diterapkannya. `PostgresWorkflowStore.migrationSql()` mengembalikan SQL-nya, beserta pencatatannya. Opsinya adalah `schema`, versi tujuan `from` (default `0`, database baru) dan `to` (default: versi yang dibutuhkan package), serta `statementBreakpoints`, yang memisahkan statement dengan baris `--> statement-breakpoint` milik drizzle-kit. Dari versi 0, ini dimulai dengan `CREATE SCHEMA IF NOT EXISTS`, yang membutuhkan hak akses CREATE pada database: abaikan jika seseorang sudah membuat schema untuk Anda. `PostgresWorkflowStore.schemaVersion` adalah versi yang dibutuhkan package. Versi schema sendiri adalah yang tertinggi di tabel `migrations`-nya.

##### Store MySQL

`new MySqlWorkflowStore(options, workflowStorage)`, dari `@nestjs/workflows/mysql`, berjalan pada MySQL 8.4 LTS dan 9.x, serta menerima opsi-opsi berikut:

| Opsi | Default | Arti |
| --- | --- | --- |
| `executor` | Wajib | Cara store mengakses database: `fromDrizzle(db)`, `fromTypeOrm(dataSource)`, `fromMysql2(pool)`, `fromPrisma(prisma, options)`, atau `fromKysely(db)`, dari `@nestjs/workflows/mysql` |
| `schema` | `'nest_workflows'` | Awalan nama tabel-tabelnya (`nest_workflows_instances`...), di dalam database koneksi. Huruf kecil, angka, dan garis bawah, tidak diawali angka, maksimal 40 karakter |
| `migrate` | `true`, kecuali dengan `NODE_ENV=production` | Menerapkan migrasi yang tertunda saat aplikasi dimulai, satu statement pada satu waktu. Dengan `false`, startup gagal dengan `WorkflowSchemaError` selama tabel masih tertinggal |

| Executor | Menerima | Objek transaksi |
| --- | --- | --- |
| `fromDrizzle(db)` | Database MySQL Drizzle (`drizzle-orm/mysql2`) | `tx` yang diberikan `db.transaction()` ke callback-nya |
| `fromTypeOrm(dataSource)` | `DataSource` bertipe `mysql`, atau `manager`-nya | `EntityManager` yang diberikan `dataSource.transaction()` ke callback-nya, atau `QueryRunner` setelah `startTransaction()` |
| `fromMysql2(pool)` | Pool mysql2, atau sebuah koneksi | Sebuah koneksi, seperti dari `pool.getConnection()`, setelah `beginTransaction()` |
| `fromPrisma(prisma, options)` | Client Prisma pada MySQL, melalui `@prisma/adapter-mariadb`. `maxWait` (default `'10s'`) dan `timeout` (default `'1m'`) membatasi transaksi milik store sendiri, termasuk `migrate()`: naikkan `timeout` untuk itu, atau lakukan migrasi dari command line | Client transaksi yang diberikan `prisma.$transaction()` ke callback-nya |
| `fromKysely(db)` | Instance `Kysely` dengan `MysqlDialect`. Statement store melewati plugin-nya | Transaksi yang diberikan `db.transaction().execute()` ke callback-nya, atau transaksi terkontrol |

Saat startup, store memeriksa server dan koneksi: MySQL, bukan MariaDB; `sql_mode` yang ketat (`STRICT_TRANS_TABLES`, default MySQL), yang tanpanya MySQL akan memotong nilai yang terlalu panjang untuk kolomnya; dan sebuah database, tempat tabel-tabelnya berada. Store menghitung baris yang cocok dengan sebuah update, jadi biarkan flag `FOUND_ROWS` milik mysql2 tetap aktif, yang aktif secara default (adapter Prisma menyebutnya `foundRows`), dan biarkan SQL mode `NO_BACKSLASH_ESCAPES` tetap nonaktif.

Id, nama, dan kunci-kuncinya merupakan kolom berindeks dengan panjang terbatas, dalam satuan karakter:

| Kunci | Maksimal |
| --- | --- |
| Id instance, termasuk milik child (secara default `<parent id>/<workflow>#<n>`) dan milik instance yang dimulai oleh sebuah schedule (`<schedule id>@<time>`) | 255 |
| Id schedule | 230 |
| Nama workflow, nama sinyal, `key` dan `id`, concurrency key, rate-limit key | 255 |
| Nama entri journal: milik step, sleep, atau wait, serta yang ditambahkan oleh engine, seperti `$compensate:<step>` dan `$child:<child id>` | 512 |

Nama yang lebih panjang akan gagal dengan `RangeError` yang menyebutkannya, sebelum SQL apa pun dijalankan. `migrate()` dan `MySqlWorkflowStore.schemaVersion` sama dengan milik store PostgreSQL. `MySqlWorkflowStore.migrationSql()` menerima opsi yang sama dan mengembalikan pernyataan-pernyataan untuk diterapkan secara berurutan, masing-masing satu kali, dan `MySqlWorkflowStore.migrationStatements()` menerima `schema`, `from`, dan `to` lalu mengembalikannya satu pernyataan per string, untuk alat yang menjalankan satu pernyataan per panggilan. Versi sebuah schema adalah versi tertinggi yang diterapkan di tabel `<schema>_migrations`-nya.

##### Baris perintah

`npx @nestjs/workflows` menerapkan migrasi dari salah satu store pada langkah deploy atau memeriksanya di CI. Perintah ini menerima `--url` (default `DATABASE_URL`) dan `--schema` (default `nest_workflows`). URL menentukan store yang dipilih: `postgres://` atau `postgresql://` untuk PostgreSQL, yang memerlukan `pg` terinstal, dan `mysql://` untuk MySQL, yang memerlukan `mysql2`.

| Perintah | Fungsinya |
| --- | --- |
| `migrate` | Menerapkan migrasi yang tertunda, seperti yang dilakukan `migrate: true` saat startup |
| `status` | Mencetak versi schema dan versi yang dibutuhkan package, serta keluar dengan kode 1 selama schema masih tertinggal |
| `sql` | Mencetak SQL dari `migrationSql()`, dari `--from` hingga `--to`, tanpa database: SQL PostgreSQL, atau SQL MySQL dengan `--dialect mysql`. `--statement-breakpoints` memisahkan pernyataan untuk drizzle-kit |

##### Kontrak store

`PostgresWorkflowStore` dan `MySqlWorkflowStore` mengimplementasikan interface `WorkflowStore`. Untuk database lain, implementasikan interface tersebut dalam provider Anda sendiri. JSDoc pada setiap method di `WorkflowStore` menjelaskan apa yang harus dilakukan method tersebut, dan race condition mana yang dicegah oleh setiap aturan.

**Registrasi.** Store adalah provider singleton biasa yang memanggil `registerSource(this)` pada `WorkflowStorage` yang dapat di-inject di dalam constructor-nya. Registry segera memeriksa bentuknya, menolak registrasi kedua kecuali menyertakan `replace: true`, dan mengunci saat `WorkflowsModule` melakukan inisialisasi sambil mencatat store yang digunakan. Provider request-scoped, provider di dalam module lazy-loaded, atau lifecycle hook mendaftar terlalu terlambat dan akan melempar error. Tanpa ada yang terdaftar, module menggunakan `InMemoryWorkflowStore`: restart akan menghilangkan semua instance yang sedang berjalan, dan dua proses tidak membagikannya. Store tersebut juga tidak dapat bergabung dengan transaksi Anda, sehingga `start()` dan `signal()` dengan `transaction` langsung menulis, dan mencatat peringatan pada kali pertama. Dengan `NODE_ENV=production`, startup justru gagal dengan error yang menyebutkan store bawaan package dan interface yang harus diimplementasikan, kecuali Anda mengatur `allowInMemoryStorage: true` di opsi module.

**Atomisitas.** Worker, sinyal, pembatalan, percobaan ulang, pembersihan, dan jadwal saling beradu melalui store. `claim()` tidak boleh menyewakan satu instance kepada dua worker, `write()` hanya boleh menulis selama masa sewa worker masih berlaku, dan `signal()` tidak boleh melewati instance yang sedang ditangguhkan. Jadi, setiap method yang mengubah state harus berupa satu pernyataan bersyarat, atau satu transaksi dengan lock yang tepat, tidak pernah pembacaan yang diikuti penulisan. Dua method bersifat opsional: `createInTransaction()` dan `signalInTransaction()`, yang dipanggil oleh `start()` dan `signal()` dengan objek transaksi Anda apa adanya. Keduanya harus menulis melalui objek transaksi tersebut, dan menolak root handle, yang penulisannya melakukan commit sendiri. Pada PostgreSQL, `signalInTransaction()` juga menolak transaksi yang bukan READ COMMITTED, karena bangunnya dapat melewatkan penantian yang di-commit setelah snapshot-nya.

**Uji** dengan suite dari `@nestjs/workflows/testing`. `workflowStoreContract()` mengembalikan kontrak sebagai kasus uji, termasuk race condition, untuk test runner mana pun. Pengujian dalam tutorial menjalankannya terhadap `PostgresWorkflowStore` melalui Drizzle, dan terhadap `MySqlWorkflowStore` pada MySQL, sebagaimana Anda menjalankannya terhadap store Anda, dengan fungsi yang mengembalikan store pada tabel yang dikosongkan:

```typescript
@@filename(test/drizzle-workflow.store.spec)
// The concurrency cases run too; with one connection, PGlite runs them one statement at a time.
const cases = workflowStoreContract(() => freshStore(db), { concurrent: true, transaction: (work) => db.transaction(work) });
for (const c of cases) {
  it(c.name, c.run);
}
```

Dengan `concurrent: true`, suite menguji persaingan klaim (termasuk di bawah batas), sinyal, penangguhan, penulisan akhir child, pembatalan dan penghentian, percobaan ulang, pembersihan, dan klaim jadwal satu sama lain: misalnya 60 sinyal melawan 60 penangguhan. Jalankan juga di server database dengan connection pool, tempat store tanpa lock yang tepat akan gagal. Dengan `transaction`, sebuah fungsi yang membuka salah satu transaksi Anda, kasus uji untuk dua method opsional juga akan dijalankan. Pengujian internal package menjalankan suite ini terhadap store Drizzle yang ditulis manual, sebagai bukti bahwa store yang ditulis mengikuti interface akan lolos.

Package yang dibangun di atas engine ini, seperti job queue, mengambil bagian yang tidak bergantung pada penyimpanan (clock, percobaan ulang, codec payload, batas, loop worker bersewa, dan jadwal) dari `@nestjs/workflows/core`; aplikasi tidak membutuhkannya.

##### Opsi panggilan

| Panggilan | Opsi | Dijelaskan di |
| --- | --- | --- |
| `@Workflow(name, options)` | `version` (default `1`), `timeout` (timeout eksekusi; default tidak ada), `concurrency` (`limit`, dan fungsi `key` untuk batas per kunci; masing-masing satu di dalam array), `rateLimit` (`max`, `duration`, dan fungsi `key`; masing-masing satu di dalam array), `schedules` (lihat opsi jadwal di bawah) | [Deploy perubahan dengan aman](/reliability/workflows#deploy-perubahan-dengan-aman), [Berikan timeout pada seluruh workflow](/reliability/workflows#memberikan-timeout-pada-seluruh-workflow), [Batasi jumlah yang berjalan bersamaan](/reliability/workflows#batasi-jumlah-yang-berjalan-bersamaan), [Jalankan workflow sesuai jadwal](/reliability/workflows#menjalankan-workflow-sesuai-jadwal) |
| `ctx.step(name, fn, options)` | `retry`, `timeout`, `heartbeatTimeout`, `compensate`, `compensateRetry` | [Tulis workflow](/reliability/workflows#tulis-workflow), [Langkah yang berjalan lama](/reliability/workflows#step-yang-berjalan-lama) |
| `ctx.waitForSignal(name, signal, options)` | `key`, `timeout` (menghasilkan `null` saat terlewati), `match` (filter murni atas payload) | [Tunggu webhook pengiriman](/reliability/workflows#menunggu-webhook-pengiriman) |
| `ctx.sleep(name, duration)` | Durasi, atau objek dengan `until` (`Date` atau milidetik epoch) | [Tidur selama seminggu, lalu minta ulasan](/reliability/workflows#tidur-selama-seminggu-lalu-minta-ulasan) |
| `ctx.waitForAny(name, conditions)` | Objek berisi kondisi: `ctx.signalWait(signal, options)` (`key`, `match`), `ctx.timer(duration)` (durasi, atau objek dengan `until`), atau handle milik child. Menghasilkan `key` dan `value` dari pemenang | [Tunggu mana yang datang lebih dulu](/reliability/workflows#menunggu-mana-pun-yang-datang-lebih-dulu) |
| `ctx.startChild(workflow, input, options)`, `ctx.executeChild(workflow, input, options)` | `id` (default id induk, nama workflow, dan hitungan, seperti `order-71e1973d/shipment#1`), `version`, `timeout`, `parentClose` (`'cancel'`, `'terminate'`, atau `'abandon'`; default `'cancel'`), `priority` (default milik induk), `concurrencyKey`, `rateLimitKey` | [Mulai child workflow](/reliability/workflows#memulai-child-workflow) |
| `ctx.setStatus(status)` | Nilai JSON hingga 16 KiB, atau `undefined` untuk menghapusnya | [Laporkan statusnya](/reliability/workflows#laporkan-statusnya) |
| `ctx.schedule` | Bukan panggilan: `id` jadwal dan waktu `at` dari kemunculan yang memulai instance, atau `null` | [Jalankan workflow sesuai jadwal](/reliability/workflows#menjalankan-workflow-sesuai-jadwal) |
| `WorkflowClient.start(workflow, input, options)` | `id` (default UUID acak, atau di dalam langkah satu yang diturunkan dari langkah tersebut), `version` (default yang tertinggi yang terdaftar), `timeout` (default milik decorator), `transaction`, `priority` (1 hingga 2.097.151, lebih kecil didahulukan; default tidak ada, yang mendahului semua), `concurrencyKey`, `rateLimitKey` (sebagai pengganti kunci yang dihitung batas) | [Mulai bersama pesanan](/reliability/workflows#mulai-bersama-pesanan), [Batasi jumlah yang berjalan bersamaan](/reliability/workflows#batasi-jumlah-yang-berjalan-bersamaan) |
| `WorkflowClient.signal(signal, payload, options)` | `key`, `id` (menyimpan sinyal dengan nama dan id yang sama satu kali; diturunkan dari langkah di dalam langkah), `transaction` | [Tunggu webhook pengiriman](/reliability/workflows#menunggu-webhook-pengiriman), [Dengan CQRS](/reliability/workflows#dengan-cqrs) |
| `WorkflowClient.startAndWait(workflow, input, options, wait)` | Opsi `start()`, kecuali `transaction`, dan opsi `result()` sebagai `wait` | [Tunggu hasil](/reliability/workflows#menunggu-hasil) |
| `WorkflowClient.result(id, options)` | `timeout` (wall-clock; default tidak ada), `signal` (berhenti menunggu saat dibatalkan) | [Tunggu hasil](/reliability/workflows#menunggu-hasil) |
| `WorkflowClient.getStatus(id, options)` | `journal`, `children` | [Laporkan statusnya](/reliability/workflows#laporkan-statusnya), [Mulai child workflow](/reliability/workflows#memulai-child-workflow) |
| `WorkflowClient.cancel(id, reason)`, `terminate(id, reason)` | Tidak ada | [Biarkan dukungan pelanggan membatalkan pesanan](/reliability/workflows#membiarkan-dukungan-pelanggan-membatalkan-pesanan), [Coba ulang, hapus, atau hentikan](/reliability/workflows#ulangi-hapus-atau-hentikan) |
| `WorkflowClient.list(filter)` | `status` (satu atau daftar), `workflow`, `version`, `parentId`, `scheduleId`, `limit` (default `100`), `offset` | [Deploy perubahan dengan aman](/reliability/workflows#deploy-perubahan-dengan-aman) |
| `WorkflowClient.retry(id, options)` | `timeout` (timeout eksekusi baru mulai sekarang, atau `false` untuk tidak ada; default milik instance) | [Coba ulang, hapus, atau hentikan](/reliability/workflows#ulangi-hapus-atau-hentikan) |
| `WorkflowClient.delete(id, options)` | `force` (hapus instance yang belum selesai juga; default `false`) | [Coba ulang, hapus, atau hentikan](/reliability/workflows#ulangi-hapus-atau-hentikan) |
| `WorkflowClient.purge(options)` | `olderThan` (wajib), `status` (default `completed`, `failed`, dan `cancelled`), `batchSize` (default `500`) | [Bersihkan instance yang telah selesai](/reliability/workflows#hapus-permanen-instance-yang-telah-selesai) |
| `WorkflowClient.schedules`, atau `WorkflowSchedules` yang dapat di-inject | `upsert(id, options)` (opsi jadwal, dengan `workflow`, serta opsional `version` dan `input` JSON), `get(id)`, `list(filter)` (`workflow`, `limit`, `offset`), `remove(id)`, `pause(id)` dan `resume(id)` (keduanya tidak mengenkripsi ulang input yang tersimpan), `trigger(id)` (di dalam proses yang mendaftarkan workflow, kecuali jadwal mengunci `version`), dan `preview(schedule, options)` (id atau waktu jadwal; `from`, dan `count`, default `10`) | [Jalankan workflow sesuai jadwal](/reliability/workflows#menjalankan-workflow-sesuai-jadwal) |
| `@StartOn(event, options)` | `id` (wajib), `input` (default event), `priority`, `concurrencyKey`, `rateLimitKey` (seperti `start()`: nilai, atau fungsi dari event, di mana `undefined` membiarkan default) | [Dengan CQRS](/reliability/workflows#dengan-cqrs) |
| `@SignalOn(event, options)` | `signal`, `key`, `id`, `payload` (default event) | [Dengan CQRS](/reliability/workflows#dengan-cqrs) |
| `EventBus.publish(event, context)`, `publishAll(events, context)`, `commit(context)` milik aggregate (`@nestjs/cqrs` 12.1 atau lebih baru) | `transaction`, dibaca dari konteks dispatcher setelah `WorkflowsCqrsModule` diimpor | [Dengan CQRS](/reliability/workflows#dengan-cqrs) |

Fungsi dari sebuah step menerima `idempotencyKey`, `attempt`, `signal`, `progress`, dan `heartbeat()`; sebuah kompensasi menerima hal yang sama, ditambah alasan mengapa workflow sedang dibatalkan.

Sebuah jadwal, yang dideklarasikan di `@Workflow()` atau disimpan dengan `upsert()`, menerima opsi-opsi berikut:

| Opsi | Bawaan | Arti |
| --- | --- | --- |
| `id` | Wajib di `@Workflow()` | Unik di seluruh aplikasi: huruf, digit, `.`, `:`, `_`, dan `-`. `upsert()` menerimanya sebagai argumen pertamanya |
| `cron`, `every`, `rrule` | Salah satu dari ketiganya wajib | Ekspresi cron 5 field, atau 6 field dengan detik di awal; interval minimal satu detik, dihitung dari `startAt`; atau aturan perulangan RFC 5545 |
| `tz` | `'UTC'` | Zona waktu IANA untuk `cron` dan `rrule`. Tidak digunakan dengan `every` |
| `startAt`, `endAt` | Tidak ada | Tidak ada kemunculan sebelum `startAt`, atau setelah `endAt` |
| `limit` | Tidak ada | Berapa banyak kemunculan yang dijalankan sebelum berakhir |
| `missed` | `'skip'` | Kemunculan saat tidak ada worker yang aktif untuk memulainya: `'skip'`, `'once'`, atau `'all'` |
| `overlap` | `'skip'` | Kemunculan yang jatuh tempo saat instance yang dimulainya belum selesai: `'skip'`, `'allow'`, `'cancel-previous'`, atau `'buffer-one'` |
| `priority` | Tidak ada | Prioritas dari instance yang dimulainya |
| `input` | Tidak ada | Input untuk instance: sebuah nilai JSON, atau di `@Workflow()` sebuah fungsi dari kemunculan tersebut |

##### Event

`WorkflowEvents.events$` memancarkan setiap event, dan memublikasikannya pada channel diagnostik `nestjs:workflows:<type>`, misalnya `nestjs:workflows:step-failed`. Setiap payload memiliki `type`, `id` (instance), `workflow`, `version`, dan `at` (waktu engine, dalam milidetik).

| Event | Field lainnya | Kapan |
| --- | --- | --- |
| `workflow-started` | Tidak ada | Eksekusi pertama dari sebuah instance dimulai |
| `workflow-resumed` | `run` | Eksekusi berikutnya dimulai: setelah menunggu, sleep, percobaan ulang, atau crash |
| `workflow-suspended` | `wakeAt`, `waits` | Sebuah eksekusi menjeda sementara instance |
| `step-completed` | `step`, `attempt`, `durationMs` | Percobaan step berhasil |
| `step-failed` | `step`, `attempt`, `error`, `retryAt` | Percobaan step gagal; `retryAt` bernilai `null` saat step menyerah |
| `signal-received` | `wait`, `signal`, `signalId` | Sebuah wait menerima signal |
| `signal-timed-out` | `wait`, `signal` | Batas waktu wait terlewati tanpa signal yang cocok |
| `workflow-compensating` | `error` | Instance gagal atau dibatalkan, dan mulai melakukan pembatalan |
| `step-compensated` | `step`, `attempt` | Kompensasi sebuah step selesai |
| `workflow-completed` | `output` | Instance selesai |
| `workflow-failed` | `error` | Instance gagal, setelah kompensasinya dijalankan |
| `workflow-cancelled` | `error` | Instance dibatalkan, setelah kompensasinya dijalankan; `error.message` adalah alasannya |
| `workflow-compensation-failed` | `error` | Sebuah kompensasi menyerah di tengah jalan. Memerlukan tindakan manusia |
| `journal-large` | `entries`, `bytes` | Journal mencapai `journal.warnEntries` atau `journal.warnBytes`; sekali per instance |
| `workflow-retried` | `from`, `error` | `retry()` membuka kembali instance `failed` atau `compensation_failed`; `error` adalah error yang sebelumnya terjadi |
| `workflow-deleted` | `status` | `delete()` menghapus sebuah instance; `status` adalah status yang sebelumnya dimilikinya |
| `custom-status` | `status` | Sebuah penulisan mengubah status kustom instance |
| `child-started` | `child`, `childWorkflow`, `childVersion` | Instance memulai sebuah child |
| `schedule-skipped` | `reason` (`'missed'` atau `'overlap'`), `from`, `to` | Sebuah jadwal melewati kemunculan. Nilai `id`-nya adalah id milik jadwal tersebut |

Sebuah instance dipetakan ke satu trace, proses mana pun yang menjalankannya selama berhari-hari atau berminggu-minggu, sehingga jadikan `id` instance sebagai kunci trace. Instance adalah root span, dari `workflow-started` hingga event akhirnya (`workflow-completed`, `workflow-failed`, `workflow-cancelled`, atau `workflow-compensation-failed`). Setiap eksekusi adalah child span, dari `workflow-started` atau `workflow-resumed` hingga `workflow-suspended` atau event akhir. Setiap percobaan step adalah span di dalamnya yang berakhir pada `step-completed`, yang nilai `durationMs`-nya menunjukkan waktu mulainya, atau pada `step-failed`. Event lainnya merupakan event pada span eksekusi tersebut. Alat tracing berlangganan ke channel diagnostik, sehingga hal ini tidak memerlukan kode di dalam aplikasi Anda.

##### Error

Error dari package ini meng-extend `WorkflowError`, kecuali dua error yang merupakan alur kontrol atau untuk Anda lempar sendiri. Error yang ditemukan pada instance yang gagal tercantum berdasarkan namanya, di dalam `error` miliknya.

| Error | Status HTTP | Muncul ketika |
| --- | --- | --- |
| `WorkflowIdConflictError` | `409` | `start()` dengan id yang sudah ada, tetapi workflow atau input berbeda, `signal()` dengan `id` yang sudah digunakan untuk signal yang sama dengan key lain, atau `startChild()` dengan id yang digunakan oleh workflow, parent, atau input lain |
| `WorkflowNotFoundError` | `404` | `cancel()`, `terminate()`, `retry()`, `delete()`, atau `result()` untuk id yang tidak dikenal, method jadwal dengan id jadwal yang tidak dikenal, atau `start()` maupun `trigger()` dari jadwal untuk workflow yang tidak dapat di-resolve oleh aplikasi ini |
| `WorkflowStateError` | `409` | `retry()` pada instance yang bukan `failed` atau `compensation_failed`, atau yang kompensasinya sudah berjalan; `delete()` pada instance yang belum selesai tanpa `force`; salah satunya berpacu dengan perubahan lain pada instance; `upsert()` atau `remove()` pada jadwal yang dideklarasikan |
| `NonRetryableStepError` | Tidak ada | Anda melemparkannya dari sebuah step untuk menggagalkan step tanpa percobaan ulang |
| `StepFailedError` | Tidak ada | Di dalam `run()`, sebuah step menyerah; `step`, `attempts`, serta nama dan pesan error aslinya sebagai `cause` |
| `StepTimeoutError` | Tidak ada | Sebuah percobaan step melewati `timeout` atau `heartbeatTimeout`. Dicoba ulang |
| `WorkflowFailedError` | Tidak ada | `ctx.fail()` menggagalkan instance. Juga menjadi penolakan dari `result()` dan `startAndWait()` untuk instance yang berakhir tanpa selesai, dengan `instanceId`, `status`, dan error-nya sebagai `cause` |
| `ChildWorkflowFailedError` | Tidak ada | Sebuah child gagal, dibatalkan, atau dihentikan: error yang dilempar `ctx.executeChild()` dan `result()` milik child di parent, dengan `workflow`, `instanceId`, `status`, dan error milik child sebagai `cause`. Meng-extend `WorkflowFailedError` |
| `WorkflowResultTimeoutError` | Tidak ada | `result()` atau `startAndWait()` menunggu melewati `timeout`, dengan `instanceId` dan `timeoutMs`. Instance tetap berjalan |
| `WorkflowDefinitionError` | Tidak ada | Sebuah nama digunakan dua kali dalam satu run, atau pemanggilan `ctx` di dalam sebuah step. Instance gagal tanpa kompensasi |
| `WorkflowNonDeterminismError` | Tidak ada | Sebuah deploy mengganti nama, menghapus, atau mengurutkan ulang step yang telah di-journal oleh instance yang sedang berjalan. Meng-extend `WorkflowDefinitionError`. [Deploy perubahan dengan aman](/reliability/workflows#deploy-perubahan-dengan-aman) |
| `WorkflowInterrupt` | Tidak ada | Alur kontrol engine (penjedaan, pembatalan). Lempar ulang; `isWorkflowInterrupt()` mengidentifikasinya |
| `WorkflowTimeoutError` | Tidak ada | Hanya berdasarkan nama, pada instance yang melewati batas waktu run-nya: instance melakukan kompensasi dan gagal |
| `WorkflowCancelledError` | Tidak ada | Hanya berdasarkan nama, pada instance yang dibatalkan: pesannya adalah alasannya |
| `WorkflowTerminatedError` | Tidak ada | Hanya berdasarkan nama, pada instance yang dihentikan, yang berakhir sebagai `cancelled`: pesannya adalah alasannya |
| `WorkflowDeletedError` | Tidak ada | Hanya berdasarkan nama, sebagai cause dari `ChildWorkflowFailedError` milik parent, ketika `delete()` dengan `force` menghapus child sebelum berakhir |
| `WorkflowJournalLimitError` | Tidak ada | Hanya berdasarkan nama, pada instance yang journal-nya mencapai `journal.maxEntries` atau `journal.maxBytes`: instance melakukan kompensasi dan gagal |
| `WorkflowSchemaError` | Tidak ada | Schema dari `PostgresWorkflowStore` atau `MySqlWorkflowStore` tertinggal dari migrasi package saat `migrate` dimatikan, atau penerapannya gagal (`cause`; pada MySQL, pesan menyebutkan pernyataan tempat eksekusi berikutnya dilanjutkan): startup dan setiap pemanggilan gagal hingga diperbaiki. Disertai `schema`, `version`, dan `requiredVersion`. Dari `@nestjs/workflows/postgres` dan `@nestjs/workflows/mysql` |

`MySqlWorkflowStore` juga menolak id, nama, atau key yang lebih panjang dari kolomnya dengan `RangeError`, sebelum SQL apa pun dijalankan ([Store MySQL](/reliability/workflows#store-mysql)). Deadlock di dalam transaksi Anda akan muncul sebagai error 1213 dari MySQL, yang tidak dicoba ulang oleh store karena MySQL juga melakukan rollback pada penulisan Anda.
