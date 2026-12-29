### Outbox

`@nestjs/outbox` mempublikasikan event dan pesan secara andal: masing-masing disimpan dalam transaksi database yang sama dengan data Anda, lalu diteruskan (relay) dengan mekanisme coba ulang.

Ketika seorang pelanggan membuat pesanan di toko online makanan dan perlengkapan kucing, API pesanan menyimpan pesanan tersebut dan mengumumkannya dengan event `OrderPlaced`. Tiga hal bereaksi terhadap event tersebut: email konfirmasi dikirim, stok dicadangkan, dan layanan analitik terpisah mencatat penjualan.

Menyimpan pesanan dan mempublikasikan event adalah dua operasi tulis ke dua sistem yang berbeda, dan tidak ada transaksi yang mencakup keduanya:

- **Simpan, lalu publikasikan.** Jika proses mengalami crash atau broker mati di antara keduanya, pesanan sudah ada tetapi `OrderPlaced` hilang. Pelanggan tidak menerima email, stok tidak dicadangkan, dan analitik kekurangan catatan.
- **Publikasikan, lalu simpan.** Jika operasi insert gagal, pelanggan mendapat ucapan terima kasih untuk pesanan yang tidak ada.
- **Coba ulang publikasi saat terjadi error.** Timeout setelah pengiriman berhasil terlihat seperti kegagalan, sehingga percobaan ulang mengirimkannya lagi dan pelanggan menerima dua email.

Ini adalah masalah dual-write. `ClientProxy.emit()`, `EventEmitter2`, dan CQRS `EventBus` semuanya mempublikasikan dari memori, sehingga semuanya memiliki masalah ini.

Transactional outbox menghilangkannya dengan mengubah event menjadi sebuah baris data. `Outbox.add()` menyisipkan pesan ke dalam tabel outbox dalam **transaksi database yang sama dengan pesanan**, sehingga keduanya di-commit atau tidak keduanya. Sebuah relay kemudian mempublikasikan pesan yang telah di-commit. Relay mencoba ulang kegagalan dengan backoff dan memindahkan pesan yang tidak pernah berhasil ke tabel dead-letter. Percobaan ulang berarti consumer dapat melihat pesan yang sama dua kali, sehingga setiap consumer menyimpan **inbox** berisi ID pesan yang telah diprosesnya dan melewati duplikat.

Dalam tutorial ini, Anda akan menambahkan outbox ke API pesanan toko, di PostgreSQL dengan Drizzle:

- `POST /orders` menyimpan pesanan dan pesannya dalam satu transaksi.
- Dua handler dalam proses (in-process) mengirim email konfirmasi dan mencadangkan stok.
- Microservice analitik terpisah, dengan database sendiri, menerima event pesanan melalui TCP secara berurutan untuk setiap pesanan.
- Kegagalan dicoba ulang, dan API admin kecil menampilkan daftar, mengantrekan ulang, dan membersihkan dead letter.
- Beberapa instance API berbagi pekerjaan dengan aman.

#### Prasyarat

