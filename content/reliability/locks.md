### Lock terdistribusi

`@nestjs/locks` menjalankan job terjadwal, atau kode lainnya, pada satu instance pada satu waktu, dengan lease yang diperiksa oleh setiap instance aplikasi di dalam store bersama.

Sebuah toko online untuk makanan dan perlengkapan kucing menjalankan dua job terjadwal dengan `@nestjs/schedule`. Setiap malam pukul 02.00 sebuah ekspor mengirimkan faktur hari itu ke sistem akuntansi, dan setiap lima menit sebuah rekonsiliasi meminta penghitungan stok penuh dari gudang lalu menuliskannya ke tabel produk. Keduanya berjalan baik pada satu instance. Di produksi, API pesanan berjalan pada tiga instance, dan `@nestjs/schedule` memicu setiap `@Cron()` pada masing-masing instance:

- Sistem akuntansi mencatat setiap faktur sebanyak tiga kali.
- Gudang diminta melakukan tiga penghitungan penuh setiap lima menit. Satu penghitungan penuh menelusuri seluruh halaman katalog, dan pada akhir bulan memakan waktu lebih dari lima menit, sehingga tick berikutnya memulai penghitungan kedua bersamaan dengan yang pertama, lalu yang ketiga.

Perbaikan yang biasa dilakukan memiliki celah. Instance `RUN_JOBS=true` berhasil sampai sebuah rolling deploy memiliki dua instance tersebut selama satu menit, atau instance job itu sendiri yang mati. Key `SET NX` di Redis pada awal job berhasil sampai pemegangnya terjeda lebih lama dari TTL key tersebut, dalam garbage collection stop-the-world atau di balik partisi jaringan: instance lain mengambil key tersebut, dan ketika instance pertama bangun, ia menyelesaikan eksekusinya dengan keyakinan bahwa ia masih memegangnya. Terjadi dua penulis lagi, dan keduanya tidak saling mengetahui. `waitForCompletion: true` pada `@Cron()` menghentikan job agar tidak tumpang tindih dengan dirinya sendiri, hanya pada satu instance.

`@nestjs/locks` mengubah sebuah job menjadi sesuatu yang dipegang oleh satu instance: sebuah **lease** yang terus diperpanjang oleh pemegangnya selama masih aktif, diperiksa di store yang digunakan bersama oleh setiap instance. Dua decorator menerapkannya pada job terjadwal, yaitu `@OnOneInstance()` dan `@WithoutOverlapping()`, selaras dengan semangat `onOneServer()` dan `withoutOverlapping()` milik Laravel. Di baliknya terdapat lock terdistribusi yang juga dapat Anda ambil sendiri, dengan dua hal yang dibutuhkan sebuah lock agar dapat dipercaya: sebuah `AbortSignal` yang dibatalkan ketika lease hilang, dan sebuah **fencing token** yang nilainya bertambah setiap kali sebuah key diakuisisi, sehingga penulisan dari pemegang yang terjeda melewati masa lease-nya dapat ditolak. Leader election menggunakan lease yang sama, dipegang selama leader tersebut masih hidup.

Dalam tutorial ini, Anda akan menambahkannya ke toko tersebut, pada PostgreSQL dengan Drizzle:

- Membuktikan eksekusi duplikat dengan pengujian, pada tiga instance aplikasi.
- Menyimpan lock di dalam sebuah tabel pada database aplikasi.
- Menjalankan setiap job pada satu instance, dengan serah terima ketika instance tersebut mati.
- Mencegah penghitungan stok yang lama saling tumpang tindih.
- Membatasi (fence) penulisan stok, sehingga instance yang terjeda tidak dapat menimpa penghitungan yang lebih baru.
- Menjalankan ekspor secara manual dari endpoint admin, tidak pernah bersamaan dengan eksekusi terjadwal.
- Menyimpan lock di Redis sebagai gantinya.
- Memegang feed peringatan gudang pada satu instance, dengan leader election.

#### Instalasi

Untuk memulai, instal dependensi yang diperlukan:

```bash
$ npm i --save @nestjs/locks
```

#### Lihat masalahnya

Ini adalah aplikasi sebelum tutorial. Ekspor malam hari mengambil setiap pesanan yang sudah dibuat dan belum memiliki faktur, mengunggah batch tersebut, dan menandai pesanan dengan id batch:

```typescript
@@filename(invoices/invoice-export.job.step-1)
import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Cron } from '@nestjs/schedule';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Database } from '../database/drizzle.js';
import { orders } from '../database/schema.js';
import { AccountingClient } from './accounting.client.js';

@Injectable()
export class InvoiceExportJob {
  private readonly logger = new Logger(InvoiceExportJob.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly accountingClient: AccountingClient,
  ) {}

  @Cron(process.env.INVOICE_EXPORT_CRON ?? '0 2 * * *', { name: 'invoice-export', timeZone: 'Europe/Warsaw' })
  async exportInvoices() {
    // Every placed order without an invoice, not "yesterday's orders": a night
    // the export didn't run is caught up the next night.
    const pending = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.status, 'placed'), isNull(orders.invoicedAt)))
      .orderBy(orders.placedAt);
    if (pending.length === 0) {
      return;
    }

    const batch = await this.accountingClient.uploadInvoices(
      pending.map((order) => ({
        orderId: order.id,
        userId: order.userId,
        total: order.total,
        placedAt: order.placedAt.toISOString(),
      })),
    );
    await this.db
      .update(orders)
      .set({ invoicedAt: new Date(), invoiceBatch: batch.batchId })
      .where(inArray(orders.id, pending.map((order) => order.id)));
    this.logger.log(`Exported ${pending.length} invoices in batch ${batch.batchId}`);
  }
}
```

Sistem akuntansi mencatat setiap batch yang diterimanya, sehingga batch yang diunggah dua kali akan tercatat dua kali. Rekonsiliasi meminta penghitungan dari gudang dan menuliskannya:

```typescript
@@filename(inventory/stock-reconciliation.job.step-1)
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { StockRepository } from './stock.repository.step-1.js';
import { WarehouseClient } from './warehouse.client.js';

@Injectable()
export class StockReconciliationJob {
  private readonly logger = new Logger(StockReconciliationJob.name);

  constructor(
    private readonly warehouseClient: WarehouseClient,
    private readonly stockRepository: StockRepository,
  ) {}

  @Cron(process.env.STOCK_RECONCILIATION_CRON ?? CronExpression.EVERY_5_MINUTES, { name: 'stock-reconciliation' })
  async reconcileStock() {
    const counts = await this.warehouseClient.stockCounts();
    const written = await this.stockRepository.writeStock(counts);
    this.logger.log(`Reconciled stock for ${written} products`);
  }
}
```

