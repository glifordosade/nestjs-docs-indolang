### Webhooks

`@nestjs/webhooks` mengirimkan webhook yang ditandatangani dan dicoba ulang kepada mitra Anda setelah transaksi di-commit, serta memverifikasi webhook yang Anda terima berdasarkan raw body-nya.

> info **Petunjuk** Untuk webhook penyedia pembayaran pada toko lengkap, ikuti [Terima pembayaran dengan webhook di Node.js](/tutorials/payments-webhooks).

Sebuah toko daring makanan dan perlengkapan kucing menjual produk kepada tempat penampungan kucing dan reseller yang membeli dalam jumlah besar melalui API-nya. Northside Pet Supplies, seorang reseller, memesan barang dan ingin mengetahui kapan pesanannya dikirim serta kapan dibatalkan tanpa melakukan polling: melalui webhook ke sistem gudangnya. Toko tersebut juga menerima webhook: penyedia pembayaran melaporkan pembayaran, dan kurir melaporkan pengiriman. Kedua arah tersebut tampak sederhana, dan keduanya dapat bermasalah dengan cara yang sama:

- **Pengiriman.** Pemanggilan `fetch()` setelah pesanan di-commit akan hilang jika proses berhenti di tengah jalan, dan tetap terkirim untuk transaksi yang akhirnya di-rollback. Percobaan ulang mengirimkan event yang sama dua kali tanpa memberi tahu mitra. Setiap mitra menulis verifikatornya sendiri untuk tanda tangan buatan sendiri. Mitra yang sedang mati selama satu jam akan terus dibombardir request, endpoint yang sudah mati tidak pernah dimatikan, dan tidak ada yang bisa menjawab "apakah Anda sudah mengirimkannya?". Selain itu, URL yang diketikkan mitra adalah celah server-side request forgery yang siap terjadi: `https://169.254.169.254/` merespons dengan kredensial cloud.
- **Penerimaan.** Tanda tangan diperiksa pada body yang sudah di-parse dan di-serialize ulang oleh framework (satu spasi tambahan saja merusaknya, dan body yang dimodifikasi bisa lolos), dibandingkan menggunakan `===` alih-alih dalam waktu konstan (constant time), tanpa rentang waktu (timestamp window), dan event yang dikirim ulang menjalankan handler dua kali: pesanan ditandai lunas dua kali, atau dikirim dua kali.