- PostgreSQL, dengan [Drizzle ORM](https://orm.drizzle.team) pada driver `pg`, yang didaftarkan melalui [`@nestjs/drizzle`](/data/drizzle). Pesan outbox di-commit bersama baris data Anda, sehingga tersimpan di database tempat pesanan Anda berada, pada server database yang bertahan melampaui instance aplikasi mana pun. Menggunakan TypeORM, Prisma, atau MySQL? Ikuti tutorial ini untuk melihat cara kerja aplikasinya: [Menyimpan pesan di database Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda) menunjukkan store untuk masing-masingnya.
- `@nestjs/microservices`, untuk koneksi TCP ke layanan analitik pada [Mempublikasikan ke microservice analitik](/reliability/outbox#publikasikan-ke-microservice-analitik).

Pasang package:

```bash
$ npm i --save @nestjs/outbox
```

Aplikasi contoh, yakni API pesanan toko online, menyimpan produk dan pesanannya dalam dua tabel tersendiri yang dibaca dan ditulis oleh bagian-bagian selanjutnya. Keduanya adalah data milik contoh ini, bukan sesuatu yang dibutuhkan outbox: tabel-tabel outbox dimiliki oleh store-nya, yang membuatnya secara otomatis seperti yang ditunjukkan pada [Menyimpan pesan di database Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda).

`products` adalah katalog, dan pencadangan stok untuk suatu pesanan memindahkan unit dari `in_stock` ke `reserved`:

| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `id` | `text` | Primary key, seperti `salmon-kibble-2kg` |
| `name` | `text` | Nama tampilan, seperti `Salmon kibble, 2 kg` |
| `price` | `integer` | Dalam sen |
| `in_stock` | `integer` | Unit yang tersedia untuk dipesan |
| `reserved` | `integer` | Unit yang ditahan untuk pesanan yang sudah dibuat. Nilai bawaan `0` |

`orders` menyimpan pesanan yang disimpan oleh `POST /orders`:

| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `id` | `text` | Primary key |
| `user_id` | `text` | Pelanggan yang membuat pesanan |
| `items` | `jsonb` | Baris pesanan, berupa array JSON: `productId`, `quantity`, dan harga satuan `price` (dalam sen) untuk setiap baris |
| `total` | `integer` | Dalam sen |
| `status` | `text` | `placed` atau `cancelled` |

Tidak ada kolom di kedua tabel yang boleh bernilai null.

Katalog memiliki dua produk: `salmon-kibble-2kg`, seharga 2499 sen dengan stok 10, dan `clumping-litter-10l`, seharga 1599 sen dengan stok satu.

#### Simpan pesan di basis data Anda

Tidak ada yang perlu dibuat untuk outbox: tidak ada tabel, entity, atau model Prisma. Daftarkan store-nya, dan store akan membuat schema-nya sendiri, `nest_outbox`, serta memigrasikannya: saat startup di lingkungan development dan pengujian, dan di production dengan `npx @nestjs/outbox migrate`, atau dengan `migrationSql()` di migrasi Anda sendiri.

Outbox menyimpan pesan-pesannya, dead letter, dan inbox milik consumer di basis data yang sama dengan tabel Anda sendiri, karena semuanya harus di-commit bersama baris data Anda. Hingga Anda mendaftarkan store untuk itu, outbox menyimpannya di memori: cocok untuk percobaan pertama, tetapi restart akan menghilangkan setiap pesan yang belum dipublikasikan, dua instance tidak membagikannya, dan tidak ada yang bergabung ke transaksi Anda.

> warning **Peringatan** Dengan `NODE_ENV=production` dan tidak ada store yang terdaftar, startup akan gagal, kecuali Anda mengatur `allowInMemoryStorage: true`.

Pada PostgreSQL, daftarkan store dari package ini, `PostgresOutboxStore` dari `@nestjs/outbox/postgres`. Store ini menjalankan SQL-nya melalui klien basis data yang sudah dimiliki aplikasi Anda, sehingga dapat bergabung ke transaksi Anda, dan menyimpan tabel-tabelnya di schema tersendiri. Ini adalah provider biasa, didaftarkan sekali di root module, di sebelah `OutboxModule`: keduanya berlaku di seluruh aplikasi, dan setiap `outbox.add()` di module mana pun melaluinya. Root module membuatnya dengan factory yang menginjeksi basis data Drizzle dan registri `OutboxStorage`, tempat store mendaftarkan dirinya sendiri:

```typescript
@@filename(app.module)
{
  // Messages and inbox records in your database, in a schema of their own (nest_outbox)
  provide: PostgresOutboxStore,
  inject: [getDrizzleToken(), OutboxStorage],
  useFactory: (db: Database, outboxStorage: OutboxStorage) =>
    new PostgresOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
},
```

`fromDrizzle(db)` adalah **executor** store: ia menjalankan pernyataan-pernyataan store melalui basis data Drizzle Anda, apa pun driver yang digunakan, seperti `pg` atau PGlite. `fromPg(pool)`, `fromTypeOrm(dataSource)`, `fromPrisma(prisma)`, dan `fromKysely(db)` melakukan hal yang sama untuk pool node-postgres, TypeORM, Prisma, dan Kysely. Saat startup, module mencatat log `OutboxStorage: PostgresOutboxStore`.

**Schema.** Store menyimpan tabel-tabelnya di schema tersendiri, `nest_outbox` (opsi `schema` menentukan nama lain). Pada MySQL, yang tidak memiliki schema, tabel-tabel tersebut berada di basis data koneksi dengan nama schema sebagai awalan: `nest_outbox_messages` dan seterusnya.

| Tabel | Isi |
| --- | --- |
| `nest_outbox.messages` | Setiap pesan dari `add()` hingga dipublikasikan atau dipindahkan ke dead-letter, beserta jumlah percobaan dan lease-nya |
| `nest_outbox.dead_letters` | Pesan-pesan yang gagal, beserta alasan dan error dari setiap percobaan |
| `nest_outbox.inbox` | ID pesan yang telah diproses oleh setiap consumer |
| `nest_outbox.migrations` | Versi schema store yang telah diterapkan |

Semuanya milik store: migrasi Anda tidak membuatnya, schema ORM Anda tidak mendeklarasikannya, dan tabel Anda sendiri tidak bisa bertabrakan dengannya. drizzle-kit dan Prisma Migrate bekerja pada schema `public` kecuali ditentukan lain, dan TypeORM bekerja pada tabel entity-nya, sehingga perkakas tersebut membiarkan `nest_outbox` tetap utuh.

**Migrasi.** Package ini menyertakan schema sebagai migrasi berversi, dan store menerapkannya sendiri. Dengan opsi `migrate`, store menerapkan migrasi yang belum dimiliki schema saat aplikasi dimulai, sebelum relay berjalan, dalam satu transaksi yang memegang advisory lock: dari beberapa instance yang dimulai bersamaan, satu yang melakukan migrasi, dan yang lainnya tidak menemukan hal tersisa untuk dilakukan. `migrate` bernilai default `true`, kecuali dengan `NODE_ENV=production`. Jadi di lingkungan development dan pengujian, store membuat schema-nya pada startup pertama, dan migrasi Anda hanya membuat tabel Anda sendiri, di sini `products` dan `orders`.

Di production, terapkan migrasi sebelum versi baru aplikasi Anda dimulai, sebagaimana Anda menerapkan migrasi Anda sendiri, sehingga tidak ada instance yang mengubah schema saat melakukan boot: di tengah rolling deploy, hal itu akan mengunci tabel yang sibuk, dan pengguna basis data dengan hak akses minimal juga tidak dapat melakukannya. Antarmuka baris perintah package ini melakukannya dari langkah deploy Anda, di sebelah `npx drizzle-kit migrate`. Ia membaca basis data dari `DATABASE_URL`, atau dari `--url`, dan memerlukan `pg` yang terpasang:

```bash
$ npx @nestjs/outbox status
Schema "nest_outbox" is at version 0; this version of @nestjs/outbox needs version 1.
$ npx @nestjs/outbox migrate
Migrated schema "nest_outbox" to version 1 (applied 1).
```

`status` keluar dengan kode 1 selama schema tertinggal, yang menjadikannya pemeriksaan yang cocok untuk CI. Untuk menerapkan migrasi dengan perkakas migrasi Anda sendiri sebagai gantinya, ambil SQL-nya dari `npx @nestjs/outbox sql`, atau dari `PostgresOutboxStore.migrationSql()` di dalam kode: pernyataan setiap migrasi, satu per paragraf, beserta pencatatan yang merekam versinya. Jalankan dalam satu transaksi, seperti yang dilakukan migrator TypeORM dan Drizzle. Dengan TypeORM, itu adalah migrasi milik Anda sendiri, di sebelah migrasi yang dihasilkan untuk entity Anda:

```typescript
@@filename(typeorm/migrations/1790801276314-OutboxStore)
import { PostgresOutboxStore } from '@nestjs/outbox/postgres';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class OutboxStore1790801276314 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(PostgresOutboxStore.migrationSql());
  }

  // The store's migrations only ever add tables, columns and indexes: it has no down migrations.
  async down(): Promise<void> {}
}
```

Dengan drizzle-kit, buat migrasi kustom, dan isi berkas yang dibuat dengan SQL tersebut, dengan baris `--> statement-breakpoint` di antara pernyataan-pernyataan: migrator Drizzle kemudian menjalankannya satu per satu, yang dibutuhkan oleh PGlite. Di dalam kode, `migrationSql()` dengan `statementBreakpoints: true` mengembalikan hal yang sama.

```bash
$ npx drizzle-kit generate --custom --name=outbox
$ npx @nestjs/outbox sql --statement-breakpoints > drizzle/20261103120000_outbox/migration.sql
```

Pada MySQL, `MySqlOutboxStore.migrationStatements()` mengembalikan pernyataan satu per string, dan migrasi TypeORM menjalankannya satu per pemanggilan:

```typescript
@@filename(typeorm/mysql-migrations/1790801276314-OutboxStore)
for (const statement of MySqlOutboxStore.migrationStatements()) {
  await queryRunner.query(statement);
}
```

Dengan `migrate` dimatikan, store yang schema-nya tertinggal akan menggagalkan startup dengan `OutboxSchemaError` yang menyebutkan ketiga cara ini, dan menggagalkan setiap pemanggilan dengan cara yang sama sampai schema mengejar ketertinggalannya, yang disadari store tanpa restart. Migrasi hanya pernah menambahkan tabel, kolom, dan indeks, sehingga selama rolling deploy, versi aplikasi Anda sebelumnya tetap berjalan pada schema yang telah dimigrasi. Tidak ada migrasi turun (down migrations).

**Transaksi.** `outbox.add()` menerima transaksi Anda, seperti yang ditunjukkan [Simpan pesanan dan pesan-pesannya dalam satu transaksi](/reliability/outbox#simpan-pesanan-dan-pesannya-dalam-satu-transaksi), begitu pula `processInTransaction()` milik handler: dengan Drizzle, yaitu `tx` yang diberikan `db.transaction()` ke callback-nya. Store menjalankan pernyataannya pada transaksi tersebut, sehingga di-commit atau di-rollback bersama penulisan Anda. Ia menolak basis data itu sendiri, yang pernyataannya akan di-commit sendiri, dengan `OutboxTransactionRequiredError` yang menjelaskan apa yang harus diteruskan. Dengan executor lain, teruskan klien node-postgres setelah `BEGIN` (bukan pool), `EntityManager` milik TypeORM dari `dataSource.transaction()`, klien transaksi interaktif Prisma, atau transaksi Kysely.

**Isolasi.** Transaksi milik store sendiri (klaim, pemindahan dead-letter, antrean ulang) bergantung pada READ COMMITTED, tingkat isolasi default PostgreSQL: saat startup, store memeriksa `default_transaction_isolation` basis data, dan gagal jika lebih ketat. Transaksi Anda dapat berjalan pada tingkat mana pun. `add()` terlebih dahulu mengambil lock per kunci pada transaksi Anda, sehingga transaksi yang menambahkan pesan dengan kunci yang sama bergantian, dan pesan suatu kunci dinomori sesuai urutan commit transaksinya. Di bawah REPEATABLE READ atau SERIALIZABLE, dua pengiriman dari satu pesan yang berlomba ke `processInTransaction()` dapat menggagalkan yang kedua dengan error serialisasi alih-alih melewatinya sebagai duplikat: handler-nya gagal, dan percobaan ulang relay menemukan catatan tersebut.

**Dengan TypeORM.** `TypeOrmModule` menggantikan `DrizzleModule` di root module, dan store berjalan pada `DataSource` yang disediakannya, melalui `fromTypeOrm()`:

```typescript
@@filename(typeorm/app.module)
{
  // Messages and inbox records in your database, in a schema of their own (nest_outbox)
  provide: PostgresOutboxStore,
  inject: [DataSource, OutboxStorage],
  useFactory: (dataSource: DataSource, outboxStorage: OutboxStorage) =>
    new PostgresOutboxStore({ executor: fromTypeOrm(dataSource) }, outboxStorage),
},
```

Di tempat tutorial meneruskan `tx` milik Drizzle ke `outbox.add()`, teruskan `EntityManager` yang diberikan `dataSource.transaction()` ke callback-nya, dan beri tipe outbox dengannya. Store menolak `dataSource.manager`, yang penulisannya akan di-commit sendiri. Ini adalah layanan pesanan dengan TypeORM:

```typescript
@@filename(typeorm/orders.service)
@Injectable()
export class OrdersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: Outbox<EntityManager>,
  ) {}

  async placeOrder({ userId, items }: PlaceOrderDto): Promise<Order> {
    if (!items?.length) {
      throw new BadRequestException('An order needs at least one item');
    }

    const order = await this.dataSource.transaction(async (manager) => {
      // ... price the items through manager (an unknown product throws) and build the order
      await manager.insert(OrderEntity, order);

      // The transaction's EntityManager: the message commits or rolls back with the order.
      await this.outbox.add(manager, { topic: 'order.placed', payload: order });
      return order;
    });

    this.outbox.notify(); // publish now instead of at the next poll
    return order;
  }
}
```

**Dengan Prisma.** Teruskan `PrismaService` Anda ke `fromPrisma()` di dalam factory, dan ke `outbox.add()` teruskan klien transaksi yang diberikan `prisma.$transaction()` ke callback-nya. Hanya bentuk interaktif tersebut yang memiliki klien untuk diteruskan: bentuk array, `prisma.$transaction([query1, query2])`, tidak dapat menyertakan `outbox.add()`. Store menolak klien itu sendiri, yang pernyataannya akan di-commit sendiri. Transaksinya sendiri menunggu hingga 10 detik untuk koneksi dan berjalan hingga satu menit, lebih lama dari default Prisma: argumen kedua `fromPrisma()` mengubah hal tersebut, dengan `maxWait` dan `timeout`.

**Dengan MySQL.** Untuk MySQL 8.4 LTS dan 9.x, serta MariaDB 11.4.7 ke atas atau 11.8.2 ke atas, `@nestjs/outbox/mysql` memiliki `MySqlOutboxStore`. Impor store dan executor-nya dari sana: provider-nya sama, begitu pula opsi dan nama executor-nya. Ini adalah API pesanan pada MySQL, dengan Drizzle pada driver `mysql2`:

```typescript
@@filename(mysql/app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { OutboxModule, OutboxStorage } from '@nestjs/outbox';
import { fromDrizzle, MySqlOutboxStore } from '@nestjs/outbox/mysql';
import { drizzle } from 'drizzle-orm/mysql2';
import { NotificationsModule } from '../notifications/notifications.module.js';
import type { Database } from './drizzle.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      // A mysql2 pool on DATABASE_URL (mysql://...), whose path names the database
      useFactory: () => ({ drizzle, connection: { uri: process.env.DATABASE_URL! } }),
    }),
    OutboxModule.forRoot({ relay: { pollInterval: '1s' } }),
    NotificationsModule,
  ],
  providers: [
    {
      // Messages and inbox records in your database, in tables of their own (nest_outbox_*)
      provide: MySqlOutboxStore,
      inject: [getDrizzleToken(), OutboxStorage],
      useFactory: (db: Database, outboxStorage: OutboxStorage) =>
        new MySqlOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
    },
    OrdersService,
  ],
})
export class AppModule {}
```

`fromMysql2(pool)`, `fromTypeOrm(dataSource)` untuk sumber data bertipe `mysql` atau `mariadb`, `fromPrisma(prisma)` dengan adapter driver `@prisma/adapter-mariadb` (yang melayani MySQL), dan `fromKysely(db)` melayani klien lainnya. Apa yang berbeda dari PostgreSQL:

- **Tabel, bukan schema.** Basis data MySQL tidak memiliki schema, sehingga store menyimpan tabel-tabelnya di basis data koneksi, yaitu yang disebutkan jalur URL, dan opsi `schema` menjadi awalannya: `nest_outbox_messages`, `nest_outbox_dead_letters`, dan `nest_outbox_inbox`, di sebelah `nest_outbox_migrations` dan `nest_outbox_locks`. Opsi ini menerima huruf kecil, angka, dan garis bawah, hingga 40 karakter. Koneksi tanpa basis data akan menggagalkan startup.
- **Kunci terbatas.** ID, topik, kunci, dan nama consumer adalah kolom terindeks dengan panjang maksimal 255 karakter, dibandingkan byte demi byte: `order-1` dan `Order-1` adalah dua kunci berbeda. Yang lebih panjang ditolak dengan `RangeError`, sebelum pernyataan apa pun: oleh `add()`, dan oleh inbox sebelum menjalankan handler.
- **Tingkat isolasi Anda.** Transaksi Anda dapat berjalan pada REPEATABLE READ, default MySQL, atau pada READ COMMITTED. Pengiriman yang berlomba dengan pengiriman lain ke `processInTransaction()` akan menunggunya, lalu melewati handler sebagai duplikat, pada kedua tingkat tersebut.
- **Deadlock mencapai transaksi Anda.** `add()` mengunci satu baris per kunci di dalam transaksi Anda, satu dari 16.384 yang dibagikan oleh kunci-kunci tersebut, yang dibuat store saat dimulai: producer dari dua kunci yang berbagi baris akan bergantian, seperti producer dari satu kunci, yang jarang memperlambat producer yang tidak terkait. Saat MySQL memutus deadlock di dalam transaksi Anda (error 1213), ia me-rollback seluruh transaksi, dan store tidak dapat menjalankan ulang pekerjaan Anda: error tersebut sampai ke kode Anda sebagai error klien Anda, jadi jalankan ulang transaksinya. Dengan baris-baris tersebut sudah ada, dua hal masih dapat menyebabkannya: tiga pengiriman dari satu pesan yang berlomba ke `processInTransaction()` saat yang pertama di-rollback, dan transaksi Anda yang mengambil lock yang sama dalam urutan berbeda. Transaksi milik store sendiri mencoba ulang secara otomatis saat terjadi deadlock.
- **Migrasi yang tidak transaksional.** MySQL melakukan commit setiap pernyataan DDL secara terpisah, sehingga `migrate` dan `npx @nestjs/outbox migrate --url mysql://...` menerapkan pernyataan satu per satu di bawah lock, dan proses yang berhenti di tengah jalan dilanjutkan dari tempat berhentinya. Perkakas Anda sendiri juga harus mengirim satu pernyataan per pemanggilan, seperti migrasi TypeORM di **Migrasi** di atas, dan migrasi kustom drizzle-kit menggunakan `npx @nestjs/outbox sql --dialect mysql --statement-breakpoints`, karena migrator MySQL-nya mengirim satu pernyataan per breakpoint.
- **MariaDB.** Antarmuka baris perintah mengakses MariaDB melalui URL `mysql://`. Mulai MariaDB 11.6.2, yang `innodb_snapshot_isolation`-nya aktif secara default, `add()` dalam transaksi REPEATABLE READ dapat gagal dengan error 1020 saat mengunci kunci yang ditulis transaksi lain setelah transaksi Anda mengambil snapshot: jalankan ulang transaksinya, seperti untuk error 1213, atau jalankan pada READ COMMITTED. MariaDB menyarangkan JSON maksimal 32 tingkat, sehingga payload maksimal dapat bersarang 30 tingkat di sana, dan yang lebih dalam membuat `add()` gagal dengan error 4040.

#### Daftarkan outbox

Daftarkan `OutboxModule` di root module, di samping `DrizzleModule` yang mendaftarkan database Drizzle, dan dengan store dari [Simpan pesan di database Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda). Feature module yang diimpornya akan dibangun pada langkah-langkah berikutnya:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { ClientProxyTransport, OutboxModule, OutboxStorage } from '@nestjs/outbox';
import { fromDrizzle, PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Database } from './database/drizzle.js';
import * as schema from './database/schema.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { OutboxAdminModule } from './outbox-admin/outbox-admin.module.js';

export const ANALYTICS_SERVICE = 'ANALYTICS_SERVICE';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      // A pg pool on DATABASE_URL, closed in onApplicationShutdown(), after the relay drained.
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL!, schema }),
    }),
    OutboxModule.forRootAsync({
      imports: [
        ClientsModule.registerAsync([
          {
            name: ANALYTICS_SERVICE,
            useFactory: () => ({
              transport: Transport.TCP,
              options: {
                host: process.env.ANALYTICS_HOST ?? '127.0.0.1',
                port: Number(process.env.ANALYTICS_PORT ?? 4001),
              },
            }),
          },
        ]),
      ],
      transports: { analytics: ClientProxyTransport(ANALYTICS_SERVICE) },
      useFactory: () => ({
        // Each message goes to exactly one transport; `local` runs @OnOutboxMessage() handlers.
        route: (message) => (message.topic.startsWith('analytics.') ? 'analytics' : 'local'),
        relay: {
          enabled: process.env.OUTBOX_RELAY !== 'off',
          pollInterval: '1s',
          lease: '30s',
          publishTimeout: '10s',
        },
        retry: {
          attempts: 10,
          backoff: { delay: '1s', maxDelay: '1m' },
        },
      }),
    }),
    OrdersModule,
    NotificationsModule,
    InventoryModule,
    OutboxAdminModule,
  ],
  providers: [
    {
      // Messages and inbox records in your database, in a schema of their own (nest_outbox)
      provide: PostgresOutboxStore,
      inject: [getDrizzleToken(), OutboxStorage],
      useFactory: (db: Database, outboxStorage: OutboxStorage) =>
        new PostgresOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
    },
  ],
})
export class AppModule {}
```

`ClientProxyTransport(ANALYTICS_SERVICE)` adalah class yang diinstansiasi oleh Nest di dalam `OutboxModule`, sehingga `transports` berada di samping `useFactory`, tempat class diletakkan. Factory berjalan saat aplikasi dimulai dan mengembalikan sisa opsi:

- `transports` dan `route`: ke mana setiap pesan dipublikasikan. Transport `local` sudah tersedia secara bawaan dan menjalankan handler `@OnOutboxMessage()` dalam proses ini ([Tangani order.placed di dalam proses](/reliability/outbox#tangani-orderplaced-di-dalam-proses)). `ClientProxyTransport(ANALYTICS_SERVICE)` mempublikasikan melalui klien TCP yang didaftarkan `ClientsModule` dengan nama tersebut, itulah sebabnya module tersebut ada di `imports` ([Publikasikan ke microservice analitik](/reliability/outbox#publikasikan-ke-microservice-analitik)). `route` memilih tepat satu transport per pesan.
- `relay`: publisher latar belakang. Ia melakukan polling setiap `pollInterval`, menyewa (lease) apa yang diklaimnya selama `lease`, dan berhenti mencoba satu publikasi setelah `publishTimeout`. Menyetel `OUTBOX_RELAY=off` akan menonaktifkannya pada instance khusus API ([Jalankan beberapa instance](/reliability/outbox#menjalankan-beberapa-instance)).
- `retry`: 10 percobaan, dengan exponential backoff yang dimulai dari 1 detik dan dibatasi hingga 1 menit ([Percobaan ulang dan dead-letter queue](/reliability/outbox#percobaan-ulang-dan-dead-letter-queue)).

> info **Petunjuk** Tutorial ini membaca `process.env` secara langsung agar tetap ringkas. Dalam sebuah aplikasi, muat environment melalui [`@nestjs/config`](/application/configuration) dengan validation schema, sehingga `DATABASE_URL` yang hilang menghentikan aplikasi saat startup, dan baca nilainya dari `ConfigService` di dalam factory.

Durasi berupa milidetik atau string seperti `'30s'` dan `'1m'`. `OutboxModule` bersifat global: `Outbox`, `OutboxStorage`, `OutboxRelay`, `OutboxEvents`, `OutboxDeadLetters`, dan `OutboxInbox` dapat di-inject di mana saja dalam aplikasi.

#### Simpan pesanan dan pesannya dalam satu transaksi

Ini adalah model pesanan:

```typescript
@@filename(orders/order)
export interface OrderItem {
  productId: string;
  quantity: number;
  /** Unit price in cents, copied from the catalog when the order is placed. */
  price: number;
}