Ekspresi cron berasal dari environment, dengan jadwal sebenarnya sebagai nilai bawaan, sehingga pengujian dan bagian [Coba langsung](/reliability/locks#coba-sekarang) dapat mempercepat atau mematikannya. `AccountingClient` dan `WarehouseClient` menggantikan dua sistem eksternal tersebut; masing-masing menghitung apa yang diminta untuk dilakukannya. Database yang digunakan adalah milik aplikasi, didaftarkan dengan `DrizzleModule` di `app.module.ts` dan diinjeksi dengan `@InjectDrizzle()`.

> info **Petunjuk** Tutorial ini membaca `process.env` secara langsung agar tetap ringkas. Dalam sebuah aplikasi, muat environment melalui [`@nestjs/config`](/application/configuration) dengan validation schema, sehingga variabel yang hilang akan menghentikan aplikasi saat startup alih-alih saat request pertama, dan baca nilainya dari `ConfigService`.

Sebelum mengubah apa pun, buktikan masalahnya. Pengujian ini menjalankan tiga instance aplikasi dalam satu proses, pada satu database (PostgreSQL in-process dengan [PGlite](https://pglite.dev), atau server PostgreSQL jika dikonfigurasi), dan memicu jadwal pada masing-masing instance melalui registry milik `@nestjs/schedule` sendiri, seperti yang terjadi pada pukul 02.00:

```typescript
@@filename(test/step-1.duplicate-runs.e2e-spec)
describe.each(targets)('three instances with plain @Cron() jobs, on %s', (_, target) => {
  let database: TestDatabase;
  let accounting: FakeAccounting;
  let warehouse: FakeWarehouse;
  let instances: TestingModule[];
  let logger: CapturingLogger;

  beforeEach(async (context) => {
    if (!target) {
      return context.skip();
    }
    database = await openDatabase(target, 'locks_step_1');
    accounting = new FakeAccounting();
    warehouse = new FakeWarehouse();
    logger = new CapturingLogger();
    instances = [];
    for (let i = 0; i < 3; i++) {
      instances.push(await startInstance({ database, module: StepOneApp, accounting, warehouse, logger }));
    }
  });
  afterEach(async () => {
    for (const app of instances ?? []) {
      await app.close();
    }
    await database?.close();
  });

  /**
   * 02:00: every instance's scheduler fires the job, through @nestjs/schedule's own
   * callback (which doesn't wait for the job to finish).
   */
  const tick = (name: string) =>
    Promise.all(instances.map((app) => app.get(SchedulerRegistry).getCronJob(name).fireOnTick()));

  it('records every invoice three times', async () => {
    await tick('invoice-export');
    await until(() => logger.matching('Exported 3 invoices').length === 3);
    const orders = ['ord_1001', 'ord_1002', 'ord_1004'];
    expect(booked(accounting)).toEqual([orders, orders, orders]);
    // The orders point at whichever batch wrote last; the accounting system has all three.
    const rows = await database.query<{ invoice_batch: string }>(
      "SELECT DISTINCT invoice_batch FROM orders WHERE status = 'placed'",
    );
    expect(rows).toHaveLength(1);
  });

  it('asks the warehouse for three full counts every five minutes', async () => {
    await tick('stock-reconciliation');
    await until(() => logger.matching('Reconciled stock').length === 3);
    expect(warehouse.counts).toBe(3);
  });
});
```

Tiga batch, masing-masing dengan tiga pesanan yang sama, dan tiga penghitungan penuh. Tabel `orders` terlihat baik-baik saja setelahnya, setiap pesanan memiliki id batch, itulah sebabnya masalah ini tidak disadari sampai tim akuntansi menghubungi.

#### Simpan lock di database Anda

`@nestjs/locks` langsung berfungsi begitu Anda mengimpor `LocksModule`, menggunakan store in-memory. Store tersebut hanya membatasi pemanggil dalam satu proses saja: tiga instance akan memiliki store masing-masing, ketiganya akan mengambil "lock tersebut", dan tidak ada yang berubah. Lock membutuhkan store yang digunakan bersama oleh setiap instance, dan package ini tidak menyertakannya. Package ini mendefinisikan kontraknya, yaitu interface `LockStore`, dan Anda mengimplementasikannya di dalam provider aplikasi Anda menggunakan database yang sudah ada.

Bagian ini menampilkan store tersebut dua kali: pertama dengan Drizzle pada PostgreSQL, yang didaftarkan melalui [`@nestjs/drizzle`](/data/drizzle) dengan driver `pg`, yang merupakan alur utama tutorial ini, dan kemudian, di bawah bagian "Dengan TypeORM" pada akhir bagian ini, store yang sama untuk aplikasi yang ORM-nya adalah TypeORM. Pilih salah satu dari keduanya, atau simpan lock di Redis dengan [store pada Redis](/reliability/locks#store-di-redis). Dengan Drizzle, sebuah lock adalah satu baris per key:

```typescript
@@filename(database/schema)
// The locks, read and written by DrizzleLockStore: one row per lock key.

export const locks = pgTable('locks', {
  key: text('key').primaryKey(),
  /** The holder's id; null once released. */
  owner: text('owner'),
  fencingToken: bigint('fencing_token', { mode: 'number' }).notNull(),
  /** On the database's clock: every instance agrees on it. */
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

/** Fencing tokens for every key: a sequence never goes back, so they only grow. */
export const locksFencingTokenSeq = pgSequence('locks_fencing_token_seq');
```

drizzle-kit membuat migrasinya:

```bash
$ npx drizzle-kit generate --name=locks
$ npx drizzle-kit migrate
```

```sql
@@filename(drizzle/0002_locks.sql)
CREATE SEQUENCE "public"."locks_fencing_token_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "locks" (
	"key" text PRIMARY KEY NOT NULL,
	"owner" text,
	"fencing_token" bigint NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
```

Kontrak tersebut memiliki tiga method, dan masing-masing menerima key lock dan sebuah `owner` terlebih dahulu: sebuah id acak yang dibuat oleh package untuk setiap akuisisi. Durasi diberikan dalam milidetik bulat.

- `acquire(key, owner, ttl)` mengambil key jika tidak ada lock aktif yang memegangnya, dan mengembalikan fencing token milik lock tersebut, atau melaporkan bahwa key sudah diambil. Proses ini harus atomik: dari berapa pun jumlah pemanggil yang bersamaan, tepat satu yang boleh menang.
- `renew(key, owner, ttl)` adalah heartbeat. Method ini memindahkan waktu kedaluwarsa ke `ttl` dari sekarang, jika `owner` masih memegang lock aktif pada key tersebut. Package memanggilnya setiap `ttl / 3` selama lock masih dipegang.
- `release(key, owner)` mengembalikan lock, jika `owner` masih memegangnya.

"Jika `owner` masih memegangnya" harus diperiksa dalam pernyataan yang sama dengan penulisan: jika diperiksa dalam pembacaan terpisah terlebih dahulu, pengambilalihan dapat menyelinap di antaranya. Selain itu, store mengukur `ttl` menggunakan jamnya sendiri, sehingga setiap instance sepakat mengenai kapan sebuah lock kedaluwarsa apa pun yang ditunjukkan oleh jam masing-masing. Dengan Drizzle, itu berupa satu insert bersyarat dan dua update bersyarat:

```typescript
@@filename(database/drizzle-lock.store)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { LocksStorage, type LockAcquireResult, type LockStore } from '@nestjs/locks';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { Database } from './drizzle.js';
import { locks } from './schema.js';

/** `ttl` from now, on the database's clock. */
const expiresIn = (ttl: number) => sql`clock_timestamp() + ${ttl} * interval '1 millisecond'`;

/** The lock on `key`, if `owner` still holds it: the compare-and-set of renew() and release(). */
const heldBy = (key: string, owner: string) =>
  and(eq(locks.key, key), eq(locks.owner, owner), gt(locks.expiresAt, sql`clock_timestamp()`));

@Injectable()
export class DrizzleLockStore implements LockStore {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    storage: LocksStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(key: string, owner: string, ttl: number): Promise<LockAcquireResult> {
    // One statement: insert the lock, or take over a released or expired one. Of any number
    // of concurrent callers, one inserts or updates the row; the others find it held.
    const [row] = await this.db
      .insert(locks)
      .values({ key, owner, fencingToken: sql`nextval('locks_fencing_token_seq')`, expiresAt: expiresIn(ttl) })
      .onConflictDoUpdate({
        target: locks.key,
        // nextval() here runs after the row is locked: a later holder always gets a
        // greater token than the one before it. The row's own token is the floor, so a
        // sequence that went back (a restore, a failover) can't hand a key an old token.
        set: {
          owner,
          fencingToken: sql`greatest(nextval('locks_fencing_token_seq'), ${locks.fencingToken} + 1)`,
          expiresAt: expiresIn(ttl),
        },
        setWhere: sql`${locks.owner} is null or ${locks.expiresAt} <= clock_timestamp()`,
      })
      .returning({ fencingToken: locks.fencingToken });
    return row ? { acquired: true, fencingToken: row.fencingToken } : { acquired: false };
  }

  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    const rows = await this.db
      .update(locks)
      .set({ expiresAt: expiresIn(ttl) })
      .where(heldBy(key, owner))
      .returning({ key: locks.key });
    return rows.length === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    // Keep the row, so the next acquire() always takes the update path above, whose token is
    // drawn after the row is locked.
    const rows = await this.db
      .update(locks)
      .set({ owner: null })
      .where(heldBy(key, owner))
      .returning({ key: locks.key });
    return rows.length === 1;
  }
}
```

Beberapa hal mengenai store ini:

- **`acquire()` adalah satu pernyataan.** Perintah insert memenangkan key yang belum memiliki baris; `ON CONFLICT DO UPDATE` dengan klausa `WHERE`-nya mengambil alih baris yang sudah dilepas atau kedaluwarsa, dan PostgreSQL memeriksa ulang klausa `WHERE` tersebut terhadap baris setelah menguncinya. Dari banyak pemanggil yang berlomba memperebutkan key yang sama, satu akan mendapatkan baris kembali dan sisanya tidak mendapatkan apa pun. Sebuah `SELECT` yang diikuti oleh `INSERT` akan membiarkan beberapa dari mereka masuk.
- **Fencing token berasal dari sebuah sequence**, diambil di dalam pernyataan setelah baris dikunci. Sebuah sequence tidak pernah mundur, sehingga setiap akuisisi sebuah key mendapatkan token yang lebih besar dari sebelumnya, melintasi pelepasan maupun kedaluwarsa. Nilainya memiliki celah karena pemanggil yang kalah lomba tetap mengonsumsi satu nilai; hal itu tidak menjadi masalah. Fungsi `greatest()` menjadikan token milik baris itu sendiri sebagai batas bawah bagi token berikutnya: jika sequence suatu saat mundur (misalnya pemulihan dari cadangan atau failover ke replika yang tertinggal), sebuah key tetap tidak bisa mendapatkan token yang pernah dimilikinya sebelumnya. Bagian [Fence the writes](/reliability/locks#batasi-penulisan-dengan-fencing) menjelaskan kegunaan token tersebut.
- **`release()` mempertahankan baris** dan mengosongkan pemiliknya, sehingga akuisisi berikutnya selalu mengambil jalur update. Dengan delete, sebuah insert yang mengambil tokennya lebih awal dapat memenangkan key setelah pemegang berikutnya sudah melepasnya, lalu memberikan token yang lebih kecil.
- **`clock_timestamp()`**, bukan `now()`: `now()` adalah waktu mulainya transaction, yaitu hal yang tidak boleh menjadi penentu kedaluwarsa sebuah lock.
- Mengapa menggunakan tabel dan bukan `pg_advisory_lock()`: advisory lock terikat pada sebuah sesi, sehingga pemegangnya harus menahan satu koneksi tetap keluar dari pool selama seluruh bagian kritis, akan kehilangan lock tanpa menyadarinya ketika koneksi tersebut terputus, tidak dapat memperpanjangnya, dan tidak memiliki masa kedaluwarsa bagi pemegang yang terjeda maupun fencing token. Sebuah baris memiliki semua itu, melalui pool mana pun.

Package ini menyertakan kontrak tersebut sebagai rangkaian pengujian, sehingga Anda dapat membuktikan store tersebut sebelum mengandalkannya. `lockStoreContract()` mengembalikan kasus uji untuk test runner mana pun, dan `concurrent: true` menambahkan pengujian persaingan (race):

```typescript
@@filename(test/step-2.drizzle-lock-store.e2e-spec)
describe('DrizzleLockStore on PGlite, the LockStore contract', () => {
  const client = new PGlite();
  const db = drizzlePglite({ client }) as unknown as Database;
  beforeAll(() => migratePglite(db as never, { migrationsFolder }));
  afterAll(() => client.close());

  // The concurrency cases run too; with one connection, PGlite runs them one statement at a time.
  const cases = lockStoreContract(() => new DrizzleLockStore(db, new LocksStorage()), { concurrent: true });
  for (const c of cases) {
    it(c.name, c.run);
  }
});
```

Contoh tersebut menjalankan rangkaian pengujian yang sama terhadap server PostgreSQL dengan pool berisi 20 koneksi dan 32 pemanggil yang berlomba, di mana pernyataan-pernyataan tersebut benar-benar tumpang tindih. Jalankan seperti itu di CI, pada versi PostgreSQL yang Anda gunakan di produksi.

Sekarang daftarkan module dan store tersebut, di samping `DrizzleModule` milik aplikasi. Store tersebut adalah provider biasa; constructor-nya yang mendaftarkannya, sehingga tidak ada yang perlu dikonfigurasi:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { LocksModule } from '@nestjs/locks';
import { ScheduleModule } from '@nestjs/schedule';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DrizzleLockStore } from './database/drizzle-lock.store.js';
import * as schema from './database/schema.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { InvoicesModule } from './invoices/invoices.module.js';

@Module({
  imports: [
    // A pg pool on DATABASE_URL, closed in onApplicationShutdown(), after running jobs
    // finished and handed their locks back. The jobs and the store inject it with @InjectDrizzle().
    DrizzleModule.forRootAsync({
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL!, schema }),
    }),
    ScheduleModule.forRoot(),
    LocksModule.forRoot(),
    InvoicesModule,
    InventoryModule,
  ],
  providers: [DrizzleLockStore],
})
export class AppModule {}
```

`LocksModule.forRoot()` menerima `ttl` (nilai bawaannya adalah `'30s'`: berapa lama lock bertahan tanpa perpanjangan, sehingga menentukan seberapa cepat instance lain mengambil alih setelah terjadi crash), `storeTimeout` (nilai bawaannya adalah `'10s'`: berapa lama menunggu setiap panggilan store sebelum gagal, sehingga store yang berhenti merespons tidak dapat membuat job, request, atau shutdown menggantung), `clock` untuk pengujian, dan `allowInMemoryStorage`. `forRootAsync()` menerima opsi yang sama dari sebuah factory. Module ini bersifat global, sehingga `Locks`, `LocksContext`, dan `LocksStorage` tersedia di mana saja. Saat melakukan inisialisasi, module ini mencatat store yang digunakan:

```bash
[Nest] 1270  - 09/24/2026, 9:44:02 AM     LOG [LocksModule] LocksStorage: DrizzleLockStore
```

Tanpa ada yang didaftarkan, baris log tersebut menyebutkan `InMemoryLockStore` dan artinya. Dengan `NODE_ENV=production` dan tanpa ada yang didaftarkan, aplikasi tidak akan dijalankan, karena di memori setiap instance akan mengambil lock yang sama dan menjalankan job yang sama:

```bash
Error: LocksStorage: no LockStore is registered, and NODE_ENV is "production": in memory, a lock only excludes callers in this process, so every instance of the app would take the same lock and run the same job. Implement LockStore in a provider that injects LocksStorage and calls `storage.registerSource(this)` in its constructor, or set `allowInMemoryStorage: true` in the LocksModule options to run in memory anyway (one instance).
```

**Dengan TypeORM.** Store yang sama untuk aplikasi yang ORM-nya adalah TypeORM, pada tabel dan sequence yang sama. Drizzle tetap menjadi alur utama tutorial ini: gunakan store ini sebagai pengganti yang di atas, bukan berdampingan dengannya. Tabel tersebut adalah sebuah entity, dan setiap kolom menyatakan tipenya, sehingga TypeORM CLI, yang memuatnya tanpa metadata decorator, melihat schema yang sama dengan aplikasi:

```typescript
@@filename(typeorm/lock.entity)
import { Column, Entity, PrimaryColumn } from 'typeorm';

// The locks table, read and written by TypeOrmLockStore: the same table as the Drizzle
// schema in src/database/schema.ts. Every column states its type, so the entity loads the
// same with or without emitted decorator metadata (the TypeORM CLI runs it through tsx,
// which emits none).

@Entity('locks')
export class LockEntity {
  @PrimaryColumn({ type: 'text' })
  key: string;

  /** The holder's id; null once released. */
  @Column({ type: 'text', nullable: true })
  owner: string | null;

  /** Drawn from locks_fencing_token_seq, which the migration creates. `pg` returns a bigint as a string. */
  @Column({ type: 'bigint', name: 'fencing_token' })
  fencingToken: string;

  /** On the database's clock: every instance agrees on it. */
  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;
}
```

TypeORM CLI dan `TypeOrmModule` berbagi satu set opsi, di dalam sebuah file data source:

```typescript
@@filename(typeorm/data-source)
import { DataSource, type DataSourceOptions } from 'typeorm';
import { LockEntity } from './lock.entity.js';
import { Locks1790321710846 } from './migrations/1790321710846-Locks.js';

/** What the application's TypeOrmModule and the TypeORM CLI share. */
export const dataSourceOptions = {
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [LockEntity],
  migrations: [Locks1790321710846],
} satisfies DataSourceOptions;

// The TypeORM CLI's data source: `migration:generate` compares the entities with this database.
export default new DataSource(dataSourceOptions);
```

Buat migrasi dari entity tersebut, terhadap database yang migrasi sebelumnya sudah diterapkan. CLI memerlukan TypeScript loader untuk file data source; contoh ini menggunakan `tsx`:

```bash
$ npx tsx ./node_modules/typeorm/cli.js migration:generate src/typeorm/migrations/Locks -d src/typeorm/data-source.ts --pretty
Migration /store/src/typeorm/migrations/1790321710846-Locks.ts has been generated successfully.
```

TypeORM tidak memiliki entity untuk sequence, sehingga migration yang ditulisnya hanya membuat tabel saja. Tambahkan sequence ke dalamnya sendiri, sebelum tabel, dan hapus di dalam `down()`:

```typescript
@@filename(typeorm/migrations/1790321710846-Locks)
import { MigrationInterface, QueryRunner } from "typeorm";

export class Locks1790321710846 implements MigrationInterface {
    name = 'Locks1790321710846'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Added by hand: TypeORM has no entity for a sequence, so the CLI doesn't generate it.
        await queryRunner.query(`
            CREATE SEQUENCE "locks_fencing_token_seq"
        `);
        await queryRunner.query(`
            CREATE TABLE "locks" (
                "key" text NOT NULL,
                "owner" text,
                "fencing_token" bigint NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_c6e1e10d298aec42ba087dd57e5" PRIMARY KEY ("key")
            )
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            DROP TABLE "locks"
        `);
        await queryRunner.query(`
            DROP SEQUENCE "locks_fencing_token_seq"
        `);
    }

}
```

`migrations` pada data source mencantumkannya. Terapkan migration tersebut, lalu periksa apakah entity dan database sudah sesuai. Pemeriksaan ini tidak membandingkan sequence, sehingga sequence yang Anda tambahkan tidak dihitung sebagai perubahan:

```bash
$ npx tsx ./node_modules/typeorm/cli.js migration:run -d src/typeorm/data-source.ts
$ npx tsx ./node_modules/typeorm/cli.js migration:generate src/typeorm/migrations/Check -d src/typeorm/data-source.ts --check
No changes in database schema were found
```

Sekarang buat store-nya, dengan aturan yang sama seperti pada Drizzle:

```typescript
@@filename(typeorm/typeorm-lock.store)
import { Injectable } from '@nestjs/common';
import { LocksStorage, type LockAcquireResult, type LockStore } from '@nestjs/locks';
import { DataSource } from 'typeorm';
import { LockEntity } from './lock.entity.js';

/** `ttl` from now, on the database's clock. */
const EXPIRES_IN = "clock_timestamp() + :ttl * interval '1 millisecond'";

/** The lock on `key`, if `owner` still holds it: the compare-and-set of renew() and release(). */
const HELD_BY = 'key = :key AND owner = :owner AND expires_at > clock_timestamp()';

@Injectable()
export class TypeOrmLockStore implements LockStore {
  constructor(
    private readonly dataSource: DataSource,
    storage: LocksStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(key: string, owner: string, ttl: number): Promise<LockAcquireResult> {
    // One statement: insert the lock, or take over a released or expired one. It is SQL
    // because the takeover draws its token from the locked row, which orUpdate() can't
    // express: it sets each column from EXCLUDED, whose nextval() ran before the row lock.
    const rows: { fencing_token: string }[] = await this.dataSource.query(
      `INSERT INTO locks (key, owner, fencing_token, expires_at)
       VALUES ($1, $2, nextval('locks_fencing_token_seq'), clock_timestamp() + $3 * interval '1 millisecond')
       ON CONFLICT (key) DO UPDATE SET
         owner = EXCLUDED.owner,
         fencing_token = greatest(nextval('locks_fencing_token_seq'), locks.fencing_token + 1),
         expires_at = clock_timestamp() + $3 * interval '1 millisecond'
       WHERE locks.owner IS NULL OR locks.expires_at <= clock_timestamp()
       RETURNING fencing_token`,
      [key, owner, ttl],
    );
    const [row] = rows;
    // `pg` returns a bigint as a string; the package takes the token as a number.
    return row ? { acquired: true, fencingToken: Number(row.fencing_token) } : { acquired: false };
  }

  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    const { affected } = await this.dataSource
      .createQueryBuilder()
      .update(LockEntity)
      .set({ expiresAt: () => EXPIRES_IN })
      .where(HELD_BY, { key, owner, ttl })
      .execute();
    return affected === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    // Keep the row, so the next acquire() always takes the update path above, whose token is
    // drawn after the row is locked.
    const { affected } = await this.dataSource
      .createQueryBuilder()
      .update(LockEntity)
      .set({ owner: null })
      .where(HELD_BY, { key, owner })
      .execute();
    return affected === 1;
  }
}
```

- **`acquire()` adalah satu-satunya statement yang ditulis sebagai SQL**, melalui `dataSource.query()`. `orUpdate()` pada insert query builder menulis `ON CONFLICT DO UPDATE`, dengan `WHERE` di dalam opsi `overwriteCondition`, tetapi mengisi setiap kolom dari `EXCLUDED`: token yang dihasilkan akan menjadi token yang diambil saat insert sebelum baris dikunci, yang mungkin sudah terlewati oleh pemegang key berikutnya. SQL ini mengambilnya di dalam `SET`, setelah baris dikunci, seperti yang dilakukan store Drizzle.
- **`renew()` dan `release()`** menggunakan update query builder dengan owner dan waktu kedaluwarsa di dalam `WHERE`, lalu membaca `affected`. Jangan pernah gunakan `save()`, dan jangan jalankan `findOneBy()` terlebih dahulu: operasi baca sebelum tulis memungkinkan pengambilalihan menyelinap di antaranya.
- **Token dikonversi dengan `Number()`.** `pg` mengembalikan kolom `bigint` sebagai string, dan package ini menolak token berupa string.
- **Gunakan** sebagai pengganti store Drizzle: `TypeOrmModule.forRoot(dataSourceOptions)` di `AppModule`, dan `TypeOrmLockStore` di dalam provider-nya alih-alih `DrizzleLockStore`. Store ini menginjeksi `DataSource` yang disediakan `TypeOrmModule`, dan baris log startup akan menyebut `TypeOrmLockStore`.

Rangkaian pengujian kontrak berjalan di atasnya tanpa perubahan, termasuk kasus konkurensi. TypeORM terhubung melalui `pg`, sehingga rangkaian pengujian ini memerlukan server PostgreSQL dan akan dilewati tanpanya. Tiga kasus tambahan memeriksa bahwa token sebuah key terus meningkat setelah sequence mundur, bahwa entity dan migration sesuai (apa yang diperiksa oleh `migration:generate --check`), dan bahwa store mendaftarkan dirinya sendiri saat disediakan di dalam module:

```typescript
@@filename(test/typeorm-lock.store.e2e-spec)
/**
 * TypeOrmLockStore against the package's contract suite (`@nestjs/locks/testing`), on
 * PostgreSQL (the server in SQL_TEST_PG_URL, else a throwaway local cluster; see
 * test-support/postgres.ts), with the migration the TypeORM CLI generated. A pool, so the
 * concurrency cases race for real. Skipped, with the reason, without a server.
 */
import { Logger } from '@nestjs/common';
import { LocksModule, LocksStorage } from '@nestjs/locks';
import { lockStoreContract } from '@nestjs/locks/testing';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { startPostgres } from '../../../test-support/postgres.js';
import { dataSourceOptions } from '../src/typeorm/data-source.js';
import { TypeOrmLockStore } from '../src/typeorm/typeorm-lock.store.js';

const { postgres, reason } = await startPostgres();
afterAll(() => postgres?.stop());

describe.skipIf(!postgres)(`TypeOrmLockStore on PostgreSQL${postgres ? '' : ` (skipped: ${reason})`}`, () => {
  let dataSource: DataSource;
  let url: string;

  beforeAll(async () => {
    url = await postgres!.createDatabase('locks_typeorm_store');
    dataSource = await new DataSource({ ...dataSourceOptions, url, poolSize: 20 }).initialize();
    await dataSource.runMigrations();
  });
  afterAll(() => dataSource?.destroy());

  describe('the LockStore contract', () => {
    // The expiry cases wait in real time: the store reads the database's clock.
    const cases = lockStoreContract(() => new TypeOrmLockStore(dataSource, new LocksStorage()), { concurrent: { callers: 32 } });
    for (const c of cases) {
      it(c.name, c.run);
    }
  });

  it("keeps a key's tokens growing after the sequence went back (a restore, a failover to a lagging replica)", async () => {
    const store = new TypeOrmLockStore(dataSource, new LocksStorage());
    const key = `reset-${Date.now()}`;
    await dataSource.query("SELECT setval('locks_fencing_token_seq', 1000)");
    const before = await store.acquire(key, 'a', 5_000);
    expect(before.acquired).toBe(true);
    expect(await store.release(key, 'a')).toBe(true);
    await dataSource.query('ALTER SEQUENCE locks_fencing_token_seq RESTART WITH 1');
    const after = await store.acquire(key, 'b', 5_000);
    expect(after.acquired).toBe(true);
    expect((after as { fencingToken: number }).fencingToken).toBeGreaterThan((before as { fencingToken: number }).fencingToken);
  });

  it('has a migration that matches the entity (what `migration:generate --check` checks)', async () => {
    const { upQueries } = await dataSource.driver.createSchemaBuilder().log();
    expect(upQueries.map((query) => query.query)).toEqual([]);
  });

  it('registers itself when provided in a module', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const app = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot({ ...dataSourceOptions, url }), LocksModule.forRoot()],
      providers: [TypeOrmLockStore],
    }).compile();
    await app.init();
    try {
      expect(app.get(LocksStorage).source).toBe(app.get(TypeOrmLockStore));
      expect(log).toHaveBeenCalledWith('LocksStorage: TypeOrmLockStore');
    } finally {
      log.mockRestore();
      await app.close();
    }
  });
});
```

> info **Petunjuk** Menggunakan Prisma? [Kontrak store](/reliability/locks#kontrak-store), setelah tutorial ini, mencantumkan hal yang harus dijamin oleh store dan cara Prisma mengekspresikan method atomik. Uji store Anda dengan kasus-kasus yang sama.

#### Jalankan setiap job pada satu instance

Tambahkan `@OnOneInstance()` ke kedua job, di samping `@Cron()`:

```typescript
@@filename(invoices/invoice-export.job.step-3)
import { OnOneInstance } from '@nestjs/locks';
import { Cron } from '@nestjs/schedule';
```

```typescript
@@filename(invoices/invoice-export.job.step-3)
@Cron(process.env.INVOICE_EXPORT_CRON ?? '0 2 * * *', { name: 'invoice-export', timeZone: 'Europe/Warsaw' })
@OnOneInstance({ key: 'invoices:nightly-export' })
async exportInvoices() {
```

```typescript
@@filename(inventory/stock-reconciliation.job.step-3)
@Cron(process.env.STOCK_RECONCILIATION_CRON ?? CronExpression.EVERY_5_MINUTES, { name: 'stock-reconciliation' })
@OnOneInstance({ key: 'inventory:stock-reconciliation' })
async reconcileStock() {
```

Itulah seluruh perubahannya. Yang dilakukannya:

- **Instance pertama yang scheduler-nya memicu job akan mengambil lease job tersebut**, yaitu lock yang dinamai berdasarkan key dengan akhiran `:owner`, dan terus memperpanjangnya setiap `ttl / 3` selama instance tersebut aktif. Instance ini menjalankan tick ini dan setiap tick setelahnya.
- **Pada instance lain, tick dilewati**: pemanggilan selesai tanpa menjalankan method, sebuah baris debug menjelaskan alasannya, dan `LocksEvents.jobSkips$` melaporkannya ([Events](/reliability/locks#event)). Tidak ada yang diantrekan; jadwal job tetap menjadi jadwalnya.
- **Saat owner mati**, ia berhenti memperpanjang, lease kedaluwarsa `ttl` (30 detik) kemudian, dan instance pertama yang tick-nya datang setelah itu mengambil alih job. Saat owner melakukan shutdown secara bersih, ia menyelesaikan proses yang sedang berjalan, mengembalikan lease, dan tick berikutnya di mana saja akan mengambilnya.
- **Decorator membungkus method.** `@nestjs/schedule` tidak di-patch, dan tidak tahu bahwa decorator tersebut ada: explorer-nya menemukan metadata `@Cron()` pada wrapper, dalam urutan decorator mana pun, lalu memanggil wrapper yang menanyakan kepada `LocksModule` apakah pemanggilan ini boleh dijalankan. Job `@Interval()` dan `@Timeout()` bekerja dengan cara yang sama, begitu juga saat Anda memanggil method secara langsung.
- **Key** secara default adalah `ClassName.methodName`. Tetapkan secara eksplisit pada job yang tidak boleh pernah berjalan dua kali: perubahan nama class atau method akan mengubah nilai default, dan selama rolling deploy instance lama dan baru masing-masing akan menjalankan job sekali. Dua job dengan key default yang sama akan gagal saat startup, begitu juga job yang key-nya sama dengan lease job lain (`<key>:owner`) atau key pemilihan (election): keduanya akan saling mengecualikan secara diam-diam.

Kepemilikan dibuat melekat (sticky) secara sengaja. Persaingan di setiap tick memang lebih sederhana, tetapi satu tick bukanlah satu titik waktu yang persis: jam antar instance berbeda puluhan milidetik, sehingga lock per tick harus hidup lebih lama dari durasi proses sebesar selisih jam tersebut, dan job yang cepat akan memerlukan catatan "dijalankan pada" untuk mencegah instance yang tertinggal menjalankan tick lagi. Lease yang dipegang di antara tick tidak memiliki semua masalah itu, dengan konsekuensi satu instance menjalankan semua tick dari sebuah job, yang jarang menjadi masalah bagi job terjadwal.

Bagaimana dengan tick yang tidak dijalankan siapa pun? Saat owner sedang mati, tick hingga durasi `ttl` akan dilewati, dan ekspor malam hari bisa jatuh pada tiga puluh detik tersebut. **Tick yang terlewat tidak dikejar**: tidak ada yang mencatat kapan terakhir kali sebuah job berjalan. Tulis job yang memproses semua yang sudah jatuh tempo alih-alih hanya "yang kemarin". Ekspor mengambil setiap pesanan tanpa faktur, sehingga malam saat tidak berjalan akan terkejar pada malam berikutnya; rekonsiliasi menulis jumlah stok terkini, sehingga tick yang terlewat hanya menyebabkan keterlambatan data lima menit. Job yang setiap tick-nya melakukan sesuatu yang berbeda menyimpan catatan tersebut di tabelnya sendiri.

Pengujian dari [Lihat masalahnya](/reliability/locks#lihat-masalahnya), dengan job dan store baru, kini mencatat setiap faktur sekali saja, dan pengujian yang menghentikan sebuah instance dari memperpanjang (jamnya berhenti, seolah-olah prosesnya mati) menunjukkan serah terima kepemilikan:

```typescript
@@filename(test/step-3.one-instance.e2e-spec)
it('records every invoice once, and counts the stock once per tick', async () => {
  const apps = [await start(), await start(), await start()];
  await tick(apps, 'export');
  expect(booked(accounting)).toEqual([['ord_1001', 'ord_1002', 'ord_1004']]);
  await tick(apps, 'reconcile');
  await tick(apps, 'reconcile');
  expect(warehouse.counts).toBe(2);
  expect(logger.matching(/runs on this instance \(lease "inventory:stock-reconciliation:owner"/)).toHaveLength(1);
  expect(logger.matching('Skipped StockReconciliationJob.reconcileStock: it runs on another instance')).toHaveLength(4);
});
```

```typescript
@@filename(test/step-3.one-instance.e2e-spec)
it('moves the job to another instance when its owner dies, after ttl', async () => {
  // A's clock stands still: it stops renewing, as if its process died.
  const crashed = await start({ clock: new ManualLockClock(), ttl: '1s' });
  const survivor = await start({ ttl: '1s' });
  await tick([crashed, survivor], 'export');
  expect(booked(accounting)).toHaveLength(1);

  await database.query("INSERT INTO orders (id, user_id, items, total, status, placed_at) VALUES ('ord_1005', 'usr_dave', '[]', 999, 'placed', now())");
  expect(await survivor.get(InvoiceExportJob).exportInvoices()).toBeUndefined(); // the lease is still A's
  await sleep(1_200); // the database's clock passes A's lease
  await survivor.get(InvoiceExportJob).exportInvoices();
  expect(booked(accounting)).toEqual([['ord_1001', 'ord_1002', 'ord_1004'], ['ord_1005']]);
});
```

`ManualLockClock` adalah jam bawaan package ini untuk pengujian: ia hanya bergerak saat diperintahkan. Instance yang menggunakannya tidak pernah memperpanjang, sehingga database, dengan jamnya sendiri, mengkedaluwarsakan lock instance tersebut setelah `ttl`.

#### Jangan biarkan eksekusi panjang saling tumpang tindih

`@OnOneInstance()` menempatkan rekonsiliasi pada satu instance. Hal itu tidak menghentikan instance tersebut memulai penghitungan berikutnya sementara yang sebelumnya masih berjalan, begitu juga `@Cron()` biasa. Pada akhir bulan penghitungan memakan waktu lebih dari lima menit, sehingga gudang menerima penghitungan penuh kedua, lalu ketiga. Tambahkan `@WithoutOverlapping()`:

```typescript
@@filename(inventory/stock-reconciliation.job.step-4)
@Cron(process.env.STOCK_RECONCILIATION_CRON ?? CronExpression.EVERY_5_MINUTES, { name: 'stock-reconciliation' })
@OnOneInstance({ key: 'inventory:stock-reconciliation' })
@WithoutOverlapping()
async reconcileStock() {
```

Sebuah eksekusi kini mengambil lock kedua, dinamai berdasarkan key yang sama (kedua decorator pada satu method berbagi key tersebut), memegangnya sepanjang eksekusi sambil memperpanjangnya, dan melepaskannya saat eksekusi berakhir. Tick yang mendapati lock sedang dipegang akan dilewati, baik di instance ini maupun instance lain: tick selama penghitungan panjang dibuang, dan tick pertama setelahnya akan berjalan. Jika eksekusi mengalami crash, lock kedaluwarsa setelah `ttl` dan tick berikutnya akan berjalan. `@WithoutOverlapping()` sendiri, tanpa `@OnOneInstance()`, berarti "instance mana saja, satu eksekusi dalam satu waktu".

Pengujian menjalankan dua instance pada satu `ManualLockClock`, menahan sebuah penghitungan tetap terbuka, dan memajukan jam melewati tiga tick:

```typescript
@@filename(test/step-4.without-overlapping.e2e-spec)
it('with @WithoutOverlapping(), every tick during the run is skipped, then the next one runs', async () => {
  const [owner, other] = [await start(StepFourJob), await start(StepFourJob)];
  const slow = warehouse.pauseNext();
  const first = owner!.reconcileStock();
  await until(() => warehouse.counts === 1);
  for (let tick = 0; tick < 3; tick++) {
    await clock.advance('5m'); // the run goes on, its locks renewed
    await Promise.all([owner!.reconcileStock(), other!.reconcileStock()]);
  }
  expect(warehouse.counts).toBe(1);
  expect(logger.matching('Skipped StockReconciliationJob.reconcileStock: a run is still in progress')).toHaveLength(3);
  expect(logger.matching('Skipped StockReconciliationJob.reconcileStock: it runs on another instance')).toHaveLength(3);
  slow.resume();
  await first;
  await clock.advance('5m');
  await Promise.all([owner!.reconcileStock(), other!.reconcileStock()]);
  expect(warehouse.counts).toBe(2);
});
```

`clock.advance('5m')` memicu setiap perpanjangan yang jatuh tempo di sepanjang jalan, secara berurutan, dan menunggu masing-masing mencapai store, sehingga lima belas menit dari eksekusi panjang hanya memakan waktu sekejap, sementara lock eksekusi tetap diperpanjang sepanjang waktu.

#### Batasi penulisan dengan fencing

Lease tidak dapat menghentikan pemegang yang sedang terhenti (paused). Ambil contoh rekonsiliasi pada instance A: ia membaca jumlah stok dari gudang (salmon kibble: 12), lalu A terhenti akibat stop-the-world garbage collection, swap, migrasi VM, atau debugger. Ia berhenti memperpanjang. Tiga puluh detik kemudian database mengkedaluwarsakan lock-nya, dan B mengambil alih job pada tick berikutnya: ia membaca jumlah stok yang lebih baru (tiga kantong telah terjual dan dikirim sejak saat itu: salmon kibble: 9) lalu menuliskannya. Kemudian A terbangun dan menyelesaikan eksekusinya dengan jumlah stok yang ia baca sebelum terhenti. Salmon kibble kembali menjadi 12, dan toko menjual tiga kantong yang sebenarnya tidak dimilikinya.

Signal milik A dibatalkan pada perpanjangan berikutnya saat database menolaknya, tetapi penulisan yang sudah dalam perjalanan tetap masuk. Perhatikan apa yang dijanjikan dan tidak dijanjikan oleh lease. Pemegang menghitung tenggat waktunya sendiri, yaitu `ttl` sejak saat ia mengirim perpanjangan terakhir yang dikonfirmasi store, yang terjadi sebelum store memprosesnya: pemegang yang sedang berjalan akan menyerah paling lambat pada waktu kedaluwarsa store, sehingga signal-nya dibatalkan sebelum instance lain mana pun dapat mengambil key tersebut. Celah hanya ada bagi pemegang yang sedang tidak berjalan (terhenti, diberhentikan, atau event loop-nya terblokir): sejak kedaluwarsa di store hingga ia berjalan kembali, ia masih mengira memegang lock. Yang menghentikan penulisannya adalah **fencing token**: setiap perolehan key mendapatkan token yang lebih besar dari setiap token yang pernah dimiliki key tersebut sebelumnya, dan resource yang ditulis menyimpan token tertinggi yang pernah dilihatnya serta menolak token yang lebih rendah. Token milik A lebih rendah dari milik B, sehingga penulisan terlambat A tidak memperbarui apa pun.

Tabel products mendapatkan satu kolom untuk itu:

```typescript
@@filename(database/schema)
export const products = pgTable('products', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** In cents. */
  price: integer('price').notNull(),
  inStock: integer('in_stock').notNull(),
  /** The fencing token of the stock reconciliation run that last wrote `inStock`. */
  stockFencingToken: bigint('stock_fencing_token', { mode: 'number' }).notNull().default(0),
});
```

```bash
$ npx drizzle-kit generate --name=stock_fencing_token
$ npx drizzle-kit migrate
```

```sql
@@filename(drizzle/0003_stock_fencing_token.sql)
ALTER TABLE "products" ADD COLUMN "stock_fencing_token" bigint DEFAULT 0 NOT NULL;
```

Repository menulis jumlah stok hanya jika tidak ada eksekusi dengan token lebih besar yang telah menulis produk tersebut, dan mencatat token yang digunakannya untuk menulis, dalam statement yang sama:

```typescript
@@filename(inventory/stock.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, lte } from 'drizzle-orm';
import type { Database } from '../database/drizzle.js';
import { products } from '../database/schema.js';
import type { StockCount } from './warehouse.client.js';

@Injectable()
export class StockRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * Writes the counts a reconciliation run read, fenced by the run's token: a product that a
   * newer run (a greater token) already wrote is left alone.
   */
  async writeStock(counts: StockCount[], fencingToken: number): Promise<{ written: number; stale: number }> {
    let written = 0;
    for (const { productId, count } of counts) {
      const rows = await this.db
        .update(products)
        .set({ inStock: count, stockFencingToken: fencingToken })
        .where(and(eq(products.id, productId), lte(products.stockFencingToken, fencingToken)))
        .returning({ id: products.id });
      written += rows.length;
    }
    return { written, stale: counts.length - written };
  }
}
```

Job mendapatkan token dan signal-nya dari `LocksContext`. `@nestjs/schedule` memanggil method tanpa argumen, sehingga context membawanya melalui `AsyncLocalStorage` ke setiap service yang dipanggil job:

```typescript
@@filename(inventory/stock-reconciliation.job)
import { Injectable, Logger } from '@nestjs/common';
import { LocksContext, OnOneInstance, WithoutOverlapping } from '@nestjs/locks';
import { Cron, CronExpression } from '@nestjs/schedule';
import { StockRepository } from './stock.repository.js';
import { WarehouseClient } from './warehouse.client.js';

@Injectable()
export class StockReconciliationJob {
  private readonly logger = new Logger(StockReconciliationJob.name);

  constructor(
    private readonly warehouseClient: WarehouseClient,
    private readonly stockRepository: StockRepository,
    private readonly locksContext: LocksContext,
  ) {}

  @Cron(process.env.STOCK_RECONCILIATION_CRON ?? CronExpression.EVERY_5_MINUTES, { name: 'stock-reconciliation' })
  @OnOneInstance({ key: 'inventory:stock-reconciliation' })
  @WithoutOverlapping()
  async reconcileStock() {
    const { fencingToken, signal } = this.locksContext;
    // Aborts the count if this run loses its lock...
    const counts = await this.warehouseClient.stockCounts({ signal });
    // ...and the token stops a write that slips through anyway.
    const { written, stale } = await this.stockRepository.writeStock(counts, fencingToken!);
    if (stale > 0) {
      this.logger.warn(`Skipped ${stale} stale stock writes: a newer run (token > ${fencingToken}) wrote those products`);
    }
    this.logger.log(`Reconciled stock for ${written} products (fencing token ${fencingToken})`);
  }
}
```

Token ini adalah milik lock eksekusi, selalu baru dan lebih tinggi untuk setiap eksekusi. Signal akan dibatalkan saat lock eksekusi atau lease instance hilang, dan alasannya adalah `LockLostError` yang menjelaskan bagaimana kehilangan tersebut terdeteksi: store menolak perpanjangan, atau `ttl` berlalu tanpa ada perpanjangan yang mencapai store. Teruskan signal tersebut ke apa yang dipanggil job, seperti `fetch`, driver database, atau HTTP client; job yang mengabaikannya akan tetap berjalan, sebagaimana halnya di proses mana pun. Tidak ada yang dihentikan paksa.

Pengujian mereproduksi jeda tersebut terhadap PostgreSQL. Instance A berjalan pada `ManualLockClock`, sehingga berhenti memperpanjang; client gudang menahan penghitungan A tetap terbuka setelah A membacanya; stok di rak berubah; B mengambil alih 1,2 detik kemudian (`ttl` pengujian adalah satu detik) dan menulis salmon kibble: 9. Lalu penghitungan A berlanjut:

```typescript
@@filename(test/step-5.fencing.e2e-spec)
it('without fencing, the paused instance overwrites the fresh count with its stale one', async () => {
  const { stale, resume } = await pauseAWhileBTakesOver(UnfencedJob);
  resume(); // A wakes up and writes what it read before the pause
  expect(await stale).toBeUndefined();
  expect(await kibble()).toBe(12); // three bags the store doesn't have
});

it("with the run's fencing token, the database refuses the stale write", async () => {
  const { stale, resume } = await pauseAWhileBTakesOver(StockReconciliationJob);
  resume(); // A wakes up before it noticed it lost its locks, and writes
  expect(await stale).toBeUndefined();
  expect(await kibble()).toBe(9);
  expect(logger.matching(/WARN Skipped 3 stale stock writes: a newer run \(token > \d+\) wrote those products/)).toHaveLength(1);
  const tokens = await database.query<{ stock_fencing_token: string }>('SELECT DISTINCT stock_fencing_token FROM products');
  expect(tokens).toHaveLength(1); // every product carries B's token
});

it('a run that notices it lost its lock stops at its signal, before writing', async () => {
  const { stale, resume } = await pauseAWhileBTakesOver(StockReconciliationJob);
  await clockA.advance('1s'); // A's clock moves: its next renewal is refused
  expect(await stale).toBeInstanceOf(LockLostError);
  resume();
  expect(await kibble()).toBe(9);
  expect(logger.matching(/WARN Lost the lock "inventory:stock-reconciliation(:owner)?"/).length).toBeGreaterThan(0);
});
```

Dengan job dari bagian sebelumnya, penulisan usang tersebut berhasil masuk dan salmon kibble kembali menjadi 12. Dengan token, database menolaknya, dan job mencatat bahwa ia melewati tiga penulisan usang. Dan eksekusi yang mencapai perpanjangan berikutnya sebelum menulis akan berhenti pada signal tersebut, dengan `LockLostError`, dan tidak menulis apa pun. Package ini mencatat peringatan untuk setiap lock yang hilang dan memancarkan event `lock-lost`, karena lock yang hilang berarti instance lain mungkin berada di critical section yang sama saat ini: hanya token yang memisahkan keduanya.

#### Menjalankan ekspor secara manual

Tim akuntansi terkadang meminta ekspor sebelum pukul 02.00. Sebuah endpoint admin menjalankannya, dan proses tersebut tidak boleh berjalan bersamaan dengan proses terjadwal, di instance mana pun. Proses terjadwal memegang lock yang dinamai berdasarkan kuncinya; endpoint mengambil lock yang sama dengan `Locks.withLock()`, menunggu hingga dua detik untuk proses yang hampir selesai:

```typescript
@@filename(invoices/invoice-exports.controller)
import {
  ConflictException,
  Controller,
  HttpCode,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { LockNotAcquiredError, Locks } from '@nestjs/locks';
import { AdminGuard } from '../admin/admin.guard.js';
import { INVOICE_EXPORT_LOCK, InvoiceExportJob } from './invoice-export.job.js';

@Controller('admin/invoice-exports')
@UseGuards(AdminGuard)
export class InvoiceExportsController {
  constructor(
    private readonly locks: Locks,
    private readonly invoiceExportJob: InvoiceExportJob,
  ) {}

  /** Runs the export now, unless a run (scheduled or not) holds its lock. */
  @Post()
  @HttpCode(200)
  async exportNow() {
    try {
      return await this.locks.withLock(INVOICE_EXPORT_LOCK, () => this.invoiceExportJob.export(), { wait: '2s' });
    } catch (error) {
      if (error instanceof LockNotAcquiredError) {
        if (error.reason === 'shutdown') {
          throw new ServiceUnavailableException('The server is shutting down. Try again.');
        }
        throw new ConflictException('An invoice export is already running. Try again when it has finished.');
      }
      throw error;
    }
  }
}
```

Job mengekspor kunci tersebut sebagai konstanta, juga mendapatkan `@WithoutOverlapping()`, dan memisahkan pekerjaannya dari method terjadwal agar endpoint dapat memanggilnya dan mengembalikan hasilnya:

```typescript
@@filename(invoices/invoice-export.job)
/** The export's lock: held by a run, scheduled or started by hand. */
export const INVOICE_EXPORT_LOCK = 'invoices:nightly-export';

export interface InvoiceExportResult {
  exported: number;
  batchId?: string;
}
```

```typescript
@@filename(invoices/invoice-export.job)
@Cron(process.env.INVOICE_EXPORT_CRON ?? '0 2 * * *', { name: 'invoice-export', timeZone: 'Europe/Warsaw' })
@OnOneInstance({ key: INVOICE_EXPORT_LOCK })
@WithoutOverlapping()
async exportInvoices() {
  await this.export();
}

/** Call it under the INVOICE_EXPORT_LOCK lock. */
async export(): Promise<InvoiceExportResult> {
```

`withLock(key, fn, options)` menjalankan `fn` di bawah lock dan melepaskannya baik saat `fn` berhasil (resolve) maupun melempar error (throw). `wait` adalah berapa lama harus terus mencoba, dengan backoff, sebelum menyerah dengan `LockNotAcquiredError`; nilai defaultnya adalah mencoba satu kali. `acquire(key, options)` melakukan hal yang sama tanpa callback: mengembalikan sebuah `Lock`, atau `null` ketika kunci sudah diambil atau aplikasi sedang dimatikan, dan Anda melepaskannya sendiri, atau dengan `await using`. Sebuah `Lock` memiliki `fencingToken` dan `signal`, dan di dalam `withLock()` begitu pula `LocksContext`, persis seperti di dalam sebuah job.

Keduanya juga menerima `signal` tersendiri, misalnya milik request, yang menghentikan penungguan. Ini juga menghentikan penungguan terhadap store: pemanggilan yang masih menunggu jawaban dari store akan di-reject dengan alasan dari signal tersebut, `fn` tidak berjalan, dan lock yang diberikan store setelah itu dikembalikan ke store. `wait` tidak memotong pemanggilan store yang sudah berjalan; `storeTimeout` milik module yang melakukannya, sehingga sebuah pemanggilan memakan waktu paling lama `wait` ditambah `storeTimeout`. Store yang tidak menjawab dalam waktu `storeTimeout` menggagalkan pemanggilan dengan `LockStoreTimeoutError`.

Baik `LockNotAcquiredError` maupun `LockStoreTimeoutError` tidak membawa status HTTP: perebutan lock (contention) dan store yang macet bukanlah kesalahan pemanggil, sehingga handler yang memutuskannya. `LockNotAcquiredError` juga muncul ketika aplikasi sedang dimatikan, karena sejak saat itu tidak ada lock baru yang diberikan: nilai `reason`-nya adalah `'taken'` atau `'shutdown'`. Di sini lock yang sudah diambil menghasilkan `409`, shutdown menghasilkan `503` yang dapat dijawab oleh instance lain, dan hal lainnya dilempar ulang. Saat ekspor berjalan secara manual, tick terjadwal di instance mana pun mendapati lock sedang dipegang dan melewatinya.

> info **Petunjuk** `AdminGuard` hanyalah placeholder. Lindungi route dengan [otorisasi](/security/authorization) yang sebenarnya dari aplikasi Anda.

#### Store di Redis

Store adalah sebuah kontrak, sehingga dapat berada di mana pun instance Anda sudah saling bertemu. Jika itu adalah Redis, setiap method merupakan satu skrip Lua, yang dijalankan Redis secara atomik:

```typescript
@@filename(redis/redis-lock.store)
import { Inject, Injectable } from '@nestjs/common';
import { LocksStorage, type LockAcquireResult, type LockStore } from '@nestjs/locks';
import { REDIS } from './redis.module.js';

/** The one ioredis method this store needs. */
export interface RedisEval {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
}

// Takes the lock if nobody holds it, expiring on Redis's clock, and draws a fencing token
// from a counter that never goes back. Returns the token, or 0.
const ACQUIRE = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
  return redis.call('INCR', KEYS[2])
end
return 0
`;

// Renews the lock, if it is still ours.
const RENEW = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;

// Deletes the lock, if it is still ours.
const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

/** Where the fencing counter lives; no lock key can be named like it. */
const FENCING_COUNTER = 'locks:fencing-token';

@Injectable()
export class RedisLockStore implements LockStore {
  constructor(
    @Inject(REDIS) private readonly redis: RedisEval,
    storage: LocksStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(key: string, owner: string, ttl: number): Promise<LockAcquireResult> {
    const token = Number(await this.redis.eval(ACQUIRE, 2, this.key(key), FENCING_COUNTER, owner, ttl));
    return token > 0 ? { acquired: true, fencingToken: token } : { acquired: false };
  }

  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    return (await this.redis.eval(RENEW, 1, this.key(key), owner, ttl)) === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    return (await this.redis.eval(RELEASE, 1, this.key(key), owner)) === 1;
  }

  private key(key: string) {
    return `locks:key:${key}`;
  }
}
```

`SET NX PX` mengambil kunci hanya jika sedang kosong, kedaluwarsa berdasarkan waktu Redis dalam milidetik, dan `INCR` dalam skrip yang sama mengambil token dari satu penghitung untuk setiap kunci. Keandalan fencing hanya sekuat daya tahan penghitung tersebut. Penghitung itu tidak pernah kedaluwarsa, dan tidak boleh pernah mundur: berikan persistensi pada Redis (AOF, atau RDB dengan interval pendek) dan `maxmemory-policy noeviction`, karena penghitung yang dimulai ulang dari 1 (restart tanpa persistensi, `FLUSHALL`) akan membagikan token yang sudah dimiliki pemegang lain, dan lock yang dikeluarkan akibat tekanan memori adalah lock yang hilang. Failover ke replika asinkron juga dapat menghilangkan penulisan terakhir: lock yang diambil tepat sebelumnya, yang merupakan kasus pemegang yang terjeda yang ditangani oleh token, tetapi juga kenaikan terakhir penghitung, yang setelahnya pemegang berikutnya mungkin mendapatkan token yang sudah dimiliki pemegang sebelumnya, sehingga token tidak lagi membedakan keduanya. Jika fencing harus tetap berlaku melintasi failover, simpan lock di basis data, yang sequence-nya berada di WAL yang sama dengan baris data, atau replikasikan Redis secara sinkron.

Pada Redis Cluster, `ACQUIRE` gagal dengan error `CROSSSLOT` jika ditulis demikian: cluster menjalankan skrip hanya ketika semua kuncinya di-hash ke slot yang sama, sedangkan kunci lock dan penghitung tidak. Namai keduanya di bawah satu hash tag, `{{ '{' }}locks{{ '}' }}:key:<key>` dan `{{ '{' }}locks{{ '}' }}:fencing-token`: cluster kemudian hanya melakukan hash pada `locks`, sehingga penghitung dan setiap lock berbagi satu slot, pada satu shard. Penghitung dengan nama baru, atau pada cluster baru, dimulai lagi dari 1, yang merupakan pengulangan yang tidak boleh pernah terjadi. Sebelum acquire pertama pada penghitung tersebut, hentikan instance yang menggunakan kunci lama dan atur penghitung baru ke nilai penghitung lama (`SET {{ '{' }}locks{{ '}' }}:fencing-token <value>`), sehingga token berikutnya lebih tinggi daripada token mana pun yang sudah diberikan.

`redis.module` menyediakan client di bawah token `REDIS`; contoh ini menggunakan client minimal dengan signature `eval()` milik ioredis agar bebas dari dependensi, dan di aplikasi Anda client tersebut adalah `new Redis(process.env.REDIS_URL)`:

```typescript
@@filename(redis/redis.module)
import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { RedisClient } from './redis.client.js';

export const REDIS = Symbol('REDIS');

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      // With ioredis: new Redis(process.env.REDIS_URL)
      useFactory: () => new RedisClient(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379'),
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: RedisClient) {}

  // After onModuleDestroy(), where running jobs finish and hand their locks back.
  async onApplicationShutdown() {
    await this.redis.quit();
  }
}
```

Tukar provider di module aplikasi, dan tidak ada hal lain yang berubah:

```typescript
@@filename(app.module.step-7)
@Module({
  imports: [
    DrizzleModule.forRootAsync({
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL!, schema }),
    }),
    RedisModule,
    ScheduleModule.forRoot(),
    LocksModule.forRoot(),
    InvoicesModule,
    InventoryModule,
  ],
  providers: [RedisLockStore],
})
export class AppModule {}
```

Contoh ini menjalankan rangkaian tes kontrak terhadap `redis-server` sungguhan, pada delapan koneksi agar pemanggilan saling tumpang tindih, lalu tiga instance aplikasi di atasnya:

```typescript
@@filename(test/step-7.redis-lock-store.e2e-spec)
describe('the LockStore contract', () => {
  // Several connections, so calls really overlap; expiry is Redis's own clock (real time).
  const pool = Array.from({ length: 8 }, () => new RedisLockStore(connect(), new LocksStorage()));
  let next = 0;
  const cases = lockStoreContract(() => pool[next++ % pool.length]!, { concurrent: true });
  for (const c of cases) {
    it(c.name, c.run);
  }
});
```

Tutup client Redis di `onApplicationShutdown()`, sebagaimana yang dilakukan module tersebut; `@nestjs/drizzle` menutup database pool pada fase yang sama. Nest menjalankan setiap fase shutdown untuk seluruh aplikasi sebelum lanjut ke fase berikutnya: package menyerahkan kembali lease di `onModuleDestroy()` dan melepaskan setiap lock lain yang masih dipegang di `beforeApplicationShutdown()`, sehingga saat `onApplicationShutdown()` milik module mana pun berjalan, tidak ada bagian dari package yang masih membutuhkan koneksi, apa pun urutan impornya. Sebuah tick atau election yang masih menunggu store ketika shutdown dimulai akan berhenti menunggu: tick dilewati, dan lock yang diberikan store setelah itu dikembalikan ke store, sehingga store yang macet tidak menghambat proses deploy.

#### Menahan feed gudang pada satu instance

Gudang mendorong peringatan stok rendah melalui sebuah feed yang hanya mengizinkan satu koneksi per toko. Itu bukan job terjadwal; itu adalah koneksi yang harus dipegang satu instance selama instance tersebut hidup, dan instance lain harus mengambil alih saat instance tersebut mati. Itu adalah leader election, dan menggunakan lease yang sama seperti kepemilikan job, yang dipegang secara sengaja:

```typescript
@@filename(inventory/warehouse-feed)
import { Injectable, Logger } from '@nestjs/common';
import { LeaderElection, type Lock, type OnLeadershipAcquired, type OnLeadershipLost } from '@nestjs/locks';
import { WarehouseClient } from './warehouse.client.js';

/**
 * The warehouse's alert feed allows one connection per shop, so one instance of the app
 * holds it: the leader. When the leader goes down, another instance connects within the
 * lease's `ttl`.
 */
@Injectable()
@LeaderElection('inventory:warehouse-feed')
export class WarehouseFeed implements OnLeadershipAcquired, OnLeadershipLost {
  private readonly logger = new Logger(WarehouseFeed.name);

  constructor(private readonly warehouseClient: WarehouseClient) {}

  onLeadershipAcquired(lock: Lock) {
    this.logger.log(`Connected to the warehouse feed (fencing token ${lock.fencingToken})`);
    // The connection ends with the leadership: `lock.signal` aborts when the lease is lost
    // or this instance steps down.
    this.warehouseClient.subscribe(
      (alert) => this.logger.warn(`Low stock: ${alert.count} left of ${alert.productId}`),
      { signal: lock.signal },
    );
  }

  onLeadershipLost() {
    this.logger.log('Disconnected from the warehouse feed');
  }
}
```

```typescript
@@filename(inventory/inventory.module)
import { Module } from '@nestjs/common';
import { StockReconciliationJob } from './stock-reconciliation.job.js';
import { StockRepository } from './stock.repository.js';
import { WarehouseClient } from './warehouse.client.js';
import { WarehouseFeed } from './warehouse-feed.js';

@Module({
  providers: [StockReconciliationJob, StockRepository, WarehouseClient, WarehouseFeed],
})
export class InventoryModule {}
```

`@LeaderElection(key)` ditempatkan pada singleton provider. Mulai dari `onApplicationBootstrap`, setiap instance mencoba mengambil lease pada kunci tersebut, dan terus mencoba setiap `ttl / 3`; instance yang memilikinya akan memperbaruinya. `onLeadershipAcquired(lock)` berjalan saat instance ini menjadi leader, dengan `signal` dan `fencingToken` milik lease tersebut; `onLeadershipLost(lock)` berjalan saat berhenti memimpin, baik karena lease hilang maupun karena mengundurkan diri, saat shutdown atau setelah `onLeadershipAcquired()` melempar error. Opsi `ttl` mengatur masa berlaku lease; nilai defaultnya adalah 30 detik sesuai pengaturan module, sehingga leader yang crash digantikan dalam setengah menit, dan leader yang melakukan shutdown dengan bersih digantikan pada percobaan berikutnya oleh instance lain.

Pengujian menjalankan tiga instance dan menunjukkan satu koneksi, serah terima saat shutdown, serta titik buta leader yang terjeda:

```typescript
@@filename(test/step-8.leader-election.e2e-spec)
await until(() => connected().length === 2, 10_000); // the lease expired in the database
warehouse.notify({ productId: 'salmon-kibble-2kg', count: 2 });
// Both receive it: the paused leader hasn't noticed yet. Anything it writes on the feed's
// behalf needs its fencing token, which is lower than the new leader's.
expect(logger.matching('WARN Low stock: 2 left of salmon-kibble-2kg')).toHaveLength(2);
// The old leader wakes up: its renewal is refused, and it learns it lost the lease.
await clock.advance('3s');
expect(leading.get(crashed)).toBe(false);
expect(disconnected()).toHaveLength(1);
```

Leader yang terjeda masih tetap terhubung hingga pembaruan berikutnya gagal, dan menerima apa yang dikirim feed di antara waktu tersebut. Itu adalah titik buta yang sama seperti di [Membatasi penulisan dengan fencing](/reliability/locks#batasi-penulisan-dengan-fencing), dengan jawaban yang sama: apa yang dilakukan leader atas nama grup membawa token milik lease tersebut.

#### Coba sekarang

Buat basis data dan terapkan migrasi:

```bash
$ psql postgres://localhost:5432/postgres -c 'CREATE DATABASE store'
$ DATABASE_URL=postgres://localhost:5432/store npx drizzle-kit migrate
```

Jalankan tiga instance pada port 3001, 3002, dan 3003, dengan `ADMIN_TOKEN=s3cret` dan rekonsiliasi stok setiap sepuluh detik alih-alih lima menit agar ada sesuatu yang bisa diamati: `STOCK_RECONCILIATION_CRON='*/10 * * * * *'`. Masing-masing mencatat lock store yang didaftarkannya. Instance pertama yang aktif memimpin feed gudang, dan mengambil rekonsiliasi pada tick pertama, sebelum dua instance lainnya aktif:

```bash
[Nest] 48817  - 09/25/2026, 8:59:26 AM     LOG [LocksModule] LocksStorage: DrizzleLockStore
[Nest] 48817  - 09/25/2026, 8:59:26 AM     LOG [NestApplication] Nest application successfully started +9ms
[Nest] 48817  - 09/25/2026, 8:59:26 AM     LOG [Locks] Leading "inventory:warehouse-feed" (fencing token 1)
[Nest] 48817  - 09/25/2026, 8:59:26 AM     LOG [WarehouseFeed] Connected to the warehouse feed (fencing token 1)
[Nest] 48817  - 09/25/2026, 8:59:30 AM     LOG [Locks] StockReconciliationJob.reconcileStock runs on this instance (lease "inventory:stock-reconciliation:owner", fencing token 2)
[Nest] 48817  - 09/25/2026, 8:59:30 AM     LOG [WarehouseClient] Counted 3 products
[Nest] 48817  - 09/25/2026, 8:59:30 AM     LOG [StockReconciliationJob] Reconciled stock for 3 products (fencing token 3)
[Nest] 48817  - 09/25/2026, 8:59:40 AM     LOG [WarehouseClient] Counted 3 products
[Nest] 48817  - 09/25/2026, 8:59:40 AM     LOG [StockReconciliationJob] Reconciled stock for 3 products (fencing token 9)
```

Dua instance lainnya melewati setiap tick, pada level debug:

```bash
[Nest] 48849  - 09/25/2026, 8:59:40 AM   DEBUG [Locks] Skipped StockReconciliationJob.reconcileStock: it runs on another instance
[Nest] 48849  - 09/25/2026, 8:59:50 AM   DEBUG [Locks] Skipped StockReconciliationJob.reconcileStock: it runs on another instance
```

Tabel locks menampilkan lease, run lock (sudah dilepas, sehingga owner-nya bernilai null, dan tokennya bertambah di setiap proses), serta lease milik feed. Setiap lock kedaluwarsa tiga puluh detik setelah pembaruan terakhirnya, berdasarkan waktu basis data:

```bash
$ psql postgres://localhost:5432/store -c "SELECT key, owner, fencing_token, expires_at - clock_timestamp() AS expires_in FROM locks ORDER BY key"
                 key                  |                owner                 | fencing_token |   expires_in
--------------------------------------+--------------------------------------+---------------+-----------------
 inventory:stock-reconciliation       |                                      |             9 | 00:00:26.026727
 inventory:stock-reconciliation:owner | 1feff401-d3c9-41b1-a559-d7b458e2905f |             2 | 00:00:26.054034
 inventory:warehouse-feed             | a4980740-ae27-4d95-af0b-0935d65fffb9 |             1 | 00:00:22.784351
(3 rows)
```

Fencing token memiliki celah: akuisisi yang ditolak tetap mengambil satu nilai dari sequence. Jalankan ekspor secara manual. Tanpa token admin, guard menjawab `403`; kemudian kirim dua request secara bersamaan, ke dua instance yang berbeda:

```bash
$ curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3002/admin/invoice-exports
403
$ for port in 3002 3003; do (curl -s -X POST localhost:$port/admin/invoice-exports -H 'x-admin-token: s3cret'; echo) & done; wait
{"exported":3,"batchId":"acc_447817af"}
{"exported":0}
```

Satu request mengambil lock dan mengekspor tiga pesanan yang tertunda. Request lainnya menunggu, mengambil lock ketika sudah dilepas, dan tidak menemukan apa pun yang tersisa. Request yang menunggu lebih dari dua detik mendapatkan `409`. Instance yang menjalankan ekspor mencatat batch tersebut:

```bash
[Nest] 48849  - 09/25/2026, 8:59:44 AM     LOG [AccountingClient] Booked batch acc_447817af: ord_1001, ord_1002, ord_1004
[Nest] 48849  - 09/25/2026, 8:59:44 AM     LOG [InvoiceExportJob] Exported 3 invoices in batch acc_447817af
```

Sekarang hentikan paksa (kill) instance pertama, yang menjalankan rekonsiliasi dan memimpin feed, tanpa memberinya kesempatan untuk membersihkan diri:

```bash
$ kill -9 48817
```

Tidak ada yang terjadi untuk sementara: dua instance lainnya terus melewati proses, karena lease masih ada di dalam tabel. Tiga puluh detik setelah pembaruan terakhirnya, masing-masing akan kedaluwarsa. Lease milik feed habis terlebih dahulu karena diperbarui sesuai jadwalnya sendiri, dan tick berikutnya mengambil alih job tersebut:

```bash
[Nest] 48849  - 09/25/2026, 9:00:11 AM     LOG [Locks] Leading "inventory:warehouse-feed" (fencing token 28)
[Nest] 48849  - 09/25/2026, 9:00:11 AM     LOG [WarehouseFeed] Connected to the warehouse feed (fencing token 28)
[Nest] 48849  - 09/25/2026, 9:00:20 AM     LOG [Locks] StockReconciliationJob.reconcileStock runs on this instance (lease "inventory:stock-reconciliation:owner", fencing token 32)
[Nest] 48849  - 09/25/2026, 9:00:20 AM     LOG [WarehouseClient] Counted 3 products
[Nest] 48849  - 09/25/2026, 9:00:20 AM     LOG [StockReconciliationJob] Reconciled stock for 3 products (fencing token 34)
```

Sebagai gantinya, hentikan pemilik baru dengan `Ctrl+C`. Shutdown hook miliknya menyerahkan kembali kedua lease (`main.ts` memanggil `app.enableShutdownHooks()`):

```bash
[Nest] 48849  - 09/25/2026, 9:00:35 AM     LOG [Locks] Stepped down from "inventory:warehouse-feed"
[Nest] 48849  - 09/25/2026, 9:00:35 AM     LOG [WarehouseFeed] Disconnected from the warehouse feed
```

Instance terakhir mengambil job pada tick berikutnya, dan feed pada kampanye berikutnya, beberapa detik kemudian alih-alih tiga puluh detik:

```bash
[Nest] 48859  - 09/25/2026, 9:00:40 AM     LOG [Locks] StockReconciliationJob.reconcileStock runs on this instance (lease "inventory:stock-reconciliation:owner", fencing token 41)
[Nest] 48859  - 09/25/2026, 9:00:40 AM     LOG [WarehouseClient] Counted 3 products
[Nest] 48859  - 09/25/2026, 9:00:40 AM     LOG [StockReconciliationJob] Reconciled stock for 3 products (fencing token 43)
[Nest] 48859  - 09/25/2026, 9:00:41 AM     LOG [Locks] Leading "inventory:warehouse-feed" (fencing token 45)
[Nest] 48859  - 09/25/2026, 9:00:41 AM     LOG [WarehouseFeed] Connected to the warehouse feed (fencing token 45)
```

Terakhir, hentikan instance terakhir dengan `Ctrl+C`. Instance tersebut mengundurkan diri dari feed sebelum berhenti:

```bash
[Nest] 48859  - 09/25/2026, 9:00:50 AM     LOG [Locks] Stepped down from "inventory:warehouse-feed"
[Nest] 48859  - 09/25/2026, 9:00:50 AM     LOG [WarehouseFeed] Disconnected from the warehouse feed
```

#### Pengujian

Aplikasi yang mengimpor `LocksModule` dan tidak mendaftarkan store akan berjalan pada in-memory store, sehingga pengujian end-to-end untuk satu instance tidak memerlukan apa pun: setiap tick berjalan satu kali. Untuk menjauhkan Drizzle store dari pengujian, override provider-nya dengan `InMemoryLockStore` biasa; instance biasa tidak mendaftarkan dirinya sendiri, sehingga nilai bawaan in-memory yang berlaku.

Untuk menguji tujuan utama package ini, jalankan beberapa instance dalam satu proses. Satu instance adalah satu aplikasi Nest; instance-instance dari satu aplikasi berbagi sebuah store. Helper pada contoh akan menjalankan satu instance pada basis data bersama, dengan fake dan opsi `LocksModule` milik pengujian:

```typescript
@@filename(test/helpers)
export async function startInstance(options: InstanceOptions): Promise<TestingModule> {
  if (options.database.url) {
    process.env.DATABASE_URL = options.database.url;
  }
  let builder = Test.createTestingModule({ imports: [options.module] })
    .overrideProvider(AccountingClient)
    .useValue(options.accounting)
    .overrideProvider(WarehouseClient)
    .useValue(options.warehouse);
  if (options.database.pglite) {
    builder = builder.overrideProvider(getDrizzleToken()).useValue(options.database.pglite);
  }
  if (options.locks) {
    builder = builder.overrideProvider(LOCKS_MODULE_OPTIONS).useValue(options.locks);
  }
  const app = await builder.compile();
  app.useLogger(options.logger);
  options.onCompiled?.(app);
  await app.init();
  return app;
}
```

- **Berbagi basis data.** Pada PGlite, setiap instance memperoleh basis data Drizzle yang sama dengan meng-override yang didaftarkan oleh `DrizzleModule` (`getDrizzleToken()`), dengan migrasi sebenarnya yang telah diterapkan; `DrizzleLockStore` menyuntikkannya dengan `@InjectDrizzle()`, sehingga instance-instance tersebut berbagi tabel locks seperti halnya di produksi. Terhadap server PostgreSQL, setiap instance membuka pool sendiri dari URL basis data. Tanpa basis data, bagikan satu `InMemoryLockStore` di antara instance-instance dengan mendaftarkannya di masing-masing instance menggunakan `LocksStorage.registerSource()` dan opsi `replace` sebelum `init()`.
- **Picu job sendiri.** Panggil method (`await job.exportInvoices()`) pada setiap instance, atau lewati `@nestjs/schedule` dengan `schedulerRegistry.getCronJob(name).fireOnTick()`. Keduanya akan mencapai wrapper. Arahkan jadwal sebenarnya ke tanggal yang tidak pernah datang: berkas `vitest.config.mts` pada contoh menyetel kedua variabel cron ke 29 Februari pukul 03.00.
- **Kendalikan waktu.** Override `LOCKS_MODULE_OPTIONS` dengan `ManualLockClock`, dan setiap pembaruan, tenggat waktu, dan `wait` pada instance tersebut hanya bergerak saat pengujian memajukan jam: `await clock.advance('5m')` memicu apa yang jatuh tempo di sepanjang jalan, secara berurutan, dan menunggu setiap pembaruan mencapai store. Instance yang jamnya tidak Anda majukan adalah proses yang dijeda. Terhadap PGlite atau server, jam store adalah waktu nyata, sehingga `ttl` yang pendek (`'1s'`) dan `sleep` membuat lock milik instance yang dijeda kedaluwarsa; dengan in-memory store, berikan `ManualLockClock` yang sama sehingga kedaluwarsanya ikut bergerak bersamanya.
- **Lakukan asersi pada log** atau pada `LocksEvents`: instance mana yang menjalankan job, setiap tick yang dilewati (`jobSkips$`), setiap lock yang hilang, dan setiap perubahan kepemimpinan (`events$`). Event tersebut juga dipublikasikan pada channel diagnostik `nestjs:locks:job-skipped`, `nestjs:locks:lock-lost`, `nestjs:locks:leadership-acquired`, dan `nestjs:locks:leadership-lost`.
- **Uji store Anda** dengan contract suite, sebagaimana dilakukan oleh Drizzle, TypeORM, dan Redis store, terhadap server yang Anda jalankan di produksi.

Lihat [Pengujian end-to-end](/fundamentals/testing#end-to-end-testing) untuk informasi lebih lanjut tentang penyiapan pengujian.

#### Daftar periksa produksi

- Daftarkan store bersama, pada basis data Anda atau Redis, dan jalankan contract suite terhadapnya dengan `concurrent` aktif, di CI, pada versi yang Anda jalankan di produksi. Di produksi, aplikasi menolak berjalan tanpanya, kecuali `allowInMemoryStorage` disetel, yang hanya tepat untuk satu instance.
- Setel `key` pada setiap job yang tidak boleh berjalan dua kali, sehingga perubahan nama atau minifier tidak dapat mengubahnya saat rolling deploy.
- Pilih `ttl` jauh di atas round trip store dan jeda event-loop terlama yang dapat Anda terima, serta cukup singkat agar crash tidak melewatkan terlalu banyak tick. Pembaruan dikirim setiap `ttl / 3`; 30 detik cocok untuk sebagian besar job. Lock proses untuk job yang lama diperbarui dengan laju yang sama, sehingga `ttl`-nya tidak perlu mencakup seluruh durasi eksekusi.
- Biarkan `storeTimeout` jauh di atas respons sehat paling lambat dari store: pemanggilan store yang melewati batas tersebut akan gagal, sehingga tick tidak berjalan dan `acquire()` menolak dengan `LockStoreTimeoutError`. Nilai bawaan 10 detik juga membatasi seberapa lama store yang macet (pool habis, failover, Redis client yang mengantrekan perintah saat offline) menahan job, request, atau pembaruan.
- Tulis job yang mengerjakan apa yang jatuh tempo, bukan untuk apa tick tersebut dipicu. Tick yang terlewat tidak dikejar kembali: pemilik yang crash menghabiskan tick hingga sebesar `ttl`, dan tick selama proses panjang akan dilewati.
- Teruskan `LocksContext.signal` ke apa yang dipanggil job, dan lindungi penulisan yang tidak dapat dibatalkan dengan `LocksContext.fencingToken`, dalam pernyataan yang sama saat menulis. Beri peringatan pada `lock-lost` dari `LocksEvents` atau channel diagnostik: artinya pembaruan gagal lebih lama dari `ttl`, karena store tidak dapat dijangkau atau event loop terblokir, dan instance lain mungkin sedang menjalankan bagian kritis yang sama.
- Panggil `app.enableShutdownHooks()`, sehingga deploy langsung menyerahkan lease alih-alih membiarkannya kedaluwarsa. Tutup Redis client di `onApplicationShutdown()`, yaitu fase saat `@nestjs/drizzle` menutup pool basis data: package mengembalikan lease di `onModuleDestroy()` dan melepaskan setiap lock lainnya di `beforeApplicationShutdown()`, fase yang diselesaikan Nest untuk seluruh aplikasi terlebih dahulu. Lease yang job-nya dimulai kurang dari satu detik sebelum shutdown akan dipertahankan selama sisa detik tersebut alih-alih dikembalikan, sehingga instance yang memicu tick yang sama melewatinya alih-alih menjalankannya untuk kedua kalinya.
- Dengan Redis store, berikan persistensi pada Redis dan `maxmemory-policy noeviction`. Counter fencing tidak boleh mundur, dan lock tidak boleh pernah dieviksi.
- Dengan basis data store, buat tabel dan sequence melalui migrasi Anda, serta sesuaikan ukuran connection pool untuk satu pernyataan singkat per pembaruan per lock yang dipegang, ditambah satu per tick per instance.
- Tetap sinkronkan jam instance dengan NTP. Kedaluwarsa diukur pada jam store, tetapi pemegang lock menghitung tenggat waktunya sendiri, dan `@nestjs/schedule` berjalan pada jam instance.
- Tingkat log: tick yang dilewati dicatat pada tingkat `debug`. Biarkan tingkat tersebut aktif untuk sementara waktu setelah peluncuran guna melihat job menetap pada satu instance. Untuk memantaunya secara permanen, hitung `LocksEvents.jobSkips$` berdasarkan `job` dan `reason` alih-alih mem-parsing log.

#### Kontrak store

Tutorial telah menulis store dengan Drizzle, TypeORM, dan Redis. Bagian ini merangkum apa yang harus dilakukan oleh setiap `LockStore`, untuk menulisnya dengan basis data atau ORM lain. [`LockStore` interface](https://github.com/nestjs/locks/blob/master/lib/interfaces/lock-store.interface.ts) mendokumentasikan kontrak lengkap beserta race condition yang dicegah oleh setiap aturan.

**Pendaftaran.** Store adalah singleton provider biasa yang memanggil `registerSource(this)` pada `LocksStorage` yang dapat disuntikkan di dalam konstruktornya. Registry langsung memeriksa bentuknya, menolak pendaftaran kedua kecuali menyertakan `replace: true`, dan mengunci saat `LocksModule` diinisialisasi sambil mencatat store yang digunakan. Tanpa ada yang didaftarkan, module menggunakan `InMemoryLockStore`, yang hanya mengecualikan pemanggil dalam satu proses. Dengan `NODE_ENV=production`, startup akan gagal, kecuali Anda menyetel `allowInMemoryStorage: true`.

**Method.** Ketiganya bersifat atomik: masing-masing menentukan siapa yang memegang sebuah kunci, dan pembacaan yang diikuti penulisan terpisah memungkinkan dua pemanggil masuk ke bagian kritis, yang merupakan eksekusi duplikat yang ingin dicegah oleh package ini.

| Method | Apa yang dilakukan | Cara menjaga atomisitas |
| --- | --- | --- |
| `acquire(key, owner, ttl)` | Mengambil kunci jika tidak ada lock aktif yang memegangnya (tidak ada, sudah dilepas, atau kedaluwarsa), dengan fencing token yang lebih besar dari semua token yang pernah dimiliki kunci tersebut sebelumnya | Satu insert yang mengambil alih baris yang dilepas atau kedaluwarsa dalam pernyataan yang sama, sambil memeriksa ulang kedaluwarsa pada penulisan, sehingga dari banyak pemanggil bersamaan tepat satu yang menang; token diambil setelah pemeriksaan |
| `renew(key, owner, ttl)` | Memindahkan kedaluwarsa lock aktif milik pemilik ke `ttl` dari sekarang | Compare-and-set: pemilik dan kedaluwarsa berada pada `WHERE` dari pernyataan yang menulis |
| `release(key, owner)` | Membebaskan lock aktif milik pemilik (menghapusnya, atau menandainya sudah dilepas), sehingga pemanggil berikutnya dapat langsung mengambilnya. Tidak pernah mereset token kunci tersebut | Compare-and-set, seperti `renew()` |

**Hal lain yang harus ditangani store dengan benar**, semuanya diperiksa oleh suite: lock yang kedaluwarsa tidak ada, untuk setiap method, baik sudah dihapus maupun belum (`expires_at > now` pada setiap kondisi, atau biarkan server yang membuatnya kedaluwarsa); `ttl` diukur pada jam store, dalam milidetik, dan dapat mencapai berminggu-minggu (melewati integer 32-bit: `bigint`, `PEXPIRE`); kunci berupa string hingga 500 karakter, Unicode apa pun, dibedakan secara persis; token berupa safe integer positif yang dikembalikan sebagai number. PostgreSQL mengembalikan kolom `bigint` sebagai string kecuali ORM mengonversinya; package akan langsung menolak token semacam itu dengan pesan yang menyebutkan perbaikannya, alih-alih membiarkan fencing rusak secara diam-diam.

**Dengan Prisma.** Drizzle store menjadi modelnya, dengan tabel dan sequence yang sama; [Simpan lock di basis data Anda](/reliability/locks#simpan-lock-di-database-anda) juga menunjukkannya dengan TypeORM. `acquire()` adalah satu `INSERT ... ON CONFLICT (key) DO UPDATE ... WHERE owner IS NULL OR expires_at <= clock_timestamp() RETURNING fencing_token`, dengan token yang diambil di dalam `SET`, setelah row lock. `upsert()` milik Prisma tidak memiliki kondisi pada update, jadi gunakan `$queryRaw`. `renew()` dan `release()` menempatkan pemilik dan kedaluwarsa di dalam `WHERE` pada `updateMany()` dan memeriksa `count === 1`. Bukan `update()` setelah `findUnique()`: cara itu membaca terlebih dahulu.

**Uji** dengan suite dari `@nestjs/locks/testing`. `lockStoreContract()` mengembalikan kasus uji untuk test runner apa pun. `concurrent: true` memperlombakan 16 pemanggil untuk setiap kunci, dan opsi `callers` menaikkannya; jalankan terhadap server dengan connection pool, tempat pemanggilan benar-benar tumpang tindih. `advanceTime` memajukan jam store untuk kasus kedaluwarsa; tanpanya pengujian menunggu secara waktu nyata, sekitar dua puluh lima detik totalnya, pada lock dengan `ttl` (bawaannya 2,5 detik, diperiksa masih dipegang di pertengahan waktu dan bebas seperenam setelahnya: naikkan nilainya untuk store dengan round trip yang lambat).

#### Referensi

##### Opsi module

`LocksModule.forRoot()` menerima opsi berikut; `forRootAsync()` mengambilnya dari `useFactory`, `useClass`, atau `useExisting` (class yang mengimplementasikan `LocksOptionsFactory`). Store bukanlah sebuah opsi: daftarkan melalui `LocksStorage`, seperti pada [Menyimpan lock di database Anda](/reliability/locks#simpan-lock-di-database-anda).

| Opsi | Nilai bawaan | Arti |
| --- | --- | --- |
| `ttl` | `'30s'` | Berapa lama sebuah lock bertahan tanpa perpanjangan, sehingga menentukan seberapa cepat instance lain mengambil alih setelah terjadi crash. Nilai bawaan untuk setiap lock, lease, dan election. Berupa durasi: milidetik, atau string seperti `'15s'` atau `'2m'` |
| `storeTimeout` | `'10s'` | Berapa lama menunggu setiap pemanggilan store (`acquire()`, `renew()`, `release()`). Melewati batas itu, pemanggilan gagal dengan `LockStoreTimeoutError`: `acquire()` akan reject, sebuah tick tidak dijalankan, perpanjangan dicoba kembali pada beat berikutnya, dan lock yang diberikan store setelahnya akan dikembalikan |
| `clock` | Clock sistem | Sebuah `LockClock`. Pengujian menggunakan `ManualLockClock` ([Pengujian](/reliability/locks#pengujian)) |
| `allowInMemoryStorage` | `false` | Dengan `NODE_ENV=production` dan tanpa store yang terdaftar, startup akan gagal; `true` tetap berjalan pada in-memory store (satu instance) |
| `isGlobal` | `true` | Mendaftarkan module secara global. Berada di tingkat teratas `forRoot()` dan `forRootAsync()` |

##### Decorator dan method

| API | Opsi | Catatan |
| --- | --- | --- |
| `@OnOneInstance()` | `key`, `ttl` | Menjalankan job pada instance yang memegang lease `<key>:owner`; instance lain melewati tick tersebut. [Menjalankan setiap job pada satu instance](/reliability/locks#jalankan-setiap-job-pada-satu-instance) |
| `@WithoutOverlapping()` | `key`, `ttl` | Melewati tick selama suatu eksekusi memegang lock `<key>`, pada instance mana pun. [Jangan biarkan eksekusi yang lama tumpang tindih dengan dirinya sendiri](/reliability/locks#jangan-biarkan-eksekusi-panjang-saling-tumpang-tindih) |
| `@LeaderElection(key)` | `ttl` | Pada provider singleton yang mengimplementasikan `OnLeadershipAcquired`, `OnLeadershipLost`, atau keduanya. [Menahan feed gudang pada satu instance](/reliability/locks#menahan-feed-gudang-pada-satu-instance) |
| `Locks.acquire(key, options)` | `ttl`, `wait`, `signal` | Menghasilkan `Lock`, atau `null` jika key tetap digunakan atau aplikasi sedang dimatikan. [Menjalankan ekspor secara manual](/reliability/locks#menjalankan-ekspor-secara-manual) |
| `Locks.withLock(key, fn, options)` | `ttl`, `wait`, `signal` | Menjalankan `fn(lock)` di bawah lock lalu melepaskannya; reject dengan `LockNotAcquiredError` jika key tetap digunakan atau aplikasi sedang dimatikan |

- `key` secara bawaan bernilai `ClassName.methodName`, dan kedua decorator job pada satu method berbagi key yang sama. `ttl` secara bawaan mengikuti nilai module.
- `wait` secara bawaan bernilai `0` (coba sekali); waktu tunggu yang lebih lama akan mencoba ulang dengan backoff. `signal` menghentikan proses menunggu, termasuk untuk pemanggilan store yang sedang berlangsung. Baik `wait` maupun `ttl` tidak membatasi pemanggilan store: hal itu dilakukan oleh `storeTimeout` milik module.
- Sebuah `Lock` memiliki `key`, `owner`, `fencingToken`, `signal`, `held`, `release()`, dan `[Symbol.asyncDispose]`, sehingga `await using` akan melepaskannya.
- `LocksContext` memiliki `lock`, `fencingToken`, dan `signal` di dalam sebuah job, callback `withLock()`, atau `run(lock, fn)`; di luar itu, ketiganya bernilai `undefined`. [Membatasi penulisan data dengan fencing](/reliability/locks#batasi-penulisan-dengan-fencing)

##### Event

`LocksEvents.events$` memancarkan setiap event dan mempublikasikannya pada channel `node:diagnostics_channel` miliknya. Setiap payload memiliki `type`, `key`, dan `fencingToken`.

| Event | Channel | Field lainnya | Kapan |
| --- | --- | --- | --- |
| `lock-lost` | `nestjs:locks:lock-lost` | `detectedBy`: `'renewal'` atau `'deadline'` | Pemegang lock kehilangan lock yang sedang digunakannya. Berikan peringatan (alert) untuk event ini |
| `leadership-acquired` | `nestjs:locks:leadership-acquired` | Tidak ada | Instance ini menjadi leader untuk `key` |
| `leadership-lost` | `nestjs:locks:leadership-lost` | `reason`: `'lost'` atau `'released'` | Instance ini berhenti menjadi leader: lease hilang, atau ia mengundurkan diri |

`LocksEvents.jobSkips$` memancarkan event `job-skipped` untuk setiap pemanggilan job `@OnOneInstance()` atau `@WithoutOverlapping()` yang selesai tanpa dijalankan sebelum `onApplicationShutdown()`, dan mempublikasikannya pada `nestjs:locks:job-skipped`. Ini terpisah dari `events$`: setiap instance selain pemilik melewati setiap tick, sehingga event ini ditujukan untuk penghitungan, bukan peringatan. Payload-nya memiliki `type`, `job` (`ClassName.methodName`), `key` (key milik job, bukan lease `<key>:owner`), dan `reason`:

| `reason` | Kapan |
| --- | --- |
| `ownership-unavailable` | Lease `<key>:owner` tidak diberikan: instance lain memegangnya, atau store memberikannya terlalu lambat untuk digunakan |
| `run-lock-unavailable` | Run lock `<key>` tidak diberikan: sebuah eksekusi sedang berlangsung, atau store memberikannya terlalu lambat untuk digunakan |
| `shutdown` | Aplikasi sedang dimatikan |

```typescript
@@filename(metrics/job-skip-metrics)
@Injectable()
export class JobSkipMetrics implements OnModuleInit {
  constructor(private readonly events: LocksEvents) {}

  onModuleInit() {
    // skippedTicks: a counter from your metrics library
    this.events.jobSkips$.subscribe(({ job, reason }) => skippedTicks.add(1, { job, reason }));
  }
}
```

Event tersebut adalah apa yang dilihat oleh instance ini, sebagaimana adanya saat itu: event tidak mencatat eksekusi terakhir suatu job, dan tidak menghitung tick yang tidak pernah dijalankan oleh scheduler. Error dari store bukanlah sebuah skip: pemanggilan tetap reject, seperti sebelumnya.

> warning **Peringatan** Subscriber pada `events$`, `jobSkips$`, atau channel `nestjs:locks:*` tidak boleh melempar error: rxjs dan Node akan melempar ulang error tersebut sebagai `uncaughtException`. Subscriber skip berjalan pada setiap tick, sehingga bug di dalamnya akan langsung terlihat dalam satu tick.

##### Error

Tidak ada satu pun dari error ini yang membawa status HTTP: kontensi bukanlah kesalahan pemanggil, sehingga handler yang menentukan response ([Menjalankan ekspor secara manual](/reliability/locks#menjalankan-ekspor-secara-manual) menjawab `409`, atau `503` selama shutdown).

| Error | Property | Dilempar ketika |
| --- | --- | --- |
| `LocksError` | Tidak ada | Base class dari tiga error di bawah |
| `LockNotAcquiredError` | `key`, `waitMs`, `reason` | `withLock()` tidak dapat mengambil lock dalam rentang `wait` (`reason: 'taken'`), atau aplikasi sedang dimatikan (`'shutdown'`) |
| `LockLostError` | `key`, `fencingToken`, `detectedBy` | Alasan mengapa `signal` dari lock yang hilang dibatalkan: store menolak perpanjangan (`'renewal'`), atau `ttl` berlalu tanpa konfirmasi perpanjangan (`'deadline'`) |
| `LockStoreTimeoutError` | `key`, `method`, `timeoutMs` | Pemanggilan store (`method`: `'acquire'`, `'renew'`, atau `'release'`) tidak menjawab dalam rentang `storeTimeout` |