`@nestjs/webhooks` menjadikan kedua arah tersebut cukup satu hal untuk dikonfigurasi. Webhook keluar melewati [outbox](/reliability/outbox): `webhooks.dispatch()` menambahkan pesan dalam transaksi yang sama dengan pesanan, dan setelah commit sebuah worker menyebarkannya ke endpoint mitra, menandatangani setiap request sesuai spesifikasi [Standard Webhooks](https://www.standardwebhooks.com), mencoba ulang dengan backoff selama sekitar dua hari, menyimpan log setiap percobaan, dan melakukan replay berdasarkan permintaan. Webhook masuk cukup dengan satu decorator, `@VerifyWebhook()`, yang memeriksa tanda tangan pada raw body dan melewati pengiriman ulang.

Dalam tutorial ini, Anda akan menambahkan webhook ke API pesanan toko, di PostgreSQL dengan Drizzle:

- Mitra berlangganan `order.shipped` dan `order.cancelled` melalui API, dan melihat secret mereka satu kali.
- API mengirimkan webhook setelah commit, sudah ditandatangani, dan mencobanya ulang selama mitra sedang tidak aktif.
- Mitra membaca log pengiriman mereka, dan meminta replay.
- API menerima webhook pembayaran dari penyedia pembayaran (Standard Webhooks) dan webhook pengiriman dari kurir (skema Stripe), diverifikasi pada raw body dan diproses tepat satu kali.
- Secret dirotasi tanpa jeda, dan URL yang mengarah ke dalam jaringan internal toko akan ditolak.

#### Instalasi

Untuk memulai, instal dependensi yang diperlukan:

```bash
$ npm i --save @nestjs/webhooks
```

Tutorial ini berjalan di PostgreSQL, melalui [Drizzle ORM](https://orm.drizzle.team) dan [`@nestjs/drizzle`](/data/drizzle) dengan driver `pg`: endpoint dan log pengiriman disimpan di database yang sama dengan tempat pesanan disimpan, pada server database yang bertahan lebih lama dari instance aplikasi mana pun. Menggunakan TypeORM, atau MySQL? Ikuti tutorial ini, lalu lihat "With TypeORM" dan "With MySQL" di [Simpan webhook di database Anda](/http/webhooks#menyimpan-webhook-di-database-anda) untuk mengetahui perubahannya.

Webhook keluar adalah pesan outbox, dan webhook masuk dideduplikasi menggunakan inbox milik outbox, sehingga aplikasi juga menjalankan outbox (`@nestjs/outbox`, diinstal dan disiapkan dalam [tutorial outbox](/reliability/outbox)).

Aplikasi contoh, yakni API pesanan toko daring, menyimpan katalognya, mitra yang memanggilnya, dan pesanan mereka dalam tiga tabel miliknya sendiri, yang dibaca dan ditulis oleh bagian-bagian selanjutnya. Itu adalah data milik contoh aplikasi, bukan sesuatu yang dibutuhkan oleh webhook: tabel milik webhook dan outbox berada pada store masing-masing, yang membuatnya sendiri, seperti yang ditunjukkan dalam [Simpan webhook di database Anda](/http/webhooks#menyimpan-webhook-di-database-anda).

`products` adalah katalognya:

| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `id` | `text` | Primary key, seperti `salmon-kibble-2kg` |
| `name` | `text` | Nama tampilan, seperti `Salmon kibble, 2 kg` |
| `price` | `integer` | Dalam sen |

`partners` menyimpan tempat penampungan kucing dan reseller yang membeli dalam jumlah besar melalui API, dan menerima webhook-nya:

| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `id` | `text` | Primary key, seperti `northside` |
| `name` | `text` | Nama tampilan, seperti `Northside Pet Supplies` |
| `api_key_hash` | `text` | SHA-256 dari kunci API mitra, dalam format hex. Unik |

`orders` menyimpan pesanan mitra, yang nilai `status`-nya berubah dari `placed` ke `paid` dan `shipped`, atau ke `cancelled`:

| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `id` | `text` | Primary key |
| `partner_id` | `text` | Merujuk ke `partners.id` |
| `items` | `jsonb` | Baris pesanan dalam bentuk array JSON: `productId`, `quantity`, dan `price` satuan untuk setiap baris (dalam sen) |
| `total` | `integer` | Dalam sen |
| `status` | `text` | `placed`, `paid`, `shipped`, atau `cancelled` |
| `payment_id` | `text` | Nullable: diisi saat pesanan dibayar |
| `tracking_number` | `text` | Nullable: diisi saat pesanan dikirim |

Kolom lainnya tidak bersifat nullable.

Katalog ini memiliki dua produk, `salmon-kibble-2kg` seharga 2499 sen dan `clumping-litter-10l` seharga 1599 sen, serta dua mitra memiliki contoh kunci API (terbitkan kunci asli dari proses onboarding mitra Anda):

| Mitra | `id` | Kunci API |
| --- | --- | --- |
| Northside Pet Supplies, seorang reseller | `northside` | `partner_northside_7c1d2e` |
| Riverside Cat Shelter | `riverside` | `partner_riverside_91ab44` |

#### Menyimpan webhook di database Anda

Tidak ada yang perlu dibuat untuk webhook, maupun untuk outbox yang dilaluinya: tidak ada tabel, entity, atau model Prisma. Daftarkan kedua store-nya, dan masing-masing akan membuat schema sendiri, `nest_webhooks` dan `nest_outbox`, serta memigrasikannya: saat startup di lingkungan development dan pengujian, dan di production dengan `npx @nestjs/webhooks migrate` dan `npx @nestjs/outbox migrate`, atau dengan `migrationSql()` milik keduanya di dalam migrasi Anda sendiri.

Package ini menyimpan endpoint beserta secret-nya, pesan yang didispatch, pengirimannya, dan log setiap percobaan di dalam sebuah **store**, yang dibacanya melalui dua kontrak, `WebhookEndpointStore` dan `WebhookDeliveryStore`. Sampai Anda mendaftarkan salah satunya, module akan menyimpannya di memori: cukup untuk dijalankan pertama kali, tetapi restart akan menghilangkan semua pengiriman yang tertunda, dan dua instance tidak saling membaginya.

> warning **Peringatan** Dengan `NODE_ENV=production` dan tidak ada store yang terdaftar, startup akan gagal, kecuali Anda mengatur `allowInMemoryStorage: true`.

Di PostgreSQL, daftarkan store dari package ini, `PostgresWebhookStore` dari `@nestjs/webhooks/postgres`. Outbox juga memerlukannya, untuk pesan yang membawa webhook yang didispatch keluar dari transaksi Anda dan untuk inbox yang menduplikasi pesan masuk: `PostgresOutboxStore` dari `@nestjs/outbox/postgres`, seperti di [tutorial outbox](/reliability/outbox#simpan-pesan-di-basis-data-anda). Keduanya menjalankan SQL melalui database client yang sudah dimiliki aplikasi Anda, dan menyimpan tabelnya di schema masing-masing. Keduanya adalah provider biasa yang didaftarkan sekali di root module, di sebelah `WebhooksModule` dan `OutboxModule`: keempatnya berlaku di seluruh aplikasi. `AppModule` membuat masing-masing dengan factory yang menginjeksi database Drizzle dan registry penyimpanan milik package-nya, tempat store tersebut mendaftarkan diri:

```typescript
@@filename(app.module)
{
  // Outbox messages and the inbox, in your database, in a schema of their own (nest_outbox)
  provide: PostgresOutboxStore,
  inject: [getDrizzleToken(), OutboxStorage],
  useFactory: (db: Database, outboxStorage: OutboxStorage) =>
    new PostgresOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
},
{
  // Endpoints, deliveries and their log, in your database, in a schema of their own (nest_webhooks)
  provide: PostgresWebhookStore,
  inject: [getDrizzleToken(), WebhooksStorage],
  useFactory: (db: Database, webhooksStorage: WebhooksStorage) =>
    new PostgresWebhookStore({ executor: fromDrizzle(db) }, webhooksStorage),
},
```

`fromDrizzle(db)` adalah **executor** milik store: ia menjalankan statement melalui database Drizzle Anda, apa pun driver yang digunakannya, seperti `pg` atau PGlite. `fromPg(pool)`, `fromTypeOrm(dataSource)`, `fromPrisma(prisma)`, dan `fromKysely(db)` melakukan hal yang sama untuk node-postgres pool, TypeORM, Prisma, dan Kysely. `@nestjs/webhooks/postgres` dan `@nestjs/outbox/postgres` sama-sama mengekspornya, sehingga `AppModule` mengimpor `fromDrizzle` sekali untuk kedua store. Saat startup, setiap module mencatat log store yang digunakannya.

**Schema.** Webhook store menyimpan tabelnya di schema tersendiri, `nest_webhooks` (opsi `schema` menentukan nama lain). Di MySQL, yang tidak memiliki schema, tabel-tabel tersebut menjadi tabel di dalam database koneksi, dengan nama schema sebagai awalan: `nest_webhooks_endpoints` dan seterusnya.

| Tabel | Isi |
| --- | --- |
| `nest_webhooks.endpoints` | Endpoint partner: URL, tipe event, tenant, dan secret |
| `nest_webhooks.messages` | Apa yang didispatch, byte demi byte |
| `nest_webhooks.deliveries` | Satu per pesan dan endpoint, beserta status, jumlah percobaan, dan lease-nya |
| `nest_webhooks.delivery_attempts` | Log: setiap percobaan, beserta status code, response, dan durasinya |
| `nest_webhooks.migrations` | Versi schema store yang telah diterapkan |

Outbox store menyimpan pesan, dead letter, dan inbox di `nest_outbox` (`nest_outbox_messages` dan seterusnya di MySQL), seperti di [tutorial outbox](/reliability/outbox#simpan-pesan-di-basis-data-anda). Semuanya milik store tersebut: migrasi Anda tidak membuatnya, dan tabel Anda sendiri tidak akan bertabrakan dengannya. Beberapa pilihan desain di dalamnya penting bagi package ini:

- Secret sebuah endpoint adalah array JSON, yang terbaru di urutan pertama: selama rotasi, secret lama tetap ada selama masa tumpang tindih, disertai waktu kedaluwarsa. Jika `encryption` dikonfigurasi (lihat [Daftarkan module](/http/webhooks#daftarkan-module)), data yang disimpan dalam keadaan tersegel.
- `body` sebuah pesan bertipe `text`, bukan `jsonb`. Ini adalah JSON persis yang ditandatangani dan dikirim, dan `jsonb` akan memformat ulang isinya: partner yang menyimpan request dan signature-nya tidak lagi dapat memverifikasi replay.
- Sebuah pengiriman bersifat unik per pesan dan endpoint. Fan-out yang membuat pengiriman berjalan setelah commit, di dalam outbox, sehingga dapat berjalan dua kali; unique key membuat eksekusi kedua tidak menyisipkan apa pun.
- Tidak ada foreign key dari pengiriman ke endpoint-nya: log endpoint yang dihapus tetap tersimpan. Percobaan pengiriman ikut terhapus bersama pengirimannya.
- Waktu berupa epoch millisecond (`bigint`), dari clock milik package, bukan dari database.

**Migrasi.** Package ini menyertakan schema-nya sebagai migrasi berversi, dan store menerapkannya sendiri. Dengan opsi `migrate`, masing-masing menerapkan migrasi yang belum ada pada schema-nya saat startup, sebelum relay dan worker berjalan, dalam satu transaksi yang memegang advisory lock: dari beberapa instance yang berjalan bersamaan, satu akan bermigrasi, dan yang lainnya mendapati tidak ada lagi yang perlu dilakukan. `migrate` bernilai default `true`, kecuali dengan `NODE_ENV=production`. Jadi di lingkungan development dan pengujian, store membuat schema-nya pada startup pertama, dan migrasi Anda hanya membuat tabel Anda sendiri.

Di production, terapkan migrasi sebelum versi baru aplikasi Anda mulai berjalan, seperti Anda menerapkan migrasi Anda sendiri, sehingga tidak ada instance yang mengubah schema saat boot: di tengah rolling deploy, hal itu akan mengunci tabel yang sibuk, dan pengguna database dengan hak akses minimal memang tidak dapat melakukannya. Command line package ini melakukannya dari langkah deploy Anda, di sebelah `npx drizzle-kit migrate`. Perintah ini membaca database dari `DATABASE_URL`, atau dari `--url`, dan memerlukan `pg` terinstal:

```bash
$ npx @nestjs/webhooks status
Schema "nest_webhooks" is at version 0; this version of @nestjs/webhooks needs version 1.
$ npx @nestjs/webhooks migrate
Migrated schema "nest_webhooks" to version 1 (applied 1).
$ npx @nestjs/outbox migrate
Migrated schema "nest_outbox" to version 1 (applied 1).
```

`status` keluar dengan kode 1 selama schema tertinggal, yang menjadikannya pemeriksaan yang cocok untuk CI. Untuk menerapkan migrasi dengan tool migrasi Anda sendiri, ambil SQL-nya dari `npx @nestjs/webhooks sql` dan `npx @nestjs/outbox sql`, atau dari `PostgresWebhookStore.migrationSql()` dan `PostgresOutboxStore.migrationSql()` di kode: statement dari setiap migrasi, beserta pencatatan versinya. Jalankan masing-masing dalam satu transaksi, seperti yang dilakukan migrator TypeORM dan Drizzle. Dengan TypeORM, itu adalah migrasi milik Anda sendiri, di sebelah migrasi yang dibuatnya untuk entity Anda:

```typescript
@@filename(typeorm/migrations/1790801311590-WebhookStores)
import { PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { PostgresWebhookStore } from '@nestjs/webhooks/postgres';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class WebhookStores1790801311590 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(PostgresOutboxStore.migrationSql());
    await queryRunner.query(PostgresWebhookStore.migrationSql());
  }

  async down(): Promise<void> {
    throw new Error('The webhook and outbox stores have no down migrations.');
  }
}
```

Dengan drizzle-kit, buat migrasi kustom per store, dan isi berkas yang dibuat masing-masing dengan SQL-nya, dengan baris `--> statement-breakpoint` di antara statement: migrator Drizzle kemudian menjalankannya satu per satu, yang diperlukan oleh PGlite. Di kode, `migrationSql()` dengan `statementBreakpoints: true` mengembalikan hasil yang sama.

```bash
$ npx drizzle-kit generate --custom --name=outbox
$ npx @nestjs/outbox sql --statement-breakpoints > drizzle/20261103120000_outbox/migration.sql
$ npx drizzle-kit generate --custom --name=webhooks
$ npx @nestjs/webhooks sql --statement-breakpoints > drizzle/20261103120100_webhooks/migration.sql
```

Di MySQL, `migrationStatements()` milik store mengembalikan statement satu per string, dan migrasi TypeORM menjalankannya satu per pemanggilan:

```typescript
@@filename(typeorm/mysql-migrations/1790801311590-WebhookStores)
for (const statement of [...MySqlOutboxStore.migrationStatements(), ...MySqlWebhookStore.migrationStatements()]) {
  await queryRunner.query(statement);
}
```

Dengan `migrate` dimatikan, store yang schema-nya tertinggal akan menggagalkan startup dengan `WebhookSchemaError` (store outbox dengan `OutboxSchemaError`) yang menyebutkan ketiga cara ini, dan menggagalkan setiap pemanggilan dengan cara yang sama sampai schema-nya mutakhir, yang akan terdeteksi tanpa restart. Selama rolling deploy, versi sebelumnya dari aplikasi Anda tetap berjalan pada schema yang dimigrasikan oleh versi baru. Tidak ada migrasi turun (down migration).

**Transaksi.** Tidak ada method dari webhook store yang menerima transaksi Anda. `webhooks.dispatch(tx, ...)` menambahkan pesan ke outbox di dalam transaksi Anda, melalui store outbox, dan `webhook.processInTransaction(tx, ...)` mencatat webhook masuk di dalam inbox outbox dengan cara yang sama; fan-out setelah commit, worker, dan semua hal lainnya berjalan pada koneksi milik store sendiri. Dengan Drizzle, `tx` adalah apa yang diberikan `db.transaction()` kepada callback-nya, seperti yang ditunjukkan bagian berikutnya. Store outbox menolak database itu sendiri, karena statement-nya akan commit sendiri, dengan `OutboxTransactionRequiredError` yang menjelaskan apa yang harus diteruskan. Dengan executor lain, teruskan node-postgres client setelah `BEGIN` (bukan pool), `EntityManager` milik TypeORM dari `dataSource.transaction()`, interactive transaction client milik Prisma, atau transaksi Kysely.

**Isolasi.** Store mengandalkan READ COMMITTED, level isolasi default PostgreSQL: statement-nya saling berpacu, dan di bawah level yang lebih ketat akan gagal dengan error serialisasi. Saat startup, masing-masing memeriksa `default_transaction_isolation` database, dan gagal jika lebih ketat. Transaksi Anda sendiri dapat berjalan di level apa pun. Namun, di bawah REPEATABLE READ atau SERIALIZABLE, salinan webhook masuk yang ditangani `processInTransaction()` di dalam transaksi Anda, yang berpacu dengan commit yang pertama, akan gagal dengan error serialisasi PostgreSQL alih-alih dilewati sebagai duplikat: pengirim menerima error, dan percobaan ulangnya menemukan webhook sudah tercatat.

**Dengan TypeORM.** `TypeOrmModule` menggantikan `DrizzleModule` di `AppModule`, dan kedua store berjalan pada `DataSource` yang disediakannya, melalui `fromTypeOrm()`:

```typescript
@@filename(typeorm/app.module)
{
  // Outbox messages and the inbox, in your database, in a schema of their own (nest_outbox)
  provide: PostgresOutboxStore,
  inject: [DataSource, OutboxStorage],
  useFactory: (dataSource: DataSource, outboxStorage: OutboxStorage) =>
    new PostgresOutboxStore({ executor: fromTypeOrm(dataSource) }, outboxStorage),
},
{
  // Endpoints, deliveries and their log, in your database, in a schema of their own (nest_webhooks)
  provide: PostgresWebhookStore,
  inject: [DataSource, WebhooksStorage],
  useFactory: (dataSource: DataSource, webhooksStorage: WebhooksStorage) =>
    new PostgresWebhookStore({ executor: fromTypeOrm(dataSource) }, webhooksStorage),
},
```

Di tempat tutorial meneruskan `tx` milik Drizzle ke `dispatch()` dan `processInTransaction()`, teruskan `EntityManager` yang diberikan `dataSource.transaction()` kepada callback-nya, dan injeksikan `Webhooks<EntityManager>`. Store outbox menolak `dataSource.manager`, karena penulisannya akan commit sendiri. Berikut adalah `cancelOrder()` milik order service, dari [Kirim order.shipped dan order.cancelled setelah commit](/http/webhooks#kirim-ordershipped-dan-ordercancelled-setelah-commit), dengan TypeORM:

```typescript
@@filename(typeorm/orders.service)
const order = await this.dataSource.transaction(async (manager) => {
  const row = await manager.findOne(OrderEntity, { where: { id, partnerId: partner.id }, lock: { mode: 'pessimistic_write' } });
  if (!row) {
    throw new NotFoundException(`Order ${id} not found`);
  }
  if (row.status === 'shipped' || row.status === 'cancelled') {
    throw new ConflictException(`Order ${id} is ${row.status}`);
  }
  await manager.update(OrderEntity, id, { status: 'cancelled' });

  // The transaction's EntityManager: the webhook is sent only if the cancellation commits.
  const data: OrderCancelled = { orderId: id, reason };
  await this.webhooks.dispatch(manager, { type: 'order.cancelled', tenant: row.partnerId, data });
  return { ...row, status: 'cancelled' as const };
});
```

Entity Anda dan migrasinya tetap seperti apa adanya: `migration:generate` hanya membandingkan entity Anda dengan database, dan membiarkan schema milik store tidak tersentuh.

**Dengan MySQL.** Di MySQL 8.4 atau 9.x, impor store dan executor dari `@nestjs/outbox/mysql` dan `@nestjs/webhooks/mysql` sebagai gantinya. Provider-nya sama, dengan `MySqlOutboxStore` dan `MySqlWebhookStore`, pada database Drizzle dari `drizzle-orm/mysql2`:

```typescript
@@filename(mysql/app.module)
import { MySqlOutboxStore } from '@nestjs/outbox/mysql';
import { fromDrizzle, MySqlWebhookStore } from '@nestjs/webhooks/mysql';
import { drizzle } from 'drizzle-orm/mysql2';
// ...
DrizzleModule.forRootAsync({
  // Drizzle on MySQL: a mysql2 pool on DATABASE_URL (mysql://), whose database holds the stores' tables too
  useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL! }),
}),
// ...
{
  // Outbox messages and the inbox, in your database, in tables of their own (nest_outbox_*)
  provide: MySqlOutboxStore,
  inject: [getDrizzleToken(), OutboxStorage],
  useFactory: (db: Database, outboxStorage: OutboxStorage) =>
    new MySqlOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
},
{
  // Endpoints, deliveries and their log, in your database, in tables of their own (nest_webhooks_*)
  provide: MySqlWebhookStore,
  inject: [getDrizzleToken(), WebhooksStorage],
  useFactory: (db: Database, webhooksStorage: WebhooksStorage) =>
    new MySqlWebhookStore({ executor: fromDrizzle(db) }, webhooksStorage),
},
```

Dengan client lain, executor-nya adalah `fromMysql2(pool)` untuk pool `mysql2/promise`, `fromTypeOrm(dataSource)` untuk `DataSource` bertipe `mysql`, `fromPrisma(prisma)` untuk Prisma melalui `@prisma/adapter-mariadb`, atau `fromKysely(db)` untuk `MysqlDialect` milik Kysely. Hal yang berbeda dari PostgreSQL:

- **Tabel, bukan schema.** MySQL tidak memiliki schema di dalam database, sehingga store menyimpan tabelnya di dalam database koneksi, yaitu yang ada di path URL, di sebelah tabel Anda, dan `schema` menjadi awalannya: `nest_webhooks_endpoints`, `nest_webhooks_deliveries`, dan seterusnya, serta `nest_outbox_messages` untuk outbox. Nilainya menerima huruf kecil, angka, dan garis bawah, maksimal 40 karakter.
- **Transaksi Anda.** `dispatch()` dan `processInTransaction()` bekerja pada REPEATABLE READ, default MySQL, sama seperti pada READ COMMITTED: tidak ada yang perlu dikonfigurasi, dan store tidak memeriksa default database. Ketika MySQL memutus deadlock di dalam transaksi Anda (error 1213), seluruh transaksi di-rollback, dan error dari client sampai ke kode Anda: jalankan transaksi lagi. Store menjalankan ulang transaksinya sendiri secara otomatis. Dengan `processInTransaction()`, hal itu dapat terjadi ketika salinan dari satu webhook tiba bersamaan dan transaksi yang pertama di-rollback: pengirim menerima error, dan percobaan ulangnya akan berhasil.
- **Key dibatasi panjangnya.** Id dan tenant adalah kolom berindeks: maksimal 255 karakter, 256 untuk tenant, yang tetap berada dalam batas id milik package dan batasnya pada `tenant`. Id webhook masuk disimpan ke dalam key inbox, juga maksimal 255 karakter, dan verifier menolak id yang lebih panjang di setiap database, dengan status 401, sebelum handler berjalan.
- **Migrasi bukan satu transaksi.** MySQL meng-commit setiap DDL statement secara terpisah, sehingga `migrate` menerapkan statement satu per satu di bawah lock (`GET_LOCK()`), dan eksekusi yang gagal akan melanjutkan dari statement tempat ia berhenti. Tool Anda sendiri juga harus mengirim satu statement per pemanggilan, seperti migrasi TypeORM di **Migrasi** di atas. Command line menerima URL `mysql://`, dan `sql --dialect mysql` mencetak SQL MySQL: tambahkan `--statement-breakpoints` untuk migrasi kustom drizzle-kit, karena migrator MySQL-nya mengirim satu statement per breakpoint.
- **Server.** Store memeriksanya saat startup, dan menolak MariaDB, koneksi tanpa database, dan `sql_mode` yang tidak strict (default MySQL bersifat strict). Hindari juga `NO_BACKSLASH_ESCAPES` di dalamnya.

Untuk database lain, tulis store Anda sendiri: [Kontrak store](/http/webhooks#kontrak-store) menjelaskan apa yang harus dilakukannya.

#### Daftarkan module

Daftarkan `OutboxModule` dan `WebhooksModule` di root module, di samping `DrizzleModule` yang mendaftarkan database Drizzle, dengan kedua store di dalam `providers`-nya. Feature module akan dibangun di bagian berikutnya:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { OutboxModule, OutboxStorage } from '@nestjs/outbox';
import { PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { WebhooksModule, WebhooksStorage } from '@nestjs/webhooks';
import { fromDrizzle, PostgresWebhookStore } from '@nestjs/webhooks/postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Database } from './database/drizzle.js';
import * as schema from './database/schema.js';
import { OrdersModule } from './orders/orders.module.js';
import { PartnerWebhooksModule } from './partner-webhooks/partner-webhooks.module.js';

@Module({
  imports: [
    // A pg pool on DATABASE_URL, closed in onApplicationShutdown(), after the relay and the
    // worker drained. The services inject it with @InjectDrizzle(), the stores' factories too.
    DrizzleModule.forRootAsync({
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL!, schema }),
    }),
    // Outgoing webhooks travel through the outbox: dispatched in the order's transaction,
    // handed to the webhooks worker after the commit.
    OutboxModule.forRootAsync({
      useFactory: () => ({
        relay: { enabled: process.env.OUTBOX_RELAY !== 'off', pollInterval: '1s' },
      }),
    }),
    WebhooksModule.forRootAsync({
      useFactory: () => ({
        // The types partners may subscribe to; dispatch() refuses any other.
        eventTypes: ['order.shipped', 'order.cancelled'],
        // Ten attempts: 5s, 20s, 80s, ... capped at a day, about two days in all.
        retry: { attempts: 10, backoff: { delay: '5s', factor: 4, maxDelay: '1d' } },
        // An endpoint that fails every attempt for five days is switched off.
        disableEndpointAfter: '5d',
        delivery: {
          timeout: '15s',
          // Development only: deliver over http:// and to this machine. Without it, only
          // public https:// endpoints are accepted.
          allowHttp: process.env.WEBHOOKS_ALLOW_LOCAL === '1',
          allowPrivateNetworks: process.env.WEBHOOKS_ALLOW_LOCAL === '1',
        },
        worker: { enabled: process.env.WEBHOOKS_WORKER !== 'off', pollInterval: '1s' },
        // Endpoint secrets at rest: the first key encrypts, every key decrypts.
        encryption: process.env.WEBHOOKS_ENCRYPTION_KEYS
          ? { keys: process.env.WEBHOOKS_ENCRYPTION_KEYS.split(',').map((key) => key.trim()) }
          : undefined,
      }),
    }),
    OrdersModule,
    PartnerWebhooksModule,
  ],
  providers: [
    {
      // Outbox messages and the inbox, in your database, in a schema of their own (nest_outbox)
      provide: PostgresOutboxStore,
      inject: [getDrizzleToken(), OutboxStorage],
      useFactory: (db: Database, outboxStorage: OutboxStorage) =>
        new PostgresOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
    },
    {
      // Endpoints, deliveries and their log, in your database, in a schema of their own (nest_webhooks)
      provide: PostgresWebhookStore,
      inject: [getDrizzleToken(), WebhooksStorage],
      useFactory: (db: Database, webhooksStorage: WebhooksStorage) =>
        new PostgresWebhookStore({ executor: fromDrizzle(db) }, webhooksStorage),
    },
  ],
})
export class AppModule {}
```

`WebhooksModule` membutuhkan outbox: `dispatch()` adalah `Outbox.add()`, dan fan-out yang mengubah pesan yang sudah di-commit menjadi pengiriman adalah sebuah outbox handler. Tanpa `OutboxModule`, startup akan gagal dan memberitahukannya. `relay` milik outbox menyerahkan pesan yang sudah di-commit ke fan-out dengan melakukan polling setiap detik, dan `OUTBOX_RELAY=off` mematikannya. Opsi lainnya, yang di-resolve saat aplikasi dimulai:

- `eventTypes`: tipe pesan yang dikirim aplikasi ini. `dispatch()` menolak tipe lain apa pun, begitu pula endpoint yang mencoba berlangganan ke tipe tersebut, dengan menyertakan tipe yang dikenal di dalam pesan error.
- `retry`: kosakata yang dipakai bersama dengan outbox, HTTP client, dan resilience. Sepuluh percobaan, serta backoff yang dimulai dari 5 detik, meningkat empat kali lipat, dan dibatasi hingga satu hari dengan jitter: sesuai rekomendasi spesifikasi Standard Webhooks, "jadwal percobaan ulang yang mencakup beberapa hari".
- `disableEndpointAfter`: endpoint yang gagal pada setiap percobaan selama lima hari tanpa satu pun keberhasilan akan dinonaktifkan, dan pemiliknya akan diberi tahu (lihat [Percobaan ulang, log pengiriman, dan replay](/http/webhooks#percobaan-ulang-log-pengiriman-dan-replay)).
- `delivery`: satu percobaan memiliki waktu 15 detik untuk DNS, koneksi, TLS, request, dan response. `allowHttp` dan `allowPrivateNetworks` nonaktif secara default: hanya endpoint `https://` publik yang diterima. `WEBHOOKS_ALLOW_LOCAL=1` mengaktifkannya di lingkungan development, tempat penerima milik partner berjalan di mesin ini. Alamat metadata cloud tetap diblokir bahkan saat itu.
- `worker`: pengirim di latar belakang, satu per proses. `WEBHOOKS_WORKER=off` mematikannya di instance yang hanya melayani API.
- `encryption`: secret endpoint yang disegel saat tersimpan (at rest), dengan bentuk yang sama dalam keluarga package ini: kunci pertama mengenkripsi, setiap kunci mendekripsi. Opsional, dari `WEBHOOKS_ENCRYPTION_KEYS`.

> info **Petunjuk** Tutorial ini membaca `process.env` secara langsung agar tetap ringkas. Di dalam aplikasi, muat environment melalui [`@nestjs/config`](/application/configuration) dengan validation schema, sehingga variabel yang hilang menghentikan aplikasi saat startup alih-alih pada request pertama, lalu baca nilainya dari `ConfigService` (`inject: [ConfigService]` di dalam factory).

Durasi berupa milidetik atau string seperti `'15s'` dan `'5d'`. Kedua module bersifat global: `Webhooks`, `WebhookEndpoints`, `WebhookDeliveries`, `WebhooksEvents`, dan `WebhooksStorage` dapat di-inject di mana saja. `main.ts` mengikat validation pipe untuk DTO milik partner API (lihat bagian berikutnya) dan mengaktifkan shutdown hook, sehingga saat deploy, relay dan worker dapat menyelesaikan pekerjaan yang sedang berjalan:

```typescript
@@filename(main)
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // The partner API's DTOs; whitelist: properties without a decorator are dropped.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  // On SIGTERM the outbox relay and the webhook worker finish what they started.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Saat startup, kedua module mencatat log store yang digunakan, dan pada start pertama, store mencatat log schema yang dibuatnya:

```bash
[Nest] 55905  - 09/30/2026, 6:52:36 PM     LOG [OutboxModule] OutboxStorage: PostgresOutboxStore
[Nest] 55905  - 09/30/2026, 6:52:36 PM     LOG [WebhooksModule] WebhooksStorage: PostgresWebhookStore
[Nest] 55905  - 09/30/2026, 6:52:36 PM     LOG [OutboxModule] PostgresOutboxStore: migrated schema "nest_outbox" to version 1.
[Nest] 55905  - 09/30/2026, 6:52:36 PM     LOG [WebhooksModule] PostgresWebhookStore: migrated schema "nest_webhooks" to version 1.
```

#### Izinkan partner berlangganan

Penampungan hewan dan reseller memanggil partner API dengan API key: dua partner dalam contoh ini, Northside Pet Supplies (seorang reseller) dan Riverside Cat Shelter, memiliki key contoh di [Instalasi](/http/webhooks#instalasi). `PartnerGuard` mencari hash dari key tersebut dan menetapkan partner pada request, lalu `@CurrentPartner()` membacanya:

```typescript
@@filename(partners/partner.guard)
import {
  createParamDecorator,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { Database } from '../database/drizzle.js';
import { partners } from '../database/schema.js';

export interface Partner {
  id: string;
  name: string;
}

/** Authenticates a partner by its API key: `Authorization: Bearer <key>`. */
@Injectable()
export class PartnerGuard implements CanActivate {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string>; partner?: Partner }>();
    const key = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (!key) {
      throw new UnauthorizedException();
    }
    const hash = createHash('sha256').update(key).digest('hex');
    const [partner] = await this.db
      .select({ id: partners.id, name: partners.name })
      .from(partners)
      .where(eq(partners.apiKeyHash, hash));
    if (!partner) {
      throw new UnauthorizedException();
    }
    request.partner = partner;
    return true;
  }
}

/** The partner `PartnerGuard` authenticated. */
export const CurrentPartner = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<{ partner: Partner }>().partner,
);
```

Sebuah langganan terdiri dari URL, tipe event yang akan diterima, dan deskripsi; pembaruan hanya mengirim bagian yang berubah. DTO memeriksa bentuk datanya, serta menyerahkan URL dan tipe ke package yang mengetahui apa yang diterimanya. Request body divalidasi dengan apa pun yang sudah digunakan aplikasi: setiap DTO di halaman ini hadir dalam dua versi, sebagai class dengan decorator `class-validator` dan sebagai Zod schema, jadi pilih gaya yang Anda gunakan dan lewati daftar kode lainnya:

```typescript
@@filename(partner-webhooks/webhook-endpoints.dto)
import { IsArray, IsBoolean, IsOptional, IsString } from 'class-validator';

/** Body of `POST /partner/webhook-endpoints`. The package checks the URL and the types themselves. */
export class CreateEndpointDto {
  @IsString()
  url: string;

  /** `order.shipped`, `order.cancelled`, or `*` for both. */
  @IsArray()
  @IsString({ each: true })
  eventTypes: string[];

  @IsOptional()
  @IsString()
  description?: string;
}

/** Body of `PATCH /partner/webhook-endpoints/:id`: only what is sent changes. */
export class UpdateEndpointDto {
  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  eventTypes?: string[];

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}
```

Aturan yang sama sebagai Zod schema, yang tipe hasil inferensinya menggantikan class. Nest 12.1 memvalidasi objek [Standard Schema](https://standardschema.dev/) apa pun, dari Zod, Valibot, atau ArkType, melalui `StandardSchemaValidationPipe`:

```typescript
@@filename(partner-webhooks/webhook-endpoints.schemas)
import { z } from 'zod';

/** Body of `POST /partner/webhook-endpoints`. The package checks the URL and the types themselves. */
export const createEndpointSchema = z.object({
  url: z.string(),
  /** `order.shipped`, `order.cancelled`, or `*` for both. */
  eventTypes: z.array(z.string()),
  description: z.string().optional(),
});
export type CreateEndpointDto = z.infer<typeof createEndpointSchema>;

/** Body of `PATCH /partner/webhook-endpoints/:id`: only what is sent changes. */
export const updateEndpointSchema = z.object({
  url: z.string().optional(),
  eventTypes: z.array(z.string()).optional(),
  description: z.string().nullable().optional(),
  enabled: z.boolean().optional(),
});
export type UpdateEndpointDto = z.infer<typeof updateEndpointSchema>;
```

API langganan adalah sebuah controller di atas `WebhookEndpoints`. Setiap pemanggilan meneruskan id partner sebagai **tenant**: endpoint dibuat untuk tenant tersebut, dicantumkan dalam daftar untuk tenant tersebut, dan id endpoint milik partner lain diperlakukan seolah-olah tidak ada:

```typescript
@@filename(partner-webhooks/webhook-endpoints.controller)
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { WebhookEndpoints } from '@nestjs/webhooks';
import { CurrentPartner, PartnerGuard, type Partner } from '../partners/partner.guard.js';
import { CreateEndpointDto, UpdateEndpointDto } from './webhook-endpoints.dto.js';

/** A partner's subscriptions. Every call is scoped to the partner: another partner's endpoint is a 404. */
@Controller('partner/webhook-endpoints')
@UseGuards(PartnerGuard)
export class WebhookEndpointsController {
  constructor(private readonly webhookEndpoints: WebhookEndpoints) {}

  /** Returns the endpoint and its secret. The secret is shown this once. */
  @Post()
  create(@CurrentPartner() partner: Partner, @Body() dto: CreateEndpointDto) {
    return this.webhookEndpoints.create({
      url: dto.url,
      eventTypes: dto.eventTypes,
      description: dto.description ?? null,
      tenant: partner.id,
    });
  }

  @Get()
  list(@CurrentPartner() partner: Partner) {
    return this.webhookEndpoints.list({ tenant: partner.id });
  }

  @Get(':id')
  async get(@CurrentPartner() partner: Partner, @Param('id') id: string) {
    const endpoint = await this.webhookEndpoints.get(id, { tenant: partner.id });
    if (!endpoint) {
      throw new NotFoundException(`Webhook endpoint ${id} not found`);
    }
    return endpoint;
  }

  @Patch(':id')
  update(@CurrentPartner() partner: Partner, @Param('id') id: string, @Body() dto: UpdateEndpointDto) {
    return this.webhookEndpoints.update(id, dto, { tenant: partner.id });
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@CurrentPartner() partner: Partner, @Param('id') id: string) {
    await this.webhookEndpoints.delete(id, { tenant: partner.id });
  }

  /** A new secret. The old one keeps signing for 24 hours, so the partner can switch without a gap. */
  @Post(':id/rotate-secret')
  @HttpCode(HttpStatus.OK)
  async rotateSecret(@CurrentPartner() partner: Partner, @Param('id') id: string) {
    return { secret: await this.webhookEndpoints.rotateSecret(id, { tenant: partner.id }) };
  }
}
```

Dengan Zod schema, parameter body mendeklarasikan schema-nya alih-alih sebuah class:

```typescript
@@filename(partner-webhooks/webhook-endpoints.controller)
import { createEndpointSchema, updateEndpointSchema, type CreateEndpointDto, type UpdateEndpointDto } from './webhook-endpoints.schemas.js';
// ...
@Post()
create(@CurrentPartner() partner: Partner, @Body({ schema: createEndpointSchema }) dto: CreateEndpointDto) {
  // ...
}

@Patch(':id')
update(@CurrentPartner() partner: Partner, @Param('id') id: string, @Body({ schema: updateEndpointSchema }) dto: UpdateEndpointDto) {
  // ...
}
```

> info **Petunjuk** DTO hanya diberlakukan oleh validation pipe: ikat `ValidationPipe` secara global dengan `useGlobalPipes()` di `main.ts` seperti yang dilakukan pada [Daftarkan module](/http/webhooks#daftarkan-module) (`whitelist` membuang property tanpa decorator), atau sebagai provider `APP_PIPE`. Dengan Zod schema, ikat `StandardSchemaValidationPipe` dengan cara yang sama sebagai gantinya: sebuah aplikasi menggunakan salah satunya. Halaman [validasi](/application/validation) menjelaskan opsi masing-masing.

`create()` mengembalikan endpoint beserta `secret`-nya, yaitu Standard Webhooks `whsec_…` sepanjang 32 byte acak yang dibuat di sini. API ini menampilkannya hanya satu kali ini: `list()` dan `get()` tidak pernah menyertakannya, dan partner yang kehilangannya perlu melakukan rotasi. Package ini menyimpan secret tersebut, disegel saat `encryption` diatur, karena secret itu dipakai untuk menandatangani, dan `getSecret()` membaca kembali secret saat ini, misalnya untuk tombol "tampilkan" di balik proses masuk ulang jika API Anda menyediakannya. Endpoint yang dipindahkan dari Svix atau pengirim Standard Webhooks lain tetap mempertahankan secret mereka: skrip migrasi meneruskan `whsec_…` milik partner yang sudah ada sebagai `secret` pada `create()`, sehingga verifier milik partner tetap berfungsi, dan `rotateSecret()` menerima `secret` yang diberikan dengan cara yang sama. Package memeriksa apa yang dikirim partner dan melempar `InvalidWebhookEndpointError` dengan status 400: URL yang bukan `https://` (atau `http://` dengan `allowHttp`), yang membawa kredensial, atau yang host-nya merupakan alamat yang diblokir, seperti `https://169.254.169.254/latest/meta-data/` atau `https://localhost/`; serta tipe event yang tidak ada di dalam `eventTypes`. Kesalahan partner kembali sebagai 400, dan id milik partner lain sebagai 404, melalui satu filter:

```typescript
@@filename(partner-webhooks/webhooks-error.filter)
import { Catch, HttpException, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { WebhooksError } from '@nestjs/webhooks';

/**
 * The package's errors carry an HTTP status (400 for an endpoint it refuses, 404 for another
 * partner's endpoint or delivery); this answers with it and the error's message.
 */
@Catch(WebhooksError)
export class WebhooksErrorFilter extends BaseExceptionFilter {
  override catch(error: WebhooksError, host: ArgumentsHost) {
    const status = (error as { status?: number }).status;
    super.catch(status ? new HttpException(error.message, status, { cause: error }) : error, host);
  }
}
```

```typescript
@@filename(partner-webhooks/partner-webhooks.module)
import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { WebhookDeliveriesController } from './webhook-deliveries.controller.js';
import { WebhookEndpointsController } from './webhook-endpoints.controller.js';
import { WebhooksErrorFilter } from './webhooks-error.filter.js';

@Module({
  controllers: [WebhookEndpointsController, WebhookDeliveriesController],
  // Turns the package's errors (a refused URL, another partner's endpoint) into 4xx responses.
  providers: [{ provide: APP_FILTER, useClass: WebhooksErrorFilter }],
})
export class PartnerWebhooksModule {}
```

Controller log pengiriman, yang ditambahkan ke module ini [nanti](/http/webhooks#percobaan-ulang-log-pengiriman-dan-replay), memberikan separuh lainnya kepada partner: apa yang telah dikirim ke endpoint mereka.

#### Kirim order.shipped dan order.cancelled setelah commit

`Webhooks.dispatch()` menerima handle transaksi Anda terlebih dahulu, seperti `Outbox.add()`: dengan Drizzle, `tx` yang diteruskan `db.transaction()` ke callback-nya, yang tipenya diberikan service sebagai `Webhooks<Transaction>`. Membatalkan pesanan akan memperbarui pesanan tersebut dan men-dispatch `order.cancelled` pada `tx` yang sama; mengirimkannya (yang dipicu oleh kurir, di [Terima webhook mirip Stripe dari kurir](/http/webhooks#menerima-webhook-bergaya-stripe-dari-kurir)) akan memperbaruinya dan men-dispatch `order.shipped`. `tenant` adalah partner yang membuat pesanan, sehingga hanya endpoint partner tersebut yang menerimanya:

```typescript
@@filename(orders/orders.service)
@Injectable()
export class OrdersService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly webhooks: Webhooks<Transaction>,
  ) {}

  // ...

  /** Cancels an order that hasn't shipped, and tells the partner in the same transaction. */
  async cancelOrder(partner: Partner, id: string, reason: string): Promise<Order> {
    const order = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.partnerId, partner.id)))
        .for('update');
      if (!row) {
        throw new NotFoundException(`Order ${id} not found`);
      }
      if (row.status === 'shipped' || row.status === 'cancelled') {
        throw new ConflictException(`Order ${id} is ${row.status}`);
      }
      await tx.update(orders).set({ status: 'cancelled' }).where(eq(orders.id, id));

      // Drizzle's tx: the webhook is sent only if the cancellation commits, and only to the
      // partner's own endpoints (the tenant).
      const data: OrderCancelled = { orderId: id, reason };
      await this.webhooks.dispatch(tx, { type: 'order.cancelled', tenant: row.partnerId, data });
      return { ...row, status: 'cancelled' as const };
    });

    this.webhooks.notify(); // deliver now instead of at the next poll
    return order;
  }

  // ...

  /** The carrier picked the order up: marks it shipped and tells the partner, in one transaction (the carrier's webhook). */
  async markShipped(tx: Transaction, orderId: string, trackingNumber: string): Promise<Order> {
    const [row] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
    if (!row) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }
    if (row.status !== 'paid') {
      throw new ConflictException(`Order ${orderId} is ${row.status}, not paid`);
    }
    await tx.update(orders).set({ status: 'shipped', trackingNumber }).where(eq(orders.id, orderId));

    const data: OrderShipped = { orderId, trackingNumber };
    await this.webhooks.dispatch(tx, { type: 'order.shipped', tenant: row.partnerId, data });
    return { ...row, status: 'shipped', trackingNumber };
  }
}
```

Tidak ada yang keluar dari proses di dalam transaksi. Jika transaksi di-rollback, pesan tersebut tidak pernah ada. Jika di-commit, outbox relay mengambil pesan tersebut (`notify()` memintanya melakukannya sekarang alih-alih menunggu polling berikutnya) dan menyerahkannya ke fan-out milik package, yang membuat satu pengiriman untuk setiap endpoint aktif milik tenant yang berlangganan tipe tersebut. Worker kemudian menandatangani dan mengirim masing-masing. Inilah yang diterima server Northside, pada setiap percobaan pengiriman, dengan `webhook-id` yang sama dan body yang persis sama dengan yang diserialisasi saat `dispatch()`:

```http
POST /store/webhooks HTTP/1.1
content-type: application/json
user-agent: NestJS-Webhooks/1.0
webhook-id: msg_01a0f33b898e7341950339801ec3319a
webhook-timestamp: 1790787160
webhook-signature: v1,<base64 HMAC-SHA256 of "msg_01a0f33b898e7341950339801ec3319a.1790787160.{the body}">

{"type":"order.shipped","timestamp":"2026-09-30T16:52:40.462Z","data":{"orderId":"1067d04c-0617-44ac-9a29-67297867329e","trackingNumber":"TRK-4471-0001"}}
```

Signature diberi kunci menggunakan secret endpoint, sehingga partner dapat memverifikasinya dengan library Standard Webhooks mana pun. Atau dengan package ini: penerima milik Northside adalah aplikasi Nest tersendiri, dengan root module-nya sendiri, yang hanya menerima, dengan `outgoing: false`, dan `@VerifyWebhook('store')` pada route-nya. `STORE_WEBHOOK_SECRET` menerima daftar yang dipisahkan koma, karena [rotasi](/http/webhooks#rotasi-secret) toko menandatangani dengan dua secret selama satu hari:

```typescript
@@filename(partner-service/app.module)
import { Module } from '@nestjs/common';
import { OutboxModule } from '@nestjs/outbox';
import { WebhooksModule } from '@nestjs/webhooks';
import { StoreWebhooksController } from './store-webhooks.controller.js';

/**
 * Northside's side: a service that only receives. `outgoing: false` leaves out the
 * endpoints, deliveries and worker. The outbox's inbox deduplicates redeliveries by
 * webhook-id; in memory here, on the partner's own database in production (the outbox's
 * store, as in the outbox tutorial's analytics service).
 */
@Module({
  imports: [
    OutboxModule.forRoot({ relay: { enabled: false } }),
    WebhooksModule.forRootAsync({
      outgoing: false,
      useFactory: () => {
        const secrets = process.env.STORE_WEBHOOK_SECRET;
        if (!secrets) {
          throw new Error('Set STORE_WEBHOOK_SECRET to the secret the store gave this endpoint');
        }
        return {
          receivers: {
            // Every listed secret is tried: keep the old one next to the new one while the store rotates.
            store: { scheme: 'standard', secret: secrets.split(',') },
          },
        };
      },
    }),
  ],
  controllers: [StoreWebhooksController],
})
export class AppModule {}
```

```typescript
@@filename(partner-service/store-webhooks.controller)
import { Controller, HttpCode, HttpStatus, Logger, Post } from '@nestjs/common';
import { IncomingWebhook, VerifyWebhook } from '@nestjs/webhooks';

/** What the store sends: the Standard Webhooks payload, `type`, `timestamp` and `data`. */
export type StoreEvent =
  | { type: 'order.shipped'; timestamp: string; data: { orderId: string; trackingNumber: string } }
  | { type: 'order.cancelled'; timestamp: string; data: { orderId: string; reason: string } };

@Controller('store')
export class StoreWebhooksController {
  private readonly logger = new Logger(StoreWebhooksController.name);

  @Post('webhooks')
  @HttpCode(HttpStatus.NO_CONTENT)
  @VerifyWebhook('store')
  receive(@IncomingWebhook() webhook: IncomingWebhook<StoreEvent>) {
    const event = webhook.payload;
    if (event.type === 'order.shipped') {
      this.logger.log(`Order ${event.data.orderId} shipped, tracking ${event.data.trackingNumber} (${webhook.id})`);
    } else {
      this.logger.log(`Order ${event.data.orderId} cancelled: ${event.data.reason} (${webhook.id})`);
    }
  }
}
```

```typescript
@@filename(partner-service/main)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  // rawBody: the signature is checked on the bytes the store signed, not on a re-serialized body.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 4100);
}
await bootstrap();
```

`OutboxModule` milik partner menyediakan inbox yang digunakan `@VerifyWebhook()` untuk deduplikasi. Di sini ia berjalan di memori; partner sungguhan mendaftarkan store milik outbox pada database-nya sendiri, yaitu `PostgresOutboxStore` di PostgreSQL, seperti yang dilakukan layanan analitik di [tutorial outbox](/reliability/outbox#publikasikan-ke-microservice-analitik).

#### Percobaan ulang, log pengiriman, dan replay

Respons 2xx dari partner dianggap berhasil. Selain itu dianggap percobaan yang gagal: 5xx, 4xx, 3xx (redirect tidak pernah diikuti), timeout, atau koneksi ditolak. Worker mencoba ulang setelah backoff, mematuhi header `Retry-After` dalam detik atau sebagai tanggal HTTP (hingga batas maksimum backoff, yaitu satu hari; nilai lain diabaikan), dan pada 429, 502, 503, atau 504 menjeda endpoint tersebut hingga waktu itu, atau lima detik jika tanpa header: pengiriman lainnya menunggu tanpa percobaan, sehingga partner yang meminta jeda hanya mendapat satu probe, bukan satu per batch, sementara pengiriman partner lain tetap berlanjut. Tiga jawaban mengakhiri pengiriman lebih awal: 410 Gone, yang juga menonaktifkan endpoint (`gone`); tujuan yang ditolak oleh transport (pemeriksaan langganan dijalankan lagi pada setiap pengiriman karena DNS bisa berubah); dan `retry.retryIf` yang mengembalikan tidak. Setelah percobaan terakhir, pengiriman berstatus `failed` dengan alasan `exhausted`.

Endpoint yang gagal pada setiap percobaan selama `disableEndpointAfter` dinonaktifkan dengan alasan `failing`, dan `WebhooksEvents` memancarkan `endpoint-disabled`: beri tahu partner. Keberhasilan kapan pun akan mengatur ulang penghitung waktu. Endpoint yang dinonaktifkan, baik oleh worker maupun oleh partner (`enabled: false` pada `update()` langganan), tidak menerima pengiriman apa pun untuk segala sesuatu yang di-dispatch selama masih nonaktif: fan-out melewatinya, dan tidak ada yang membuat pengiriman tersebut di kemudian hari. Replay juga tidak melakukannya, karena replay mengirim ulang pengiriman yang memang ada. Yang ada adalah pengiriman yang masih tertunda saat endpoint dinonaktifkan: pengiriman tersebut gagal dengan alasan `endpoint-disabled` ketika gilirannya tiba, dan setelah diaktifkan kembali, partner dapat memintanya lagi sebagai pengiriman gagal. Mengaktifkan kembali akan melupakan kegagalan sebelumnya, dan endpoint menerima apa yang di-dispatch sejak saat itu.

Setiap percobaan dicatat: kode status, durasi, 4 KB pertama dari response body, dan error. Partner membaca log-nya sendiri, dan meminta agar pengiriman dikirim ulang, baik satu maupun semua yang gagal sejak gangguan dimulai. Percobaan ulang massal menerima endpoint dan waktu mulai gangguan, keduanya bersifat opsional:

```typescript
@@filename(partner-webhooks/webhook-deliveries.dto)
import { IsISO8601, IsOptional, IsString } from 'class-validator';

/** Body of `POST /partner/webhook-deliveries/retry`: every failed delivery since an outage began. */
export class RetryDeliveriesDto {
  /** One endpoint's, or every endpoint's. */
  @IsOptional()
  @IsString()
  endpointId?: string;

  /** Deliveries created at or after this time (ISO 8601): the start of the outage. */
  @IsOptional()
  @IsISO8601()
  since?: string;
}
```

```typescript
@@filename(partner-webhooks/webhook-deliveries.schemas)
import { z } from 'zod';

/** Body of `POST /partner/webhook-deliveries/retry`: every failed delivery since an outage began. */
export const retryDeliveriesSchema = z.object({
  /** One endpoint's, or every endpoint's. */
  endpointId: z.string().optional(),
  /** Deliveries created at or after this time (ISO 8601): the start of the outage. */
  since: z.iso.datetime().optional(),
});
export type RetryDeliveriesDto = z.infer<typeof retryDeliveriesSchema>;
```

```typescript
@@filename(partner-webhooks/webhook-deliveries.controller)
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { WebhookDeliveries, type WebhookDeliveryStatus } from '@nestjs/webhooks';
import { CurrentPartner, PartnerGuard, type Partner } from '../partners/partner.guard.js';
import { RetryDeliveriesDto } from './webhook-deliveries.dto.js';

/** A partner's delivery log: what was sent, how each attempt went, and a way to ask for it again. */
@Controller('partner/webhook-deliveries')
@UseGuards(PartnerGuard)
export class WebhookDeliveriesController {
  constructor(private readonly webhookDeliveries: WebhookDeliveries) {}

  /** Newest first. */
  @Get()
  list(
    @CurrentPartner() partner: Partner,
    @Query('endpointId') endpointId?: string,
    @Query('status') status?: WebhookDeliveryStatus,
    @Query('type') type?: string,
  ) {
    return this.webhookDeliveries.list({ tenant: partner.id, endpointId, status, type });
  }

  /** The delivery, the message that was sent, and every attempt: status code, duration, the start of the response. */
  @Get(':id')
  async get(@CurrentPartner() partner: Partner, @Param('id') id: string) {
    const delivery = await this.webhookDeliveries.get(id, { tenant: partner.id });
    if (!delivery) {
      throw new NotFoundException(`Webhook delivery ${id} not found`);
    }
    return delivery;
  }

  /** Sends one delivery again, now, with the same webhook-id: a replay of a lost webhook, or a retry of a failed one. */
  @Post(':id/retry')
  @HttpCode(HttpStatus.OK)
  async retry(@CurrentPartner() partner: Partner, @Param('id') id: string) {
    return { retried: await this.webhookDeliveries.retry(id, { tenant: partner.id }) };
  }

  /** Retries every failed delivery, of one endpoint or all, since an outage began. */
  @Post('retry')
  @HttpCode(HttpStatus.OK)
  async retryFailed(@CurrentPartner() partner: Partner, @Body() dto: RetryDeliveriesDto) {
    const since = dto.since === undefined ? undefined : new Date(dto.since);
    const retried = await this.webhookDeliveries.retry(
      { endpointId: dto.endpointId, status: 'failed', since },
      { tenant: partner.id },
    );
    return { retried };
  }
}
```

Dengan Zod schema:

```typescript
@@filename(partner-webhooks/webhook-deliveries.controller)
import { retryDeliveriesSchema, type RetryDeliveriesDto } from './webhook-deliveries.schemas.js';
// ...
@Post('retry')
@HttpCode(HttpStatus.OK)
async retryFailed(@CurrentPartner() partner: Partner, @Body({ schema: retryDeliveriesSchema }) dto: RetryDeliveriesDto) {
  // ...
}
```

Percobaan ulang memulai putaran baru: `attempts` kembali ke 0, dikirim sekarang, dengan `webhook-id` yang sama dan body yang sama. Log dari putaran sebelumnya tetap tersimpan. Karena id-nya sama, partner yang inbox-nya menyimpannya akan menjawab 2xx tanpa menjalankan handler-nya, sehingga replay juga aman untuk webhook yang sudah terkirim: Northside dapat meminta ulang satu jam terakhir setelah kehilangan database-nya sendiri, dan hanya mendapatkan apa yang belum diprosesnya.

Operator mendapatkan hal yang sama melalui `WebhookDeliveries` tanpa tenant: `stats()` (jumlah pending, due, leased, dan failed, serta `lagMs`, seberapa lama pengiriman yang paling terlambat telah menunggu, yaitu angka yang perlu diberi peringatan/alert), `retry()` lintas tenant, dan `prune('30d')`, yang tidak dipanggil secara otomatis untuk Anda. `WebhooksEvents.events$` memancarkan `delivered`, `retry-scheduled`, `delivery-failed`, `endpoint-disabled`, dan `destination-blocked`, yang masing-masing juga ada di channel `node:diagnostics_channel` bernama `nestjs:webhooks:<event>`.

#### Menerima webhook dari penyedia pembayaran

Penyedia pembayaran memberi tahu toko bahwa pembayaran telah berhasil melalui request Standard Webhooks. Verifikasinya membutuhkan body persis seperti yang ditandatangani penyedia, sehingga aplikasi dibuat dengan `rawBody: true`. Ini berfungsi pada Express maupun Fastify:

```typescript
@@filename(main)
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  // rawBody: incoming webhooks are verified on the bytes that were signed, not on a re-serialized body.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  // The partner API's DTOs; whitelist: properties without a decorator are dropped.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  // On SIGTERM the outbox relay and the webhook worker finish what they started.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Pengirim dimasukkan ke dalam `receivers` milik module, dengan nama yang akan digunakan oleh route. Secret penyedia pembayaran adalah secret yang ditampilkan di dasbornya:

```typescript
@@filename(app.module)
// The senders whose webhooks this API accepts, by the name @VerifyWebhook() uses.
receivers: {
  // The payment provider follows Standard Webhooks: webhook-id, webhook-timestamp, webhook-signature.
  payments: { scheme: 'standard', secret: process.env.PAYMENTS_WEBHOOK_SECRET! },
  // The carrier copied Stripe's scheme under its own header: Carrier-Signature: t=...,v1=...
  carrier: { scheme: 'stripe', header: 'Carrier-Signature', secret: process.env.CARRIER_WEBHOOK_SECRET! },
},
```

`@VerifyWebhook('payments')` pada route memverifikasi request sebelum handler dijalankan, dan `@IncomingWebhook()` memberikan hasil yang telah diverifikasi: `id` pengirim untuk webhook tersebut, `timestamp` yang ditandatangani, `payload` yang di-parse dari byte yang ditandatangani, dan `processInTransaction()`:

```typescript
@@filename(provider-webhooks/payment-provider-webhooks.controller)
import { Controller, HttpCode, HttpStatus, Logger, Post } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { IncomingWebhook, VerifyWebhook } from '@nestjs/webhooks';
import type { Database } from '../database/drizzle.js';
import { OrdersService } from '../orders/orders.service.js';

/** The payment provider's payload: the Standard Webhooks shape, `type`, `timestamp` and `data`. */
export interface PaymentProviderEvent {
  type: 'payment.succeeded' | 'payment.failed';
  timestamp: string;
  data: { paymentId: string; orderId: string; amount: number };
}

@Controller('webhooks/payments')
export class PaymentProviderWebhooksController {
  private readonly logger = new Logger(PaymentProviderWebhooksController.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly ordersService: OrdersService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @VerifyWebhook('payments')
  async receive(@IncomingWebhook() webhook: IncomingWebhook<PaymentProviderEvent>) {
    const { type, data } = webhook.payload;
    if (type !== 'payment.succeeded') {
      this.logger.log(`Ignoring ${type} for order ${data.orderId}`);
      return;
    }
    // Exactly once: the webhook's id is recorded in the same transaction as the order's new
    // status, so a redelivery, even one racing this request on another instance, changes nothing.
    const result = await this.db.transaction(async (tx) =>
      webhook.processInTransaction(tx, () => this.ordersService.markPaid(tx, data.orderId, data.paymentId, data.amount)),
    );
    if (!result.duplicate) {
      this.logger.log(`Order ${data.orderId} paid: ${data.paymentId}, ${data.amount} cents`);
    }
  }
}
```

```typescript
@@filename(orders/orders.service)
/** The payment provider confirmed the payment. Runs inside the receiver's transaction. */
async markPaid(tx: Transaction, orderId: string, paymentId: string, amount: number): Promise<Order> {
  const [row] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
  if (!row) {
    throw new NotFoundException(`Order ${orderId} not found`);
  }
  if (row.status !== 'placed') {
    throw new ConflictException(`Order ${orderId} is ${row.status}`);
  }
  if (amount !== row.total) {
    throw new ConflictException(`Payment ${paymentId} is for ${amount}, and order ${orderId} totals ${row.total}`);
  }
  await tx.update(orders).set({ status: 'paid', paymentId }).where(eq(orders.id, orderId));
  return { ...row, status: 'paid', paymentId };
}
```

```typescript
@@filename(provider-webhooks/provider-webhooks.module)
import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { CarrierWebhooksController } from './carrier-webhooks.controller.js';
import { PaymentProviderWebhooksController } from './payment-provider-webhooks.controller.js';

/** The webhooks the store receives: the payment provider's payments and the carrier's shipments. */
@Module({
  imports: [OrdersModule],
  controllers: [PaymentProviderWebhooksController, CarrierWebhooksController],
})
export class ProviderWebhooksModule {}
```

Yang diperiksa oleh decorator tersebut, secara berurutan: ketiga header `webhook-` tersedia dan berformat benar, dengan `webhook-id` maksimal 255 karakter yang dihitung dalam code point; satu tanda tangan `v1,` di `webhook-signature` cocok dengan HMAC dari `id.timestamp.body` dengan salah satu secret yang dikonfigurasi (dibandingkan dalam constant time; beberapa secret dapat dicantumkan selama penyedia pembayaran melakukan rotasi); timestamp yang ditandatangani berada dalam rentang 5 menit dari waktu sekarang, ke arah mana pun; body berformat JSON. Request yang gagal akan menerima 401 dengan pesan umum. Alasannya tidak pernah dikirim ke pengirim; alasan tersebut dikirim ke event `verification-failed`, beserta nama receiver. Body yang ditandatangani tetapi bukan JSON akan mendapat 400 dari body parser framework sebelum decorator melihatnya, sehingga tidak ada event yang dipancarkan untuk itu. Hal yang sama berlaku untuk body yang melebihi batas ukuran body parser (secara default 100 kB pada Express dan 1 MiB pada Fastify): request akan mendapat 413 sebelum decorator dijalankan, dan tidak ada event yang dipancarkan. Jika penyedia pembayaran mengirim body yang lebih besar, naikkan batasnya dengan `useBodyParser()`, seperti yang dijelaskan di [Raw body](/faq/raw-body#batas-ukuran-body-parser).

Selanjutnya adalah deduplikasi. Penyedia pembayaran melakukan percobaan ulang sampai menerima 2xx, sehingga timeout setelah handler berhasil membuatnya mengirim `webhook-id` yang sama lagi. Receiver menyimpan inbox berisi id yang telah diprosesnya (inbox milik outbox, consumer `webhooks:payments`): id yang sudah dikenal akan dijawab dengan 200 kosong tanpa menjalankan handler, dan sebuah id hanya dicatat setelah handler berhasil, sehingga handler yang melempar error akan dijalankan lagi saat penyedia pembayaran melakukan percobaan ulang. Dua salinan yang tiba bersamaan pada satu instance menjalankan handler sekali; dua instance yang menerimanya pada saat yang sama keduanya bisa menjalankannya, dan itulah yang ditangani pada paragraf berikutnya.

`markPaid()` mengubah state yang berkaitan dengan uang, sehingga controller melangkah lebih jauh dengan `processInTransaction()`: id webhook dicatat *melalui transaksi pesanan*, dan `markPaid()` hanya dijalankan jika id tersebut baru. Catatan dan status baru di-commit bersama. Pengiriman ulang setelah crash di antara handler dan penulisan inbox, atau pengiriman yang berpacu dengan request ini pada instance lain, akan menemukan id tersebut dan tidak mengubah apa pun; hasilnya resolve dengan `duplicate` yang di-set, yang digunakan controller untuk mencatat log hanya sekali. Dan ketika `markPaid()` melempar error, misalnya pembayaran dengan jumlah yang salah, transaksi di-rollback beserta catatannya, pengirim menerima 409, dan percobaan ulangnya mendapat kesempatan lagi setelah pesanan diperbaiki.

Untuk pengembangan, sebuah skrip kecil menandatangani request dengan cara yang sama seperti penyedia pembayaran (dan, di bagian berikutnya, kurir), menggunakan `signWebhook()` dari `@nestjs/webhooks/testing`:

```typescript
@@filename(scripts/send-webhook)
/**
 * Sends the signed request the payment provider or the carrier would send, for trying the API by hand:
 *
 *   npx tsx scripts/send-webhook.ts payments payment.succeeded '{"paymentId":"pay_1","orderId":"...","amount":4998}'
 *   npx tsx scripts/send-webhook.ts carrier shipment.shipped '{"orderId":"...","trackingNumber":"TRK-0001"}'
 *
 * Signs with PAYMENTS_WEBHOOK_SECRET or CARRIER_WEBHOOK_SECRET, the secrets the API was
 * started with, and posts to API_URL (default http://localhost:3000). WEBHOOK_ID sends a
 * redelivery with a given id; TAMPER=1 changes a byte of the body after signing it.
 */
import { signWebhook } from '@nestjs/webhooks/testing';
import { randomUUID } from 'node:crypto';

const [sender, type, json = '{}'] = process.argv.slice(2);
if (sender !== 'payments' && sender !== 'carrier') {
  console.error('usage: send-webhook.ts <payments|carrier> <type> <data as JSON>');
  process.exit(2);
}
const data: unknown = JSON.parse(json);
const id = process.env.WEBHOOK_ID;

function secret(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Set ${name}`);
  }
  return value;
}

const signed =
  sender === 'payments'
    ? signWebhook({
        scheme: 'standard',
        secret: secret('PAYMENTS_WEBHOOK_SECRET'),
        id,
        payload: { type, timestamp: new Date().toISOString(), data },
      })
    : signWebhook({
        scheme: 'stripe',
        header: 'Carrier-Signature',
        secret: secret('CARRIER_WEBHOOK_SECRET'),
        payload: { id: id ?? `evt_${randomUUID().replaceAll('-', '')}`, type, data },
      });

const body = process.env.TAMPER ? `${signed.body.slice(0, -1)} }` : signed.body;
const response = await fetch(`${process.env.API_URL ?? 'http://localhost:3000'}/webhooks/${sender}`, {
  method: 'POST',
  headers: signed.headers,
  body,
});
console.log(`${response.status} ${await response.text()}`);
```

#### Menerima webhook bergaya Stripe dari kurir

Kurir menyalin skema Stripe: header `Carrier-Signature: t=…,v1=…`, HMAC-SHA256 hex dari `t.body` dengan kunci berupa teks secret, dan id event di dalam payload. Receiver pada [opsi `receivers`](/http/webhooks#menerima-webhook-dari-penyedia-pembayaran) menyatakannya demikian: `scheme: 'stripe'` dengan nama `header`. Webhook Stripe sendiri menggunakan receiver yang sama tanpa `header`. Webhook GitHub, dan pengirim dengan skema sendiri, ada di [Pengirim lain](/http/webhooks#pengirim-lain).

Bagian yang menarik ada pada handler. Menandai pesanan sebagai dikirim dan memberi tahu mitra terjadi dalam satu transaksi: status baru pesanan, pesan `order.shipped` untuk mitra (melalui outbox), dan catatan inbox webhook ini di-commit bersama, atau tidak ada satu pun yang di-commit:

```typescript
@@filename(provider-webhooks/carrier-webhooks.controller)
import { Controller, HttpCode, HttpStatus, Logger, Post } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { IncomingWebhook, VerifyWebhook, Webhooks } from '@nestjs/webhooks';
import type { Database } from '../database/drizzle.js';
import { OrdersService } from '../orders/orders.service.js';

/** The carrier's payload, Stripe-like: the event's `id` is in the body, which is what the signature covers. */
export interface CarrierEvent {
  id: string;
  type: 'shipment.shipped' | 'shipment.delivered';
  data: { orderId: string; trackingNumber: string };
}

@Controller('webhooks/carrier')
export class CarrierWebhooksController {
  private readonly logger = new Logger(CarrierWebhooksController.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly ordersService: OrdersService,
    private readonly webhooks: Webhooks,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @VerifyWebhook('carrier')
  async receive(@IncomingWebhook() webhook: IncomingWebhook<CarrierEvent>) {
    const { type, data } = webhook.payload;
    if (type !== 'shipment.shipped') {
      this.logger.log(`Ignoring ${type} for order ${data.orderId}`);
      return;
    }
    // One transaction: the order's status, the partner's order.shipped webhook (through the
    // outbox) and this webhook's inbox record commit together, or not at all.
    const result = await this.db.transaction(async (tx) =>
      webhook.processInTransaction(tx, () => this.ordersService.markShipped(tx, data.orderId, data.trackingNumber)),
    );
    if (result.duplicate) {
      return;
    }
    this.webhooks.notify(); // deliver order.shipped now instead of at the next poll
    this.logger.log(`Order ${data.orderId} shipped, tracking ${data.trackingNumber}`);
  }
}
```

`markShipped()` adalah method dari [Kirim order.shipped dan order.cancelled setelah commit](/http/webhooks#kirim-ordershipped-dan-ordercancelled-setelah-commit). Id deduplikasinya adalah `id` event dari payload yang ditandatangani, bukan header, karena itulah yang ditandatangani oleh skema Stripe. Event `shipment.shipped` untuk pesanan yang belum dibayar akan ditolak dengan 409, dan tidak ada yang dicatat: ketika kurir mencobanya ulang setelah pembayaran tiba, id event yang sama akan diproses.

#### Pengirim lain

Webhook GitHub menggunakan `scheme: 'github'`: `X-Hub-Signature-256`, HMAC-SHA256 hex dari body dengan kunci berupa teks secret. Atur **Content type** hook ke `application/json` di GitHub: nilai defaultnya, `application/x-www-form-urlencoded`, mengirim payload sebagai field formulir, dan receiver akan menjawab setiap pengiriman dengan 400 karena body bukan JSON.

> warning **Peringatan** GitHub tidak menandatangani timestamp maupun id. Request yang disadap dapat diverifikasi selamanya, dan deduplikasi secara default menggunakan header `X-GitHub-Delivery` sebagai kunci, yang tidak ditandatangani: request yang sama yang diputar ulang dengan nilai baru di header tersebut akan menjalankan handler lagi.

Sebagai gantinya, gunakan body yang ditandatangani sebagai kunci deduplikasi dengan opsi `id` milik receiver. Payload di-parse dari byte yang ditandatangani, sehingga pemutaran ulang memiliki id yang sama dengan aslinya, dan inbox akan melewatinya:

```typescript
receivers: {
  github: {
    scheme: 'github',
    secret: process.env.GITHUB_WEBHOOK_SECRET!,
    // The signed body, not the unsigned X-GitHub-Delivery header: a replayed request has a known id.
    id: (payload) => createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
  },
},
```

Inbox mengingat sebuah id hingga `OutboxInbox.prune()` menghapusnya, sehingga untuk GitHub jendela waktunya juga menentukan berapa lama pemutaran ulang dapat terdeteksi: jaga agar tetap lama. Jika diputar ulang setelah itu, request akan terverifikasi dan berjalan; menerima webhook GitHub hanya dari alamat yang dipublikasikannya (`hooks` di `https://api.github.com/meta`) mempersempit siapa saja yang dapat mengirimnya.

Pengirim dengan skemanya sendiri adalah sebuah class yang meng-extend `WebhookSignatureScheme`. Katakanlah toko juga berjualan melalui marketplace, yang menandatangani URL tujuan POST diikuti oleh body, dan menempatkan id event di dalam body:

```typescript
@@filename(provider-webhooks/marketplace.scheme)
import { WebhookSignatureScheme, type WebhookSignatureCheck, type WebhookSignedRequest } from '@nestjs/webhooks';
import { createHmac } from 'node:crypto';

/**
 * The marketplace's scheme: `X-Marketplace-Signature` is the base64 HMAC-SHA256 of the URL it
 * posts to followed by the body, keyed with the secret's text, and the event's id is in the body.
 * A scheme sees the request's headers and raw body, so the URL comes in through the constructor:
 * the one registered in the marketplace's dashboard.
 */
export class MarketplaceScheme extends WebhookSignatureScheme {
  constructor(private readonly url: string) {
    super();
  }

  verify({ headers, rawBody }: WebhookSignedRequest, keys: readonly Buffer[]): WebhookSignatureCheck {
    const signature = headers['x-marketplace-signature'];
    if (signature === undefined) {
      return { valid: false, reason: 'missing-header', detail: 'no x-marketplace-signature header' };
    }
    if (typeof signature !== 'string') {
      return { valid: false, reason: 'malformed-header', detail: 'x-marketplace-signature is repeated' };
    }

    const candidates = [Buffer.from(signature, 'base64')];
    for (const key of keys) {
      const expected = createHmac('sha256', key).update(this.url).update(rawBody).digest();
      // In constant time, never with ===.
      if (WebhookSignatureScheme.matches(expected, candidates)) {
        return { valid: true };
      }
    }
    return { valid: false, reason: 'invalid-signature', detail: 'no signature matches a configured secret' };
  }

  /** The deduplication id: the event's, from the signed body. */
  override idFromPayload(payload: unknown): string | undefined {
    const id = (payload as { eventId?: unknown } | null)?.eventId;
    return typeof id === 'string' ? id : undefined;
  }
}
```

- `verify(request, keys)` menerima `headers` request (nama huruf kecil) dan `rawBody`-nya, sebagaimana diterima, serta satu kunci per secret yang dikonfigurasi. Method ini mengembalikan `valid: true`, dengan `id` pengirim jika header membawanya dan `timestamp` yang ditandatangani dalam epoch seconds jika skema menandatanganinya (`tolerance` milik receiver kemudian berlaku), atau `valid: false` dengan `reason` untuk event `verification-failed` dan `detail`. Ini berjalan secara sinkron, sebelum body di-parse sebagai JSON.
- `WebhookSignatureScheme.matches(expected, candidates)` membandingkan dalam constant time. Jangan pernah membandingkan tanda tangan dengan `===`.
- `idFromPayload(payload, headers)` memberikan id deduplikasi ketika tidak ada header yang membawanya, dari body yang telah di-parse, seperti yang dilakukan skema Stripe bawaan dengan `id` event. Id yang lebih panjang dari 255 karakter, dari mana pun asalnya, akan ditolak dengan `malformed-header`.
- `key(secret)` mengubah setiap secret yang dikonfigurasi menjadi kunci yang diterima `verify()`, sekali, saat startup, di mana secret yang berformat salah akan menghentikan aplikasi. Defaultnya mengambil teks secret dan menolak yang kosong atau yang memiliki whitespace di sekitarnya. Override method ini untuk secret yang di-encode, seperti yang dilakukan skema `standard` untuk `whsec_…`.

Receiver menerima sebuah instance:

```typescript
receivers: {
  marketplace: {
    scheme: new MarketplaceScheme('https://api.store.example.com/webhooks/marketplace'),
    secret: process.env.MARKETPLACE_WEBHOOK_SECRET!,
  },
},
```

#### Rotasi secret

Sebuah secret bocor, atau kebijakan mitra menyatakan satu tahun sudah cukup. `POST /partner/webhook-endpoints/:id/rotate-secret` (lihat [Izinkan mitra berlangganan](/http/webhooks#izinkan-partner-berlangganan)) mengembalikan secret baru, dan secret lama tetap menandatangani berdampingan dengannya selama `secretRotationOverlap`, yaitu 24 jam: setiap pengiriman membawa dua tanda tangan `v1,`, dan verifier Standard Webhooks menerima salah satu yang cocok. Mitra menambahkan secret baru ke daftarnya, melakukan deploy, lalu menghapus yang lama sesuai jadwalnya sendiri. Setelah masa tumpang tindih berakhir, hanya secret baru yang menandatangani. `rotateSecret()` dengan `overlap: 0` langsung memensiunkan secret lama, untuk secret yang bocor.

Atur `WEBHOOKS_ENCRYPTION_KEYS` untuk mengenkripsi secret saat disimpan (at rest), `openssl rand -base64 32` untuk setiap kunci, dimulai dari yang terbaru. Endpoint yang dibuat sebelumnya tetap dibaca (secret-nya berupa plaintext) dan akan dienkripsi pada rotasi berikutnya.

#### Coba sendiri

Buat database, dan terapkan migrasi Anda padanya, yang membuat tabel dan baris API pesanan dari [Instalasi](/http/webhooks#instalasi):

```bash
$ psql postgres://localhost:5432/postgres -c 'CREATE DATABASE store'
```

Ekspor secret yang dibagikan penyedia pembayaran dan kurir dengan toko (dibuat-buat di sini), izinkan pengiriman ke mesin ini, dan jalankan API di port 3000:

```bash
$ export PAYMENTS_WEBHOOK_SECRET=whsec_$(openssl rand -base64 32)
$ export CARRIER_WEBHOOK_SECRET=carrier_test_$(openssl rand -hex 6)
$ export WEBHOOKS_ALLOW_LOCAL=1
```

```bash
[Nest] 55905  - 09/30/2026, 6:52:36 PM     LOG [OutboxModule] OutboxStorage: PostgresOutboxStore
[Nest] 55905  - 09/30/2026, 6:52:36 PM     LOG [WebhooksModule] WebhooksStorage: PostgresWebhookStore
[Nest] 55905  - 09/30/2026, 6:52:36 PM     LOG [OutboxModule] PostgresOutboxStore: migrated schema "nest_outbox" to version 1.
[Nest] 55905  - 09/30/2026, 6:52:36 PM     LOG [WebhooksModule] PostgresWebhookStore: migrated schema "nest_webhooks" to version 1.
[Nest] 55905  - 09/30/2026, 6:52:36 PM     LOG [NestApplication] Nest application successfully started +2ms
```

Migrasi Anda membuat tabel API pesanan, dan store membuat schema mereka, tepat di sebelahnya. Northside berlangganan, dengan kunci API-nya, ke kedua event pada receiver yang akan dijalankannya di port 4100. Response membawa secret tersebut, hanya sekali ini:

```bash
$ curl -s -X POST localhost:3000/partner/webhook-endpoints \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"url":"http://127.0.0.1:4100/store/webhooks","eventTypes":["order.shipped","order.cancelled"],"description":"Warehouse system"}'
{"id":"ep_01a0f33b79e27154b8fd089a10f3e48e","tenant":"northside","url":"http://127.0.0.1:4100/store/webhooks","eventTypes":["order.shipped","order.cancelled"],"description":"Warehouse system","enabled":true,"disabledReason":null,"failingSince":null,"createdAt":1790787156450,"updatedAt":1790787156450,"secret":"whsec_yKaIEKkc0ZpOWofM8Fx1Wc5yxdffKSsP1jolLCynqug="}
$ curl -s localhost:3000/partner/webhook-endpoints -H 'Authorization: Bearer partner_northside_7c1d2e'
[{"id":"ep_01a0f33b79e27154b8fd089a10f3e48e","tenant":"northside","url":"http://127.0.0.1:4100/store/webhooks","eventTypes":["order.shipped","order.cancelled"],"description":"Warehouse system","enabled":true,"disabledReason":null,"failingSince":null,"createdAt":1790787156450,"updatedAt":1790787156450}]
```

> info **Petunjuk** `--json` memerlukan curl 7.82 atau lebih baru.

URL layanan metadata cloud ditolak sebelum apa pun disimpan, begitu juga tipe event yang tidak dikirim oleh API. Riverside Cat Shelter, mitra lainnya, mendapatkan 404 untuk endpoint Northside:

```bash
$ curl -s -X POST localhost:3000/partner/webhook-endpoints \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"url":"https://169.254.169.254/latest/meta-data/","eventTypes":["*"]}'
{"statusCode":400,"message":"Invalid webhook URL: 169.254.169.254 is link-local (cloud metadata)"}
$ curl -s -X POST localhost:3000/partner/webhook-endpoints \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"url":"https://hooks.northside.example.com/store","eventTypes":["order.paid"]}'
{"statusCode":400,"message":"Unknown message type \"order.paid\". Known: order.shipped, order.cancelled"}
$ curl -s -o /dev/null -w '%{http_code}' localhost:3000/partner/webhook-endpoints/ep_01a0f33b79e27154b8fd089a10f3e48e \
    -H 'Authorization: Bearer partner_riverside_91ab44'
404
```

Jalankan receiver Northside, `partner-service/main.ts`, di port 4100, dengan secret yang diberikan di lingkungannya:

```bash
STORE_WEBHOOK_SECRET=whsec_yKaIEKkc0ZpOWofM8Fx1Wc5yxdffKSsP1jolLCynqug=
```

Sekarang buat sebuah pesanan, lalu biarkan penyedia pembayaran membayarnya dan kurir mengirimkannya. Skrip ini menandatangani request yang akan mereka kirim, dengan secret yang diekspor di atas:

```bash
$ curl -s -X POST localhost:3000/orders \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"items":[{"productId":"salmon-kibble-2kg","quantity":2}]}'
{"id":"1067d04c-0617-44ac-9a29-67297867329e","partnerId":"northside","items":[{"productId":"salmon-kibble-2kg","quantity":2,"price":2499}],"total":4998,"status":"placed","paymentId":null,"trackingNumber":null}
$ npx tsx scripts/send-webhook.ts payments payment.succeeded \
    '{"paymentId":"pay_8f21c","orderId":"1067d04c-0617-44ac-9a29-67297867329e","amount":4998}'
200
$ npx tsx scripts/send-webhook.ts carrier shipment.shipped \
    '{"orderId":"1067d04c-0617-44ac-9a29-67297867329e","trackingNumber":"TRK-4471-0001"}'
200
$ curl -s localhost:3000/orders/1067d04c-0617-44ac-9a29-67297867329e -H 'Authorization: Bearer partner_northside_7c1d2e'
{"id":"1067d04c-0617-44ac-9a29-67297867329e","partnerId":"northside","items":[{"price":2499,"quantity":2,"productId":"salmon-kibble-2kg"}],"total":4998,"status":"shipped","paymentId":"pay_8f21c","trackingNumber":"TRK-4471-0001"}
```

Log API menunjukkan kedua webhook telah diproses, dan log Northside menunjukkan `order.shipped` tiba tepat setelah webhook kurir, dengan `webhook-id`-nya:

```bash
[Nest] 55905  - 09/30/2026, 6:52:39 PM     LOG [PaymentProviderWebhooksController] Order 1067d04c-0617-44ac-9a29-67297867329e paid: pay_8f21c, 4998 cents
[Nest] 55905  - 09/30/2026, 6:52:40 PM     LOG [CarrierWebhooksController] Order 1067d04c-0617-44ac-9a29-67297867329e shipped, tracking TRK-4471-0001
```

```bash
[Nest] 56040  - 09/30/2026, 6:52:40 PM     LOG [StoreWebhooksController] Order 1067d04c-0617-44ac-9a29-67297867329e shipped, tracking TRK-4471-0001 (msg_01a0f33b898e7341950339801ec3319a)
```

Log pengiriman Northside berisi pengiriman tersebut, dan detailnya berisi pesan serta satu percobaan tersebut, dengan kode status mitra dan berapa lama waktu yang dibutuhkan:

```bash
$ curl -s localhost:3000/partner/webhook-deliveries -H 'Authorization: Bearer partner_northside_7c1d2e'
[{"id":"dlv_01a0f33b89ac720aa76e2c3da97f3c14","messageId":"msg_01a0f33b898e7341950339801ec3319a","endpointId":"ep_01a0f33b79e27154b8fd089a10f3e48e","tenant":"northside","type":"order.shipped","status":"succeeded","attempts":1,"nextAttemptAt":null,"lastAttemptAt":1790787160533,"lastStatusCode":204,"lastError":null,"failureReason":null,"createdAt":1790787160462,"completedAt":1790787160544}]
$ curl -s localhost:3000/partner/webhook-deliveries/dlv_01a0f33b89ac720aa76e2c3da97f3c14 -H 'Authorization: Bearer partner_northside_7c1d2e'
```

```json
{
  "id": "dlv_01a0f33b89ac720aa76e2c3da97f3c14",
  "messageId": "msg_01a0f33b898e7341950339801ec3319a",
  "endpointId": "ep_01a0f33b79e27154b8fd089a10f3e48e",
  "tenant": "northside",
  "type": "order.shipped",
  "status": "succeeded",
  "attempts": 1,
  "nextAttemptAt": null,
  "lastAttemptAt": 1790787160533,
  "lastStatusCode": 204,
  "lastError": null,
  "failureReason": null,
  "createdAt": 1790787160462,
  "completedAt": 1790787160544,
  "message": {
    "id": "msg_01a0f33b898e7341950339801ec3319a",
    "type": "order.shipped",
    "tenant": "northside",
    "body": "{\"type\":\"order.shipped\",\"timestamp\":\"2026-09-30T16:52:40.462Z\",\"data\":{\"orderId\":\"1067d04c-0617-44ac-9a29-67297867329e\",\"trackingNumber\":\"TRK-4471-0001\"}}",
    "createdAt": 1790787160462
  },
  "history": [
    { "deliveryId": "dlv_01a0f33b89ac720aa76e2c3da97f3c14", "attempt": 1, "at": 1790787160533, "durationMs": 11, "statusCode": 204, "response": "", "error": null }
  ]
}
```

Hentikan receiver Northside dengan `Ctrl+C`, lalu buat sebuah pesanan dan batalkan. Pengiriman gagal terhubung, API mencatat waktu tunggu sebelum percobaan berikutnya, dan log mitra menunjukkan pengiriman tertunda beserta error-nya:

```bash
$ curl -s -X POST localhost:3000/orders \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"items":[{"productId":"clumping-litter-10l","quantity":1}]}'
{"id":"d6a36832-6b83-40f6-960b-0c6aa905ae18","partnerId":"northside","items":[{"productId":"clumping-litter-10l","quantity":1,"price":1599}],"total":1599,"status":"placed","paymentId":null,"trackingNumber":null}
$ curl -s -X POST localhost:3000/orders/d6a36832-6b83-40f6-960b-0c6aa905ae18/cancel \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"reason":"out of stock"}'
{"id":"d6a36832-6b83-40f6-960b-0c6aa905ae18","partnerId":"northside","items":[{"price":1599,"quantity":1,"productId":"clumping-litter-10l"}],"total":1599,"status":"cancelled","paymentId":null,"trackingNumber":null}
$ curl -s 'localhost:3000/partner/webhook-deliveries?status=pending' -H 'Authorization: Bearer partner_northside_7c1d2e'
[{"id":"dlv_01a0f33b8f51724da606406a85418fab","messageId":"msg_01a0f33b8f367090b44d3de36eed8f13","endpointId":"ep_01a0f33b79e27154b8fd089a10f3e48e","tenant":"northside","type":"order.cancelled","status":"pending","attempts":1,"nextAttemptAt":1790787164580,"lastAttemptAt":1790787161969,"lastStatusCode":null,"lastError":"Error: connect ECONNREFUSED 127.0.0.1:4100","failureReason":null,"createdAt":1790787161910,"completedAt":null}]
```

```bash
[Nest] 55905  - 09/30/2026, 6:52:42 PM    WARN [WebhookWorker] Retrying webhook delivery dlv_01a0f33b8f51724da606406a85418fab (order.cancelled) in 2609ms (attempt 1 of 10 failed): Error: connect ECONNREFUSED 127.0.0.1:4100
```

Jalankan kembali receiver. Percobaan ulang berhasil, dan log menyimpan kedua percobaan:

```bash
[Nest] 56304  - 09/30/2026, 6:52:45 PM     LOG [StoreWebhooksController] Order d6a36832-6b83-40f6-960b-0c6aa905ae18 cancelled: out of stock (msg_01a0f33b8f367090b44d3de36eed8f13)
```

```bash
$ curl -s localhost:3000/partner/webhook-deliveries/dlv_01a0f33b8f51724da606406a85418fab -H 'Authorization: Bearer partner_northside_7c1d2e'
```

```json
{
  "id": "dlv_01a0f33b8f51724da606406a85418fab",
  "type": "order.cancelled",
  "status": "succeeded",
  "attempts": 2,
  "lastStatusCode": 204,
  "history": [
    { "attempt": 1, "at": 1790787161969, "durationMs": 2, "statusCode": null, "response": null, "error": "Error: connect ECONNREFUSED 127.0.0.1:4100" },
    { "attempt": 2, "at": 1790787165060, "durationMs": 11, "statusCode": 204, "response": "", "error": null }
  ]
}
```

Northside meminta pengiriman tersebut lagi. Pesan dikirim dengan `webhook-id` yang sama, inbox receiver mengenalinya dan menjawab 204 tanpa menjalankan handler (tidak ada yang baru di log-nya), dan log pengiriman menunjukkan putaran baru:

```bash
$ curl -s -X POST localhost:3000/partner/webhook-deliveries/dlv_01a0f33b8f51724da606406a85418fab/retry \
    -H 'Authorization: Bearer partner_northside_7c1d2e'
{"retried":1}
$ curl -s localhost:3000/partner/webhook-deliveries/dlv_01a0f33b8f51724da606406a85418fab -H 'Authorization: Bearer partner_northside_7c1d2e'
```

```json
{
  "status": "succeeded",
  "attempts": 1,
  "history": [
    { "attempt": 1, "at": 1790787161969, "statusCode": null, "error": "Error: connect ECONNREFUSED 127.0.0.1:4100" },
    { "attempt": 2, "at": 1790787165060, "statusCode": 204, "error": null },
    { "attempt": 1, "at": 1790787166185, "statusCode": 204, "error": null }
  ]
}
```

Sekarang dari sisi penyedia pembayaran. Pengiriman ulang dengan `webhook-id` yang sama (respons 200 yang hilang, sehingga penyedia mencoba ulang) dijawab tetapi tidak diproses lagi: API mencatat satu pembayaran. Body yang dimodifikasi dan secret yang salah ditolak, tanpa alasan:

```bash
$ curl -s -X POST localhost:3000/orders \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"items":[{"productId":"salmon-kibble-2kg","quantity":1}]}'
{"id":"d7dbe1ab-c408-4688-9e9e-2925ed2025a3","partnerId":"northside","items":[{"productId":"salmon-kibble-2kg","quantity":1,"price":2499}],"total":2499,"status":"placed","paymentId":null,"trackingNumber":null}
$ WEBHOOK_ID=msg_2c9e4f1a npx tsx scripts/send-webhook.ts payments payment.succeeded \
    '{"paymentId":"pay_9d0a2","orderId":"d7dbe1ab-c408-4688-9e9e-2925ed2025a3","amount":2499}'
200
$ WEBHOOK_ID=msg_2c9e4f1a npx tsx scripts/send-webhook.ts payments payment.succeeded \
    '{"paymentId":"pay_9d0a2","orderId":"d7dbe1ab-c408-4688-9e9e-2925ed2025a3","amount":2499}'
200
$ TAMPER=1 npx tsx scripts/send-webhook.ts payments payment.succeeded \
    '{"paymentId":"pay_9d0a2","orderId":"d7dbe1ab-c408-4688-9e9e-2925ed2025a3","amount":2499}'
401 {"message":"Webhook signature verification failed","error":"Unauthorized","statusCode":401}
$ PAYMENTS_WEBHOOK_SECRET=whsec_$(openssl rand -base64 32) npx tsx scripts/send-webhook.ts payments payment.succeeded \
    '{"paymentId":"pay_9d0a2","orderId":"d7dbe1ab-c408-4688-9e9e-2925ed2025a3","amount":2499}'
401 {"message":"Webhook signature verification failed","error":"Unauthorized","statusCode":401}
```

```bash
[Nest] 55905  - 09/30/2026, 6:52:48 PM     LOG [PaymentProviderWebhooksController] Order d7dbe1ab-c408-4688-9e9e-2925ed2025a3 paid: pay_9d0a2, 2499 cents
```

Terakhir, rotasi secret endpoint. Receiver masih berjalan dengan secret lama, dan pengiriman berikutnya tetap terverifikasi: pengiriman tersebut membawa kedua tanda tangan. Kemudian jalankan ulang receiver dengan secret baru tercantum di urutan pertama dan secret lama di belakangnya, sebagaimana mitra akan melakukan deploy, lalu buat dan batalkan pesanan lain: pengiriman itu juga terverifikasi:

```bash
$ curl -s -X POST localhost:3000/partner/webhook-endpoints/ep_01a0f33b79e27154b8fd089a10f3e48e/rotate-secret \
    -H 'Authorization: Bearer partner_northside_7c1d2e'
{"secret":"whsec_BUPv/LlKhv9qDH7udP3gsGPquuj4WaopeP8fxyouWOk="}
$ curl -s -X POST localhost:3000/orders/d7dbe1ab-c408-4688-9e9e-2925ed2025a3/cancel \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"reason":"customer changed their mind"}'
{"id":"d7dbe1ab-c408-4688-9e9e-2925ed2025a3","partnerId":"northside","items":[{"price":2499,"quantity":1,"productId":"salmon-kibble-2kg"}],"total":2499,"status":"cancelled","paymentId":"pay_9d0a2","trackingNumber":null}
```

```bash
[Nest] 56304  - 09/30/2026, 6:52:50 PM     LOG [StoreWebhooksController] Order d7dbe1ab-c408-4688-9e9e-2925ed2025a3 cancelled: customer changed their mind (msg_01a0f33bb022712e8e440b7adef8208f)
```

```bash
STORE_WEBHOOK_SECRET=whsec_BUPv/LlKhv9qDH7udP3gsGPquuj4WaopeP8fxyouWOk=,whsec_yKaIEKkc0ZpOWofM8Fx1Wc5yxdffKSsP1jolLCynqug=
```

```bash
$ curl -s -X POST localhost:3000/orders \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"items":[{"productId":"clumping-litter-10l","quantity":2}]}'
{"id":"d203fd6f-7396-489b-9d20-775cd8a6ca4e","partnerId":"northside","items":[{"productId":"clumping-litter-10l","quantity":2,"price":1599}],"total":3198,"status":"placed","paymentId":null,"trackingNumber":null}
$ curl -s -X POST localhost:3000/orders/d203fd6f-7396-489b-9d20-775cd8a6ca4e/cancel \
    -H 'Authorization: Bearer partner_northside_7c1d2e' \
    --json '{"reason":"ordered twice"}'
{"id":"d203fd6f-7396-489b-9d20-775cd8a6ca4e","partnerId":"northside","items":[{"price":1599,"quantity":2,"productId":"clumping-litter-10l"}],"total":3198,"status":"cancelled","paymentId":null,"trackingNumber":null}
```

```bash
[Nest] 56624  - 09/30/2026, 6:52:52 PM     LOG [StoreWebhooksController] Order d203fd6f-7396-489b-9d20-775cd8a6ca4e cancelled: ordered twice (msg_01a0f33bb8ad7249a0fa069361100c49)
```

Pengiriman tersebut adalah baris-baris di dalam database Anda, di dalam schema store:

```bash
$ psql "$DATABASE_URL" -c "SELECT type, status, attempts, last_status_code FROM nest_webhooks.deliveries ORDER BY created_at"
      type       |  status   | attempts | last_status_code
-----------------+-----------+----------+------------------
 order.shipped   | succeeded |        1 |              204
 order.cancelled | succeeded |        1 |              204
 order.cancelled | succeeded |        1 |              204
 order.cancelled | succeeded |        1 |              204
(4 rows)
```

#### Pengujian

Dalam pengujian e2e, jalankan PostgreSQL secara in-process dengan [PGlite](https://pglite.dev) dan migrasi asli Anda, matikan relay dan worker, ganti transport dengan yang merekam request, dan tandatangani request provider dengan `signWebhook()`. Timpa database yang didaftarkan `DrizzleModule` (`getDrizzleToken()` mengembalikan token-nya) dengan database di PGlite: store akan mengikutinya, karena factory-nya menginjeksinya, dan membuat schema-nya di sana saat aplikasi dimulai:

```typescript
@@filename(test/webhooks.e2e-spec)
import { PGlite } from '@electric-sql/pglite';
import type { INestApplication } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { OutboxRelay } from '@nestjs/outbox';
import { Test } from '@nestjs/testing';
import { InMemoryWebhookTransport, WebhookEndpoints, WebhookTransport, WebhookWorker } from '@nestjs/webhooks';
import { signWebhook } from '@nestjs/webhooks/testing';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import * as schema from '../src/database/schema.js';
import { OrdersService } from '../src/orders/orders.service.js';

const PAYMENTS_SECRET = `whsec_${Buffer.alloc(32, 1).toString('base64')}`;
const CARRIER_SECRET = 'carrier_test_secret';

describe('Order webhooks', () => {
  const client = new PGlite(); // PostgreSQL, in-process
  const db = drizzle({ client });
  const transport = new InMemoryWebhookTransport(); // records requests instead of sending them
  const partner = { id: 'northside', name: 'Northside Pet Supplies' };
  let app: INestApplication;
  let relay: OutboxRelay;
  let worker: WebhookWorker;
  let endpoint: { id: string; secret: string };

  beforeAll(async () => {
    // The real migrations: the order tables. The stores create their schemas when the app starts.
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    process.env.PAYMENTS_WEBHOOK_SECRET = PAYMENTS_SECRET;
    process.env.CARRIER_WEBHOOK_SECRET = CARRIER_SECRET;
    process.env.OUTBOX_RELAY = 'off'; // no poll loops: the test drives the relay and the worker
    process.env.WEBHOOKS_WORKER = 'off';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(db) // the stores' factories inject it too
      .overrideProvider(WebhookTransport)
      .useValue(transport)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    relay = app.get(OutboxRelay);
    worker = app.get(WebhookWorker);
    endpoint = await app.get(WebhookEndpoints).create({ url: 'https://hooks.northside.example.com/store', eventTypes: ['*'], tenant: partner.id });
  });

  afterAll(async () => {
    await app.close();
    await client.close();
  });

  /** Publishes committed messages (the fan-out), then runs one worker batch. */
  const deliver = async () => {
    await relay.runOnce();
    return worker.runOnce();
  };
  const shipment = (orderId: string, id = 'evt_1') =>
    signWebhook({
      scheme: 'stripe',
      header: 'Carrier-Signature',
      secret: CARRIER_SECRET,
      payload: { id, type: 'shipment.shipped', data: { orderId, trackingNumber: 'TRK-1' } },
    });

  it("sends order.shipped to the partner once the carrier's webhook commits", async () => {
    const order = await app.get(OrdersService).placeOrder(partner, { items: [{ productId: 'salmon-kibble-2kg', quantity: 1 }] });
    const paid = signWebhook({
      scheme: 'standard',
      secret: PAYMENTS_SECRET,
      payload: { type: 'payment.succeeded', data: { paymentId: 'pay_1', orderId: order.id, amount: order.total } },
    });
    await request(app.getHttpServer()).post('/webhooks/payments').set(paid.headers).send(paid.body).expect(200);
    const shipped = shipment(order.id);
    await request(app.getHttpServer()).post('/webhooks/carrier').set(shipped.headers).send(shipped.body).expect(200);
    expect(transport.sent).toEqual([]); // nothing until the outbox relays the commit

    expect(await deliver()).toMatchObject({ delivered: 1 });

    const sent = transport.single({ type: 'order.shipped', endpointId: endpoint.id });
    expect(sent.data).toEqual({ orderId: order.id, trackingNumber: 'TRK-1' });
    expect(sent.isSignedWith(endpoint.secret)).toBe(true);
  });

  it('processes a redelivered shipment webhook once', async () => {
    const [order] = await db.select().from(schema.orders);
    const shipped = shipment(order!.id);
    await request(app.getHttpServer()).post('/webhooks/carrier').set(shipped.headers).send(shipped.body).expect(200, '');
    expect(await deliver()).toMatchObject({ claimed: 0 });
    expect(transport.sent).toHaveLength(1);
  });

  it('refuses a webhook whose body was altered', async () => {
    const shipped = shipment('order-x', 'evt_2');
    await request(app.getHttpServer())
      .post('/webhooks/carrier')
      .set(shipped.headers)
      .send(shipped.body.replace('TRK-1', 'TRK-2'))
      .expect(401);
    expect(await deliver()).toMatchObject({ claimed: 0 });
  });
});
```

- Outbox, kedua store, migrasi, fan-out, penandatanganan, dan verifikasi bersifat nyata. Hanya jaringan yang diganti: `InMemoryWebhookTransport` menjawab 200 dan menyimpan setiap request, sedangkan `respondWith(503)` atau sebuah fungsi mensimulasikan mitra yang sedang mati, lambat, atau selektif.
- `deliver()` adalah seluruh pipeline setelah commit: `relay.runOnce()` memublikasikan pesan yang sudah di-commit (fan-out membuat delivery), `worker.runOnce()` mengklaim satu batch dan mengirimnya.
- `SentWebhook.isSignedWith(secret)` memverifikasi tanda tangan `v1` dengan secret milik endpoint, dan `data` adalah `data` dari body, sehingga pengujian memverifikasi apa yang akan diverifikasi dan dibaca oleh mitra.
- `signWebhook()` menghasilkan body dan header yang akan dikirim oleh provider pembayaran, Stripe, atau GitHub. Gunakan kembali `id`-nya untuk pengiriman ulang, geser `timestamp` untuk menguji toleransi, ubah satu byte dari body untuk menguji request yang dimodifikasi.
- Untuk perilaku yang bergantung pada waktu, seperti backoff, lease, dan overlap rotasi, majukan `Date.now()` dengan `vi.spyOn(Date, 'now')`. Worker dan store mengambil waktu dari sana, sementara timer asli tetap berjalan untuk socket.
- `tutorial.e2e-spec.ts` pada contoh menjalankan setiap bagian halaman ini melalui HTTP nyata, di PGlite dan di server PostgreSQL: API mengirim ke receiver milik mitra melalui transport default, termasuk gangguan, replay, pengiriman ulang, dan rotasi. `zod.e2e-spec.ts`-nya menjalankan aplikasi yang sama dengan varian Zod dari DTO dan `StandardSchemaValidationPipe`. Pengujian store-nya menjalankan store melalui Drizzle di PGlite, PostgreSQL, dan MySQL, serta melalui TypeORM di PostgreSQL: contract suite, dispatch yang di-commit dan di-rollback bersama pesanan, dan schema di lingkungan produksi.

Lihat [Pengujian end-to-end](/fundamentals/testing#end-to-end-testing) untuk informasi lebih lanjut tentang penyiapan pengujian.

#### Jaminan pengiriman

Webhook keluar dikirim **setidaknya sekali**; receiver melakukan deduplikasi berdasarkan `webhook-id`.

| Situasi | Hasil |
| --- | --- |
| Transaksi pesanan mengalami rollback | Pesan tidak pernah ada dan tidak ada yang dikirim |
| Transaksi pesanan di-commit | Satu pengiriman per endpoint tenant yang berlangganan, pada akhirnya terkirim atau gagal beserta log percobaannya |
| Outbox mengirim ulang pesan (relay mengalami crash setelah fan-out) | Fan-out bersifat idempoten: satu pengiriman per pesan dan endpoint |
| Endpoint dibuat setelah pesan, atau dinonaktifkan | Endpoint tidak menerimanya, dan replay tidak mengembalikannya |
| Worker mati setelah mengklaim | Dikirim oleh worker lain setelah lease berakhir (`worker.lease`, 1 menit) |
| Worker mati setelah mengirim, sebelum mencatat | **Terkirim dua kali**, dengan `webhook-id` yang sama, setelah lease berakhir |
| Dua worker, pengiriman yang sama | Klaim bersifat eksklusif selama lease, dan setiap penulisan berikutnya dibatasi oleh lease tersebut |
| Mitra menjawab 2xx | Terkirim |
| Mitra menjawab selain itu, atau tidak menjawab | Dicoba ulang dengan backoff, `Retry-After` dipatuhi; 429, 502, 503, dan 504 memperlambat laju pengiriman ke endpoint |
| Mitra menjawab 410 Gone | Gagal (`rejected`), dan endpoint dinonaktifkan (`gone`) |
| Setiap percobaan gagal selama `disableEndpointAfter` | Endpoint dinonaktifkan (`failing`), satu kali |
| Mitra meminta replay | Putaran baru dengan `webhook-id` yang sama, sehingga inbox-nya melewatinya |

Pengiriman **tidak memiliki urutan**. Satu worker mengirim pengiriman milik satu endpoint satu per satu, dimulai dari yang paling terlambat, tetapi percobaan yang gagal menunggu backoff-nya sementara pesan berikutnya tetap dikirim, beberapa worker mengirim ke endpoint yang sama secara bersamaan, dan replay mengirim pesan lama saat ini. Dua pembaruan pada satu pesanan dapat mencapai mitra dalam urutan apa pun. Receiver menanganinya seperti menangani duplikat: `timestamp` pada body adalah saat pesan di-dispatch (`webhook-timestamp` adalah saat percobaan ini ditandatangani), sehingga handler dapat mengabaikan event yang lebih lama dari state yang sudah dimilikinya, atau memperlakukan webhook sebagai sinyal dan membaca state saat ini dari API.

Webhook masuk menjalankan handler-nya **sekali per webhook id dan receiver pada kasus umum** dengan inbox default (lagi setelah crash di antara handler dan penulisan inbox, atau ketika dua salinan beradu di dua instance), dan pekerjaan `processInTransaction()`-nya **tepat sekali**.

#### Daftar periksa produksi

- Simpan endpoint dan delivery di database aplikasi Anda, pada server database: daftarkan `PostgresWebhookStore`, atau `MySqlWebhookStore`, dan store outbox di sebelahnya ([Simpan webhook di database Anda](/http/webhooks#menyimpan-webhook-di-database-anda)). Production guard menolak untuk memulai di memori; `allowInMemoryStorage` hanya untuk proses yang pengiriman tertundanya boleh hilang.
- Terapkan migrasi kedua store sebelum versi baru dimulai, dengan `npx @nestjs/webhooks migrate` dan `npx @nestjs/outbox migrate` atau alat migrasi Anda, dan periksa di CI dengan `status`. Dengan `NODE_ENV=production`, store tidak melakukan migrasi saat startup: schema yang tertinggal justru akan menggagalkannya.
- Di PostgreSQL, pertahankan isolasi default database pada READ COMMITTED: store menolak isolasi yang lebih ketat. Di MySQL, jalankan ulang transaksi ketika MySQL memutus deadlock di dalamnya (error 1213): transaksi tersebut mengalami rollback, beserta pesan yang di-dispatch dan webhook yang dicatatnya.
- Biarkan `delivery.allowHttp` dan `delivery.allowPrivateNetworks` dalam keadaan mati. URL mitra adalah input yang tidak tepercaya, dan transport me-resolve-nya sendiri serta menyematkan alamat yang telah diperiksanya. Gunakan `allowedAddresses` untuk satu rentang privat yang benar-benar menjadi tujuan pengiriman Anda, dan aktifkan peringatan pada event `destination-blocked`: pelanggan yang mengarahkan webhook ke layanan metadata Anda patut diperiksa.
- Jalankan worker di beberapa instance (`WEBHOOKS_WORKER`), bukan di setiap pod API: setiap klaim adalah transaksi singkat, dan lease mencegah mereka mengirim delivery yang sama dua kali.
- Aktifkan peringatan pada `lagMs` dan `failed` dari `deliveries.stats()`, serta pada `endpoint-disabled`: beri tahu mitra, melalui email, bahwa endpoint mereka dimatikan dan alasannya.
- Lakukan versioning pada payload. Mitra mempertahankan handler-nya selama bertahun-tahun, dan `retry()` mengirim ulang body sebagaimana saat di-dispatch. Tambahkan field ke `data` suatu tipe, jangan pernah mengganti nama atau menghapusnya. Untuk perubahan yang bersifat breaking, tambahkan tipe baru, misalnya `order.shipped.v2` di `eventTypes`, dan lakukan dispatch keduanya dalam transaksi yang sama (`dispatch()` menerima array) sementara mitra memindahkan langganannya; endpoint yang berlangganan `*` akan mendapatkan keduanya. Kemudian hentikan dispatch tipe lama. Replay dari pesan lama tetap membawa bentuk lama hingga log dibersihkan.
- Berikan log pengiriman dan fitur replay kepada mitra. Ini menjawab "apakah Anda sudah mengirimkannya?" sebelum mereka membuka tiket.
- Rotasi secret menggunakan overlap, jangan pernah menggunakan `overlap: 0` kecuali secret bocor, dan segel secret saat disimpan dengan `WEBHOOKS_ENCRYPTION_KEYS`. Simpan kunci di secret manager.
- Bersihkan log secara berkala. Jalankan `deliveries.prune('30d')` dari [cron job](/application/task-scheduling#cron-job-deklaratif); tidak ada yang menjadwalkannya secara otomatis untuk Anda.
- Untuk webhook masuk, pertahankan `rawBody: true`, dan simpan secret receiver di environment. Cantumkan secret lama dan baru selama provider melakukan rotasi.
- Buat handler provider tetap singkat dan idempoten dengan sendirinya (pemeriksaan status di dalam transaksi), bahkan saat menggunakan `processInTransaction()`: inbox melindungi dari pengiriman ulang, sedangkan pemeriksaan tersebut melindungi dari provider yang mengirim dua event berbeda untuk satu fakta.
- Bersihkan inbox dengan `OutboxInbox.prune()` pada rentang waktu yang lebih lama dari jadwal percobaan ulang provider mana pun (Stripe mencoba ulang selama tiga hari, GitHub tidak mencoba ulang sama sekali). Untuk GitHub, rentang waktu tersebut juga merupakan lamanya request replay dapat terdeteksi, dengan deduplikasi berbasis body ([Pengirim lain](/http/webhooks#pengirim-lain)).
- Panggil `app.enableShutdownHooks()`, agar proses deploy membiarkan percobaan yang sedang berjalan selesai dan melepaskan sisanya.
- Untuk store buatan Anda sendiri, jalankan contract suite dengan `concurrent: true` di CI, terhadap versi database yang Anda jalankan di produksi.

#### Kontrak store

`PostgresWebhookStore` dan `MySqlWebhookStore` mengimplementasikan kedua kontrak dari package ini, yaitu `WebhookEndpointStore` dan `WebhookDeliveryStore`. Untuk database lain, implementasikan keduanya di dalam provider Anda sendiri. JSDoc pada setiap method di kedua interface tersebut menjelaskan aturannya, serta race condition yang dicegahnya.

**Registrasi.** Store adalah provider singleton biasa yang memanggil `registerSource()` pada `WebhooksStorage` yang dapat di-inject di dalam constructor-nya, sambil menyebutkan kontrak yang diimplementasikannya: `endpoints`, `deliveries`, atau keduanya dari satu class. Registry langsung memeriksa bentuknya, menolak registrasi kedua kecuali jika menyertakan `replace: true`, dan mengunci saat `WebhooksModule` diinisialisasi sambil mencatat store yang digunakan. Jika tidak ada yang didaftarkan, module menggunakan `InMemoryWebhookStore`, yang akan kehilangan endpoint serta pengiriman yang tertunda saat restart dan tidak dapat membagikannya antar-instance. Dengan `NODE_ENV=production`, startup justru akan gagal, kecuali `allowInMemoryStorage: true` mengizinkannya.

**Tanpa handle transaksi.** Tidak seperti `add()` milik outbox, tidak ada method di sini yang menerima transaksi Anda: outbox membawa pesan keluar dari transaksi Anda, dan store webhook berjalan pada koneksinya sendiri.

**Method-methodnya.** Method yang ditandai atomik berupa satu pernyataan kondisional atau satu transaksi dengan row lock, tidak pernah berupa pembacaan yang diikuti penulisan; method inilah yang diuji balapan (race) oleh rangkaian uji kontrak.

| Method | Fungsinya | Atomik |
| --- | --- | --- |
| `createEndpoint`, `getEndpoint`, `listEndpoints`, `updateEndpoint`, `deleteEndpoint` | Lifecycle endpoint; `list` terbaru terlebih dahulu, berdasarkan tenant | Tidak |
| `findSubscribedEndpoints(tenant, type)` | Endpoint yang diaktifkan khusus milik tenant ini yang berlangganan pada tipe tersebut (atau `*`): query untuk fan-out | Tidak, tetapi rangkaian uji memastikan tidak pernah mengembalikan milik tenant lain |
| `addEndpointSecret(id, secret, expireOthersAt, now)` | Rotasi: secret baru di urutan pertama, yang lainnya kedaluwarsa | Ya: baris dikunci sehingga dua rotasi keduanya tetap tersimpan |
| `recordEndpointFailure(id, failure)` | Mengatur `failingSince` pada kegagalan pertama; menonaktifkan endpoint begitu sudah gagal cukup lama, dan melaporkannya sekali | Ya: baris dikunci |
| `recordEndpointSuccess(id)` | Menghapus `failingSince` | Tidak |
| `createDeliveries(message, deliveries)` | Fan-out: pesan jika belum ada, setiap pengiriman jika `(messageId, endpointId)`-nya belum ada | Ya: unique key pada pasangan tersebut, seperti `ON CONFLICT DO NOTHING` di PostgreSQL |
| `claimDeliveries(request)` | Menyewa (lease) pengiriman yang jatuh tempo, yang paling terlambat terlebih dahulu, beserta pesannya | Ya: `FOR UPDATE SKIP LOCKED`, lalu lease |
| `recordDeliveryAttempt(id, owner, update)` | Hasil percobaan dan baris log, jika `owner` masih memegang lease | Ya: dibatasi oleh pemilik lease |
| `releaseDeliveries(ids, owner, nextAttemptAt)` | Mengembalikan lease, menunda jika diminta | Ya: dibatasi (fenced) |
| `getDelivery`, `getMessage`, `listDeliveries`, `listDeliveryAttempts`, `deliveryStats` | Pembacaan; `list` terbaru terlebih dahulu, berdasarkan tenant, endpoint, pesan, status, dan tipe | Tidak |
| `retryDeliveries(filter, now)` | Putaran baru untuk entri yang cocok dan tidak sedang di-lease | Ya: satu `UPDATE` dengan kondisi lease di dalam `WHERE` |
| `pruneDeliveries(before)` | Pengiriman yang sudah selesai lebih lama dari `before`, log-nya, dan pesan yang tersisa tanpa pengiriman | Tidak, tetapi tidak pernah menghapus pengiriman yang tertunda |

**Uji** dengan `webhookEndpointStoreContract()` dan `webhookDeliveryStoreContract()` dari `@nestjs/webhooks/testing`. Setiap kasus mendapatkan store pada tabel kosong dari fungsi yang Anda berikan. Pengujian tutorial menjalankan kedua rangkaian uji terhadap `PostgresWebhookStore` melalui Drizzle, seperti yang akan Anda lakukan pada store Anda:

```typescript
@@filename(test/drizzle-webhook.store.e2e-spec)
/** A store on emptied tables, built the way Nest builds it: with the database and a registry. */
async function freshStore(db: Database) {
  await db.execute(sql.raw(`TRUNCATE ${STORE_TABLES.join(', ')} RESTART IDENTITY`));
  return { store: new PostgresWebhookStore({ executor: fromDrizzle(db) }, new WebhooksStorage()) };
}

// ...

// The concurrency cases run too; with one connection, PGlite runs them one statement at a time.
describe('the endpoint contract', () => {
  for (const c of webhookEndpointStoreContract(() => freshStore(db), { concurrent: true })) {
    it(c.name, c.run);
  }
});
describe('the delivery contract', () => {
  for (const c of webhookDeliveryStoreContract(() => freshStore(db), { concurrent: true })) {
    it(c.name, c.run);
  }
});
```

Dengan `concurrent: true`, rangkaian uji akan membalapkan rotasi dan kegagalan pada satu endpoint, worker yang mengklaim secara berdampingan, fan-out dari satu pesan, worker usang terhadap pengambilalihan, dan percobaan ulang terhadap klaim. Pada PGlite, dengan satu koneksi, pengujian lulus secara serial: jalankan juga di server melalui pool dengan beberapa koneksi, tempat store tanpa lock yang tepat akan gagal. Pengujian internal package ini menjalankan rangkaian uji terhadap store Drizzle yang ditulis secara manual, sebagai bukti bahwa store yang ditulis mengikuti interface tersebut lulus pengujian.

#### Referensi

##### Opsi module

`WebhooksModule.forRoot()` menerima opsi berikut. `forRootAsync()` menerima `outgoing`, `transport` (sebagai class), `imports`, dan `isGlobal` di level teratas, di samping `useFactory`, `useClass`, atau `useExisting`, dan factory mengembalikan sisanya. Lihat [Daftarkan module](/http/webhooks#daftarkan-module).

| Opsi | Default | Deskripsi |
| --- | --- | --- |
| `eventTypes` | tipe apa pun | Tipe pesan yang dikirim aplikasi ini. `dispatch()` dan endpoint baru hanya menerima tipe ini (endpoint juga menerima `*`). |
| `retry` | 10 percobaan | `attempts` (termasuk yang pertama), `backoff`, dan `retryIf(error, attempt, delivery)`. Angka mengatur `attempts`, dan `false` berarti satu percobaan saja. |
| `retry.backoff` | lihat deskripsi | `delay` (`'5s'`), `factor` (4), `maxDelay` (`'1d'`, juga menjadi batas atas untuk `Retry-After`), `jitter`: `'equal'`, `'full'`, atau `'none'` (`'equal'`). Atau sebuah fungsi dari percobaan, error, dan pengiriman yang mengembalikan durasi. |
| `disableEndpointAfter` | `'5d'` | Menonaktifkan endpoint yang gagal pada setiap percobaan selama rentang waktu ini tanpa keberhasilan. `false` tidak pernah menonaktifkan endpoint. |
| `secretRotationOverlap` | `'24h'` | Berapa lama secret yang sudah dirotasi keluar tetap menandatangani di samping secret baru. |
| `delivery.timeout` | `'15s'` | Satu percobaan: DNS, koneksi, TLS, request, dan response. Lebih pendek dari `worker.lease`. |
| `delivery.allowHttp` | `false` | Menerima URL endpoint `http://`. Untuk pengembangan. |
| `delivery.allowPrivateNetworks` | `false` | Mengirim ke rentang loopback, privat, shared-address, dan unique-local. Untuk pengembangan. Alamat link-local dan metadata cloud tetap diblokir. |
| `delivery.allowedAddresses` | tidak ada | Rentang CIDR, seperti `10.20.0.0/16`, yang tetap dikirim meskipun seharusnya diblokir. |
| `delivery.maxResponseSize` | 4096 | Jumlah byte dari body response yang dibaca dan disimpan di dalam log. |
| `delivery.userAgent` | `NestJS-Webhooks/1.0` | Header `User-Agent`. |
| `worker.enabled` | `true` | Melakukan pengiriman di dalam proses ini. `false` pada instance yang hanya melakukan dispatch. |
| `worker.pollInterval` | `'1s'` | Jeda antar-polling saat idle. `notify()` langsung melakukan polling. |
| `worker.batchSize` | 50 | Jumlah pengiriman yang diklaim per polling. |
| `worker.concurrency` | 10 | Jumlah endpoint yang dikirimi secara paralel. Pengiriman untuk satu endpoint dilakukan satu per satu. |
| `worker.lease` | `'1m'` | Berapa lama klaim bersifat eksklusif. Lebih panjang dari `delivery.timeout`. |
| `encryption` | nonaktif | Mengenkripsi secret endpoint saat disimpan. `keys` berisi daftar `Buffer` 32-byte atau string minimal 32 karakter, terbaru terlebih dahulu: kunci pertama mengenkripsi, setiap kunci mendekripsi. |
| `receivers` | tidak ada | Pengirim yang webhook-nya diterima aplikasi ini, berdasarkan nama yang digunakan `@VerifyWebhook()` (lihat tabel berikutnya). |
| `transport` | `HttpWebhookTransport` | Class `WebhookTransport` di level teratas, atau instance dari factory async. |
| `allowInMemoryStorage` | `false` | Mengizinkan aplikasi produksi berjalan tanpa store yang terdaftar. |
| `outgoing` | `true` | Hanya level teratas. `false` pada layanan yang hanya menerima webhook: tanpa endpoint, pengiriman, worker, atau store. |
| `imports` | tidak ada | Hanya level teratas. Module yang export-nya di-inject oleh class transport. |
| `isGlobal` | `true` | Hanya level teratas. Mendaftarkan module secara global. |

Durasi berupa milidetik atau string seperti `'15s'`, `'24h'`, atau `'5d'`. Injection token untuk opsi ini adalah `WEBHOOKS_MODULE_OPTIONS`.

Setiap entri pada `receivers` menerima opsi berikut (lihat [Terima webhook penyedia pembayaran](/http/webhooks#menerima-webhook-dari-penyedia-pembayaran) dan [Terima webhook ala Stripe dari kurir](/http/webhooks#menerima-webhook-bergaya-stripe-dari-kurir)):

| Opsi | Berlaku untuk | Default | Deskripsi |
| --- | --- | --- | --- |
| `scheme` | semua | wajib | `'standard'`, `'stripe'`, `'github'`, atau instance dari class yang mewarisi `WebhookSignatureScheme` |
| `secret` | semua | wajib | Satu secret, atau array saat pengirim melakukan rotasi. Semuanya dicoba. |
| `tolerance` | `standard`, `stripe`, kustom | `'5m'` | Selisih maksimum yang diterima antara timestamp yang ditandatangani dan waktu saat ini, ke kedua arah |
| `header` | `stripe` | `'stripe-signature'` | Header signature, untuk pengirim yang meniru skema Stripe |
| `id` | `stripe`, `github` | `id` milik payload; header `X-GitHub-Delivery`, yang tidak ditandatangani (lihat [Pengirim lain](/http/webhooks#pengirim-lain)) | Fungsi dari payload dan header yang mengembalikan id deduplikasi, maksimal 255 karakter |
| `dedupe` | semua | `true` | Melewati id webhook yang sudah diproses oleh receiver ini |
| `consumer` | semua | `webhooks:<name>` | Nama consumer inbox. Jaga agar tetap stabil. Maksimal 255 karakter, termasuk nilai default: jika lebih panjang, startup akan gagal dengan `TypeError` |

##### Store PostgreSQL dan MySQL

`new PostgresWebhookStore(options, webhooksStorage)`, dari `@nestjs/webhooks/postgres`, dan `new MySqlWebhookStore(options, webhooksStorage)`, dari `@nestjs/webhooks/mysql`, menerima opsi berikut. `PostgresOutboxStore` dan `MySqlOutboxStore` milik outbox menerima opsi yang sama, dengan `'nest_outbox'` sebagai `schema` default:

| Opsi | Default | Arti |
| --- | --- | --- |
| `executor` | Wajib | Cara store menjangkau database: `fromDrizzle(db)`, `fromTypeOrm(dataSource)`, `fromPrisma(prisma, options)`, `fromKysely(db)`, serta `fromPg(pool)` di PostgreSQL atau `fromMysql2(pool)` di MySQL, diimpor dari subpath store masing-masing: executor dari dialek lain tidak akan terkompilasi |
| `schema` | `'nest_webhooks'` | Di PostgreSQL, schema dari tabel-tabelnya yang dibuat oleh migrasi pertama: huruf, angka, dan garis bawah, tidak diawali angka, maksimal 63 karakter. Di MySQL, prefiks dari tabel-tabelnya di database koneksi (`nest_webhooks_endpoints`...): huruf kecil, angka, dan garis bawah, tidak diawali angka, maksimal 40 karakter |
| `migrate` | `true`, kecuali dengan `NODE_ENV=production` | Terapkan migrasi yang tertunda saat aplikasi dimulai. Dengan `false`, proses startup gagal dengan `WebhookSchemaError` selama schema masih tertinggal |

Setiap executor menerima client database Anda, dan jenis objek transaksi tersendiri yang kemudian diterima oleh `dispatch()` dan `processInTransaction()`:

| Executor | Menerima | Objek transaksi |
| --- | --- | --- |
| `fromDrizzle(db)` | Database Drizzle: di PostgreSQL, apa pun driver-nya; di MySQL, milik `drizzle-orm/mysql2` | `tx` yang diberikan `db.transaction()` ke callback-nya |
| `fromTypeOrm(dataSource)` | `DataSource` bertipe `postgres` atau `mysql` | `EntityManager` yang diberikan `dataSource.transaction()` ke callback-nya, atau `QueryRunner` setelah `startTransaction()` |
| `fromPg(pool)` | `Pool` node-postgres, di PostgreSQL | Client dari `pool.connect()`, setelah `BEGIN` |
| `fromMysql2(pool)` | Pool `mysql2/promise`, di MySQL | Koneksi dari `pool.getConnection()`, setelah `beginTransaction()` |
| `fromPrisma(prisma, options)` | Client Prisma, melalui driver adapter seperti `@prisma/adapter-pg`, atau `@prisma/adapter-mariadb` di MySQL. `maxWait` (default `'10s'`) dan `timeout` (default `'1m'`) membatasi transaksi milik store sendiri | Client transaksi yang diberikan `prisma.$transaction()` ke callback-nya |
| `fromKysely(db)` | Instance `Kysely` dengan dialek PostgreSQL atau MySQL | Transaksi yang diberikan `db.transaction().execute()` ke callback-nya |

Method `migrate()` milik store langsung menerapkan migrasi yang tertunda, apa pun nilai opsi `migrate`, dan di-resolve dengan versi yang diterapkan. `PostgresWebhookStore.migrationSql()` dan `MySqlWebhookStore.migrationSql()` mengembalikan SQL-nya, beserta pencatatannya. Opsinya adalah `schema`, versi tujuan `from` (default `0`, database baru) dan `to` (default: versi yang dibutuhkan package), serta `statementBreakpoints`, yang menempatkan `--> statement-breakpoint` milik drizzle-kit di antara pernyataan-pernyataan tersebut. Di PostgreSQL, dari versi 0, SQL diawali dengan `CREATE SCHEMA IF NOT EXISTS`, yang memerlukan hak akses CREATE pada database: hapus bagian ini jika schema sudah dibuatkan untuk Anda. `MySqlWebhookStore.migrationStatements()` mengembalikan pernyataan MySQL satu per string, untuk dijalankan secara berurutan, masing-masing satu kali. `schemaVersion` adalah versi yang dibutuhkan package. Versi schema itu sendiri adalah versi tertinggi yang diterapkan di tabel `migrations`-nya.

Baris perintah, `npx @nestjs/webhooks`, menerima `--url` (default `DATABASE_URL`), yang skemanya memilih store: `postgres://` atau `postgresql://` untuk schema `PostgresWebhookStore`, `mysql://` untuk tabel `MySqlWebhookStore`. Perintah ini juga menerima `--schema` (default `nest_webhooks`). `npx @nestjs/outbox` melakukan hal yang sama untuk store milik outbox:

| Perintah | Fungsi |
| --- | --- |
| `migrate` | Menerapkan migrasi yang tertunda, seperti yang dilakukan `migrate: true` saat startup. Memerlukan `pg` atau `mysql2` terpasang |
| `status` | Mencetak versi schema dan versi yang dibutuhkan package, serta keluar dengan kode 1 selama schema masih tertinggal |
| `sql` | Mencetak SQL dari `migrationSql()`, dari `--from` ke `--to`, tanpa database: SQL PostgreSQL, atau MySQL dengan `--dialect mysql`. `--statement-breakpoints` memisahkan pernyataan untuk drizzle-kit |

##### Service dan decorator

- `Webhooks`: `dispatch(tx, message)` menerima satu pesan atau array, dengan `type`, `data`, `tenant`, dan `id` opsional, serta melempar `TypeError` untuk tipe yang tidak dikenal, data yang tidak dapat di-serialize sebagai JSON, atau id yang tidak valid. `notify()` menjalankan relay sekarang juga.
- `WebhookEndpoints`: `create(input)`, `list(query)`, `get(id, scope)`, `update(id, changes, scope)`, `delete(id, scope)`, `getSecret(id, scope)`, dan `rotateSecret(id, options)`, di mana `options` menerima `tenant`, `overlap`, dan `secret`. `create()` juga menerima `secret`, yaitu `whsec_…` yang sudah ada dan digunakan sebagai pengganti secret yang dibuat otomatis. Lihat [Biarkan mitra berlangganan](/http/webhooks#izinkan-partner-berlangganan).
- `WebhookDeliveries`: `list(query)`, `get(id, scope)`, `retry(idOrFilter, scope)`, `stats()`, dan `prune(olderThan)`. Lihat [Percobaan ulang, log pengiriman, dan replay](/http/webhooks#percobaan-ulang-log-pengiriman-dan-replay).
- `WebhookWorker`: pengirim, dimulai saat aplikasi melakukan bootstrap kecuali `worker.enabled` bernilai `false`. `start()`; `stop()`, yang berhenti mengklaim, menunggu percobaan yang sedang berlangsung, dan melepaskan pengiriman yang belum dimulai; `running`; `notify()`, yang melakukan polling sekarang alih-alih pada tick berikutnya; `runOnce()`, yang mengklaim satu batch dan mengirimkannya, menghasilkan jumlah yang `claimed`, `delivered`, `retried`, `failed`, dan `released`, serta jumlah kehilangan lease (`leaseLost`), dan berfungsi saat worker berhenti seperti yang digunakan oleh pengujian; `stats()`, sama dengan `WebhookDeliveries.stats()`.
- `WEBHOOKS_OUTBOX_TOPIC`: topik outbox tempat pesan yang dikirim melalui `'nestjs.webhooks.message'`, menuju handler `@OnOutboxMessage()` milik package, yaitu fan-out. Outbox yang `route`-nya memilih di antara beberapa transport mengirimkan topik ini ke `local`.
- `WebhookVerifier`: `verify(receiver, request)` memeriksa request yang tidak tiba melalui route HTTP, seperti yang disimpan dalam antrean, dari `headers` dan `rawBody`-nya.
- `@VerifyWebhook(receiver)` memverifikasi dan melakukan deduplikasi, pada method atau controller. `@IncomingWebhook()` menyuntikkan webhook yang telah diverifikasi: `receiver`, `id`, `timestamp`, `payload`, `rawBody`, dan `processInTransaction()`. `@WebhookPayload()` hanya menyuntikkan payload, dan menerima pipe seperti `@Body()`.

##### Transport

Worker mengirim melalui provider `WebhookTransport`. Default-nya, `HttpWebhookTransport`, dibangun dari opsi `delivery`: satu `POST` per percobaan melalui `node:http` dan `node:https`, host di-resolve satu kali dan setiap alamat hasil resolve diperiksa, socket disematkan ke alamat yang telah diperiksa, redirect tidak pernah diikuti, tanpa proxy dari lingkungan. Konstruktornya menerima dua opsi yang tidak dimiliki `delivery`:

- `ca`: otoritas sertifikat (certificate authority) yang dipercaya selain milik Node sendiri, untuk endpoint di balik CA privat. Ini ditambahkan ke trust store Node, sehingga endpoint publik tetap dapat diverifikasi.
- `lookup`: me-resolve nama host ke setiap alamat yang dimilikinya, masing-masing berupa `address` dan `family`-nya (4 atau 6), sebagai pengganti resolver sistem. Setiap alamat yang dikembalikan tetap diperiksa, dan koneksi mengarah ke alamat pertama.

Untuk menggunakannya, teruskan sebuah instance sebagai `transport`, dengan `allowHttp`, `allowPrivateNetworks`, dan `allowedAddresses` yang sama seperti `delivery`: `delivery` tetap menentukan URL mana yang diterima `WebhookEndpoints`, dan transport menentukan tujuan koneksinya.

```typescript
WebhooksModule.forRoot({
  delivery: { allowedAddresses: ['10.20.0.0/16'] },
  transport: new HttpWebhookTransport({
    allowedAddresses: ['10.20.0.0/16'],
    ca: readFileSync('/etc/ssl/partners-ca.pem'),
  }),
}),
```

Transport buatan Anda sendiri mewarisi `WebhookTransport` dan mengimplementasikan `send(request, options)`, di mana `options` memiliki `signal` percobaan dan nomor `attempt`-nya. Request membawa `url`, `headers` yang telah ditandatangani, dan `body`, serta id endpoint, delivery, dan pesan. Resolve dengan `statusCode`, `headers`, dan awal `body` dari response, apa pun statusnya, dan lempar error hanya ketika tidak ada response; berhenti saat `signal` dibatalkan, setelah `delivery.timeout`. `NonRetryableWebhookError` dan `WebhookDestinationBlockedError` menggagalkan pengiriman tanpa percobaan ulang; error lainnya akan dicoba ulang. Teruskan class sebagai `transport` di level teratas `forRoot()` atau `forRootAsync()`, tempat Nest membuat instance-nya (`imports` untuk module tempat ia menyuntikkan dependensi), atau sebuah instance. Ini menggantikan SSRF guard dengan apa pun yang dilakukannya sendiri: mengirim melalui egress proxy yang menerapkannya, seperti Smokescreen, adalah salah satu alasan untuk membuatnya; membungkus `HttpWebhookTransport` tetap mempertahankan guard tersebut.

Untuk pengujian, `InMemoryWebhookTransport` merekam alih-alih mengirim, tanpa pemeriksaan jaringan atau alamat (lihat [Pengujian](/http/webhooks#pengujian)):

- `sent`: setiap request, dimulai dari yang paling lama, sebagai `SentWebhook`. `clear()` mengosongkannya.
- `respondWith(answer)`: bagaimana endpoint menjawab mulai sekarang, 200 hingga saat itu. Sebuah status (`503`), sebuah response (`statusCode`, `headers` seperti `retry-after`, `body`), atau sebuah fungsi dari request dan nomor percobaan yang mengembalikan salah satunya dan melempar error untuk menyimulasikan tidak ada response.
- `filter(query)` dan `single(query)`: request yang cocok dengan `type`, `url` (string atau `RegExp`), `endpointId`, dan `messageId`, atau fungsi dari `SentWebhook`. `single()` melempar error sambil mencantumkan apa yang dikirim, kecuali tepat satu yang cocok.

Sebuah `SentWebhook` memiliki `request`, nomor `attempt` dalam putarannya, `sentAt`, `url` request, `type`, `messageId`, `endpointId`, `deliveryId`, `headers` dan `body`, `data` (`data` dari body yang telah di-parse), dan `isSignedWith(secret)`, yang memeriksa tanda tangan `v1` terhadap secret endpoint.

##### Event

`WebhooksEvents.events$` memancarkan setiap event, dan masing-masing juga dipublikasikan pada channel diagnostik `nestjs:webhooks:<type>`.

| Tipe | Tipe payload | Field selain `type` |
| --- | --- | --- |
| `delivered` | `WebhooksDeliveredEvent` | `delivery`, `statusCode`, `attempt`, `durationMs` |
| `retry-scheduled` | `WebhooksRetryScheduledEvent` | `delivery`, `error`, `statusCode` (`null` tanpa response), `attempt`, `delayMs` |
| `delivery-failed` | `WebhooksDeliveryFailedEvent` | `delivery`, `error`, `statusCode`, `attempt`, `reason` |
| `endpoint-disabled` | `WebhooksEndpointDisabledEvent` | `endpointId`, `tenant`, `reason` (`'failing'` atau `'gone'`) |
| `destination-blocked` | `WebhooksDestinationBlockedEvent` | `endpointId`, `tenant`, `reason`, `address` |
| `verification-failed` | `WebhooksVerificationFailedEvent` | `receiver`, `reason` |

`reason` pada pengiriman yang gagal adalah `exhausted`, `rejected` (410 Gone, tujuan yang diblokir, `NonRetryableWebhookError`, atau `retryIf`), `endpoint-disabled`, atau `endpoint-deleted`. `reason` pada kegagalan verifikasi adalah `missing-header`, `malformed-header` (termasuk ID webhook yang lebih panjang dari 255 karakter), `invalid-signature`, `timestamp-out-of-tolerance`, atau `invalid-payload`. `WebhooksEvent` adalah union dari semua tipe payload.

##### Error

Setiap error kecuali `NonRetryableWebhookError` memperluas `WebhooksError`. Error yang memiliki `status` ditujukan untuk exception filter milik API mitra, seperti pada [Izinkan mitra berlangganan](/http/webhooks#izinkan-partner-berlangganan).

| Error | Status | Dilempar ketika |
| --- | --- | --- |
| `InvalidWebhookEndpointError` | 400 | URL, tipe event, atau secret milik endpoint ditolak. `field` menyebutkan bagian mana yang ditolak. |
| `WebhookEndpointNotFoundError` | 404 | Endpoint tidak ada, atau milik tenant lain |
| `WebhookDeliveryNotFoundError` | 404 | Pengiriman tidak ada, atau milik tenant lain |
| `WebhookVerificationError` | 401, atau 400 untuk `invalid-payload` | `WebhookVerifier.verify()` menolak sebuah request. Error ini memiliki `receiver` dan `reason`. |
| `WebhookDestinationBlockedError` | tidak ada | URL endpoint adalah, atau mengarah ke, alamat yang diblokir. Pengiriman gagal tanpa percobaan ulang. |
| `WebhookResponseError` | tidak ada | Endpoint merespons di luar 2xx. Error ini memiliki `statusCode`, dan `retryAfterMs` dari header `Retry-After`. |
| `WebhookDeliveryTimeoutError` | tidak ada | Tidak ada response dalam waktu `delivery.timeout` |
| `NonRetryableWebhookError` | tidak ada | Transport kustom melemparnya untuk menggagalkan pengiriman tanpa percobaan ulang |
| `WebhookSchemaError` | tidak ada | Schema suatu penyimpanan tertinggal dari migrasi package saat `migrate` nonaktif, atau penerapannya gagal (`cause`): startup dan setiap pemanggilan gagal hingga diperbaiki. Error ini memiliki `schema`, `version`-nya, dan `requiredVersion`. Dari `@nestjs/webhooks/postgres` dan `@nestjs/webhooks/mysql` |

`@VerifyWebhook()` menjawab request yang ditolak dengan status 401 (status 400 untuk body bertanda tangan yang bukan JSON) beserta pesan generik, dan alasannya diteruskan ke event `verification-failed`. Request yang body-nya tidak disimpan secara mentah mendapatkan status 415 jika bukan JSON atau form, dan status 500 yang mencatat tidak adanya `rawBody: true` jika sebaliknya.