export interface Order {
  id: string;
  userId: string;
  items: OrderItem[];
  /** In cents. */
  total: number;
  status: 'placed' | 'cancelled';
}

export class PlaceOrderDto {
  userId: string;
  items: { productId: string; quantity: number }[];
}
```

`OrdersService.placeOrder()` membuka transaksi Drizzle, menentukan harga item, memasukkan pesanan, dan menambahkan pesan, semuanya melalui `tx` yang sama:

```typescript
@@filename(orders/orders.service)
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Outbox } from '@nestjs/outbox';
import type { Database, Transaction } from '../database/drizzle.js';
import { orders, products } from '../database/schema.js';
import type { Order, PlaceOrderDto } from './order.js';

@Injectable()
export class OrdersService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly outbox: Outbox<Transaction>,
  ) {}

  async placeOrder({ userId, items }: PlaceOrderDto): Promise<Order> {
    if (!items?.length) {
      throw new BadRequestException('An order needs at least one item');
    }

    const order = await this.db.transaction(async (tx) => {
      // ... price the items through tx (an unknown product throws) and build the order
      await tx.insert(orders).values(order);

      // Drizzle's tx: the messages commit or roll back with the order.
      await this.outbox.add(tx, [
        { topic: 'order.placed', payload: order },
        { topic: 'analytics.order.placed', key: order.id, payload: order },
      ]);
      return order;
    });

    this.outbox.notify(); // publish now instead of at the next poll
    return order;
  }
}
```

`outbox.add()` menerima handle transaksi terlebih dahulu, lalu pesan atau array pesan. Dengan Drizzle, handle-nya adalah `tx` yang diteruskan `db.transaction()` ke callback-nya, yang tipenya diberikan service kepada outbox: `Outbox<Transaction>`. Store memasukkannya melalui `tx` tersebut, sehingga pesan melakukan commit bersama pesanan, atau rollback bersamanya. Store bersifat asynchronous, jadi lakukan await pada `add()` seperti query lainnya. Setiap API dalam package yang bergabung dengan transaksi Anda menerima handle tersebut sebagai argumen pertamanya.

Beberapa detail:

- **Satu pesan per tujuan.** Setiap pesan dikirim ke tepat satu transport. Event yang sama dikirim ke handler in-process dan ke service analitik, sehingga service menambahkan dua pesan, `order.placed` dan `analytics.order.placed`, dalam transaksi yang sama.
- **Payload adalah snapshot.** `add()` langsung melakukan serialisasi payload, sehingga perubahan selanjutnya pada objek `order` tidak dipublikasikan.
- **Id.** Setiap pesan mendapatkan `id` UUIDv7 yang terurut berdasarkan waktu. Consumer melakukan deduplikasi berdasarkan id tersebut.
- **`notify()`.** Tidak ada yang dipublikasikan di dalam transaksi. Setelah commit, `notify()` membangunkan relay. Tanpanya, pesan akan keluar pada poll berikutnya, paling lama `pollInterval` kemudian.

Jika ada yang melempar error di dalam transaksi, pesanan dan pesannya akan di-rollback bersama-sama, dan relay tidak pernah melihatnya. Ini termasuk produk yang tidak dikenal, insert yang gagal, dan apa pun yang gagal setelah `add()`. Bagian [Pengujian](/reliability/outbox#pengujian) membuktikannya dengan menggagalkan transaksi setelah pesan ditulis.

Teruskan transaksinya, jangan pernah database-nya: `outbox.add(this.db, message)` akan menulis pesan secara terpisah, dalam mode autocommit, yang justru merupakan dual write yang sedang Anda hapus. Store menolaknya dengan `OutboxTransactionRequiredError`, begitu juga `add()` sendiri ketika tidak menerima handle sama sekali.

Ekspos service melalui HTTP:

```typescript
@@filename(orders/orders.controller)
import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { PlaceOrderDto } from './order.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  place(@Body() dto: PlaceOrderDto) {
    return this.ordersService.placeOrder(dto);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id') id: string) {
    return this.ordersService.cancelOrder(id);
  }
}
```

#### Tangani order.placed di dalam proses

Email konfirmasi adalah sebuah handler untuk `order.placed`. Mailer merupakan pengganti untuk SDK penyedia email Anda:

```typescript
@@filename(notifications/mailer.service)
import { Injectable, Logger } from '@nestjs/common';
import type { Order } from '../orders/order.js';

/** Stand-in for your email provider's SDK. */
@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);

  async sendOrderConfirmation(order: Order): Promise<void> {
    this.logger.log(`Order confirmation for ${order.id} sent to ${order.userId}`);
  }
}
```

```typescript
@@filename(notifications/order-emails.handler)
import { Injectable } from '@nestjs/common';
import { OnOutboxMessage } from '@nestjs/outbox';
import type { Order } from '../orders/order.js';
import { MailerService } from './mailer.service.js';

@Injectable()
export class OrderEmailsHandler {
  constructor(private readonly mailerService: MailerService) {}

  // The consumer's inbox skips messages it has already handled.
  @OnOutboxMessage('order.placed', { consumer: 'order-confirmation-email' })
  async sendConfirmation(order: Order) {
    await this.mailerService.sendOrderConfirmation(order);
  }
}
```

Handler `@OnOutboxMessage()` ditemukan pada provider, jadi daftarkan `MailerService` dan `OrderEmailsHandler` sebagai provider dari sebuah `NotificationsModule`. Keduanya harus berupa singleton: handler pada request-scoped provider akan gagal saat startup. Handler menerima payload, di sini berupa pesanan, dan sebuah konteks sebagai argumen keduanya. Properti `message` pada konteks menyimpan `id`, `topic`, `key`, dan `headers` milik pesan.

Setiap handler memiliki inbox, yang dinamai oleh `consumer`. Sebelum memanggil handler, transport lokal memeriksa apakah consumer `order-confirmation-email` sudah memproses id pesan ini. Setelah handler berhasil, ia mencatat id tersebut. `consumer` bersifat wajib, dan harus tetap stabil: nama baru akan membuat setiap pesan lama terlihat baru.

Inbox ini memiliki celah: jika proses mati setelah email terkirim tetapi sebelum id dicatat, email akan dikirim ulang saat pengiriman ulang (redelivery). Hal itu dapat diterima untuk sebuah email. Namun tidak untuk reservasi stok, yang berada di database yang sama dengan inbox. Handler reservasi menutup celah tersebut dengan mencatat id di dalam transaksinya sendiri:

```typescript
@@filename(inventory/stock-reservation.handler)
import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { NonRetryableMessageError, OnOutboxMessage, type OutboxHandlerContext } from '@nestjs/outbox';
import { and, eq, gte, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../database/drizzle.js';
import { products } from '../database/schema.js';
import type { Order } from '../orders/order.js';

@Injectable()
export class StockReservationHandler {
  private readonly logger = new Logger(StockReservationHandler.name);

  constructor(@InjectDrizzle() private readonly db: Database) {}

  @OnOutboxMessage('order.placed', { consumer: 'stock-reservation' })
  async reserve(order: Order, ctx: OutboxHandlerContext<Transaction>) {
    await this.db.transaction(async (tx) => {
      // Records the message id through tx, then runs the callback only if this consumer
      // hasn't processed it yet. Await it: the record commits with the reservation.
      await ctx.processInTransaction(tx, async () => {
        for (const { productId, quantity } of order.items) {
          const reserved = await tx
            .update(products)
            .set({ inStock: sql`${products.inStock} - ${quantity}`, reserved: sql`${products.reserved} + ${quantity}` })
            .where(and(eq(products.id, productId), gte(products.inStock, quantity)))
            .returning({ id: products.id });
          if (reserved.length === 0) {
            // Retrying won't create stock: dead-letter it now and let a human decide.
            throw new NonRetryableMessageError(`Not enough stock for "${productId}" (order ${order.id})`);
          }
        }
        this.logger.log(`Reserved stock for order ${order.id}`);
      });
    });
  }
}
```

`ctx.processInTransaction(tx, work)` memasukkan catatan inbox melalui transaksi handler, lalu memanggil `work` hanya jika consumer ini belum memproses pesan tersebut. Jika sudah, ia melewati `work` dan mengembalikan hasil dengan flag `duplicate` bernilai `true`. Catatan tersebut dan pembaruan stok di-commit bersama-sama, sehingga reservasi terjadi tepat satu kali: pengiriman ulang akan menemukan catatan tersebut dan melewati handler, dan jika `work` melempar error, keduanya di-rollback dan percobaan ulang dimulai dari awal secara bersih. Lakukan await di dalam callback transaksi, agar catatan ditulis sebelum `COMMIT`; pemeriksaan duplikat terjadi di dalam pemanggilan tersebut, sehingga `await` yang terlewat tidak bisa membuatnya lolos. Daftarkan handler ini di sebuah `InventoryModule`.

| Handler | Perilaku | Jaminan |
| --- | --- | --- |
| Default | Melewati handler jika inbox-nya sudah memiliki id tersebut, mencatat id setelah handler berhasil | Sekali, kecuali proses mati di antara selesainya handler dan pencatatan, atau instance lain mengirimkan pesan yang sama secara bersamaan |
| Memanggil `ctx.processInTransaction(tx, work)` | Mencatat id di dalam transaksi milik handler sendiri, bersama dengan operasi tulisnya | Tepat satu kali untuk operasi tulis ke database yang sama |
| `inbox: false` | Setiap pengiriman menjalankan handler | Setidaknya satu kali |

Kedua handler berjalan secara bersamaan (concurrent) untuk setiap pesan `order.placed`. Jika salah satu gagal, publikasi gagal dan keseluruhan pesan dicoba ulang. Pada percobaan ulang, setiap handler yang sudah berhasil akan dilewati oleh inbox-nya.

Relay memberi handler waktu `publishTimeout` (10 detik di sini). Jika memakan waktu lebih lama, percobaan tersebut dianggap gagal dan `signal` pada konteks akan dibatalkan (abort): teruskan `ctx.signal` ke pemanggilan yang dilakukan handler, seperti opsi `signal` pada `fetch()`, agar pemanggilan tersebut ikut berhenti. Handler yang mengabaikannya akan tetap berjalan, dan jika percobaan ulang mencapai proses yang sama sementara ia masih berjalan, inbox akan menunggunya alih-alih menjalankan handler untuk kedua kalinya.

#### Publikasikan ke microservice analitik

Sisi API sudah terhubung. Di `AppModule`, `ClientProxyTransport(ANALYTICS_SERVICE)` mempublikasikan melalui `ClientProxy` yang didaftarkan `ClientsModule` dengan nama tersebut, dan `route` mengirimkan setiap topik `analytics.*` ke sana. Transport memanggil `client.emit(topic, envelope)`, pemanggilan yang sama seperti yang Anda lakukan tanpa outbox. Envelope memiliki `id`, `topic`, `key`, `headers`, `createdAt`, dan `payload` milik pesan.

Membatalkan pesanan menghasilkan event analitik kedua untuk pesanan yang sama. Tambahkan method `cancelOrder()` ke `OrdersService`, dan impor `NotFoundException` serta `ConflictException` dari `@nestjs/common`:

```typescript
@@filename(orders/orders.service)
async cancelOrder(id: string): Promise<Order> {
  const order = await this.db.transaction(async (tx) => {
    const [row] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
    if (!row) {
      throw new NotFoundException(`Order ${id} not found`);
    }
    if (row.status !== 'placed') {
      throw new ConflictException(`Order ${id} is ${row.status}`);
    }

    await tx.update(orders).set({ status: 'cancelled' }).where(eq(orders.id, id));
    const order: Order = { ...row, status: 'cancelled' };
    await this.outbox.add(tx, { topic: 'analytics.order.cancelled', key: order.id, payload: order });
    return order;
  });

  this.outbox.notify();
  return order;
}
```

Controller pesanan sudah merutekan `POST /orders/:id/cancel` ke sana. `SELECT ... FOR UPDATE` mengunci baris pesanan, sehingga dua pembatalan pada pesanan yang sama berjalan bergantian, dan yang kedua melihat status `cancelled` lalu menjawab `409`. Kedua pesan analitik menggunakan id pesanan sebagai `key`-nya. Pesan yang berbagi key dipublikasikan satu per satu, sesuai urutan commit transaksinya. Selama `analytics.order.placed` sedang dicoba ulang, `analytics.order.cancelled` menunggu di belakangnya, sehingga analitik tidak melihat pembatalan sebelum pesanan yang dibatalkannya. Pesan dengan key lain tetap mengalir. Namun, sebuah key hanya menunggu selama percobaan ulang berlangsung: begitu sebuah pesan dipindahkan ke dead-letter queue (lihat bagian berikutnya), pesan di belakangnya akan dikirim.

Pesan `order.placed` untuk handler in-process sengaja tidak memiliki key. Sebuah key dibagikan oleh setiap pesan yang membawanya, apa pun topik atau transport-nya. Jika pesan email juga menggunakan id pesanan, gangguan email akan menahan event analitik untuk pesanan tersebut.

Service analitik adalah aplikasi Nest terpisah, dan seperti service mana pun, ia memiliki datanya sendiri: sebuah database PostgreSQL sendiri, dengan schema dan migrasi sendiri. Ia tidak pernah membaca tabel milik API pesanan. Ia mencatat setiap event pesanan di tabelnya sendiri, lagi-lagi sebagai data contoh:

`order_events` memiliki satu baris per event pesanan, dan pendapatan (revenue) adalah jumlah dari kolom `amount`:

| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `seq` | `bigint`, generated identity | Primary key, sesuai urutan kedatangan |
| `order_id` | `text` | Diindeks |
| `event` | `text` | `placed` atau `cancelled` |
| `amount` | `integer` | Perubahan pada pendapatan, dalam sen: total pesanan saat dibuat, dikurangi nilainya saat dibatalkan |
| `recorded_at` | `timestamptz` | Default ke `now()` |

Sebagai aplikasi tersendiri, ia memiliki root module sendiri, `AppModule`, yang mendaftarkan `OutboxModule` dan store satu kali, sama seperti API pesanan. Service ini hanya mengonsumsi, jadi relay dimatikan, dan store berjalan di database milik service itu sendiri. `OutboxInbox` menyimpan inbox service di sana, di samping `order_events`, sehingga sebuah event dan catatan bahwa event tersebut telah diproses di-commit bersama-sama. Tabel store untuk pesan tetap kosong, dan dengan relay dimatikan, tidak ada yang melakukan polling terhadapnya:

```typescript
@@filename(analytics-service/app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { OutboxModule, OutboxStorage } from '@nestjs/outbox';
import { fromDrizzle, PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AnalyticsController } from './analytics.controller.js';
import type { Database } from './database/drizzle.js';
import * as schema from './database/schema.js';
import { OrderStatsService } from './order-stats.service.js';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      // This service's own database, not the order API's.
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL!, schema }),
    }),
    // Consumer only: no relay runs.
    OutboxModule.forRoot({ relay: { enabled: false } }),
  ],
  controllers: [AnalyticsController],
  providers: [
    {
      // This service's inbox, in its own database (the store's tables for messages stay empty)
      provide: PostgresOutboxStore,
      inject: [getDrizzleToken(), OutboxStorage],
      useFactory: (db: Database, outboxStorage: OutboxStorage) =>
        new PostgresOutboxStore({ executor: fromDrizzle(db) }, outboxStorage),
    },
    OrderStatsService,
  ],
})
export class AppModule {}
```

`OrderStatsService` mencatat sebuah event dan mengembalikan pendapatan sejauh ini. Ia membuka transaksi dan memanggil `inbox.processInTransaction(tx, 'analytics', messageId, work)`: catatan inbox dan baris `order_events` di-commit bersama-sama, sehingga event yang dikirim ulang tidak mengubah apa pun, bahkan jika service crash di tengah jalan:

```typescript
@@filename(analytics-service/order-stats.service)
import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { OutboxInbox } from '@nestjs/outbox';
import type { Database, Transaction } from './database/drizzle.js';
import { orderEvents } from './database/schema.js';

/** The fields of the order API's `Order` that this service reads. */
export interface OrderSnapshot {
  id: string;
  total: number;
}

export type OrderEvent = 'placed' | 'cancelled';

@Injectable()
export class OrderStatsService {
  private readonly logger = new Logger(OrderStatsService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly outboxInbox: OutboxInbox,
  ) {}

  /**
   * Records an order event once per message id. The inbox record and the event commit in
   * one transaction, so a redelivered message changes nothing. `false` for a duplicate.
   */
  async record(messageId: string, event: OrderEvent, order: OrderSnapshot): Promise<boolean> {
    const outcome = await this.db.transaction(async (tx) =>
      // Records the message id through tx, then runs the callback only if it is new here.
      this.outboxInbox.processInTransaction(tx, 'analytics', messageId, async () => {
        const amount = event === 'placed' ? order.total : -order.total;
        await tx.insert(orderEvents).values({ orderId: order.id, event, amount });
        return this.revenue(tx);
      }),
    );
    if (outcome.duplicate) {
      return false;
    }
    this.logger.log(`Order ${order.id} ${event}, revenue is now ${outcome.result}`);
    return true;
  }

  /** Total revenue in cents. */
  async revenue(db: Database | Transaction = this.db): Promise<number> {
    // ... the sum of amount in order_events, read through db
  }

  // ...
}
```

```typescript
@@filename(analytics-service/analytics.controller)
import { Controller, Logger } from '@nestjs/common';
import { EventPattern, Payload } from '@nestjs/microservices';
import type { OutboxEnvelope } from '@nestjs/outbox';
import { OrderStatsService, type OrderEvent, type OrderSnapshot } from './order-stats.service.js';

@Controller()
export class AnalyticsController {
  private readonly logger = new Logger(AnalyticsController.name);
  /** The last event handled for each key: one order's events run one at a time. */
  private readonly queues = new Map<string, Promise<void>>();

  constructor(private readonly orderStatsService: OrderStatsService) {}

  @EventPattern('analytics.order.placed')
  onPlaced(@Payload() envelope: OutboxEnvelope<OrderSnapshot>) {
    return this.apply('placed', envelope);
  }

  @EventPattern('analytics.order.cancelled')
  onCancelled(@Payload() envelope: OutboxEnvelope<OrderSnapshot>) {
    return this.apply('cancelled', envelope);
  }

  private apply(event: OrderEvent, envelope: OutboxEnvelope<OrderSnapshot>) {
    // Events arrive in the order the relay published them, but handlers are asynchronous:
    // without a queue, a cancellation could commit before the placement it follows.
    return this.inOrder(envelope.key ?? envelope.id, async () => {
      // The envelope id is the outbox message id: stable across redeliveries.
      const recorded = await this.orderStatsService.record(envelope.id, event, envelope.payload);
      if (!recorded) {
        this.logger.warn(`Skipped duplicate ${envelope.topic} ${envelope.id}`);
      }
    });
  }

  private inOrder(key: string, work: () => Promise<void>): Promise<void> {
    const next = (this.queues.get(key) ?? Promise.resolve()).then(work, work);
    this.queues.set(key, next);
    const forget = () => {
      if (this.queues.get(key) === next) {
        this.queues.delete(key);
      }
    };
    next.then(forget, forget);
    return next;
  }
}
```

Event untuk sebuah pesanan tiba sesuai urutan publikasi oleh relay, tetapi handler bersifat asynchronous: dua di antaranya dapat berjalan bersamaan, dan pembatalan bisa ter-commit sebelum pembuatan pesanan yang mendahuluinya. Controller menjalankan event untuk satu key secara satu per satu sesuai urutan kedatangan, dan pesanan yang berbeda secara paralel.

```typescript
@@filename(analytics-service/main)
import { NestFactory } from '@nestjs/core';
import { Transport, type MicroserviceOptions } from '@nestjs/microservices';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
    transport: Transport.TCP,
    options: { host: '127.0.0.1', port: Number(process.env.PORT ?? 4001) },
  });
  app.enableShutdownHooks();
  await app.listen();
}
await bootstrap();
```

`inbox.processInTransaction()` adalah apa yang didapatkan handler `@OnOutboxMessage()` melalui `ctx.processInTransaction()`: tepat satu kali untuk operasi tulis ke database milik consumer sendiri. Ketika efek samping consumer berada di luar database-nya, seperti sebuah email, gunakan `inbox.process(consumer, id, work)` sebagai gantinya: ia melewati `work` jika consumer sudah melihat id ini, dan mencatatnya setelah `work` berhasil.

> warning **Peringatan** Melalui TCP, "dipublikasikan" hanya berarti byte telah meninggalkan API pesanan. Jika service analitik crash setelah menerima event tetapi sebelum memprosesnya, event tersebut hilang. Untuk event yang tidak boleh hilang, gunakan transport yang broker-nya mengonfirmasi penerimaan: Kafka, RabbitMQ dengan publisher confirms, atau NATS JetStream. `ClientProxyTransport` menerima opsi `toPacket` yang memetakan sebuah pesan ke record transport tersebut, dengan key dan headers miliknya sendiri.

#### Percobaan ulang dan dead-letter queue

Ketika proses publish gagal, karena handler melempar error, koneksi TCP ditolak, atau proses publish memakan waktu lebih lama dari `publishTimeout`, relay akan menjadwalkan ulang pesan tersebut:

- Setiap percobaan ulang menunggu lebih lama: 1 dtk, 2 dtk, 4 dtk, dan seterusnya, dibatasi hingga `maxDelay` (1 menit di sini). Setiap waktu tunggu diacak antara setengah hingga nilai penuhnya, sehingga percobaan ulang tidak datang secara bersamaan.
- Setiap kegagalan dicatat sebagai peringatan, lengkap dengan nomor percobaan dan waktu tunggu sebelum percobaan berikutnya.
- Setelah `retry.attempts` kegagalan (10 di sini), pesan dipindahkan ke tabel dead-letter dengan alasan `exhausted` dan error dari setiap percobaan.
- `NonRetryableMessageError` melewati percobaan ulang. Pesan langsung dimasukkan ke dead-letter dengan alasan `rejected`. Hal yang sama berlaku untuk setiap error di mana fungsi opsional `retry.retryIf(error, attempt, message)` mengembalikan `false`. Ketika beberapa handler gagal, pesan hanya ditolak jika semuanya melempar `NonRetryableMessageError`. Jika tidak, pesan akan dicoba ulang, handler yang sudah berhasil akan dilewati, dan pesan baru ditolak setelah hanya tersisa kegagalan permanen.
- Topik tanpa handler `@OnOutboxMessage()` akan dicoba ulang, bukan dimasukkan ke dead-letter. Saat rolling deploy, relay milik instance lama dapat melihat topik yang hanya ditangani oleh versi baru.
- Pesan yang sudah masuk dead-letter tidak lagi menahan key-nya: pesan-pesan berikutnya dengan key tersebut akan di-publish tanpa menunggunya. Atur ukuran `retry` agar gangguan yang Anda perkirakan tidak menghabiskannya.

Handler stok melempar `NonRetryableMessageError` ketika stok tidak mencukupi. Percobaan ulang tidak akan menambah stok, jadi pesan langsung masuk ke tabel dead-letter agar seseorang dapat memutuskan tindakan selanjutnya.

`OutboxDeadLetters` menampilkan daftar, memeriksa, memasukkan kembali ke antrean (requeue), dan menghapus permanen (purge) dead letter. Package ini tidak memasang route HTTP apa pun, jadi ekspos di balik guard Anda sendiri. Controller yang sama juga menyajikan statistik outbox dari service `OutboxMetrics` yang dibuat pada bagian berikutnya:

```typescript
@@filename(outbox-admin/outbox-admin.controller)
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { OutboxDeadLetters } from '@nestjs/outbox';
import { AdminGuard } from './admin.guard.js';
import { OutboxMetrics } from './outbox-metrics.service.js';

@Controller('admin/outbox')
@UseGuards(AdminGuard)
export class OutboxAdminController {
  constructor(
    private readonly outboxDeadLetters: OutboxDeadLetters,
    private readonly outboxMetrics: OutboxMetrics,
  ) {}

  @Get('dead-letters')
  list(@Query('topic') topic?: string) {
    return this.outboxDeadLetters.list({ topic });
  }

  @Post('dead-letters/:id/requeue')
  @HttpCode(HttpStatus.OK)
  async requeue(@Param('id') id: string) {
    return { requeued: await this.outboxDeadLetters.requeue(id) };
  }

  @Delete('dead-letters/:id')
  async purge(@Param('id') id: string) {
    return { purged: await this.outboxDeadLetters.purge(id) };
  }

  @Get('stats')
  stats() {
    return this.outboxMetrics.snapshot();
  }
}
```

```typescript
@@filename(outbox-admin/admin.guard)
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';

type HttpRequest = { headers: Record<string, string | string[] | undefined> };

/** Placeholder: protect these routes with your application's real authorization. */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<HttpRequest>();
    const token = process.env.ADMIN_TOKEN;
    const given = request.headers['x-admin-token'];
    return !!token && typeof given === 'string' && sameSecret(given, token);
  }
}

/** Compares in constant time, so response times don't give the token away. */
function sameSecret(given: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}
```

> info **Petunjuk** `AdminGuard` hanyalah placeholder. Dead letter berisi payload lengkap, termasuk data pelanggan, jadi lindungi route ini dengan [otorisasi](/security/authorization) aplikasi Anda yang sebenarnya.

`requeue()` memindahkan dead letter kembali ke outbox dengan jatah percobaan ulang baru dan **id yang sama**. Consumer yang sudah memprosesnya akan melewatinya melalui inbox mereka. Jadi setelah Anda mengisi ulang stok, melakukan requeue pada pesanan yang kehabisan stok akan mencadangkan stok tanpa mengirim email konfirmasi kedua. `requeue()` dan `purge()` juga menerima array id, atau filter berdasarkan `topic`, `key`, atau `failedBefore`. Keduanya menolak filter kosong; teruskan `all: true` untuk menargetkan semua dead letter.

#### Menjalankan beberapa instance

Setiap instance dari API pesanan menjalankan relay-nya terhadap tabel yang sama, pada berapa pun jumlah host. Basis data menentukan siapa mendapatkan apa:

- **Klaim.** Relay mengklaim sekelompok pesan dengan menuliskan lease padanya selama `lease` (30 dtk), dengan token acak untuk klaim tersebut. Klaim dilakukan bergiliran di bawah kunci klaim milik store, dan `SKIP LOCKED` melewati baris yang sedang ditulis oleh relay lain, sehingga dua relay tidak pernah mendapatkan pesan yang sama. Keduanya mem-publish batch masing-masing secara paralel.
- **Fencing.** Setiap penulisan berikutnya untuk sebuah pesan (published, dijadwalkan ulang, dimasukkan ke dead-letter) harus menyertakan token lease, sehingga relay yang macet melewati masa lease-nya tidak dapat menimpa pekerjaan relay yang mengambil alih.
- **Urutan antar-instance.** Pesan untuk sebuah key dikirim sesuai urutan commit transaksinya, tidak peduli instance mana yang menambahkannya: `add()` membuat transaksi yang menambahkan key yang sama berjalan bergiliran. Usahakan transaksi yang menambahkan pesan ber-key tetap singkat.
- **Reservasi tepat-sekali.** Dua pengiriman pesan yang sama yang berjalan secara bersamaan pada instance berbeda akan bertemu di primary key inbox: pengiriman kedua menunggu transaksi pertama, lalu melewati handler jika transaksi pertama berhasil commit.
- **Crash.** Jika sebuah instance mati saat memegang lease, pesan-pesannya akan di-publish oleh instance lain setelah lease berakhir. Jika instance mati setelah mem-publish tetapi sebelum mencatatnya, pesan akan di-publish untuk kedua kalinya, dan inbox consumer akan membuang duplikatnya. Tidak ada yang hilang bersama instance tersebut, karena tidak ada yang disimpan di dalamnya: pesan adalah baris di dalam basis data.
- **Anggaran lease.** Relay tidak pernah memulai publish dengan sisa lease kurang dari `publishTimeout` (10 dtk). Sebaliknya, relay melepaskan sisa batch tersebut. Jaga agar `publishTimeout` jauh di bawah `lease`.
- **Jam sistem.** Lease menggunakan jam milik relay, jadi pastikan jam host tetap tersinkronisasi dengan NTP, jauh dalam batas `lease`.
- **Instance khusus API.** Jalankan instance dengan `OUTBOX_RELAY=off` agar hanya memproduksi pesan tanpa mem-publish-nya. `notify()` hanya membangunkan relay dari instance yang menambahkan pesan, jadi instance relay akan mengambil pesan tersebut dalam satu `pollInterval`.
- **Worker khusus relay.** Kebalikannya juga berfungsi: worker yang dijalankan dengan `NestFactory.createApplicationContext(AppModule)` tanpa server HTTP akan mem-publish pesan yang ditambahkan oleh instance API. Timer poll milik relay menjaga proses tersebut tetap hidup sampai shutdown hook menghentikannya.

Graceful shutdown memerlukan shutdown hook:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // On SIGTERM the relay stops claiming, finishes in-flight publishes and releases its leases.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Saat menerima `SIGTERM`, relay berhenti mengklaim dan menunggu publish yang sedang berjalan selesai, masing-masing paling lama `publishTimeout`. Setelah itu, relay melepaskan lease pada pesan yang sudah diklaim tetapi belum dimulai, sehingga instance lain dapat langsung mengambilnya tanpa harus menunggu masa lease habis. Hal ini terjadi di `onModuleDestroy()`, sebelum `ClientsModule` menutup klien TCP di `onApplicationShutdown()`.

Untuk memantau outbox, berlanggananlah ke `OutboxEvents` dan baca `relay.stats()`:

```typescript
@@filename(outbox-admin/outbox-metrics.service)
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { OutboxEvents, OutboxRelay } from '@nestjs/outbox';

@Injectable()
export class OutboxMetrics implements OnModuleInit {
  readonly counters = { published: 0, retried: 0, deadLettered: 0, leaseLost: 0 };
  /** Time from add() to a successful publish, for the latest message. */
  lastPublishLagMs = 0;

  constructor(
    private readonly outboxEvents: OutboxEvents,
    private readonly outboxRelay: OutboxRelay,
  ) {}

  onModuleInit() {
    this.outboxEvents.events$.subscribe((event) => {
      switch (event.type) {
        case 'published':
          this.counters.published++;
          this.lastPublishLagMs = Date.now() - event.message.createdAt;
          break;
        case 'retry-scheduled':
          this.counters.retried++;
          break;
        case 'dead-lettered':
          this.counters.deadLettered++;
          break;
        case 'lease-lost':
          this.counters.leaseLost++;
          break;
      }
    });
  }

  async snapshot() {
    // pending, ready, leased, deadLetters, lagMs (how long the longest-waiting message has waited)...
    const stats = await this.outboxRelay.stats();
    return { ...stats, ...this.counters, lastPublishLagMs: this.lastPublishLagMs };
  }
}
```

`relay.stats()` melaporkan `lagMs`, yaitu berapa lama pesan yang paling lama menunggu telah menunggu. Nilainya membesar selama layanan downstream mati, sehingga cocok dijadikan angka untuk pemicu peringatan (alert), bersama dengan `deadLetters`. Pesan yang dijadwalkan dengan `delay` tidak dihitung sampai jatuh tempo. Event `published` membawa pesan tersebut, sehingga `Date.now() - message.createdAt` adalah jeda publish end-to-end. `OutboxEvents` memancarkan empat event yang dihitung oleh `switch` tersebut. `lease-lost` berarti relay lain mengambil alih pesan sementara relay ini sedang mem-publish-nya, sehingga pesan tersebut mungkin sampai ke consumer dua kali. Daftarkan `OutboxAdminController`, `AdminGuard`, dan `OutboxMetrics` di dalam `OutboxAdminModule`.

Setiap event juga di-publish pada channel [`node:diagnostics_channel`](https://nodejs.org/api/diagnostics_channel.html), seperti `nestjs:outbox:published` dan seterusnya. Library tracing dan metrik dapat berlangganan ke channel tersebut tanpa kode Nest apa pun, dan dapat melihat setiap aplikasi Nest di dalam proses.

Tangkap error di dalam subscriber Anda. RxJS dan `diagnostics_channel` sama-sama melempar ulang error milik subscriber sebagai uncaught exception, yang akan menghentikan proses. Saat itu relay sudah menyimpan hasil pesan, jadi pesannya sendiri aman.

Aplikasi contoh menjalankan bagian ini terhadap server PostgreSQL: dua relay berbagi 20 pesanan, tiga instance (salah satunya khusus API) menempatkan dan membatalkan 12 pesanan dengan setiap pesan di-publish sekali dan event setiap pesanan berurutan, sebuah transaksi yang menunggu kunci instance lain pada key yang sama, sebuah instance yang crash saat memegang lease, dan graceful shutdown.

#### Coba sekarang

Buat dua basis data, `store` untuk API pesanan dan `analytics` untuk service analitik, lalu terapkan migrasi masing-masing service: migrasi API pesanan membuat tabel dan produknya dari [Prasyarat](/reliability/outbox#prasyarat), dan migrasi service analitik membuat `order_events`.

Jalankan service analitik (port TCP 4001) pada `analytics`, dan API pesanan (port 3000) pada `store`, dengan `ADMIN_TOKEN=s3cret` di environment API. Masing-masing mencatat store yang didaftarkannya, dan store akan membuat schema-nya pada saat pertama kali dijalankan:

```bash
[Nest] 52654  - 09/30/2026, 6:45:43 PM     LOG [OutboxModule] OutboxStorage: PostgresOutboxStore
[Nest] 52654  - 09/30/2026, 6:45:43 PM     LOG [OutboxModule] PostgresOutboxStore: migrated schema "nest_outbox" to version 1.
[Nest] 52743  - 09/30/2026, 6:45:59 PM     LOG [OutboxModule] OutboxStorage: PostgresOutboxStore
[Nest] 52743  - 09/30/2026, 6:46:00 PM     LOG [OutboxModule] PostgresOutboxStore: migrated schema "nest_outbox" to version 1.
```

Buat sebuah pesanan:

```bash
$ curl -X POST localhost:3000/orders \
    -H 'Content-Type: application/json' \
    -d '{"userId":"user-42","items":[{"productId":"salmon-kibble-2kg","quantity":2}]}'
{"id":"07fafff6-9892-4298-aeef-dc2c3d5d6bf5","userId":"user-42","items":[{"productId":"salmon-kibble-2kg","quantity":2,"price":2499}],"total":4998,"status":"placed"}
```

Log API menampilkan dua handler in-process tersebut:

```bash
[Nest] 52743  - 09/30/2026, 6:46:07 PM     LOG [MailerService] Order confirmation for 07fafff6-9892-4298-aeef-dc2c3d5d6bf5 sent to user-42
[Nest] 52743  - 09/30/2026, 6:46:07 PM     LOG [StockReservationHandler] Reserved stock for order 07fafff6-9892-4298-aeef-dc2c3d5d6bf5
```

Dan log service analitik menampilkan consumer TCP:

```bash
[Nest] 52654  - 09/30/2026, 6:46:07 PM     LOG [OrderStatsService] Order 07fafff6-9892-4298-aeef-dc2c3d5d6bf5 placed, revenue is now 4998
```

Pesanan untuk produk yang tidak dikenal akan gagal validasi di dalam transaksi. Response-nya berupa `400`, dan tidak ada yang masuk ke outbox:

```bash
$ curl -X POST localhost:3000/orders \
    -H 'Content-Type: application/json' \
    -d '{"userId":"user-42","items":[{"productId":"catnip-mouse","quantity":1}]}'
{"message":"Unknown product \"catnip-mouse\"","error":"Bad Request","statusCode":400}
```

Sekarang pesan dua karung pasir gumpal (`clumping-litter-10l`), yang stoknya hanya tersisa satu. API menerima pesanan tersebut, karena stok dicadangkan secara asinkron. Email konfirmasi terkirim, dan reservasi langsung masuk dead-letter pada percobaan pertamanya:

```bash
$ curl -X POST localhost:3000/orders \
    -H 'Content-Type: application/json' \
    -d '{"userId":"user-7","items":[{"productId":"clumping-litter-10l","quantity":2}]}'
{"id":"bf4b8bb3-fd47-4c03-9650-ee991cce3dbe","userId":"user-7","items":[{"productId":"clumping-litter-10l","quantity":2,"price":1599}],"total":3198,"status":"placed"}
```

```bash
[Nest] 52743  - 09/30/2026, 6:46:15 PM     LOG [MailerService] Order confirmation for bf4b8bb3-fd47-4c03-9650-ee991cce3dbe sent to user-7
[Nest] 52743  - 09/30/2026, 6:46:15 PM    WARN [OutboxRelay] Dead-lettered order.placed 01a0f335-aae8-7027-b795-ca9dab21e44d after 1 attempt(s) (rejected): NonRetryableMessageError: Not enough stock for "clumping-litter-10l" (order bf4b8bb3-fd47-4c03-9650-ee991cce3dbe)
```

Periksa dead-letter queue. Tanpa header `x-admin-token`, guard akan membalas `403`:

```bash
$ curl localhost:3000/admin/outbox/dead-letters -H 'x-admin-token: s3cret'
```

```json
[
  {
    "id": "01a0f335-aae8-7027-b795-ca9dab21e44d",
    "topic": "order.placed",
    "payload": {
      "id": "bf4b8bb3-fd47-4c03-9650-ee991cce3dbe",
      "items": [{ "price": 1599, "quantity": 2, "productId": "clumping-litter-10l" }],
      "total": 3198,
      "status": "placed",
      "userId": "user-7"
    },
    "headers": {},
    "key": null,
    "createdAt": 1790786775784,
    "attempts": 1,
    "lastError": "NonRetryableMessageError: Not enough stock for \"clumping-litter-10l\" (order bf4b8bb3-fd47-4c03-9650-ee991cce3dbe)",
    "history": [
      {
        "at": 1790786775809,
        "error": "NonRetryableMessageError: Not enough stock for \"clumping-litter-10l\" (order bf4b8bb3-fd47-4c03-9650-ee991cce3dbe)",
        "attempt": 1,
        "transport": "local"
      }
    ],
    "reason": "rejected",
    "failedAt": 1790786775809
  }
]
```

Payload disimpan sebagai `jsonb`, yang menjaga urutan key-nya sendiri, sehingga kembali dengan urutan key yang berbeda dari saat ditambahkan.

Isi ulang stok, lalu requeue pesan berdasarkan id-nya:

```bash
$ psql postgres://localhost:5432/store -c "UPDATE products SET in_stock = in_stock + 5 WHERE id = 'clumping-litter-10l'"
UPDATE 1
$ curl -X POST localhost:3000/admin/outbox/dead-letters/01a0f335-aae8-7027-b795-ca9dab21e44d/requeue \
    -H 'x-admin-token: s3cret'
{"requeued":1}
```

Reservasi berhasil diproses. Inbox handler email sudah memiliki id pesan ini, jadi tidak ada email kedua yang dikirim:

```bash
[Nest] 52743  - 09/30/2026, 6:46:24 PM     LOG [StockReservationHandler] Reserved stock for order bf4b8bb3-fd47-4c03-9650-ee991cce3dbe
```

Terakhir, hentikan service analitik dengan `Ctrl+C`, lalu buat sebuah pesanan dan batalkan:

```bash
$ curl -X POST localhost:3000/orders \
    -H 'Content-Type: application/json' \
    -d '{"userId":"user-42","items":[{"productId":"salmon-kibble-2kg","quantity":1}]}'
{"id":"908139a7-2bab-4dd8-988a-bdde8c087074","userId":"user-42","items":[{"productId":"salmon-kibble-2kg","quantity":1,"price":2499}],"total":2499,"status":"placed"}
$ curl -X POST localhost:3000/orders/908139a7-2bab-4dd8-988a-bdde8c087074/cancel
{"id":"908139a7-2bab-4dd8-988a-bdde8c087074","userId":"user-42","items":[{"price":2499,"quantity":1,"productId":"salmon-kibble-2kg"}],"total":2499,"status":"cancelled"}
$ curl localhost:3000/admin/outbox/stats -H 'x-admin-token: s3cret'
{"pending":2,"ready":0,"leased":0,"deadLetters":0,"oldestDueAt":1790786821554,"lagMs":3351,"inFlight":0,"published":5,"retried":3,"deadLettered":1,"leaseLost":0,"lastPublishLagMs":62}
```

Kedua pesan analitik berstatus pending. `lagMs` membesar selama gangguan berlangsung, dan `retried` menghitung percobaan yang gagal. `ready` bernilai 0: penempatan pesanan sedang menunggu percobaan ulang berikutnya, dan pembatalan sudah jatuh tempo tetapi menunggu di belakangnya karena keduanya berbagi key yang sama. API mencatat setiap percobaan yang gagal:

```bash
[Nest] 52743  - 09/30/2026, 6:47:01 PM    WARN [OutboxRelay] Retrying analytics.order.placed 01a0f336-5db2-72ad-80c8-17c07908dfa1 in 546ms (attempt 1 of 10 failed): Error: connect ECONNREFUSED 127.0.0.1:4001
[Nest] 52743  - 09/30/2026, 6:47:02 PM    WARN [OutboxRelay] Retrying analytics.order.placed 01a0f336-5db2-72ad-80c8-17c07908dfa1 in 1617ms (attempt 2 of 10 failed): Error: connect ECONNREFUSED 127.0.0.1:4001
[Nest] 52743  - 09/30/2026, 6:47:04 PM    WARN [OutboxRelay] Retrying analytics.order.placed 01a0f336-5db2-72ad-80c8-17c07908dfa1 in 2084ms (attempt 3 of 10 failed): Error: connect ECONNREFUSED 127.0.0.1:4001
```

Jalankan kembali service analitik. Pada percobaan ulang berikutnya, relay akan mem-publish penempatan pesanan, lalu pembatalannya. Total pendapatan berlanjut dari nilai sebelumnya, karena tersimpan di dalam basis data service, bukan di memorinya:

```bash
[Nest] 53368  - 09/30/2026, 6:47:29 PM     LOG [OrderStatsService] Order 908139a7-2bab-4dd8-988a-bdde8c087074 placed, revenue is now 10695
[Nest] 53368  - 09/30/2026, 6:47:29 PM     LOG [OrderStatsService] Order 908139a7-2bab-4dd8-988a-bdde8c087074 cancelled, revenue is now 8196
```

#### Pengujian

Dalam pengujian e2e, jalankan PostgreSQL secara in-process dengan [PGlite](https://pglite.dev) dan migrasi asli Anda, matikan poll loop, dan kendalikan relay sendiri. `relay.runOnce()` mengklaim dan memproses satu batch, lalu selesai (resolve) ketika batch tersebut tuntas:

```typescript
@@filename(test/orders.e2e-spec)
import { PGlite } from '@electric-sql/pglite';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Outbox, OutboxRelay } from '@nestjs/outbox';
import { Test, type TestingModule } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { fileURLToPath } from 'node:url';
import { of } from 'rxjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ANALYTICS_SERVICE, AppModule } from '../src/app.module.js';
import { MailerService } from '../src/notifications/mailer.service.js';
import { OrdersService } from '../src/orders/orders.service.js';

describe('OrdersService (outbox)', () => {
  const client = new PGlite(); // PostgreSQL, in-process
  const db = drizzle({ client });
  const mailer = { sendOrderConfirmation: vi.fn() };
  const analytics = { emit: vi.fn(() => of(undefined)) };
  let moduleRef: TestingModule;
  let orders: OrdersService;
  let relay: OutboxRelay;

  beforeAll(async () => {
    // Your migrations: the order tables. The outbox's store creates its schema in init().
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    process.env.OUTBOX_RELAY = 'off'; // no poll loop: the test drives the relay
    moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(db) // the outbox's store runs on it too
      .overrideProvider(MailerService)
      .useValue(mailer)
      .overrideProvider(ANALYTICS_SERVICE)
      .useValue(analytics)
      .compile();
    await moduleRef.init();
    orders = moduleRef.get(OrdersService);
    relay = moduleRef.get(OutboxRelay);
  });

  afterAll(async () => {
    await moduleRef.close();
    await client.close();
  });

  it('publishes order events only after the order commits', async () => {
    const order = await orders.placeOrder({ userId: 'user-42', items: [{ productId: 'salmon-kibble-2kg', quantity: 1 }] });
    expect(mailer.sendOrderConfirmation).not.toHaveBeenCalled();

    await relay.runOnce(); // claim and publish one batch

    expect(mailer.sendOrderConfirmation).toHaveBeenCalledWith(order);
    expect(analytics.emit).toHaveBeenCalledWith(
      'analytics.order.placed',
      expect.objectContaining({ key: order.id, payload: order }),
    );
    expect(await relay.stats()).toMatchObject({ pending: 0, deadLetters: 0 });
  });

  it('publishes nothing when the transaction rolls back', async () => {
    const outbox = moduleRef.get(Outbox);
    const add = outbox.add.bind(outbox);
    vi.spyOn(outbox, 'add').mockImplementationOnce(async (tx, messages) => {
      await add(tx, messages); // the messages are written...
      throw new Error('Connection terminated unexpectedly'); // ...then the transaction fails
    });

    await expect(
      orders.placeOrder({ userId: 'user-42', items: [{ productId: 'salmon-kibble-2kg', quantity: 1 }] }),
    ).rejects.toThrow('Connection terminated unexpectedly');

    expect(await relay.stats()).toMatchObject({ pending: 0 });
    expect(await relay.runOnce()).toMatchObject({ claimed: 0 });
  });
});
```

- Outbox, store-nya, migrasi, dan dispatch in-process semuanya asli. Hanya mailer dan klien analitik yang di-stub.
- Override database yang didaftarkan `DrizzleModule`, yang token-nya dikembalikan oleh `getDrizzleToken()`, dengan database PGlite. Factory milik store menginjeksi token yang sama, sehingga pesanan dan outbox berbagi database yang sama, seperti mereka berbagi pool di produksi, dan store membuat schema-nya di sana saat module diinisialisasi. Module tetap membuka pool `pg`-nya, yang tidak pernah terhubung.
- Pengujian rollback membiarkan `outbox.add()` menulis pesan, lalu menggagalkan transaksi. Pesanan dan pesan-pesannya menghilang bersama, dan `runOnce()` tidak menemukan apa pun untuk diklaim.
- Untuk perilaku yang bergantung pada waktu, seperti backoff dan kedaluwarsa lease, majukan `Date.now()` dengan `vi.spyOn(Date, 'now')`. Relay mengambil waktu dari sana, untuk dirinya sendiri dan untuk store, sementara timer asli tetap berjalan untuk socket dan HTTP.
- PGlite hanya memiliki satu koneksi, sehingga ia menjalankan transaksi satu per satu. Uji race condition antar instance terhadap server PostgreSQL dengan versi mayor yang sama seperti produksi, seperti yang dilakukan contoh untuk [beberapa instance](/reliability/outbox#menjalankan-beberapa-instance).
- Untuk menjauhkan outbox dari pengujian, ganti store-nya: `overrideProvider(PostgresOutboxStore).useValue(new InMemoryOutboxStore())`. Instance biasa tidak mendaftarkan dirinya sendiri, sehingga outbox beralih ke store in-memory-nya, dan schema store tidak dibuat. Namun, ia tidak dapat bergabung dengan transaksi Drizzle Anda: pesan yang di-rollback tetap dipublikasikan, dan store mencatat peringatan saat pertama kali menerima transaksi Anda.

#### Jaminan pengiriman

Jaminan keseluruhan adalah **setidaknya sekali**, dengan inbox konsumen yang menyerap duplikatnya.

| Situasi | Hasil |
| --- | --- |
| Transaksi pesanan di-rollback | Pesan tidak pernah ada dan tidak pernah dipublikasikan |
| Transaksi pesanan di-commit | Dipublikasikan pada akhirnya, atau dimasukkan ke dead-letter beserta riwayat error-nya |
| Sebuah relay mati setelah mengklaim | Dipublikasikan oleh instance lain setelah lease-nya kedaluwarsa |
| Sebuah relay mati setelah memublikasikan, sebelum mencatatnya | Dipublikasikan dua kali. Inbox membuang duplikatnya |
| Publish atau handler gagal | Dicoba ulang dengan backoff, lalu dimasukkan ke dead-letter (`exhausted`) |
| Publish atau handler melebihi `publishTimeout` | Dihitung sebagai percobaan yang gagal, dan `ctx.signal` dibatalkan. Handler yang mengabaikannya tetap berjalan; percobaan ulang dalam proses yang sama menunggunya |
| `NonRetryableMessageError`, atau `retryIf` mengembalikan `false` | Langsung dimasukkan ke dead-letter (`rejected`) |
| Pesan berbagi `key` yang sama | Dipublikasikan sesuai urutan penambahannya. Pesan yang sedang dicoba ulang menahan sisa pesan dengan key tersebut |
| Sebuah pesan dimasukkan ke dead-letter | Key-nya tidak lagi terblokir, sehingga pesan-pesan berikutnya dengan key tersebut mendahuluinya |
| Transport TCP, Redis, atau core NATS | "Dipublikasikan" berarti proses tulis telah meninggalkan proses. Crash konsumen setelah itu menyebabkan pesan hilang |

Urutan dalam suatu key adalah urutan penomoran pesan oleh store, bukan id-nya: id berasal dari jam instance-nya, dan jam antar instance berbeda. PostgreSQL menjalankan transaksi secara bersamaan, sehingga store membuat transaksi yang menambahkan pesan dengan key yang sama saling bergiliran, dan penomoran mengikuti urutan commit (lihat [Simpan pesan di database Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda)).

#### Daftar periksa produksi

- Daftarkan store pada database aplikasi Anda, di server database: `PostgresOutboxStore`, `MySqlOutboxStore`, atau milik Anda sendiri ([Kontrak store](/reliability/outbox#kontrak-store)). Jangan pernah menyimpan outbox di instance itu sendiri, di memori atau di database berkas seperti SQLite pada disk-nya: sistem berkas kontainer hilang ketika task diganti, dan setiap pesan yang belum dipublikasikan ikut hilang. Guard produksi menolak untuk start tanpa store; atur `allowInMemoryStorage` hanya untuk proses yang pesannya boleh hilang.
- Terapkan migrasi store sebelum versi baru dijalankan, dengan `npx @nestjs/outbox migrate` atau alat migrasi Anda, dan periksa di CI dengan `npx @nestjs/outbox status`. Dengan `NODE_ENV=production`, store tidak melakukan migrasi saat startup: schema yang tertinggal justru membuatnya gagal.
- Pada PostgreSQL, pertahankan level isolasi default database pada READ COMMITTED (nilai default): store menolak level yang lebih ketat saat startup.
- Pasang peringatan (alert) pada `lagMs` dan `deadLetters` dari `relay.stats()`, serta pada event `dead-lettered`, dari `OutboxEvents` atau channel diagnostik `nestjs:outbox:dead-lettered`.
- Sesuaikan `retry` dengan berapa lama layanan downstream Anda dapat mati. Nilai default package adalah 20 percobaan, sekitar 30 hingga 60 menit secara total. 10 percobaan dalam tutorial ini yang dibatasi hingga 1 menit akan menyerah setelah 2 hingga 4 menit, dan setelah itu pesan berikutnya untuk key tersebut mendahului pesan yang masuk dead-letter.
- Jaga nama `consumer` tetap stabil. Entri inbox dikunci berdasarkan nama tersebut, sehingga konsumen yang diganti namanya akan melihat setiap pesan lama sebagai pesan baru.
- Pangkas (prune) inbox. Tidak ada yang memanggil `OutboxInbox.prune()` untuk Anda. Jalankan dari [cron job](/application/task-scheduling#cron-job-deklaratif), misalnya `inbox.prune('30d')`, dengan rentang waktu yang lebih lama dari pengiriman ulang apa pun, termasuk requeue.
- Jaga durasi handler lebih singkat dari `publishTimeout`, dan teruskan `ctx.signal` ke panggilan yang dibuatnya. Handler yang lebih lambat dihitung sebagai percobaan yang gagal; lease tidak diperpanjang.
- Panggil `app.enableShutdownHooks()`, agar deploy menguras (drain) relay alih-alih membiarkan pesan dalam status ter-lease. `DrizzleModule` mengakhiri pool setelah itu, di `onApplicationShutdown()`.
- Lindungi route dead-letter. Route tersebut mengekspos payload lengkap.
- Beri versi pada payload. Pesan yang ditambahkan oleh rilis sebelumnya masih dapat dikirim setelah deploy.
- Berikan key sendiri untuk setiap aliran (stream) yang terurut, dan jangan berbagi key antara pesan untuk transport yang berbeda.
- Jaga transaksi yang memanggil `outbox.add()` tetap singkat. Kunci per-key membuat transaksi yang menambahkan pesan dengan key yang sama saling bergiliran. Transaksi interaktif Prisma mengalami timeout setelah 5 detik secara default (`transactionOptions` pada klien, atau per panggilan).
- Pada MySQL, jalankan ulang transaksi yang memanggil `outbox.add()` ketika gagal karena deadlock (error 1213): MySQL me-rollback seluruhnya.
- Sesuaikan ukuran connection pool untuk request Anda maupun relay: setiap klaim menahan satu koneksi untuk satu transaksi singkat.
- Jalankan suite kontrak dengan `concurrent: true` di CI terhadap store Anda sendiri, pada sebuah pool, terhadap engine database dan versi mayor yang Anda jalankan di produksi.

#### Kontrak store

`PostgresOutboxStore` dan `MySqlOutboxStore` mengimplementasikan dua interface penyimpanan dari package ini: `OutboxStore` untuk pesan dan dead letter, serta `OutboxInboxStore` untuk inbox konsumen. Untuk database lain, implementasikan keduanya pada provider Anda sendiri. JSDoc dari setiap method pada interface tersebut menjelaskan apa yang harus dilakukannya, dan race condition mana yang dicegah oleh setiap aturan.

**Registrasi.** Store adalah provider singleton biasa yang memanggil `registerSource()` pada `OutboxStorage` yang injectable di dalam constructor-nya, untuk kontrak yang diimplementasikannya, berdasarkan nama: `messages` dan `inbox`. Layanan yang hanya mengonsumsi dapat mendaftarkan inbox store saja. Registry langsung memeriksa bentuknya (setiap method adalah fungsi), menolak registrasi kedua kecuali menyertakan `replace: true`, dan mengunci saat `OutboxModule` diinisialisasi sambil mencatat store yang digunakan. Provider dengan scope request, provider di dalam module yang di-lazy-load, atau lifecycle hook mendaftar terlalu terlambat, dan akan melempar error.

Tanpa ada yang terdaftar, outbox berjalan pada store in-memory-nya, dan menyatakannya saat startup:

```bash
[Nest] 19039  - 09/23/2026, 11:28:45 AM     LOG [OutboxModule] OutboxStorage: InMemoryOutboxStore (the default: state is lost on restart and not shared between instances)
```

Hal itu lebih dari sekadar pintasan yang hilang saat restart. Store in-memory tidak dapat bergabung dengan transaksi Anda, sehingga ia menerapkan `add()` seketika, dan memperingatkan saat pertama kali menerima handle transaksi. Pada eksekusi ini, transaksi pesanan menambahkan pesannya lalu gagal, dan email konfirmasi tetap terkirim:

```bash
[Nest] 19039  - 09/23/2026, 11:28:45 AM    WARN [OutboxModule] InMemoryOutboxStore.add() received your transaction handle, and can't join it: the write applies at once, so a rolled-back transaction won't undo it. Register a store for your database with OutboxStorage.registerSource(). (Logged once.)
[Nest] 19039  - 09/23/2026, 11:28:46 AM     LOG [MailerService] Order confirmation for 7435d418-5d9a-48a0-b186-6cfd2e34b9f4 sent to user-7
```

Dengan `NODE_ENV=production`, aplikasi yang sama tidak mau start:

```bash
Error: OutboxStorage: no store is registered for `messages` (OutboxStore) and `inbox` (OutboxInboxStore), and NODE_ENV is "production": in memory, messages and inbox records would be lost on restart and not shared between instances. Register a store on your database: PostgresOutboxStore (@nestjs/outbox/postgres), MySqlOutboxStore (@nestjs/outbox/mysql), or your own OutboxStore and OutboxInboxStore in a provider that injects OutboxStorage and calls `storage.registerSource({ messages: this, inbox: this })` in its constructor. Or set `allowInMemoryStorage: true` in the OutboxModule options to run in memory anyway.
```

`allowInMemoryStorage: true` pada opsi module adalah jalan keluar yang disengaja, untuk satu instance yang state-nya boleh hilang.

**Atomisitas.** Producer, relay, dan pengiriman saling berlomba (race) melalui store. `add()` harus menomori pesan dari suatu key sesuai urutan commit transaksinya, `claim()` tidak boleh pernah memberikan lease sebuah pesan ke dua relay atau mendahului pesan yang lebih lama dari key-nya, penulisan berikutnya dari relay hanya boleh berlaku selama lease-nya masih aktif, dan dua pengiriman dari satu pesan harus bertemu di `recordInbox()`. Jadi setiap method yang mengubah state adalah satu pernyataan kondisional, atau satu transaksi dengan kunci yang tepat, tidak pernah pembacaan yang diikuti penulisan. `add()` dan `recordInbox()` menerima objek transaksi Anda secara utuh: keduanya harus menulis melaluinya, dan menolak apa pun yang bukan transaksi, seperti database itu sendiri, dengan `OutboxTransactionRequiredError`.

**Uji** dengan suite dari `@nestjs/outbox/testing`. `outboxStoreContract()` dan `outboxInboxStoreContract()` mengembalikan kontrak sebagai kasus uji untuk test runner mana pun: setiap kasus adalah `name` dan fungsi `run()` yang melempar error jika gagal. Pengujian tutorial ini menjalankannya terhadap `PostgresOutboxStore` melalui Drizzle, seperti yang akan Anda lakukan terhadap milik Anda, dengan sebuah fungsi yang mengembalikan store pada tabel yang dikosongkan, cara untuk membuka salah satu transaksi Anda, dan `notATransaction`, yaitu handle yang harus ditolak oleh store:

```typescript
@@filename(test/drizzle-outbox.store.e2e-spec)
/** A store on emptied tables, built the way Nest builds it: with the database and a registry. */
async function freshStore(db: Database): Promise<OutboxStoreHarness<Transaction> & { store: PostgresOutboxStore }> {
  await db.execute(sql`TRUNCATE nest_outbox.messages, nest_outbox.dead_letters, nest_outbox.inbox RESTART IDENTITY`);
  return {
    store: new PostgresOutboxStore({ executor: fromDrizzle(db) }, new OutboxStorage()),
    transaction: (work) => db.transaction(work),
    notATransaction: db,
  };
}

describe('PostgresOutboxStore through fromDrizzle on PGlite: the store contract', () => {
  // ...
  // The concurrency cases run too; with one connection, PGlite runs them one transaction at a time.
  for (const c of outboxStoreContract(() => freshStore(db), { concurrent: true })) {
    it(c.name, c.run);
  }
  describe('the inbox contract', () => {
    for (const c of outboxInboxStoreContract(() => freshStore(db), { concurrent: true })) {
      it(c.name, c.run);
    }
  });
});
```

`concurrent: true` menambahkan race condition yang membuat store naif gagal: producer untuk suatu key yang transaksinya tumpang tindih, relay yang mengklaim secara berdampingan, producer dan relay yang saling berlomba, penulisan relay basi (stale) yang berlomba dengan pengambilalihan, dan dua pengiriman dari satu pesan. Di PGlite keduanya lolos satu transaksi per waktu, jadi jalankan juga terhadap server dengan pool, tempat transaksi benar-benar tumpang tindih, pada engine database dan versi mayor yang Anda jalankan di produksi. Tutorial ini menjalankan kedua suite melalui setiap kliennya: Drizzle di PGlite dan PostgreSQL, TypeORM dan Prisma di PostgreSQL, serta Drizzle di MySQL terhadap `MySqlOutboxStore`. Pengujian bawaan package juga menjalankannya terhadap store yang ditulis manual dengan Drizzle, TypeORM, dan Prisma, sebagai bukti bahwa store yang ditulis sesuai interface tersebut lulus pengujian.

Store dari package lain dapat tinggal di tempat lain: store idempotency cocok di Redis. Store outbox tidak bisa, karena pesannya harus di-commit bersama baris data Anda, di dalam database Anda.

#### Menggunakan BullMQ di Postgres sebagai gantinya

BullMQ 6 memiliki backend PostgreSQL, jadi wajar untuk bertanya apakah tabel job-nya bisa menjadi outbox. Riset package ini terhadap BullMQ 6.3.x (dari membaca kode yang dipublikasikan, bukan dijalankan langsung) mengatakan: belum untuk saat ini.

- `Queue.add()` selalu berjalan pada connection pool milik BullMQ sendiri, dalam mode autocommit. Interface backend dengan sengaja tidak mengekspos tipe koneksi atau transaksi apa pun, sehingga `add()` tidak dapat bergabung dengan transaksi yang menyisipkan pesanan Anda.
- Proses enqueue itu sendiri adalah satu fungsi SQL, `bullmq.add_job(...)`. Memanggilnya pada transaksi Anda sendiri akan bersifat atomik, tetapi fungsi tersebut bersifat internal, signature-nya berubah mengikuti migrasi schema BullMQ, dan setiap transaksi yang memanggilnya akan mengambil lock NOTIFY global Postgres saat commit.
- `@nestjs/bullmq` 12.0.0 tidak dapat memilih backend Postgres untuk satu queue saja. Satu-satunya cara adalah `setDefaultBackendFactory()` milik BullMQ yang berlaku di seluruh proses.

Yang dibutuhkan adalah opsi upstream untuk menjalankan `add()` pada client yang disediakan pemanggil (sehingga job di-commit bersama pesanan), ditambah opsi backend di `@nestjs/bullmq`. Dengan keduanya, tabel job akan menjadi outbox, dan worker BullMQ akan menyediakan claim, retry, serta failed set tanpa relay di antaranya. Sampai saat itu tiba, gunakan outbox ini dan publikasikan ke BullMQ dari sebuah `OutboxTransport` yang memanggil `queue.add(topic, payload)` dengan `id` pesan outbox sebagai `jobId`, sehingga pesan yang dipublikasikan ulang diabaikan selama job tersebut masih ada.

#### Contoh

Contoh yang dapat dijalankan tersedia di [sampel 37-outbox](https://github.com/nestjs/nest/tree/master/sample/37-outbox): API pesanan pada PostgreSQL dengan Drizzle, handler in-process-nya, microservice analitik dengan database sendiri, API admin dead-letter, dan pengujiannya.

#### Referensi

##### Opsi module

`OutboxModule.forRoot()` menerima opsi berikut. `forRootAsync()` menerima class `transports`, `imports`, dan `isGlobal` di level teratasnya, dan sisanya dari `useFactory`, `useClass`, atau `useExisting` (class yang mengimplementasikan `OutboxOptionsFactory`), seperti pada [Daftarkan outbox](/reliability/outbox#daftarkan-outbox). Token opsinya adalah `OUTBOX_MODULE_OPTIONS`. Store bukan merupakan opsi: daftarkan sebagai provider, seperti pada [Simpan pesan di database Anda](/reliability/outbox#simpan-pesan-di-basis-data-anda). Durasi berupa milidetik, atau string seperti `'30s'` dan `'1m'`.

| Opsi | Default | Arti |
| --- | --- | --- |
| `transports` | Tidak ada | Class atau instance `OutboxTransport` yang diberi nama. `local`, handler `@OnOutboxMessage()`, bersifat bawaan dan dicadangkan |
| `imports` | Tidak ada | Module yang ekspornya di-inject oleh class transport |
| `route` | Satu-satunya tujuan | `(message) => name`: satu transport tujuan pengiriman pesan. Wajib saat ada handler dan transport, atau beberapa transport |
| `relay.enabled` | `true` | `false` pada instance yang hanya memproduksi atau hanya mengonsumsi |
| `relay.pollInterval` | `'1s'` | Waktu tunggu antar poll saat idle |
| `relay.batchSize` | `100` | Jumlah pesan per claim |
| `relay.lease` | `'30s'` | Berapa lama sebuah claim bersifat eksklusif |
| `relay.concurrency` | `10` | Grup key yang dipublikasikan secara paralel dalam satu batch |
| `relay.publishTimeout` | Sepertiga dari `lease` | Publikasi yang lebih lambat dihitung sebagai percobaan gagal, dan `signal`-nya dibatalkan |
| `retry.attempts` | `20` | Total percobaan, termasuk yang pertama, sebelum pesan masuk ke dead-letter. `retry: 5` berarti 5 percobaan; `retry: false`, satu kali percobaan saja |
| `retry.backoff` | `'1s'` berlipat ganda hingga `'5m'`, equal jitter | Objek dengan `delay`, `factor`, `maxDelay`, dan `jitter` (`'equal'`, `'full'`, atau `'none'`), atau fungsi `(attempt, error, message) => duration` |
| `retry.retryIf` | Setiap error | `(error, attempt, message) => boolean`: `false` langsung memasukkan pesan ke dead-letter |
| `allowInMemoryStorage` | `false` | Dengan `NODE_ENV=production` dan tanpa store terdaftar, startup gagal; `true` tetap berjalan pada in-memory store |
| `isGlobal` | `true` | Mendaftarkan module secara global |

##### Store

`new PostgresOutboxStore(options, outboxStorage)`, dari `@nestjs/outbox/postgres`, dan `new MySqlOutboxStore(options, outboxStorage)`, dari `@nestjs/outbox/mysql`, menerima opsi berikut. Tanpa `outboxStorage`, store tidak terdaftar di mana pun, yang cocok untuk skrip atau pengujian.

| Opsi | Default | Arti |
| --- | --- | --- |
| `executor` | Wajib | Cara store mengakses database: salah satu executor di bawah, dari entry point yang sama dengan store. Dialek lain tidak akan terkompilasi |
| `schema` | `'nest_outbox'` | Pada PostgreSQL, schema dari tabel-tabelnya, yang dibuat oleh migrasi pertama: huruf, angka, dan garis bawah, tidak diawali angka, maksimal 63 karakter. Pada MySQL, awalan dari tabel-tabelnya di database koneksi: huruf kecil, angka, dan garis bawah, tidak diawali angka, maksimal 40 karakter |
| `migrate` | `true`, kecuali dengan `NODE_ENV=production` | Menerapkan migrasi yang tertunda saat aplikasi dimulai. Dengan `false`, startup gagal dengan `OutboxSchemaError` selama schema tertinggal |

Setiap executor menerima client database Anda, dan jenis objek transaksinya sendiri, yang kemudian diterima oleh `outbox.add()` dan `processInTransaction()`:

| Executor | Menerima | Objek transaksi |
| --- | --- | --- |
| `fromDrizzle(db)` | Database Drizzle: pada PostgreSQL, apa pun driver-nya; pada MySQL, `mysql2` | `tx` yang diberikan `db.transaction()` ke callback-nya |
| `fromTypeOrm(dataSource)` | `DataSource` bertipe `postgres`, `mysql`, atau `mariadb` | `EntityManager` yang diberikan `dataSource.transaction()` ke callback-nya, atau `QueryRunner` setelah `startTransaction()` |
| `fromPrisma(prisma, options)` | Client Prisma, melalui driver adapter seperti `@prisma/adapter-pg`, atau `@prisma/adapter-mariadb` untuk MySQL. `maxWait` (default `'10s'`) dan `timeout` (default `'1m'`) membatasi transaksi milik store sendiri | Client transaksi yang diberikan `prisma.$transaction()` ke callback-nya |
| `fromKysely(db)` | Instance `Kysely` dengan dialek PostgreSQL atau MySQL | Transaksi yang diberikan `db.transaction().execute()` ke callback-nya |
| `fromPg(pool)` | PostgreSQL: `Pool` node-postgres, atau `Client` yang terhubung | Client, seperti dari `pool.connect()`, setelah `BEGIN` |
| `fromMysql2(pool)` | MySQL: pool `mysql2/promise`, atau koneksi | Koneksi, seperti dari `pool.getConnection()`, setelah `beginTransaction()` |

Method `migrate()` milik store langsung menerapkan migrasi yang tertunda, apa pun nilai opsi `migrate`, dan me-resolve dengan versi yang diterapkan. Method statis `migrationSql()` mengembalikan SQL-nya, beserta pencatatannya, dan `MySqlOutboxStore.migrationStatements()` mengembalikan statement yang sama, satu per string. Keduanya menerima `schema`, versi tujuan dari `from` (default `0`, database baru) ke `to` (default: versi yang dibutuhkan package), dan `migrationSql()` juga menerima `statementBreakpoints`. Dari versi 0 pada PostgreSQL, SQL dimulai dengan `CREATE SCHEMA IF NOT EXISTS`, yang memerlukan hak istimewa CREATE pada database: lewati bagian itu jika seseorang sudah membuatkan schema untuk Anda. Property statis `schemaVersion` adalah versi yang dibutuhkan package.

Command line, `npx @nestjs/outbox`, menerima `--url` (default `DATABASE_URL`) dan `--schema` (default `nest_outbox`). URL `mysql://` memilih migrasi `MySqlOutboxStore`, dan memerlukan `mysql2` terpasang:

| Perintah | Fungsinya |
| --- | --- |
| `migrate` | Menerapkan migrasi yang tertunda, seperti yang dilakukan `migrate: true` saat startup |
| `status` | Mencetak versi schema dan versi yang dibutuhkan package, serta keluar dengan kode 1 selama schema tertinggal |
| `sql` | Mencetak SQL dari `migrationSql()`, dari `--from` hingga `--to`, tanpa database: PostgreSQL, atau MySQL dengan `--dialect mysql`. `--statement-breakpoints` memisahkan statement untuk migrasi kustom drizzle-kit |

Pada MySQL, store membutuhkan MySQL 8.4 LTS atau 9.x, atau MariaDB 11.4.7 ke atas, atau 11.8.2 ke atas, dengan `sql_mode` ketat (strict), yang merupakan default MySQL: `sql_mode` yang longgar, atau MariaDB versi lebih lama, akan menggagalkan startup.

##### Pesan dan handler

Pesan yang diteruskan ke `outbox.add(tx, message)` ([Simpan pesanan dan pesannya dalam satu transaksi](/reliability/outbox#simpan-pesanan-dan-pesannya-dalam-satu-transaksi)) memiliki field berikut:

| Field | Wajib | Arti |
| --- | --- | --- |
| `topic` | Ya | Nilai yang dicocokkan oleh `route` dan handler |
| `payload` | Ya | Diserialisasi ke JSON saat `add()` berjalan |
| `key` | Tidak | Key pengurutan: pesan yang berbagi key ini dipublikasikan satu per satu, sesuai urutan commit |
| `headers` | Tidak | Header string, diteruskan ke transport |
| `id` | Tidak | Id unik Anda sendiri. Default-nya adalah UUIDv7; consumer melakukan deduplikasi berdasarkan id ini |
| `delay` atau `availableAt` | Tidak | Publikasikan tidak lebih awal dari durasi ini sejak sekarang, atau dari titik waktu ini. Tidak boleh keduanya |

- `@OnOutboxMessage(topic, options)` menerima `consumer` (wajib: nama inbox handler) dan `inbox` (default `true`; `false` menjalankan setiap pengiriman). [Tangani order.placed secara in-process](/reliability/outbox#tangani-orderplaced-di-dalam-proses)
- Konteks handler memiliki `message`, `consumer`, `attempt`, `signal`, dan `processInTransaction(tx, work)`.
- `ClientProxyTransport(token, options)` memancarkan topic dengan envelope berisi `id`, `topic`, `key`, `headers`, `createdAt`, dan `payload` (`OutboxEnvelope`). Opsi `toPacket(message, envelope)`-nya mengembalikan `pattern` dan `data` Anda sendiri. [Publikasikan ke microservice analitik](/reliability/outbox#publikasikan-ke-microservice-analitik)

##### Service

| Service | Method |
| --- | --- |
| `Outbox` | `add(tx, messages)`, `notify()` |
| `OutboxRelay` | `stats()`: `pending`, `ready`, `leased`, `deadLetters`, `oldestDueAt`, `lagMs`, `inFlight`. `runOnce()`: `claimed`, `published`, `retried`, `deadLettered`, `released`, `leaseLost`. Juga `notify()`, `start()`, dan `stop()` |
| `OutboxDeadLetters` | `list(query)` (berdasarkan `topic`, `key`, `limit`, `offset`; terbaru lebih dulu), `get(id)`, `requeue(target)`, `purge(target)`. Target dapat berupa id, array berisi id, atau filter berdasarkan `ids`, `topic`, `key`, `failedBefore`, atau `all: true`. [Retry dan dead-letter queue](/reliability/outbox#percobaan-ulang-dan-dead-letter-queue) |
| `OutboxInbox` | `process(consumer, id, work)`, `processInTransaction(tx, consumer, id, work)`, `prune(olderThan)`. Kedua method `process` me-resolve `duplicate`, dan `result` saat `work` dijalankan |

##### Event

`OutboxEvents.events$` memancarkan setiap event, dan memublikasikannya pada channel `node:diagnostics_channel`-nya. Setiap payload memiliki `type` dan `message`. [Jalankan beberapa instance](/reliability/outbox#menjalankan-beberapa-instance) menghitungnya. Tangkap error di dalam subscriber Anda: RxJS dan `diagnostics_channel` sama-sama melempar ulang error subscriber sebagai uncaught exception.

| Event | Channel | Field lain | Kapan |
| --- | --- | --- | --- |
| `published` | `nestjs:outbox:published` | `transport`, `durationMs` | Transport menerima pesan |
| `retry-scheduled` | `nestjs:outbox:retry-scheduled` | `transport`, `error`, `attempt`, `delayMs` | Publikasi gagal dan akan dicoba ulang |
| `dead-lettered` | `nestjs:outbox:dead-lettered` | `transport`, `error`, `attempt`, `reason` | Pesan dipindahkan ke dead letter. Beri peringatan untuk kejadian ini |
| `lease-lost` | `nestjs:outbox:lease-lost` | Tidak ada | Relay lain mengambil alih pesan di tengah publikasi, sehingga pesan mungkin dipublikasikan dua kali |

`reason` pada dead letter bernilai `exhausted` (percobaan retry habis) atau `rejected` (`NonRetryableMessageError`, atau `retryIf` mengembalikan `false`).

##### Error

Tidak satu pun di antaranya membawa status HTTP. `OutboxError` adalah base class dari keempat error yang dilempar oleh package.

| Error | Dilempar ketika |
| --- | --- |
| `OutboxTransactionRequiredError` | `add()` atau `processInTransaction()` tidak menerima handle transaksi, atau store menolak handle yang bukan merupakan transaksi |
| `OutboxPublishTimeoutError` | Proses publish melampaui `relay.publishTimeout` (`timeoutMs`). Dihitung sebagai percobaan yang gagal |
| `OutboxNoHandlerError` | Tidak ada handler `@OnOutboxMessage()` untuk topic di proses ini (`topic`). Dicoba ulang |
| `OutboxSchemaError` | Schema store tertinggal dari migrasi package saat `migrate` dinonaktifkan, atau penerapannya gagal (`cause`): startup dan setiap pemanggilan akan gagal hingga diperbaiki. Menyertakan `schema`, `version`-nya, dan `requiredVersion`. Dari `@nestjs/outbox/postgres` dan `@nestjs/outbox/mysql` |
| `NonRetryableMessageError` | Anda melemparnya dari handler atau transport untuk memasukkan pesan ke dead-letter tanpa mencoba ulang |
